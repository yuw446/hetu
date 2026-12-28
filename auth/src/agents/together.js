// Changes to several cards that belong together: work that a board's Claude Code handed out (shares.js), where a card's new code is often of no use without
// another's. Once the last of it is over, the code that waits goes in one suggestion of the board's chat (board-offers.js), also when nothing else on the
// board has to change: one Apply and one Undo. Until then, and when a part is missing, each card says so (custom/made-offer.js in the desk).
//
// - Hetu makes that suggestion, and not a run. It has no steps and no words of an agent's, and an Apply of it takes what board-codes.js lets it take.
// - It's made only when every part is done, and only of the very changes that those runs left. What else they did, or a later change, isn't in it.
// - A card's own Work chat makes such changes too: it suggests code there, moves the work on to a card at the other end of a cord, and suggests code there as
//   well. The message that the owner typed is what asked for all of it, so one Apply may take it, as long as those cards are joined, open to agents
//   and on one board. Work that began by itself never counts. The suggestion then stands in the chat where the work ended.
// - What the board's agent suggested after it heard how the parts went has the code in it already, so nothing is made then.
import crypto from 'node:crypto';
import { chatOf } from './board-chat.js';

const FEWEST = 2,
  KEPT = 9 * 86_400_000; // longer than the changes wait

/** code: board-codes.js. waiting(email): the suggestions that wait and still stand. put(email, r): keep one. view(email, r): as the desk shows it. */
export function makeTogether({ db, made, talks, code, waiting, put, view, may, now }) {
  // What a card's own chat changed for one message (root) on several cards: parts as a list of work has them. card: the chat where it is by now.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_together (email TEXT NOT NULL, root TEXT NOT NULL, card TEXT NOT NULL, board TEXT NOT NULL, computer TEXT NOT NULL,
      parts TEXT NOT NULL, state TEXT NOT NULL, began INTEGER NOT NULL, PRIMARY KEY (email, root))`);
  const q = {
    get: db.prepare('SELECT * FROM desk_together WHERE email = ? AND root = ?'),
    all: db.prepare('SELECT * FROM desk_together WHERE email = ? AND began > ? ORDER BY began'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_together (email, root, card, board, computer, parts, state, began) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    cut: db.prepare("SELECT * FROM desk_together WHERE state = 'on'"),
    old: db.prepare('DELETE FROM desk_together WHERE began < ?'),
  };
  const read = (s) => s && { ...s, parts: JSON.parse(s.parts) },
    keep = (s) => q.put.run(s.email, s.root, s.card, s.board, s.computer, JSON.stringify(s.parts), s.state, s.began),
    rootOf = (r) => talks.handed.request(r.email, r.wish);
  /** Its run is over: a card it was on without changing it needed nothing, or wasn't reached if it didn't end well. */
  const closes = (s, how) => {
    for (const p of s.parts) if (p.state === 'on') p.state = how;
    s.state = 'done';
    keep(s);
  };
  for (const s of q.cut.all().map(read)) closes(s, 'failed'); // a restart cut their runs off
  let theirs = { lists: () => [], whole: () => [] }; // the same of AIs on the MCP: forCards of change-sets.js
  let lists = () => []; // (email) => the lists of work that were begun, the oldest first: { id, board, computer, began, state, wary, parts }

  /** The code of a list's parts that still waits as their runs left it: [{ card, id, version }]. Nothing while a part isn't done, when it's one card's alone, or
   *  when one joins Hetu's changes with the owner's (custom/join-agent.js): that's taken in its own window, so the others are too. */
  function codesOf(e, parts) {
    if (!parts.length || parts.some((p) => (p.state ?? p.how) !== 'done')) return [];
    const all = parts.flatMap((p) => {
      const id = p.offer && talks.at(e, p.card)?.p.made;
      return id && made.waitsOn(e, id)?.id === p.offer ? [{ card: p.card, id, version: made.get(e, id).version }] : [];
    });
    return all.length < FEWEST || all.some((c) => made.waitsOn(e, c.id).joins) ? [] : all;
  }
  /** Whether each of them is joined by a cord to another, on this board, and open to agents. */
  function joined(e, board, cards) {
    const all = cards.map((id) => talks.at(e, id));
    if (all.some((at) => !at || at.closed || at.b.id !== board)) return false;
    return cards.every((id) =>
      all[0].b.layout.cables.some(
        (c) => (c.from === id && cards.includes(c.to)) || (c.to === id && cards.includes(c.from)),
      ),
    );
  }

  // ---------- a card's own chat ----------
  /** Its run (agent.js) suggested code for the card it's on: offer, made to that version. */
  function wrote(r, at, offer, version) {
    if (r.duty || at.board) return;
    const root = rootOf(r),
      s = read(q.get.get(r.email, root)) || {
        ...{ email: r.email, root, board: at.b.id, computer: r.computer, parts: [], began: now() },
      };
    if (s.board !== at.b.id) return;
    s.parts = [...s.parts.filter((p) => p.card !== r.card), { card: r.card, state: 'done', offer, version }];
    keep({ ...s, card: r.card, state: 'on' });
  }
  /** Its run moved on to this card. */
  function moves(r) {
    const s = !r.duty && read(q.get.get(r.email, rootOf(r)));
    if (!s || s.parts.some((p) => p.card === r.card)) return;
    s.parts.push({ card: r.card, state: 'on' });
    keep({ ...s, card: r.card, state: 'on' });
  }
  /** Its run is over. */
  function ended(r, how) {
    const s = !r.duty && read(q.get.get(r.email, rootOf(r)));
    if (!s) return;
    closes(s, how === 'done' ? 'done' : 'failed');
    if (joined(s.email, s.board, coded(s))) over(s.email, s);
  }
  const coded = (s) => s.parts.filter((p) => p.offer).map((p) => p.card);
  /** The parts that go along with what a run suggests for the board, as kept() in board-codes.js takes them: only while a press may take them together. */
  function partsOf(r) {
    const s = !r.duty && read(q.get.get(r.email, rootOf(r))),
      all = s && s.parts.filter((p) => p.offer);
    return all?.length >= FEWEST && joined(s.email, s.board, coded(s)) ? all.map((p) => ({ ...p, how: p.state })) : [];
  }
  const sets = (e) => [
    ...lists(e),
    ...theirs.lists(e),
    ...q.all
      .all(e, now() - KEPT)
      .map(read)
      .filter((s) => s.parts.length > 1),
  ];

  // ---------- both ----------
  /** A list is over: suggest its code as one, unless its agent did, or a press can't take any of it with the rest. */
  function over(e, s) {
    const card = s.card || chatOf(s.board),
      at = talks.at(e, card);
    if (s.wary || !at || at.closed || may(e, s.board) === 'no') return;
    const had = waiting(e).find((r) => r.card === card);
    if (had && had.at >= s.began) return;
    const parts = s.parts.map((p) => ({ ...p, how: p.state })),
      codes = code.kept(e, card, codesOf(e, s.parts), parts),
      r = {
        ...{ id: crypto.randomBytes(12).toString('hex'), card, board: s.board, computer: s.computer },
        ...{ steps: '[]', why: '', settings: '', after: codes.length ? JSON.stringify({ codes, auto: false }) : '' },
      };
    if (codes.length && code.split(e, r).lines.length) put(e, r);
  }

  /** How a part stands for the others: making, ready, used, left or failed, or '' when its card needed no new code. */
  function stands(e, p) {
    if (p.state === 'on' || p.state === 'waits') return 'making';
    if (p.state !== 'done') return 'failed';
    if (!p.offer) return '';
    const id = talks.at(e, p.card)?.p.made;
    if (!id) return 'left';
    if (made.waitsOn(e, id)?.id === p.offer) return 'ready';
    return made.get(e, id).version > p.version ? 'used' : 'left';
  }
  const named = (e, card, id) => ({ card, name: code.nameOf(e, { card, id }) });
  /**
   * For the desk, by artifact, of each change that waits and goes with others: { with: [{ card, name, is, says }], look, all }.
   * look: the board's agent still looks at how they fit. all: { id, stamp, card } of the suggestion that has all of them, or with gate for card where it's an AI's on the MCP; first: it needs a yes of its own, so it's used on its card before the others; more: when it changes the board too.
   */
  function marks(email) {
    const e = String(email).toLowerCase(),
      out = {};
    for (const s of sets(e))
      for (const p of s.parts) {
        const id = p.offer && talks.at(e, p.card)?.p.made;
        if (!id || made.waitsOn(e, id)?.id !== p.offer) continue;
        const others = s.parts.flatMap((x) => {
          const is = x === p ? '' : stands(e, x);
          return is ? [{ ...named(e, x.card, talks.at(e, x.card)?.p.made), is }] : [];
        });
        if (others.length) out[id] = { with: others, ...(['on', 'after'].includes(s.state) ? { look: true } : {}) };
      }
    const whole = waiting(e).map((r) => {
      const codes = code.codesOf(e, r).filter((c) => c.waits),
        is = codes.length < FEWEST ? null : view(e, r);
      return {
        ...{ codes, is },
        all: {
          ...{ id: r.id, card: r.card },
          ...(is?.stamp ? { stamp: is.stamp } : {}),
          ...(r.steps !== '[]' || r.settings ? { more: true } : {}),
        },
      };
    });
    for (const { codes, is, all } of [...whole, ...theirs.whole(e)]) {
      if (codes.length < FEWEST) continue;
      const says = (id) => is.lines.find((l) => l.do === 'code' && l.card === id)?.says ?? [];
      for (const c of codes)
        out[c.id] = {
          with: codes
            .filter((x) => x !== c)
            .map((x) => ({ ...named(e, x.card, x.id), is: 'ready', says: says(x.card) })),
          ...(is.its?.some((x) => x.card === c.card && !x.open) ? { first: true } : {}),
          all,
        };
    }
    return out;
  }
  return {
    codesOf,
    over,
    marks,
    /** fn(email): as lists above. */
    knows: (fn) => {
      lists = fn;
    },
    knowsToo: (all) => {
      theirs = all;
    },
    ...{ wrote, moves, ended, partsOf },
    tidy: () => q.old.run(now() - KEPT),
  };
}
