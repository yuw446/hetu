import { Trouble, kindOf } from './bring.js';
import { ownName } from '../../desk/cards/dress.js';
import { READS } from '../../desk/custom/room.js';
import { shapeOf, differs } from '../../desk/custom/fits.js';
import { statedIn, misfit } from '../../desk/custom/schema.js';
// What each custom card has saved, and its older saves.

const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/,
  PORT = /^[a-z][a-z0-9_]{0,19}$/;

export function makeSaves(kit) {
  const {
    MAX_KEPT,
    VIEW,
    sizeTo,
    bad,
    No,
    db,
    desk,
    now,
    copyRows,
    bring,
    older,
    room,
    q,
    who,
    most,
    crowded,
    textOf,
    get,
    isClosed,
    card,
    onCard,
    tidy,
    change,
    editing,
    unfit,
    reaches,
    NO_SAVE,
    checks,
    placed,
    heldAs,
  } = kit;
  /** The desk page keeps something for a card: { state, version, by, turn } (as JSON text, the code that saved it, 'you' or 'itself': card-saves.js, and the turn it began from), { out: { name, text } }, { problem, version } or { called }. */
  function keep(email, id, body) {
    const e = who(email);
    let b = body && typeof body === 'object' ? body : {};
    if (!CARD.test(id)) return bad('That isn’t a card.');
    // What an older version had to say is no news of this one.
    const at = b.version === undefined ? null : onCard(e, id);
    if (b.problem !== undefined && at && at.version !== b.version) delete (b = { ...b }).problem;
    // Not from a card that's closed to agents: they can read an artifact's size.
    if (
      Array.isArray(b.size) &&
      !isClosed(e, id) &&
      at &&
      at.version === b.version &&
      b.size.length === 2 &&
      b.size.every((n) => Number.isFinite(n) && n > 0)
    )
      q.sized.run(JSON.stringify(b.size.map((n) => sizeTo(n))), e, at.id);
    // What came in through its cords, as shapes (made-shapes.js). A card shown in a chat has none.
    if (b.shapes !== undefined && at && !VIEW.test(id)) older.shapes.put(e, id, b.shapes);
    if (['state', 'out', 'problem', 'called'].every((k) => b[k] === undefined)) return { status: 200 };
    const had = card(e, id),
      before = JSON.stringify(had.state);
    if (b.state !== undefined) {
      const limit = VIEW.test(id) ? READS : MAX_KEPT; // what a chat sends comes whole, so it's less
      if (typeof b.state !== 'string' || b.state.length > limit) return bad(`A card can save ${limit} characters.`);
      // Only a large save asks for room, and only when it grows: a card can always save a little, or less than it had.
      const grows = b.state.length > READS ? Buffer.byteLength(b.state) - Buffer.byteLength(before) : 0,
        no = grows > 0 && kit.full(e, grows);
      if (no) return bad(no, 413);
      try {
        had.state = JSON.parse(b.state);
      } catch {
        return bad('That isn’t JSON.');
      }
    }
    if (b.out !== undefined) {
      if (!PORT.test(String(b.out?.name)) || typeof b.out.text !== 'string' || b.out.text.length > MAX_KEPT)
        return bad(`A card can give out ${MAX_KEPT} characters.`);
      const was = had.outs[b.out.name] || '',
        grows = b.out.text.length > READS ? Buffer.byteLength(b.out.text) - Buffer.byteLength(was) : 0,
        no = grows > 0 && kit.full(e, grows); // as for what it saves
      if (no) return bad(no, 413);
      had.outs = Object.fromEntries(
        [...Object.entries(had.outs).filter(([k]) => k !== b.out.name), [b.out.name, b.out.text]].slice(-5),
      );
    }
    if (b.problem !== undefined) had.problem = String(b.problem).slice(0, 500);
    if (b.called !== undefined) had.called = ownName(b.called);
    const row = q.card.get(e, id),
      state = JSON.stringify(had.state);
    // Another page went back to an older save, or emptied the card. What this one has comes from before that.
    if (b.state !== undefined && row?.turn && b.turn !== row.turn)
      return { status: 409, error: 'What this card saved was changed on another page.', turned: true };
    if (!row) tidy(e);
    db.exec('SAVEPOINT keeping');
    try {
      q.saveCard.run(e, id, state, JSON.stringify(had.outs), had.problem, had.called || '', now());
      if (b.state !== undefined) q.kinded.run(at ? checks.kindBy(e, at.id, b.version) : '', e, id);
      // A card shown in a chat keeps no older saves. Which code it was is the page's word, so it's taken only if there is such a version.
      if (b.state !== undefined && ['you', 'itself'].includes(b.by) && !VIEW.test(id))
        older.saved(e, id, state, {
          by: b.by,
          made: at?.id || '',
          code: at && Number.isInteger(b.version) && q.version.get(e, at.id, b.version) ? b.version : 0,
          had: before,
          hadAt: row?.updated_at,
        });
      if (b.state !== undefined && b.by === 'you' && !VIEW.test(id)) heard(e, id, JSON.parse(before), had.state);
      db.exec('RELEASE keeping');
    } catch (err) {
      db.exec('ROLLBACK TO keeping; RELEASE keeping');
      throw err;
    }
    return { status: 200 };
  }
  /** Whoever hears that someone set what a card saves: fn(e, card, was, is, by) (boards/linked.js). */
  let heard = () => {};
  /** Give a card that follows another what was set there. What it had is kept as for a save of its own code, one an hour. Answers {} or { error }. */
  function follow(e, id, state) {
    const on = onCard(e, id),
      text = JSON.stringify(state),
      r = q.card.get(e, id),
      had = r?.state || 'null',
      grows = text.length > READS ? Buffer.byteLength(text) - Buffer.byteLength(had) : 0;
    const no = text.length > MAX_KEPT ? `A card can save ${MAX_KEPT} characters.` : grows > 0 && kit.full(e, grows);
    if (no) return { error: no };
    q.saveCard.run(e, id, text, r?.outs || '{}', r?.problem || '', r?.called || '', now());
    q.kinded.run(on ? checks.kindBy(e, on.id, on.version) : '', e, id);
    q.turned.run(e, id);
    older.saved(e, id, text, {
      by: 'itself',
      made: on?.id || '',
      code: on?.version || 0,
      had,
      hadAt: r?.updated_at,
    });
    return {};
  }
  /** What an agent hears of a stack that follows another, or is followed (boards/linked.js puts it here). */
  follow.tells = () => ({});
  follow.heard = (fn) => {
    heard = fn;
  };
  /** Delete what a card saved before, and with all what it has now too. Their press only: a card's code that saves null deletes nothing older. */
  function forget(email, id, all) {
    const e = who(email);
    if (!CARD.test(id)) return bad('That isn’t a card.');
    const no = desk.locks.card(e, id);
    if (no) return no;
    db.exec('SAVEPOINT forgetting');
    try {
      const n = older.drop(e, id),
        r = all && q.card.get(e, id);
      if (all) {
        room.empty(e, id);
        desk.filmed.cleared(e, id);
      }
      if (r) {
        q.saveCard.run(e, id, 'null', r.outs, r.problem, r.called, now());
        q.turned.run(e, id);
      }
      db.exec('RELEASE forgetting');
      return { status: 200, older: n };
    } catch (err) {
      db.exec('ROLLBACK TO forgetting; RELEASE forgetting');
      throw err;
    }
  }
  /** One older save, if it's of the artifact that's on the card now. */
  const olderOf = (e, id, on, n) => {
    const x = Number.isSafeInteger(Number(n)) ? older.one(e, id, Number(n)) : null;
    return x && (!x.made || x.made === on.id) ? x : null;
  };
  /** What a card saved before, without what's in it, and the versions of its code: { version, at, empty, saves, codes, others, boards }. others: how many more cards
   *  have this artifact, and the names of the other boards they're on. A version whose code is what the card runs now says so (same). */
  function savesOf(email, id) {
    const e = who(email),
      on = CARD.test(id) && !VIEW.test(id) ? onCard(e, id) : null;
    if (!on) return bad('That card isn’t here any more.', 404);
    const r = q.card.get(e, id),
      state = r?.state || 'null',
      all = placed(e, on.id),
      here = all.find((x) => x.pane.id === id)?.board;
    const versions = q.whole.all(e, on.id),
      text = textOf(versions.at(-1)),
      codes = versions.map((v) => ({
        n: v.n,
        at: v.at,
        ...(kindOf(v.code) === 'part' ? {} : { white: true }),
        ...(v.held ? { held: true } : {}),
        ...(textOf(v) === text ? { same: true } : {}),
      }));
    return {
      status: 200,
      version: on.version,
      at: r?.updated_at || 0,
      empty: state === 'null',
      codes,
      others: all.filter((x) => x.pane.id !== id).length,
      boards: [...new Set(all.filter((x) => x.board !== here).map((x) => x.board.name))],
      saves: older
        .list(e, id, state)
        .filter((x) => !x.made || x.made === on.id)
        .map(({ made: _, ...x }) => x),
    };
  }
  /** The versions of its code that are the very code it runs now. */
  const sameCode = (e, on) => {
    const all = q.whole.all(e, on.id),
      text = textOf(all.at(-1));
    return all.filter((v) => textOf(v) === text).map((v) => v.n);
  };
  /** What of an older save may not fit the code the card has now, told by what that code saves itself: { kinds, gone, more } (differs in desk/custom/fits.js). Null when it's
   *  that code's own, or when that code has saved nothing yet, so nobody knows. */
  function fitOf(e, on, x) {
    const same = sameCode(e, on);
    if (same.includes(x.code)) return null;
    // Its code states what it saves: that's surer than what it saved so far.
    const stated = statedIn(get(e, on.id).code);
    if (stated?.shape) {
      const d = misfit(stated, JSON.parse(x.state), checks.kindBy(e, on.id, x.code));
      return d && { ...d, stated: true, ...(stated.converts ? { converts: true } : {}) };
    }
    const known = older.shapeBy(e, on.id, same);
    return known && differs(known, shapeOf(JSON.parse(x.state)));
  }
  /** For a card that broke: what of its data doesn't fit what its code states, as { fit, stated }. Or else how what it has now differs from what it had just before its code changed. { n, code, fit }, n being that older save, or { } when there's none or it's alike. */
  function changedOf(email, id) {
    const e = who(email),
      on = CARD.test(id) && !VIEW.test(id) ? onCard(e, id) : null,
      now_ = on && checks.current(e, on.id, id);
    if (now_) return { status: 200, fit: now_, stated: true };
    const was = on && older.lastBefore(e, id, on.id, sameCode(e, on));
    if (!was) return { status: 200 };
    const fit = differs(was.shape, shapeOf(JSON.parse(q.card.get(e, id)?.state || 'null')));
    return fit.kinds.length || fit.gone.length ? { status: 200, n: was.n, code: was.code, fit } : { status: 200 };
  }
  /** One of them, to look at: { at, state, kind, fit, with_code } (kind and with_code: saved-check.js). */
  function saveOf(email, id, n) {
    const e = who(email),
      on = CARD.test(id) ? onCard(e, id) : null,
      x = on && olderOf(e, id, on, n);
    if (!x) return NO_SAVE();
    const fit = fitOf(e, on, x),
      withCode = x.code && !sameCode(e, on).includes(x.code) ? checks.withCode(e, on.id, id, x.code) : null;
    return {
      status: 200,
      at: x.at,
      state: JSON.parse(x.state),
      kind: checks.kindBy(e, on.id, x.code),
      ...(fit ? { fit } : {}),
      ...(withCode ? { with_code: withCode } : {}),
    };
  }
  /**
   * Go back to one, by their press only. body: { from: the version of the code they saw, code: an older version of it to go back to as well }. The code
   * changes for every card with this artifact. What the card has now is kept first: { version, undo: { n, code } | null } is what undoes this.
   */
  async function goBack(email, id, n, body) {
    const e = who(email);
    const look = () => {
      const on = CARD.test(id) ? onCard(e, id) : null,
        x = on && olderOf(e, id, on, n),
        locked = desk.locks.card(e, id);
      if (!on) return { no: bad('That card isn’t here any more.', 404) };
      if (locked) return { no: locked };
      if (!x) return { no: NO_SAVE() };
      if (body?.from !== on.version)
        return { no: bad('This card’s code changed meanwhile. Look at it once more.', 409) };
      if (!body.code || body.code === on.version) return { on, x };
      const a = get(e, on.id),
        old = Number.isSafeInteger(body.code) ? get(e, on.id, body.code) : null,
        d = editing(e, a),
        no = desk.locks.made(e, on.id);
      if (no) return { no };
      if (!old)
        return { no: bad('That version of the code isn’t kept any more. You can still use the data alone.', 409) };
      if (heldAs(e, a, old, old.code)) return { no: bad(kit.HELD, 409) };
      if (d && (d.open || d.code !== d.base_code || d.more !== '{}'))
        return {
          no: bad('This code is open in the editor, or has changes there that aren’t saved. Finish those first.', 409),
        };
      const full =
        unfit(e, old) || crowded(e, old.code.length - (q.oldSize.get(e, a.id, a.version + 1 - most(e)).n || 0));
      return full ? { no: full } : { on, x, a, old };
    };
    let now_ = look();
    if (now_.no) return now_.no;
    if (now_.old) {
      try {
        await bring.prepare(now_.old.code);
      } catch (err) {
        if (!(err instanceof Trouble)) throw err;
        return bad(err.message);
      }
      now_ = look();
      if (now_.no) return now_.no; // getting what the code loads took a while
    }
    const { on, x, a, old } = now_;
    db.exec('SAVEPOINT going_back');
    try {
      const r = q.card.get(e, id),
        kept = older.before(e, id, r?.state || 'null', { made: on.id, code: on.version, at: r?.updated_at });
      if (kept === null)
        throw new No(
          'There’s no room to keep what the card has now, so going back would lose it. Delete something first: Settings, Performance shows what takes room.',
        );
      if (old) {
        for (const y of reaches(e, a.id)?.rows.keys() || [])
          copyRows(e, y, `Before version ${a.version + 1} of ${a.name}`);
        // Theirs by the press, but whoever had a hand in the older version still did (onlyHers). Read first: the change can push the oldest version out.
        const v = q.version.get(e, a.id, body.code),
          hands = [
            ...JSON.parse(v.helped),
            ...(v.wrote_conn ? [v.wrote_conn] : []),
            ...(v.by === 'you' ? [] : [v.conn || '']),
          ];
        change(e, a, { name: a.name, about: a.about, code: old.code, ports: old.ports, hosts: old.hosts }, 'you');
        q.helped.run(JSON.stringify([...new Set(hands)]), e, a.id, a.version + 1);
      }
      const c = q.card.get(e, id);
      q.saveCard.run(e, id, x.state, c?.outs || '{}', '', c?.called || '', now());
      q.kinded.run(checks.kindBy(e, on.id, x.code), e, id);
      q.turned.run(e, id);
      heard(e, id, JSON.parse(r?.state || 'null'), JSON.parse(x.state));
      db.exec('RELEASE going_back');
      return {
        status: 200,
        version: old ? a.version + 1 : on.version,
        undo: kept ? { n: kept, code: old ? on.version : 0 } : null,
      };
    } catch (err) {
      db.exec('ROLLBACK TO going_back; RELEASE going_back');
      if (err instanceof No) return bad(err.message, 409);
      throw err;
    }
  }
  /** Give a card other data, from the desk's own page (made-paste.js). by: 'claude' when an agent asked for it. What it has now is kept first: { n }, that older save, 0 when it had nothing, or { error }. */
  function replace(email, id, state, by = 'you') {
    const e = who(email),
      on = onCard(e, id),
      text = JSON.stringify(state),
      r = q.card.get(e, id),
      had = r?.state || 'null',
      grows = text.length > READS ? Buffer.byteLength(text) - Buffer.byteLength(had) : 0;
    const no = text.length > MAX_KEPT ? `A card can save ${MAX_KEPT} characters.` : grows > 0 && kit.full(e, grows);
    if (no) return { error: no };
    const n = older.before(e, id, had, { made: on.id, code: on.version, at: r?.updated_at });
    if (n === null)
      return {
        error:
          'There’s no room to keep what a card has now, so nothing was pasted. Delete something first: Settings, Performance shows what takes room.',
      };
    q.saveCard.run(e, id, text, r?.outs || '{}', '', r?.called || '', now());
    q.turned.run(e, id);
    heard(e, id, JSON.parse(had), state, by);
    return { n };
  }
  /** What an older save holds, or undefined when it isn't kept any more. n: its number, or a test for the newest that passes, ({ made, code, state() }), which answers { state, at }. */
  const savedAs = (email, id, n) => {
    const e = who(email),
      of = (k) => JSON.parse(older.one(e, id, k).state);
    if (typeof n !== 'function') return older.one(e, id, n) ? of(n) : undefined;
    const x = older.list(e, id, '').find((s) => n({ made: s.made, code: s.code, state: () => of(s.n) }));
    return x && { state: of(x.n), at: x.at };
  };
  /** Delete one for good, and every other that holds the very same. What the card has now stays. */
  function forgetOne(email, id, n) {
    const e = who(email),
      on = CARD.test(id) ? onCard(e, id) : null,
      no = on && desk.locks.card(e, id);
    if (no) return no;
    return on && olderOf(e, id, on, n) ? { status: 200, older: older.dropOne(e, id, Number(n)) } : NO_SAVE();
  }
  /** Cards that were closed are deleted for good (closed.js): what they saved before goes at once, and what they had last with the next tidying. */
  const dropOlder = (email, ids) => {
    for (const id of ids) {
      older.drop(who(email), id);
      room.forget(who(email), id);
    }
  };

  /** What came in through a card's cords so far, for the desk's own page. */
  const shapesOf = (email, id) => older.shapes.get(who(email), String(id));

  /** For who may read them when their owner said yes (agents/histories.js), which looks at that. */
  const oldSaves = {
    list: (e, id) => older.list(e, id, q.card.get(e, id)?.state || 'null'),
    one: older.one,
    onDrop: older.onDrop,
  };
  return {
    oldSaves,
    keep,
    forget,
    savesOf,
    saveOf,
    changedOf,
    shapesOf,
    goBack,
    replace,
    follow,
    savedAs,
    forgetOne,
    dropOlder,
  };
}
