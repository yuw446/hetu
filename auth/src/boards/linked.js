// Linked copies of a stack: what's changed in a stack goes to the copies of it, on any of its owner's boards (desk/boards/linked-rules.js has the rules).
//
// - A copy is an ordinary stack, with cards and ids of its own, so all that runs, shows or publishes a stack takes it as one. Beside it stands
//   here which card each of its cards follows, and which of its values are its own: what a person or an agent changed in the copy.
// - Only what someone sets goes along: a change to the board, or a save that followed a press in the card. What a card's code saves by itself stays where it is.
// - A copy with a sensitive, Live or frozen card waits for a press on Update. So does every copy when an agent made the change, also one that was suggested and
//   applied: what an agent may do is asked for the board it changes, and the copies' boards were never asked about. The list says that an AI did it, and what comes.
//   A website shows its board as it was put there, so it changes only by its own Update, as ever.
// - Nothing that was allowed goes along. The marks that keep a card's content from agents do, wherever something of a card goes (marked below), as for
//   a new copy (copies.js), and a mark is only ever made stricter by it.
import crypto from 'node:crypto';
import { copyOf } from '../../desk/boards/copy.js';
import { insideOf, isFolder } from '../../desk/boards/folder.js';
import {
  carryOver,
  changedFields,
  changedNames,
  changesOf,
  inTheWay,
  snapOf,
  withValues,
} from '../../desk/boards/linked-rules.js';
import { makeLinkedList } from './linked-list.js';
import { MOST_SENSITIVE } from './locks.js';

const DAY = 24 * 3600_000,
  MOST = 50, // copies one person has: a change goes to them within the request that made it
  RANK = { locked: 1, private: 2 },
  DEEP = 8; // a copy of a copy of a copy…
const bad = (error, status = 400) => ({ status, error });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
class No extends Error {}

/** pastes: makePaste, for the marks that go along. */
export function makeLinkedStacks({ db, desk, made, pastes, now = Date.now }) {
  // of: the card of the original that this one follows. stack: the copy it's in; for that one itself, card and stack are the same. own: { values, fields },
  // the names of what's its own. waits: names of values that changed in the original and aren't here yet. was: on the stack, the original as it was when this copy stopped keeping up, or ''. why: 'agent' there when an agent made it wait.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_linked (email TEXT NOT NULL, card TEXT NOT NULL, of TEXT NOT NULL, stack TEXT NOT NULL, own TEXT NOT NULL DEFAULT '{}',
      waits TEXT NOT NULL DEFAULT '[]', was TEXT NOT NULL DEFAULT '', why TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE INDEX IF NOT EXISTS desk_linked_of ON desk_linked (email, of);
    CREATE INDEX IF NOT EXISTS desk_linked_stack ON desk_linked (email, stack);`);
  const q = {
    any: db.prepare('SELECT 1 FROM desk_linked WHERE email = ? LIMIT 1'),
    add: db.prepare('INSERT OR REPLACE INTO desk_linked (email, card, of, stack, own, at) VALUES (?, ?, ?, ?, ?, ?)'),
    one: db.prepare('SELECT * FROM desk_linked WHERE email = ? AND card = ?'),
    of: db.prepare('SELECT * FROM desk_linked WHERE email = ? AND of = ? ORDER BY at, card'),
    in: db.prepare('SELECT * FROM desk_linked WHERE email = ? AND stack = ?'),
    stacks: db.prepare('SELECT * FROM desk_linked WHERE email = ? AND card = stack ORDER BY at, card'),
    all: db.prepare('SELECT card, of, stack, own, waits, was, why FROM desk_linked WHERE email = ? ORDER BY card'),
    own: db.prepare('UPDATE desk_linked SET own = ? WHERE email = ? AND card = ?'),
    waits: db.prepare('UPDATE desk_linked SET waits = ? WHERE email = ? AND card = ?'),
    was: db.prepare('UPDATE desk_linked SET was = ? WHERE email = ? AND card = ?'),
    why: db.prepare('UPDATE desk_linked SET why = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_linked WHERE email = ? AND stack = ?'),
    old: db.prepare('SELECT DISTINCT stack FROM desk_linked WHERE email = ? AND at < ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    newId = () => `p-${crypto.randomBytes(8).toString('hex')}`;
  const ownOf = (r) => ({ values: [], fields: [], ...JSON.parse(r.own) });
  /** Whether what's written now is carried over from an original, so it isn't the copy's own. */
  let carrying = 0;

  /** All of it, or nothing. Answers what go does. */
  function whole(go) {
    db.exec('SAVEPOINT linked');
    try {
      const r = go();
      db.exec('RELEASE linked');
      return r;
    } catch (err) {
      db.exec('ROLLBACK TO linked; RELEASE linked');
      throw err;
    }
  }
  /** The board a card is on, or undefined. */
  const boardWith = (e, card) => desk.look(e).find((b) => b.layout.panes.some((p) => p.id === card));
  /** The rows of a copy whose cards are still in it, and its board: { b, rows }, or null when the copy is on no board. */
  function placed(e, stack) {
    const b = boardWith(e, stack);
    if (!b || !isFolder(b.layout.panes.find((p) => p.id === stack))) return null;
    const ids = new Set([stack, ...insideOf(b.layout, stack).map((p) => p.id)]);
    return { b, rows: q.in.all(e, stack).filter((r) => ids.has(r.card)) };
  }
  /** Why a copy doesn't take over a change by itself, or ''. from: the cards of the original it's about. */
  function holds(e, { b, rows }, from, by) {
    const marks = desk.locks.kinds(e),
      live = desk.locks.marked(e),
      ids = new Set(rows.map((r) => r.card));
    if (b.layout.panes.some((p) => ids.has(p.id) && p.frozen)) return 'frozen';
    if ([...ids, ...from].some((id) => marks.has(id) || live.has(id))) return 'marked';
    return by === 'you' ? '' : 'agent';
  }
  /** The marks of the cards that something came from go to those it went to: pairs of [from, to]. Last, since a marked card isn't written any more. */
  function marked(e, pairs) {
    for (const from of new Set(pairs.map(([x]) => x)))
      pastes.along(
        e,
        from,
        pairs.filter(([x]) => x === from).map(([, to]) => to),
      );
    const kinds = desk.locks.kinds(e),
      live = desk.locks.marked(e),
      news = pairs.filter(([from, to]) => (RANK[kinds.get(from)] || 0) > (RANK[kinds.get(to)] || 0)),
      lives = pairs.filter(([from, to]) => live.has(from) && !live.has(to)).map(([, to]) => to);
    if (!news.length && !lives.length) return;
    if (new Set([...kinds.keys(), ...live, ...news.map(([, to]) => to), ...lives]).size > MOST_SENSITIVE)
      throw new No(`${MOST_SENSITIVE} sensitive cards is the most.`);
    for (const [from, to] of news) desk.locks.set(e, [to], kinds.get(from));
    desk.locks.setLive(e, lives, true);
  }
  /** Change a copy's board, for the person: an agent's change never gets here (holds). */
  function write(e, id, fn) {
    carrying++;
    try {
      const b = structuredClone(desk.list(e).find((x) => x.id === id));
      fn(b.layout);
      const r = desk.put(e, id, b, 'you');
      if (r.status !== 200) throw new No(r.error || 'The board couldn’t be changed.');
    } finally {
      carrying--;
    }
  }

  /** Bring copies that are on one board (b) from how the original was (was) to how it is (is), with one save of that board. */
  function bring(e, b, stacks, was, is) {
    const d = changesOf(was, is);
    if (!d) return;
    const taken = desk.near(e),
      on = desk.cardsOn(e);
    const each = stacks.map((stack) => {
      const all = q.in.all(e, stack),
        ids = new Map(all.map((r) => [r.of, r.card])),
        own = new Map(all.map((r) => [r.card, ownOf(r).fields])),
        news = [];
      for (const p of d.came) {
        const had = ids.get(p.id);
        if (had && on.has(had)) continue;
        // One that's back in the original takes its place here again, with what it saved.
        const first = !had || !taken.has(had);
        if (first) ids.set(p.id, newId());
        news.push([p.id, ids.get(p.id), first]);
      }
      return { stack, ids, own, news };
    });
    write(e, b.id, (layout) => {
      for (const { ids, own } of each)
        carryOver(layout, d, is, ids, {
          own: (id) => own.get(id) || [],
          fresh: (p, id) => copyOf({ panes: [{ ...p, folder: undefined }], cables: [] }, [p.id], () => id).panes[0],
        });
    });
    const went = [...d.set.filter((x) => x.fields.length).map((x) => x.id), ...d.came.map((p) => p.id)];
    for (const { stack, news } of each)
      for (const [of, card, first] of news) {
        if (!first) continue;
        q.add.run(e, card, of, stack, '{}', now());
        if (is.panes.find((p) => p.id === of).app === 'made') made.copyCard(e, of, card);
      }
    marked(
      e,
      each.flatMap(({ ids }) => went.map((id) => [id, ids.get(id)]).filter(([, to]) => to)),
    );
  }
  /** A copy's cards and cords are as the original's again. */
  function kept(e, stack) {
    q.was.run('', e, stack);
    if (q.in.all(e, stack).every((r) => r.waits === '[]')) q.why.run('', e, stack);
  }
  /** A stack changed: its copies follow. */
  function spread(e, stack, was, is, by, deep = 0) {
    if (deep > DEEP) return;
    const from = is.panes.map((p) => p.id),
      boards = new Map(); // a board → the copies on it that follow at once
    const waits = (id) => {
      q.was.run(JSON.stringify(was), e, id);
      if (by !== 'you') q.why.run('agent', e, id);
    };
    for (const r of q.of.all(e, stack)) {
      if (r.card !== r.stack) continue; // an inner stack goes with its own
      if (r.was) {
        // One that waits already goes on from there, unless the original is as it was again.
        if (!changesOf(JSON.parse(r.was), is)) kept(e, r.stack);
        else if (by !== 'you') q.why.run('agent', e, r.stack);
        continue;
      }
      const at = placed(e, r.stack);
      if (!at || holds(e, at, from, by)) waits(r.stack);
      else boards.set(at.b.id, { b: at.b, ids: [...(boards.get(at.b.id)?.ids || []), r.stack] });
    }
    for (const { b, ids } of boards.values())
      try {
        whole(() => bring(e, b, ids, was, is));
        const after = desk.look(e).find((x) => x.id === b.id).layout;
        for (const id of ids) {
          if (!q.of.get(e, id)) continue;
          const [x, y] = [b.layout, after].map((l) => snapOf(l, id));
          if (y && changesOf(x, y)) spread(e, id, x, y, by, deep + 1);
        }
      } catch (err) {
        if (!(err instanceof No)) console.error('linked copies:', String(err?.message || err));
        for (const id of ids) waits(id);
      }
  }
  /** A board was saved (desk.js): was and is are its layouts. back: it went back to an older version, which nobody set. */
  function saved(e, was, is, by, back) {
    if (carrying || !was || !q.any.get(e)) return;
    const here = new Set(is.panes.map((p) => p.id)),
      had = new Map(was.panes.map((p) => [p.id, p]));
    for (const p of back === null ? is.panes : []) {
      const old = had.get(p.id),
        fields = old ? changedFields(old, p) : [],
        r = fields.length ? q.one.get(e, p.id) : null;
      if (!r || !here.has(r.stack)) continue;
      const own = ownOf(r);
      q.own.run(JSON.stringify({ ...own, fields: [...new Set([...own.fields, ...fields])] }), e, p.id);
    }
    for (const p of is.panes) {
      if (!isFolder(p) || !had.has(p.id) || !q.of.get(e, p.id)) continue;
      const [a, b] = [was, is].map((l) => snapOf(l, p.id));
      if (a && b && changesOf(a, b)) spread(e, p.id, a, b, by);
    }
  }

  /** Give a card some of what another has saved. Answers whether it could. */
  function give(e, from, to, names) {
    const next = withValues(made.card(e, to).state, made.card(e, from).state, names);
    if (same(next, made.card(e, to).state)) return true;
    if (made.follow(e, to, next).error) return false;
    marked(e, [[from, to]]);
    return true;
  }
  /** These values of a card were set: they go to the cards that follow it, except where one has its own. */
  function flow(e, card, names, deep = 0, by = 'you') {
    if (deep > DEEP || !names.length) return;
    for (const r of q.of.all(e, card)) {
      const own = ownOf(r).values,
        go = names.filter((n) => !own.includes(n) && !(n === '' && own.length)),
        at = placed(e, r.stack);
      if (!go.length || (at && !at.rows.some((x) => x.card === r.card))) continue;
      const top = q.one.get(e, r.stack);
      if (at && !top?.was && !holds(e, at, [card], by) && give(e, card, r.card, go)) {
        q.waits.run(JSON.stringify(JSON.parse(r.waits).filter((n) => !go.includes(n))), e, r.card); // nothing older waits for these
        if (!top?.was) kept(e, r.stack);
        flow(e, r.card, go, deep + 1);
      } else {
        q.waits.run(JSON.stringify([...new Set([...JSON.parse(r.waits), ...go])]), e, r.card);
        if (by !== 'you') q.why.run('agent', e, r.stack);
      }
    }
  }
  /** A custom card's saved data was set by someone (custom/made-saves.js). by: 'you', or 'claude' for an agent. */
  function wrote(email, card, was, is, by = 'you') {
    const e = who(email);
    if (carrying || !q.any.get(e)) return;
    const names = changedNames(was, is),
      r = names.length ? q.one.get(e, card) : null;
    if (r && placed(e, r.stack)?.rows.some((x) => x.card === card)) {
      const own = ownOf(r);
      q.own.run(JSON.stringify({ ...own, values: [...new Set([...own.values, ...names])] }), e, card);
    }
    if (names.length && q.of.get(e, card)) {
      flow(e, card, names, 0, by);
      desk.heard(e);
    }
  }

  /** Why a stack can't have linked copies, or null. */
  function refuse(e, board, cards) {
    const b = desk.list(e).find((x) => x.id === String(board ?? '')),
      p = cards?.length === 1 && b?.layout.panes.find((x) => x.id === String(cards[0]));
    if (!isFolder(p) || p.board) return bad('Only a stack can be copied as linked.');
    const no = inTheWay(b.layout, p.id);
    if (no.length)
      return bad(
        'A stack with a prompt, a note, a list or a file in it can’t have linked copies yet. Take those cards out of the stack, or duplicate it.',
      );
    return q.stacks.all(e).length >= MOST ? bad(`${MOST} linked copies is the most.`) : null;
  }
  /** Make a linked copy of a stack, for the page to place: as copies.js answers it. body: { board, cards: [the stack], to }. */
  function make(email, body, copies) {
    const e = who(email),
      no = refuse(e, body.board, body.cards);
    if (no) return no;
    return whole(() => {
      const r = copies.copy(e, body);
      if (r.status !== 200) return r;
      const on = desk.near(e),
        top = r.panes.find((p) => r.from[p.id] === String(body.cards[0])).id;
      for (const x of q.old.all(e, now() - DAY)) if (!on.has(x.stack)) q.drop.run(e, x.stack);
      for (const p of r.panes) q.add.run(e, p.id, r.from[p.id], top, '{}', now());
      return r;
    });
  }

  const { list, rev, tells, comes } = makeLinkedList({ desk, made, q, who, boardWith, placed, ownOf });

  /** A copy and its row, or { no }. */
  function copyAt(e, stack) {
    const row = q.one.get(e, String(stack ?? '')),
      at = row && row.card === row.stack && placed(e, row.card);
    if (!at) return { no: bad('That stack doesn’t follow another one.', 404) };
    const from = boardWith(e, row.of),
      is = from && snapOf(from.layout, row.of);
    return is ? { row, at, is, from } : { no: bad('The stack it follows isn’t there any more.', 409), row, at };
  }
  /** Changing cards goes by their marks, as on the desk: this asks for the check, or answers why not. */
  const may = (e, ids) => ids.map((id) => desk.locks.card(e, id)).find(Boolean) || null;
  const act = (e, go) => {
    try {
      const r = whole(go);
      desk.heard(e);
      return r;
    } catch (err) {
      if (err instanceof No) return bad(err.message, 409);
      throw err;
    }
  };
  /** Take over what waits. sum: of what the page showed (comes), so that nothing newer goes in with the press. */
  function update(email, { stack, sum } = {}) {
    const e = who(email),
      c = copyAt(e, stack);
    if (c.no) return c.no;
    if (sum !== undefined && sum !== comes(e, c.row, c.at.rows, c.from).sum)
      return bad('The original was changed again just now. Look at what comes, and press Update once more.', 409);
    const ids = c.at.rows.map((r) => r.card),
      no = may(e, ids);
    if (no) return no;
    if (c.at.b.layout.panes.some((p) => ids.includes(p.id) && p.frozen))
      return bad('A card in it is frozen. Unfreeze it first.', 409);
    return act(e, () => {
      const before = snapOf(c.at.b.layout, c.row.card);
      if (c.row.was) bring(e, c.at.b, [c.row.card], JSON.parse(c.row.was), c.is);
      q.was.run('', e, c.row.card);
      q.why.run('', e, c.row.card);
      for (const r of c.at.rows) {
        const names = JSON.parse(r.waits);
        if (!names.length) continue;
        if (!give(e, r.of, r.card, names)) throw new No('There’s no room to keep what its cards save.');
        q.waits.run('[]', e, r.card);
        flow(e, r.card, names, 1);
      }
      const after = snapOf(boardWith(e, c.row.card).layout, c.row.card);
      if (changesOf(before, after)) spread(e, c.row.card, before, after, 'you', 1);
      return { status: 200 };
    });
  }
  /** One thing of its own is the original's again. body: { stack, card, what: 'value' | 'field', name } */
  function clear(email, { stack, card, what, name } = {}) {
    const e = who(email),
      c = copyAt(e, stack);
    if (c.no) return c.no;
    const r = c.at.rows.find((x) => x.card === card),
      own = r && ownOf(r),
      key = what === 'field' ? 'fields' : 'values';
    if (!own?.[key].includes(name)) return bad('It’s the original’s already.', 409);
    const no = may(e, [card]);
    if (no) return no;
    return act(e, () => {
      q.own.run(JSON.stringify({ ...own, [key]: own[key].filter((n) => n !== name) }), e, card);
      if (key === 'values') {
        if (!give(e, r.of, card, [name])) throw new No('There’s no room to keep what its cards save.');
        flow(e, card, [name], 1);
      } else fieldsTo(e, c.at.b, r.of, c.is, card, [name], (id) => c.at.rows.find((x) => x.of === id)?.card);
      return { status: 200 };
    });
  }
  /** Write some fields of a card of a stack (is) onto another card. ids(id): there, the card for one of the stack's. */
  function fieldsTo(e, b, from, is, to, fields, ids) {
    const before = structuredClone(b.layout),
      map = new Map(is.panes.map((p) => [p.id, ids(p.id)]).filter(([, id]) => id)),
      d = { came: [], left: [], pulled: [], plugged: [], set: [{ id: from, fields }] };
    write(e, b.id, (layout) => carryOver(layout, d, is, map.set(from, to), { own: () => [] }));
    marked(e, [[from, to]]);
    // What follows the card that was written hears of it, which write() keeps quiet.
    const after = desk.look(e).find((x) => x.id === b.id).layout;
    for (const p of after.panes)
      if (isFolder(p) && q.of.get(e, p.id)) {
        const [x, y] = [before, after].map((l) => snapOf(l, p.id));
        if (x && y && changesOf(x, y)) spread(e, p.id, x, y, 'you', 1);
      }
  }
  /** What a copy has of its own becomes the original's, and so every copy's. */
  function handUp(email, { stack } = {}) {
    const e = who(email),
      c = copyAt(e, stack);
    if (c.no) return c.no;
    const mine = c.at.rows.filter((r) => c.is.panes.some((p) => p.id === r.of)),
      some = mine.filter((r) => ownOf(r).values.length + ownOf(r).fields.length);
    if (!some.length) return bad('It has nothing of its own.', 409);
    const no = may(e, [...some.map((r) => r.of), ...some.map((r) => r.card)]);
    if (no) return no;
    return act(e, () => {
      const here = snapOf(c.at.b.layout, c.row.card);
      for (const r of some) {
        const { values, fields } = ownOf(r);
        q.own.run('{}', e, r.card);
        if (values.length) {
          if (!give(e, r.card, r.of, values)) throw new No('There’s no room to keep what its cards save.');
          flow(e, r.of, values, 1);
        }
        if (fields.length)
          fieldsTo(e, boardWith(e, r.of), r.card, here, r.of, fields, (id) => mine.find((x) => x.card === id)?.of);
      }
      return { status: 200 };
    });
  }
  /** It's an ordinary stack from now on, as it is. */
  function stop(email, { stack } = {}) {
    const e = who(email),
      row = q.one.get(e, String(stack ?? ''));
    if (!row || row.card !== row.stack) return bad('That stack doesn’t follow another one.', 404);
    q.drop.run(e, row.card);
    return { status: 200 };
  }
  /** Whether this card follows another, or another follows it. */
  const touches = (email, id) => !!q.one.get(who(email), id) || q.of.all(who(email), id).length > 0;
  desk.follow(saved);
  made.follow.heard(wrote);
  made.follow.tells = tells;
  return { make, list, rev, update, clear, handUp, stop, touches };
}
