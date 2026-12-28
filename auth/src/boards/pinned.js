// Values from custom cards in Hetu's bars (desk/boards/readouts.js): an overall balance, say. They pin one from the menu of a card's text
// outlet, and Hetu draws it. No code or words of a card get into a bar.
//
// - Only the desk page pins, renames, moves and unpins, for an owner. No tool of the MCP does, or reads what's pinned.
// - The name, the unit and the icon are fixed when they pin it. After that a card can only change a number, a state and a count.
// - Pinning keeps what's in the card from agents, and in the cards after it on its cords, for good (private.js): board_get would say the value otherwise.
// - A card runs only on an open board. So the last value is kept here with its time, in a table of its own: it isn't in the desk's state, which
//   browsers keep for offline, nor in a board's file, a copy or the graph. It goes with the pin, and with the card.
// - A value belongs to the code they pinned. Once an agent changed the code, nothing new is taken until they keep it, also when they saved a change of
//   their own on top. Nor is it from a card that
//   people's feedback or the connected AIs reach.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { portsOf } from '../../desk/cords/patch.js';
import { isIcon } from '../../desk/cards/dress.js';
import { MOST, unitOk, labelOf, valueOf } from '../../desk/boards/readout-rules.js';

const DAY = 24 * 3600_000,
  HOUR = 3600_000,
  OFTEN = 2000;
const bad = (error, status = 400) => ({ status, error });

export function makePinned({ db, desk, made, trail = NO_TRAIL, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_pinned (email TEXT NOT NULL, card TEXT NOT NULL, outlet TEXT NOT NULL, place INTEGER NOT NULL, label TEXT NOT NULL, unit TEXT NOT NULL, icon TEXT NOT NULL,
    made TEXT NOT NULL, version INTEGER NOT NULL, stamp TEXT NOT NULL, value REAL, state TEXT NOT NULL DEFAULT '', missing INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL DEFAULT 0, gone_at INTEGER, PRIMARY KEY (email, card, outlet))`);
  const q = {
    all: db.prepare('SELECT * FROM desk_pinned WHERE email = ? ORDER BY place, rowid'),
    add: db.prepare(
      'INSERT INTO desk_pinned (email, card, outlet, place, label, unit, icon, made, version, stamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_pinned WHERE email = ? AND card = ? AND outlet = ?'),
    label: db.prepare('UPDATE desk_pinned SET label = ? WHERE email = ? AND card = ? AND outlet = ?'),
    place: db.prepare('UPDATE desk_pinned SET place = ? WHERE email = ? AND card = ? AND outlet = ?'),
    stamp: db.prepare(
      'UPDATE desk_pinned SET made = ?, version = ?, stamp = ? WHERE email = ? AND card = ? AND outlet = ?',
    ),
    tell: db.prepare(
      'UPDATE desk_pinned SET value = ?, state = ?, missing = ?, at = ? WHERE email = ? AND card = ? AND outlet = ?',
    ),
    gone: db.prepare(
      "UPDATE desk_pinned SET gone_at = ?, value = NULL, state = '', missing = 0, at = 0 WHERE email = ? AND card = ? AND outlet = ?",
    ),
    back: db.prepare('UPDATE desk_pinned SET gone_at = NULL WHERE email = ? AND card = ? AND outlet = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    pepper = crypto.randomBytes(32);
  /** Every custom card on this person's boards: id → { pane, board }. */
  const cardsOf = (e) =>
    new Map(
      desk
        .look(e)
        .flatMap((b) => b.layout.panes.filter((p) => p.app === 'made').map((p) => [p.id, { pane: p, board: b.id }])),
    );
  /** Stands for all of a card that decides its value: the code, where it may ask, and its ports. */
  const stampOf = (a) =>
    crypto
      .createHash('sha256')
      .update(JSON.stringify([a.stamp, a.ports]))
      .digest('hex');
  const outletOf = (pane, name) => portsOf(pane).out.find((x) => x.name === name && x.type === 'text');

  /** The value of a card that's gone goes with it at once. The pin stays a day, so that undo, or a move to another board, brings it back. */
  function sweep(e, cards = cardsOf(e)) {
    return q.all.all(e).filter((r) => {
      if (cards.has(r.card)) {
        if (r.gone_at) {
          q.back.run(e, r.card, r.outlet);
          r.gone_at = null;
        }
        return true;
      }
      if (!r.gone_at) q.gone.run(now(), e, r.card, r.outlet);
      else if (r.gone_at < now() - DAY) q.drop.run(e, r.card, r.outlet);
      return false;
    });
  }
  desk.onChange((email) => {
    const e = who(email);
    if (q.all.all(e).length) sweep(e);
  }, 'acts');

  /** Why nothing new is taken from it now, or ''. */
  function halted(e, r, { pane }, a, closed) {
    if (closed.has(r.card)) return 'reached';
    if (!a || a.held || !outletOf(pane, r.outlet)) return 'stopped';
    const stamp = stampOf(a);
    if (stamp === r.stamp) return '';
    if (a.id !== r.made || !made.onlyHers(e, a.id, r.version)) return 'changed'; // their saving it isn't enough: an agent's change may be in it since
    q.stamp.run(a.id, a.version, stamp, e, r.card, r.outlet); // all of it their own
    return '';
  }
  /** What's pinned, in order. values: whether to say them, which a page that hides them doesn't ask for. */
  function list(email, values = true) {
    const e = who(email);
    if (!q.all.all(e).length) return [];
    const cards = cardsOf(e),
      closed = desk.privateCards(e);
    return sweep(e, cards).map((r) => {
      const on = cards.get(r.card),
        a = made.get(e, on.pane.made),
        why = halted(e, r, on, a, closed);
      return {
        card: r.card,
        outlet: r.outlet,
        board: on.board,
        label: r.label,
        unit: r.unit,
        icon: r.icon,
        ...(why ? { why } : {}),
        ...(why === 'changed' ? { stamp: a.stamp } : {}),
        ...(a?.hosts.length ? { hosts: a.hosts } : {}),
        ...(a?.given ? { given: true } : {}),
        ...(values ? { value: r.value, state: r.state, missing: r.missing, at: r.at } : {}),
      };
    });
  }
  /** Stands for all of it, for a page to notice a change by. It says nothing of the values: the pepper is only here. */
  const rev = (email) => {
    const all = list(email);
    return all.length ? crypto.createHmac('sha256', pepper).update(JSON.stringify(all)).digest('hex').slice(0, 12) : '';
  };
  const answer = (e, values) => ({ status: 200, pins: list(e, values) });
  const one = (e, b) => sweep(e).find((r) => r.card === String(b?.card) && r.outlet === String(b?.outlet));
  const GONE = bad('That isn’t pinned any more.', 404),
    LATER = bad('Its code has changed since. Look at the card again.', 409);

  /** They pin an outlet. stamp: the code that runs on the card in front of them. */
  function pin(email, b, values) {
    const e = who(email),
      on = cardsOf(e).get(String(b?.card)),
      a = on && made.get(e, on.pane.made),
      label = labelOf(b?.label),
      outlet = String(b?.outlet);
    if (!a || !outletOf(on.pane, outlet)) return bad('That card isn’t there any more.', 404);
    if (a.stamp !== b?.stamp || a.held) return LATER;
    if (!label || !unitOk(b?.unit)) return bad('A value needs a name, and a unit that Hetu knows.');
    if (desk.privateCards(e).has(on.pane.id))
      return bad(
        'People’s feedback, or what the connected AIs do, reaches this card, or it’s on the System board, so it can’t be pinned.',
        409,
      );
    const all = sweep(e);
    if (all.some((r) => r.card === on.pane.id && r.outlet === outlet)) return answer(e, values);
    if (all.length >= MOST) return bad(`Hetu’s bar holds ${MOST} values. Take one out first.`, 409);
    trail.act(
      { do: 'value-pinned', who: e, card: on.pane.id, board: on.board, artifact: a.id, version: a.stamp.slice(0, 16) },
      'grant',
    );
    desk.reached(e, on.pane.id);
    q.drop.run(e, on.pane.id, outlet);
    q.add.run(
      e,
      on.pane.id,
      outlet,
      Math.max(0, ...all.map((r) => r.place)) + 1,
      label,
      b.unit,
      isIcon(b.icon) ? b.icon : 'pin',
      a.id,
      a.version,
      stampOf(a),
    );
    return answer(e, values);
  }
  /** They rename it ({ label }), moves it ({ by: 1 or -1 }), or keeps it after its code changed ({ keep: the stamp of the code they saw }). */
  function change(email, b, values) {
    const e = who(email),
      r = one(e, b);
    if (!r) return GONE;
    if (b.label !== undefined) {
      const label = labelOf(b.label);
      if (!label) return bad('A value needs a name.');
      q.label.run(label, e, r.card, r.outlet);
    }
    if (b.by === 1 || b.by === -1) {
      const all = sweep(e),
        i = all.findIndex((x) => x.card === r.card && x.outlet === r.outlet),
        to = i + b.by;
      if (to >= 0 && to < all.length) {
        all.splice(to, 0, ...all.splice(i, 1));
        all.forEach((x, n) => q.place.run(n + 1, e, x.card, x.outlet));
      }
    }
    if (b.keep !== undefined) {
      const a = made.get(e, cardsOf(e).get(r.card).pane.made);
      if (!a || a.held || a.stamp !== b.keep) return LATER;
      trail.act({ do: 'value-kept', who: e, card: r.card, artifact: a.id, version: a.stamp.slice(0, 16) }, 'grant');
      for (const x of sweep(e)) if (x.card === r.card) q.stamp.run(a.id, a.version, stampOf(a), e, x.card, x.outlet); // they looked at the card, so it goes for all its values
    }
    return answer(e, values);
  }
  function unpin(email, b, values) {
    const e = who(email),
      r = one(e, b);
    if (r) {
      q.drop.run(e, r.card, r.outlet);
      trail.tell({ do: 'value-unpinned', who: e, card: r.card }, 'grant');
    }
    return answer(e, values);
  }
  /** The page says what a card gives out now: { card, outlet, unit, value, state, missing, stamp }. */
  function tell(email, b) {
    const e = who(email),
      r = one(e, b),
      x = valueOf(b);
    if (!r) return GONE;
    if (!x || b.unit !== r.unit) return bad('That isn’t a value for this pin.');
    const on = cardsOf(e).get(r.card),
      a = made.get(e, on.pane.made);
    if (halted(e, r, on, a, desk.privateCards(e)) || a.stamp !== b.stamp) return LATER;
    const same = r.at && x.value === r.value && x.state === r.state && x.missing === r.missing;
    if (same && r.at > now() - HOUR) return { status: 200, at: r.at };
    if (r.at > now() - OFTEN) return bad('That’s too often. Say it again in a moment.', 429);
    const at = now();
    q.tell.run(x.value, x.state, x.missing, at, e, r.card, r.outlet);
    return { status: 200, at };
  }
  return { list, rev, pin, change, unpin, tell };
}
