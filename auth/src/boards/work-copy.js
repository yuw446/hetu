// "Copy to Work…": a board of Personal, or a few of its cards, as a new board in the same person's Work (src/people/profiles.js). Only the person does it, by hand,
// from Personal. No tool of an agent's comes here, and Work can't ask for anything.
//
// It goes the way a board file does (boardfile.js), so only what's on the lists there can come along: no keys, sites, answers, chats, versions or ids. On top of that:
//
// - Only the kinds of card in GOES go. A new kind stays until someone has looked at what it does in Work.
// - A card that's marked as sensitive, or that a private one reached, never goes, whatever the page says. Its mark is taken off first, which asks for the check.
// - When a timer goes off, and which AI answers, are chosen in Work again.
// - Notes and the files in them stay. A note's card is an empty place there.
// - What a card saved goes only when it's ticked.
// - Nothing says where the board came from: Work's AIs could read it.
// - A stranger's code and words are a stranger's in Work too, and code that was never let run still has to be.
import crypto from 'node:crypto';
import { unread } from './unread.js';

/** The kinds of card that go. */
export const GOES = new Set(
  (
    'camera screen media capture filter happen act mic mouse slider wave range midi piano osc env tone scope spectrum volume pads sample ' +
    'ai ask route chain loop enter leave button timer spot listen usage key folder made'
  ).split(' '),
);
const MARKED = 'It’s marked as sensitive. Take the mark off first, on the card.',
  REACHED = 'Something from a private card is in it.',
  NOT_THERE = 'Work doesn’t have this kind of card yet.';
const ALONE = 200; // cards and boards named at most, in what's said

/** files: boardfile.js. workOf(person): the space of their Work, or null when they never opened it. */
export function makeWorkCopy({ desk, made, files, workOf, boardSites = null }) {
  const { gather, putOn, stampOf, tried } = files.parts;
  const busy = new Set();
  const bad = (error, status = 400) => ({ status, error });

  /** Every card of the boards that would go, that has to stay: Map(its id → why). */
  function staying(email) {
    const marks = new Set([...desk.locks.list(email), ...desk.locks.marked(email)]),
      reached = new Set([...unread(desk, email).cards, ...desk.spread.now(email).cards, ...desk.privateCards(email)]),
      why = new Map();
    for (const p of desk.look(email).flatMap((b) => b.layout.panes)) {
      const app = p.app.replace(/_staging$/, '');
      if (marks.has(p.id)) why.set(p.id, MARKED);
      else if (reached.has(p.id)) why.set(p.id, REACHED);
      else if (app !== 'note' && (p.empty || !GOES.has(app) || (app === 'folder' && p.board))) why.set(p.id, NOT_THERE);
    }
    return why;
  }
  /** The board as it would go. cards: only these of it, by their ids here, or null. more: what boardfile.js's gather takes. */
  function whole(email, id, more = {}) {
    const stays = staying(email),
      leave = new Set([...stays.keys(), ...(more.leave || [])]),
      got = gather(email, id, { ...more, leave });
    for (const b of got.doc?.boards || [])
      for (const c of b.cards) {
        if (c.kind === 'timer') c.every = 60;
        delete c.daily;
        delete c.who;
        delete c.model;
        if (c.by === 'model') {
          delete c.by;
          delete c.sure;
        }
        delete c.hint;
      }
    return { ...got, stays };
  }
  /** Other boards whose names are in a prompt, or in what a Router looks for, which would tell of them in Work. */
  function boardsIn(email, doc, notes, boardsOf) {
    const here = new Set(boardsOf.values()),
      names = desk
        .look(email)
        .filter((b) => !here.has(b.id) && b.name.trim().length > 3)
        .map((b) => b.name.trim());
    for (const c of doc.boards.flatMap((b) => b.cards)) {
      const said = [
        ['Its prompt', c.prompt || []],
        ['What it looks for', [c.question ?? '', ...(c.ways || [])]],
      ];
      for (const [where, lines] of said) {
        const text = lines.join('\n').toLowerCase(),
          met = text.trim() ? names.filter((n) => text.includes(n.toLowerCase())).slice(0, 5) : [];
        for (const at of met)
          (notes[c.id] ||= { stop: '', looks: [] }).looks.push({ what: 'the name of another board', where, at });
      }
    }
  }

  /** What would go, and what stays and why. */
  function look(email, id) {
    return tried(() => {
      const b = desk.look(email).find((x) => x.id === id);
      if (!b) return bad('That board isn’t here any more.', 404);
      const { doc, notes, saves, stays, boardsOf, panesOf } = whole(email, id),
        on = new Map(
          desk
            .look(email)
            .filter((x) => x.id === id || (boardsOf && [...boardsOf.values()].includes(x.id)))
            .flatMap((x) => x.layout.panes)
            .map((p) => [p.id, p]),
        ),
        left = [...stays]
          .filter(([card]) => on.has(card))
          .slice(0, ALONE)
          .map(([card, why]) => ({ card, app: on.get(card).app, why }));
      if (!doc) return { status: 200, doc: null, stays: left };
      boardsIn(email, doc, notes, boardsOf);
      return {
        status: 200,
        doc,
        notes,
        saves,
        stays: left,
        cards: Object.fromEntries(
          [...panesOf].filter(([c]) => doc.boards.some((x) => x.cards.some((y) => y.id === c))),
        ),
        stamp: stampOf(doc),
      };
    });
  }

  /** Copy it. body: { stamp, leave: cards that stay, by their ids in what look() answered, saved: { a card: the stamp of what it had saved }, name }. */
  async function copy(email, id, body) {
    const space = workOf(email);
    if (!space) return bad('Open Work once first, in the Hetu menu.', 409);
    if (busy.has(space)) return bad('A copy is on its way already.', 409);
    busy.add(space);
    try {
      const ready = tried(() => prepared(email, id, body && typeof body === 'object' ? body : {}));
      if (ready.status !== 200) return ready;
      const { doc, codes, given, blocked } = ready,
        r = await putOn(space, { text: JSON.stringify(doc), pieces: [] }, {}, true, '', { codes, given, blocked });
      if (r.status !== 200) return bad(r.error, r.status);
      return { status: 200, name: doc.boards[0].name, count: doc.boards.reduce((n, b) => n + b.cards.length, 0) };
    } finally {
      busy.delete(space);
    }
  }
  function prepared(email, id, b) {
    const checked = new Map(),
      first = whole(email, id, { checked });
    if (!first.doc || b.stamp !== stampOf(first.doc))
      return bad('The board has changed since you opened this. Close it and look again.', 409);
    const take = Object.entries(b.saved && typeof b.saved === 'object' ? b.saved : {});
    if (take.some(([card, stamp]) => first.saves[card]?.stamp !== stamp))
      return bad('A card has saved something new since you opened this. Close it and look again.', 409);
    const here = (list) => (Array.isArray(list) ? list : []).map((c) => first.panesOf.get(String(c))).filter(Boolean);
    const { doc, notes, panesOf, boardsOf } = whole(email, id, {
      leave: here(b.leave),
      saved: new Set(here(take.map(([card]) => card))),
      name: b.name ?? undefined,
      checked,
    });
    if (!doc) return bad('Every card is left out, so there’s nothing to copy.');
    const stop = Object.values(notes).find((n) => n.stop);
    if (stop) return bad(`${stop.stop} Take it out, or leave that card out.`);
    // Whose code and words these are goes beside the file, which can't say it.
    const arts = new Map(made.list(email).map((a) => [a.id, a])),
      theirs = desk.given(email, new Set([...arts.values()].filter((a) => a.given).map((a) => a.id))),
      on = new Map(desk.look(email).map((x) => [x.id, x])),
      codes = new Map(),
      given = new Set(),
      blocked = new Map(); // no file has these, but this copy is theirs too
    for (const x of doc.boards) {
      blocked.set(x.id, boardSites?.said(email, boardsOf.get(x.id)).blocked || []);
      const from = on.get(boardsOf.get(x.id));
      if (theirs.board(from)) given.add(x.id);
      for (const c of x.cards) {
        const p = from.layout.panes.find((q) => q.id === panesOf.get(c.id)),
          a = c.code && arts.get(p.made);
        if (theirs.card(p, from)) given.add(c.id);
        if (a) codes.set(c.code, { given: !!a.given, linked: !!a.linked, held: !!a.held });
      }
    }
    // A file has to say where it's from. This one says nothing, and none of it is kept (putOn).
    const tag = () => crypto.randomBytes(16).toString('hex');
    for (const x of doc.boards) {
      x.origin = { tag: tag(), version: 1 };
      for (const c of x.cards) c.tag = tag();
    }
    return { status: 200, doc, codes, given, blocked };
  }
  return { look, copy };
}
