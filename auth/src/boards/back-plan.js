// What bringing in a computer's changes would do (back.js): each board joined with how it is now, and all of it told in full, so that the press is for what was seen.
import crypto from 'node:crypto';
import { ways } from '../../desk/agents/uses.js';
import { goesRound } from '../../desk/boards/nest.js';
import { after, allowed, asHere, toRest, toldAnew, towardsLive } from './back-care.js';
import { EMPTY, alike } from './content.js';
import { joinBack } from './joining-back.js';

const named = ({ id, app, title, name, icon, colour, made }) =>
  Object.fromEntries(Object.entries({ id, app, title, name, icon, colour, made }).filter(([, v]) => v));

export function makePlan({ db, desk, reach, contentOf, bases }) {
  const q = {
    version: db.prepare('SELECT version FROM desk_made WHERE email = ? AND id = ?'),
    ran: db.prepare('SELECT 1 FROM desk_ai_runs WHERE email = ? AND card = ? AND at = ? AND ended = ?'),
    runs: db.prepare('SELECT 1 FROM desk_ai_runs WHERE email = ? AND card = ? AND ended IS NULL'),
    answer: db.prepare('SELECT answer, answered_at FROM desk_ai WHERE email = ? AND card = ?'),
  };
  /** Whether a custom card keeps things in a room of its own, which isn't in the copies. */
  const roomed = (() => {
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'desk_made_rooms'");
    let ask = null;
    return (e, card) => {
      if (!ask && !has.get()) return false;
      ask ??= db.prepare('SELECT 1 FROM desk_made_rooms WHERE email = ? AND card = ?');
      return !!ask.get(e, card);
    };
  })();

  /** The cards that a private one would close with these ways too, and that aren't closed yet. Nothing is kept of it. */
  function closed(e, flows) {
    const was = desk.spread.now(e).cards;
    db.exec('SAVEPOINT would');
    try {
      return new Set([...desk.spread.now(e, flows).cards].filter((id) => !was.has(id)));
    } finally {
      db.exec('ROLLBACK TO would; RELEASE would');
    }
  }

  /** The answers that show on their cards: the newest one there, if it's newer than the card's. An answer goes on to the cards after it by itself, so one that's plugged into
   *  anything on any board stays among the past runs, and so does that of a marked card. boards: all of them, as they'll be. */
  function answersOf(e, runs, boards) {
    const not = new Set([
        ...boards.flatMap((b) => [...ways(b.layout), ...b.layout.cables]).map((c) => c.from.split('.')[0]),
        ...desk.locks.list(e),
        ...desk.locks.lives(e),
      ]),
      newest = new Map();
    for (const r of runs)
      if (!not.has(r.card) && r.answer && !r.problem && r.ended > (newest.get(r.card)?.ended || 0))
        newest.set(r.card, r);
    return boards.flatMap((b) =>
      b.layout.panes.flatMap((p) => {
        const r = p.app === 'ai' && newest.get(p.id),
          had = r && q.answer.get(e, p.id);
        if (!r || r.ended <= (had?.answered_at || 0) || q.runs.get(e, p.id)) return [];
        return [
          {
            board: { id: b.id, name: b.name },
            card: named(p),
            was: had?.answer || '',
            now: r.answer,
            ended: r.ended,
            who: r.who,
          },
        ];
      }),
    );
  }

  /** set: from back-read.js. last: what the one before ended at, or null. room: for what it began from (back-base.js). Answers { joins: [{ board, ...joinBack's }], others, runs, answers, notes, froms, state }. */
  return (e, computer, set, last, room) => {
    const all = desk.look(e),
      find = (id) => all.find((b) => b.id === id),
      reached = new Set(reach(e, computer)),
      theirs = new Set(all.filter((b) => reached.has(b.id)).flatMap((b) => b.layout.panes.map((p) => p.made))),
      hidden = desk.privateCards(e),
      near = desk.near(e),
      of = (card) => contentOf(e, card),
      begun = bases.begin(e, computer, set, last, room, (id) => (reached.has(id) && find(id)) || null, of);
    const artifact = (m) => (theirs.has(m) && desk.locks.artifact(e, m)) || null,
      codeOf = (m) => (m && q.version.get(e, m)?.version) || 0;

    /** One board. still: cards of which nothing is brought in. */
    function join(b, still) {
      const here = find(b.id),
        { layout: left, left: kinds } = allowed({ was: b.was.layout, now: b.now.layout, here: here.layout, still }),
        on = new Set(here.layout.panes.map((p) => p.id)),
        closed = new Set(desk.closed.list(e, b.id).map((x) => x.pane.id)),
        others = new Set(all.filter((x) => x.id !== b.id).flatMap((x) => x.layout.panes.map((p) => p.id)));
      const away = new Set(
        left.panes
          .map((p) => p.id)
          .filter((x) => !on.has(x) && (others.has(x) || (!closed.has(x) && (near.has(x) || !alike(of(x), EMPTY))))),
      );
      // A card that runs or shows a board that isn't on that computer would bring it there, and a board can't be inside itself.
      const were = new Map(here.layout.panes.map((p) => [p.id, p]));
      const layout = {
        ...left,
        panes: left.panes.map((p) =>
          p.board && (!reached.has(p.board) || (p.board !== were.get(p.id)?.board && goesRound(all, b.id, p.board)))
            ? { ...p, board: were.get(p.id)?.board }
            : p,
        ),
      };
      const made = new Map([...here.layout.panes, ...b.was.layout.panes, ...layout.panes].map((p) => [p.id, p.made]));
      const r = joinBack({
        was: b.was,
        now: { name: b.now.name, layout },
        here,
        cards: Object.fromEntries(Object.entries(begun.cards).filter(([card]) => !still.has(card))),
        of,
        codeOf: (card) => codeOf(made.get(card)),
        known: artifact,
        hidden,
        rooms: new Set(layout.panes.filter((p) => p.made && roomed(e, p.id)).map((p) => p.id)),
        elsewhere: away,
      });
      return {
        board: here,
        ...r,
        layout: asHere(r.layout, here.layout, still),
        notes: [...r.notes, ...kinds.map((p) => ({ kind: 'left-kind', card: named(p) }))],
      };
    }
    const some = begun.boards.filter((b) => reached.has(b.id) && find(b.id)),
      notes = begun.boards.filter((b) => !some.includes(b)).map((b) => ({ kind: 'left-board', name: b.now.name })),
      lives = desk.locks.lives(e),
      told = new Map(some.map((b) => [b.id, toldAnew(b)])),
      still = new Set([...told.values()].flat().map((p) => p.id));
    let joins = some.map((b) => join(b, still));
    // Nothing on the way to a Live card is brought in. What's left can lead to one by another way, so it's looked at again.
    for (;;) {
      const [first, rest] = [false, true].map((whole) =>
          [...towardsLive(all, joins, lives, whole)].filter((id) => !still.has(id)),
        ),
        more = first.length ? first : rest;
      if (!more.length) break;
      const were = joins;
      for (const id of more) still.add(id);
      joins = some.map((b) => join(b, still));
      for (const [i, j] of joins.entries()) {
        const old = were[i],
          its = new Map();
        for (const x of [...old.what, ...old.notes])
          if (x.card && still.has(x.card.id) && x.kind !== 'moved') its.set(x.card.id, x.card);
        for (const x of old.what)
          if (x.kind === 'cords')
            for (const c of [...x.plugged, ...x.pulled]) if (still.has(c.to.id)) its.set(c.to.id, c.to);
        j.live = [...(old.live || []), ...[...its.values()].map((card) => ({ kind: 'left-live', card }))];
      }
    }
    if (towardsLive(all, joins, lives, true).size) {
      // It should be none by now. If it isn't, nothing at all is.
      joins = [];
      notes.push({ kind: 'left-all' });
    }
    const kept = (j) => (told.get(j.board.id) || []).map((p) => ({ kind: 'left-told', card: named(p) }));
    for (const j of joins) j.notes = [...j.notes, ...kept(j), ...(j.live || [])];
    const { off, others } = toRest(all, joins);
    for (const { card, board } of off) {
      const j = joins.find((x) => x.board === board),
        note = { kind: 'turned-off', card: named(card) };
      if (j) j.notes.push(note);
      else notes.push({ ...note, name: board.name });
    }
    const cards = new Set(all.filter((b) => reached.has(b.id)).flatMap((b) => b.layout.panes.map((p) => p.id)));
    for (const j of joins) for (const p of j.layout.panes) cards.add(p.id);
    const runs = set.runs.filter((r) => cards.has(r.card) && !q.ran.get(e, r.card, r.at, r.ended));
    const answers = answersOf(e, runs, [
      ...after(all, joins).map((b) => ({ ...b, layout: others.find((x) => x.board.id === b.id)?.layout || b.layout })),
    ]);
    // What could get where in the copy, also over cords that were pulled there again. It can only close more to AIs, and nothing on a board that isn't in the copies there.
    const apart = new Set(all.filter((b) => !reached.has(b.id)).flatMap((b) => b.layout.panes.map((p) => p.id))),
      flows = set.flows.filter((x) => !x.some((id) => apart.has(id))),
      held = set.held.filter((id) => !apart.has(id));
    const closes = closed(e, flows);
    for (const b of after(all, joins))
      for (const p of b.layout.panes)
        if (closes.has(p.id)) {
          const j = joins.find((x) => x.board.id === b.id);
          (j ? j.notes : notes).push({ kind: 'closed-too', card: named(p) });
        }
    return { joins, others, runs, answers, notes, flows, held, froms: set.froms, state: begun.state };
  };
}

/** A plan, for the page. mark stands for the set, the boards as they are, and all that would be written: Bring in counts for just that. */
export function shown(p) {
  const each = p.joins.map(({ board, what, notes }) => ({ id: board.id, name: board.name, what: [...what], notes }));
  for (const { board, card, was, now } of p.answers) {
    let b = each.find((x) => x.id === board.id);
    if (!b) each.push((b = { ...board, what: [], notes: [] }));
    b.what.push({ kind: 'answer', card, was, now });
  }
  const boards = each.filter((b) => b.what.length || b.notes.length),
    all = { boards, runs: p.runs.length, notes: p.notes },
    does = p.joins.map((j) => [j.board.id, j.board.version, j.name, j.layout, j.puts, j.tables, j.beside]),
    rest = p.others.map((x) => [x.board.id, x.board.version, x.layout]);
  return {
    ...all,
    mark: crypto.hash('sha256', JSON.stringify([all, does, rest, p.flows, p.held, p.row.sum])).slice(0, 32),
  };
}
