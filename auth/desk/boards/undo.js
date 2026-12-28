// Undo and redo on boards. No page in here, only the rules, so tests can run them; desk.js shows what they answer.
//
// A step is what one thing they did changed, field by field, and not a copy of the board. So taking it back leaves alone what an agent
// or another device did since: a field, a card or a cord is only put back while it's still as they left it (takeBack).
//
// What a step never holds:
// - Whether something is on, and what lets it run by itself (STARTS). Undo starts nothing, and a card that comes back is off.
// - What the desk writes into the board by itself (COPIED): a note's title, a custom card's ports. It's no change of theirs.
// - Answers, runs, and what went out of Hetu.
//
// What's in a card and not in the board (a note's words, a prompt, rows, tasks) is a step too: the card tells of it (wrote), keeps what to
// go back by, and puts it back itself (its rewrite()), since it's the one that knows whether somebody changed it since.
import { NOTES, cordNotes, sameCord, sameNotes } from '../cords/patch.js';
import { isFolder, tidy } from './folder.js';
import { saidOf } from './front-rules.js';

const STARTS = ['on', 'alone', 'auto', 'wait'];
const COPIED = {
  note: ['title'],
  file: ['title', 'file'],
  item: ['title'],
  items: ['title'],
  made: ['title', 'ports', 'api', 'fits'],
  pd: ['title', 'ports'],
  chain: ['title'],
  part: ['title'],
  ai: ['title', 'blanks'],
  paint: ['title'],
  shot: ['title'],
  style: ['title'],
  flyer: ['title'],
  thought: ['title'],
  api: ['at', 'sends', 'blanks', 'fills', 'does'],
};
/** Where a card sits and how it looks: for that, a locked card asks for no check (src/boards/locks.js), and what's in it isn't drawn again. */
const LOOKS = new Set([
  'x',
  'y',
  'w',
  'h',
  'fits',
  'collapsed',
  'folded',
  'folder',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'sockets',
  'open',
  'view',
  'faces',
  'front',
  'names',
  'frozen',
  'keeps',
]);
/** Fields that only mean something together. */
const PAIRS = {
  x: ['x', 'y'],
  y: ['x', 'y'],
  w: ['w', 'h'],
  h: ['w', 'h'],
  key: ['key', 'service'],
  service: ['key', 'service'],
  edge: ['edge', 'edgeColour'],
  edgeColour: ['edge', 'edgeColour'],
};
/** What a new card is given a moment after it was made: the file let go on it, or the one key there is. */
const FILLS = new Set(['piece', 'title', 'file', 'key', 'service', 'made', 'ports', 'api']);
const MOST = 60,
  KEEP = 12 * 3600_000,
  ROOM = 300_000,
  SOON = 1000;
/** Typing is one step until they stop this long, or has gone on this long: on an iPad without keys, each press of undo takes back one. */
const PAUSE = 3000,
  STRETCH = 15_000;

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const quiet = (p) => new Set([...STARTS, ...(COPIED[p.app] || []), ...(isFolder(p) && p.board ? ['title'] : [])]);
const at = (doc, id) => doc.layout.panes.find((p) => p.id === id);
/** A closed card, to come back later: off, and still waiting for Start if it was. was: it was on, to say so. */
export const closed = ({ on, alone, auto, ...p }) => ({ ...p, ...(on ? { was: true } : {}) });

/** The fields in which two states of a card differ, without what's no change of theirs: [[field, was, now]]. */
function fields(was, now) {
  const skip = was.app === now.app ? quiet(now) : new Set(STARTS),
    out = [];
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)]))
    if (!skip.has(k) && !same(was[k], now[k])) out.push([k, was[k], now[k]]);
  return out;
}

/** What changed on a board from one state to the next, each { name, layout }, or null when it's nothing of theirs. */
export function difference(was, now) {
  const added = now.layout.panes.filter((p) => !at(was, p.id)).map((p) => structuredClone(p)),
    gone = was.layout.panes.filter((p) => !at(now, p.id)).map((p) => closed(structuredClone(p)));
  const set = now.layout.panes.flatMap((p) => {
    const old = at(was, p.id),
      f = old ? fields(old, p) : [];
    return f.length ? [{ id: p.id, f: structuredClone(f) }] : [];
  });
  const has = (l, c) => l.cables.find((x) => sameCord(x, c)),
    plugged = now.layout.cables.filter((c) => !has(was.layout, c)),
    pulled = was.layout.cables.filter((c) => !has(now.layout, c));
  const hidden = now.layout.cables.flatMap((c) => {
    const old = has(was.layout, c);
    return old && !sameNotes(old, c) ? [{ ...c, was: cordNotes(old) }] : [];
  }); // what a cord says beside its ends
  const look = ['icon', 'colour']
    .filter((k) => was.layout[k] !== now.layout[k])
    .map((k) => [k, was.layout[k], now.layout[k]]);
  const d = {
    added,
    gone,
    set,
    plugged,
    pulled,
    hidden,
    look,
    ...(was.name !== now.name ? { name: [was.name, now.name] } : {}),
  };
  return d.name || [added, gone, set, plugged, pulled, hidden, look].some((x) => x.length) ? structuredClone(d) : null;
}

/** Whether a card is as a step left it, as far as it matters for taking it off the board. */
const untouched = (left, p) => fields(left, p).every(([k]) => LOOKS.has(k));

/**
 * Take a difference back, on a board as it is now.
 * may(layout, cord): whether that cord can be plugged in. back(pane): why a card can't come back ('' when it can): 'moved', it's on another
 * board, and then nothing is done; or 'gone', and then the others come back without it. room: how many cards the board may have.
 * Answers { doc, blocked, kept, ids, redraw }: blocked, why nothing was done; kept, how many things stay since they're different by now;
 * ids, the cards that changed; redraw, those that have to be drawn again.
 */
export function takeBack(d, now, { may = () => true, back = () => '', room = Infinity } = {}) {
  const l = structuredClone(now.layout),
    doc = { name: now.name, layout: l },
    ids = new Set(),
    redraw = new Set(),
    stop = (blocked) => ({ doc: now, blocked, kept: 0, ids: new Set(), redraw: new Set() });
  let kept = 0;
  // Cards that were closed come back.
  const come = d.gone.filter((p) => !at(doc, p.id)),
    why = new Map(come.map((p) => [p.id, back(p)]));
  if ([...why.values()].includes('moved')) return stop('moved');
  const those = come.filter((p) => !why.get(p.id));
  kept += come.length - those.length;
  if (l.panes.length - d.added.filter((p) => at(doc, p.id)).length + those.length > room) return stop('room');
  // A card they made goes, unless somebody has worked on it since: changed it, plugged something into it or put a card in it.
  for (const p of d.added) {
    const here = at(doc, p.id);
    if (!here) continue;
    const ends = (c) => [c.from, c.to].some((x) => x.split('.')[0] === p.id);
    const theirs =
      !untouched(p, here) ||
      l.cables.some((c) => ends(c) && !d.plugged.some((x) => sameCord(x, c))) ||
      (isFolder(p) &&
        l.panes.some(
          (x) =>
            x.folder === p.id &&
            !d.set.some((s) => s.id === x.id && s.f.some(([k]) => k === 'folder')) &&
            !d.added.some((a) => a.id === x.id),
        ));
    if (theirs) {
      kept++;
      continue;
    }
    l.panes = l.panes.filter((x) => x !== here);
    l.cables = l.cables.filter((c) => !ends(c));
    ids.add(p.id);
  }
  for (const { was, ...p } of those) {
    l.panes.push(structuredClone(p));
    ids.add(p.id);
  }
  for (const { id, f } of d.set) {
    const p = at(doc, id);
    if (!p) {
      kept++;
      continue;
    }
    for (const [k, was, left] of f) {
      // The sliders and pads a cord goes into: they come with the cord and go with it, below, and somebody else's stay.
      if (k === 'controls') {
        const has = p.controls || [];
        p.controls = [...has, ...structuredClone((was || []).filter((x) => !has.some((y) => y.name === x.name)))];
        ids.add(id);
        continue;
      }
      const pair = f.filter(([x]) => (PAIRS[k] || [k]).includes(x));
      if (same(p[k], was)) continue;
      // Compared with how the card is on the page, before the other of the two is put back.
      if (!pair.every(([x, , v]) => same(at(now, id)?.[x], v))) {
        kept++;
        continue;
      }
      if (was === undefined) delete p[k];
      else p[k] = structuredClone(was);
      ids.add(id);
      if (!LOOKS.has(k) && k !== 'name') redraw.add(id);
    }
  }
  const find = (c) => l.cables.find((x) => sameCord(x, c)),
    there = (id) => !!at(doc, id.split('.')[0]);
  const cut = d.plugged.map(find).filter(Boolean);
  if (cut.length) l.cables = l.cables.filter((c) => !cut.includes(c));
  for (const c of d.pulled) {
    if (find(c)) continue;
    if (!there(c.from) || !there(c.to) || !may(l, c)) {
      kept++;
      continue;
    }
    l.cables.push({ ...c });
  }
  for (const c of d.hidden) {
    const x = find(c);
    if (!x) kept++;
    else if (sameNotes(x, c)) {
      for (const k of NOTES) delete x[k];
      Object.assign(x, c.was);
    } else if (!sameNotes(x, c.was)) kept++;
  }
  for (const [k, was, left] of d.look)
    if (l[k] === left) {
      if (was) l[k] = was;
      else delete l[k];
    } else if (l[k] !== was) kept++;
  if (d.name) {
    if (doc.name === d.name[1]) doc.name = d.name[0];
    else if (doc.name !== d.name[0]) kept++;
  }
  for (const p of l.panes)
    if (p.controls) {
      p.controls = p.controls.filter((x) => l.cables.some((c) => c.to === p.id && c.in === x.name));
      if (!p.controls.length) delete p.controls;
    }
  tidy(l);
  const on = new Set(l.panes.map((p) => p.id));
  l.deck = [...l.deck.filter((id) => on.has(id)), ...[...on].filter((id) => !l.deck.includes(id))];
  return { doc, blocked: '', kept, ids, redraw };
}

/** The ids of the cards that a stack's front and the names of its sockets speak of. */
const cardsIn = (p) => [
  ...new Set(
    [
      ...(p.front || []).flatMap((r) => r.pieces.flatMap((x) => [x.card, x.sheet || []].flat())),
      ...(p.names || []).map((x) => x.face.split(' ')[1]),
    ].flatMap((c) => c.split('.')),
  ),
];
/** The cards for which taking this back is a change that a sensitive one asks a check for (src/boards/locks.js). */
export function asksFor(d) {
  const cords = [...d.plugged, ...d.pulled].flatMap((c) => [...c.from.split('.'), ...c.to.split('.')]);
  // What a stack's front says of a card is a change to it when that's new, also as the stack comes back.
  const fronts = [
    ...d.gone.map((p) => [p, {}]),
    ...d.set.map((s) => [1, 2].map((i) => Object.fromEntries(s.f.map((x) => [x[0], x[i]])))),
  ];
  const named = fronts.flatMap(([then, now]) =>
    cardsIn(then).filter((id) => {
      const had = new Set(saidOf([now], id));
      return saidOf([then], id).some((x) => !had.has(x));
    }),
  );
  return new Set(
    [...d.added, ...d.gone]
      .map((p) => p.id)
      .concat(
        d.set.filter((s) => s.f.some(([k]) => !LOOKS.has(k))).map((s) => s.id),
        cords,
        named,
      ),
  );
}

/** The cards that a step holds something of. */
function cardsOf(step) {
  const { card, cards = [] } = step.words || {};
  return [
    ...(card ? [card] : []),
    ...cards.map((c) => c.id),
    ...step.parts.flatMap(({ d }) => [...d.added, ...d.gone, ...d.set].map((x) => x.id)),
  ];
}

/** What was done, in a few words: 'moved “Slider”'. nameOf(id): what a card is called. */
export function inWords(d, nameOf) {
  const all = (ids) => {
    const u = [...new Set(ids)];
    return u.length === 1 ? `“${short(nameOf(u[0]))}”` : `${u.length} cards`;
  };
  const cards = (list) => {
    const some = list.filter((p) => !isFolder(p));
    return all((some.length ? some : list).map((p) => p.id));
  };
  const setting = (...ks) => d.set.filter((s) => s.f.some(([k]) => ks.includes(k))),
    only = (...ks) => d.set.every((s) => s.f.every(([k]) => ks.includes(k)));
  const into = d.added.find(
    (p) =>
      isFolder(p) && !p.board && setting('folder').some((s) => s.f.some(([k, , v]) => k === 'folder' && v === p.id)),
  );
  if (into) return `put ${all(setting('folder').map((s) => s.id))} in a stack`;
  if (d.added.length && d.gone.length) return `put a card in place of ${cards(d.gone)}`;
  if (d.added.length) return `added ${cards(d.added)}`;
  if (d.gone.length)
    return d.gone.every((p) => isFolder(p) && !p.board) && setting('folder').length
      ? 'took a stack apart'
      : `closed ${cards(d.gone)}`;
  if (setting('folder').length) {
    const s = setting('folder');
    return `moved ${all(s.map((x) => x.id))} ${s.some((x) => x.f.some(([k, , v]) => k === 'folder' && v)) ? 'into' : 'out of'} a stack`;
  }
  if (d.plugged.length) {
    const c = d.plugged[0];
    return `plugged ${all([c.from])} into ${all([c.to])}`;
  }
  if (d.pulled.length && only('controls'))
    return d.pulled.length > 1
      ? `unplugged ${d.pulled.length} cords`
      : `unplugged ${all([d.pulled[0].from])} from ${all([d.pulled[0].to])}`;
  if (d.set.length) {
    const who = (list) => all(list.map((s) => s.id));
    if (setting('open').length) {
      const s = setting('open');
      return `${s[0].f.some(([k, , v]) => k === 'open' && v) ? 'opened' : 'folded'} ${who(s)}`;
    }
    if (setting('collapsed').length && only('collapsed'))
      return `${d.set[0].f[0][2] ? 'collapsed' : 'opened'} ${who(d.set)}`;
    if (only('off')) return `${d.set[0].f[0][2] ? 'passed by' : 'put back'} ${who(d.set)}`;
    if (only('frozen')) return `${d.set[0].f[0][2] ? 'froze' : 'unfroze'} ${who(d.set)}`;
    if (only('keeps')) return `${d.set[0].f[0][2] ? 'kept' : 'stopped keeping'} ${who(d.set)} running out of view`;
    if (only('sockets')) return `${d.set[0].f[0][2] ? 'showed' : 'hid'} the sockets of ${who(d.set)}`;
    if (only('front', 'names', 'faces', 'view', 'w', 'h') && setting('front', 'names', 'faces', 'view').length)
      return `changed what ${who(d.set)} shows`;
    if (only('x', 'y')) return `moved ${who(d.set)}`;
    if (only('w', 'h')) return `resized ${who(d.set)}`;
    if (only('icon', 'colour', 'edge', 'edgeColour')) return `changed how ${who(d.set)} looks`;
    if (only('title', 'name')) return `renamed ${who(d.set)}`;
    return `changed ${who(d.set)}`;
  }
  if (d.hidden.some((c) => (c.nth || 0) !== (c.was.nth || 0)))
    return `put the pictures of ${all(d.hidden.map((c) => c.to))} in another order`;
  if (d.hidden.some((c) => c.as !== c.was.as)) return `named a picture for ${all(d.hidden.map((c) => c.to))}`;
  if (d.hidden.some((c) => !!c.style !== !!c.was.style))
    return `chose what a picture gives ${all(d.hidden.map((c) => c.to))}`;
  if (d.hidden.length) return d.hidden[0].wireless ? 'made a cord wireless' : 'showed a cord’s line';
  return d.name ? 'renamed the board' : 'changed how the board looks';
}
export const short = (s) => {
  const t = String(s || 'a card');
  return t.length > 32 ? `${t.slice(0, 31).trimEnd()}…` : t;
};

/** Several changes of one kind right after each other, as while a slider is pulled or a name typed, are one step. Moves aren't: each is one. */
function likeness(parts) {
  if (parts.length !== 1) return '';
  const { id, d } = parts[0];
  if (d.added.length || d.gone.length || d.plugged.length || d.pulled.length || d.hidden.length) return '';
  const f = d.set.flatMap((s) => s.f.map(([k]) => `${s.id} ${k}`));
  return (f.length && f.every((x) => !LOOKS.has(x.split(' ')[1]) || / (icon|colour|edge|edgeColour)$/.test(x))) ||
    (!f.length && d.look.length)
    ? [id, ...f, ...d.look.map(([k]) => k)].sort().join('\n')
    : '';
}

/**
 * The steps taken on this page, the newest last. keep: { get(), set(text) }, where they wait while the page loads again. hides(id): a sensitive card, whose
 * steps stay on this page and don't wait there.
 * A step: { parts: [{ id, d }], words?: { board, card, kind, … }, at, says, tidy?, cam?, notes?, far? }, a part for each board that it changed, and
 * words when it was written in a card. when: when they did it, once it was taken back or done again. far: it moved cards to a board that isn't laid out with the first, so it can be taken back from either. A step can be both: a placeholder taken out of a prompt takes its cords along.
 */
export function makeSteps({ now: clock = Date.now, keep: kept = null, hides = () => false } = {}) {
  let done = [],
    undone = [],
    open = null,
    gesture = 0,
    together = false; // open: the newest step while more may join it: { like, was: board → how it was before, gesture, at, tick }
  const known = new Map(); // a board's id → how it was when last looked at, as text
  const text = (b) => {
    const { camera, inside, v, ...layout } = b.layout;
    return JSON.stringify({ name: b.name, layout });
  };
  try {
    const had = JSON.parse(kept?.get() || 'null');
    if (Array.isArray(had?.done) && Array.isArray(had.undone)) ({ done, undone } = had);
  } catch {}
  function save() {
    if (!kept) return;
    const may = (s) => !cardsOf(s).some(hides),
      all = () => JSON.stringify({ done: done.filter(may), undone: undone.filter(may) });
    let said = all();
    while (said.length > ROOM && (done.length || undone.length)) {
      if (done.length) done.shift();
      else undone.shift();
      said = all();
    }
    kept.set(said);
  }
  const boardsOf = (s) => [...s.parts.map((p) => p.id), ...(s.words ? [s.words.board] : [])],
    fits = (s, boards) =>
      s.far ? boardsOf(s).some((id) => boards.has(id)) : boardsOf(s).every((id) => boards.has(id));
  /** Once they do something new on a board, what they had taken back there can't be done again. */
  const past = (ids) => {
    undone = undone.filter((s) => !boardsOf(s).some((id) => ids.has(id)));
  };
  const all = (again, boards, those) =>
    (again ? undone : done).filter((s) => fits(s, boards) && s.at > clock() - KEEP && (!those || those(s))).reverse();
  return {
    /** Put them where they wait again: which cards are sensitive has changed. */
    save,
    /** They signed out: none stay, here or where they wait. */
    clear() {
      done = [];
      undone = [];
      open = null;
      save();
    },
    /** This is how a board is, whoever made it so: nothing they can take back. */
    know(b) {
      known.set(b.id, text(b));
      // What they're writing or pulling in a card isn't on the board, so it goes on as one step.
      if (!open?.whole || done.at(-1)?.parts.length) open = null;
    },
    /** A new press: what it does is a step of its own. */
    pressed() {
      gesture++;
    },
    /** What comes next belongs to the step before it. */
    join() {
      together = !!open;
    },
    /** They did something. boards: those that may be different now. words(parts): what to call it. more: { says, tidy, cam }. Answers whether it was a step. */
    note(boards, words, more = {}) {
      const parts = [],
        was = new Map();
      for (const b of boards) {
        const t = text(b),
          old = known.get(b.id);
        known.set(b.id, t);
        if (old === undefined || old === t) continue;
        const before = JSON.parse(old),
          d = difference(before, JSON.parse(t));
        if (d) {
          parts.push({ id: b.id, d });
          was.set(b.id, before);
        }
      }
      if (!parts.length) return false;
      const like = likeness(parts),
        one = done.at(-1),
        made = new Set(open && one ? one.parts.flatMap((p) => p.d.added.map((x) => x.id)) : []);
      const filled =
        made.size &&
        parts.every(
          ({ d }) =>
            !d.added.length &&
            !d.gone.length &&
            !d.plugged.length &&
            !d.pulled.length &&
            !d.look.length &&
            !d.name &&
            d.set.every((s) => made.has(s.id) && s.f.every(([k, old]) => FILLS.has(k) && old === undefined)),
        );
      const pulled =
        open?.whole &&
        parts.every(
          ({ d }) =>
            d.pulled.every((c) => c.to === open.about.card) &&
            !d.added.length &&
            !d.gone.length &&
            !d.plugged.length &&
            !d.hidden.length &&
            !d.look.length &&
            !d.name &&
            d.set.every((s) => s.id === open.about.card && s.f.every(([k]) => k === 'controls')),
        );
      const joins =
        open &&
        one &&
        (together ||
          pulled ||
          open.tick ||
          filled ||
          (like && like === open.like && (open.gesture === gesture || clock() - open.at < SOON)));
      together = false;
      if (joins) {
        for (const [id, before] of was) if (!open.was.has(id)) open.was.set(id, before);
        one.parts = [...open.was].flatMap(([id, before]) => {
          const d = difference(before, JSON.parse(known.get(id)));
          return d ? [{ id, d }] : [];
        });
        one.at = clock();
        Object.assign(one, more);
        open.at = clock();
        if (one.words) one.says = more.says || one.says;
        else if (one.parts.length) one.says = more.says || words(one.parts);
        else {
          done.pop();
          open = null;
        }
      } else {
        done.push({ parts, at: clock(), says: words(parts), ...more });
        const mine = (open = { like, was, gesture, at: clock(), tick: true });
        setTimeout(() => {
          mine.tick = false;
        }, 0); // what one press does, however many changes it takes
        if (done.length > MOST) done.shift();
      }
      past(new Set(parts.map((p) => p.id)));
      save();
      return true;
    },
    /**
     * They changed what's in a card. about: { board, card, kind, … }, kept with the step. was, now: what the card held before and after.
     * keep(was, now): what the step holds of it, null when they're the same. typing: it's one step with what they typed just before it. held:
     * they're still pressing, so it's one step however long that takes.
     */
    wrote(
      about,
      was,
      now,
      says,
      { keep = (a, b) => ({ was: a, now: b }), typing = false, held: pressing = false } = {},
    ) {
      const key = typing && `${about.board} ${about.card} ${about.kind}`,
        one = done.at(-1),
        at = clock();
      if (
        key &&
        one?.words &&
        open?.whole &&
        open.key === key &&
        open.gesture === gesture &&
        (pressing || (at - open.at < PAUSE && at - open.since < STRETCH))
      ) {
        const held = keep(open.whole.was, now);
        open.at = one.at = at;
        if (held) one.words = { ...open.about, ...held };
        else if (!one.parts.length) {
          done.pop();
          open = null;
        }
      } else {
        const held = keep(was, now);
        if (!held) return false;
        done.push({ parts: [], words: { ...about, ...held }, at, says });
        if (done.length > MOST) done.shift();
        open = { key, about, whole: { was }, was: new Map(), gesture, at, since: at };
      }
      past(new Set([about.board]));
      save();
      return true;
    },
    /** The card took this back by a button of its own: n is what the step's words were given as theirs. */
    drop(n) {
      done = done.filter((s) => s.words?.n !== n);
      open = null;
      save();
    },
    /** What this card saved was deleted, so nothing of it stays in the steps. */
    unsaved(card) {
      const others = (s) => s.words?.kind !== 'saved' || s.words.card !== card;
      done = done.filter(others);
      undone = undone.filter(others);
      open = null;
      save();
    },
    /** The step to take back (or, with again, to do again) while these boards are on the page, or null. those(step): only one of these. */
    top: (boards, again = false, those = null) => all(again, boards, those)[0] || null,
    /** All of them, the one that goes first before the others. */
    list: (boards, again, those) => all(again, boards, those),
    /** They did something that isn't told by the boards alone: a step of its own, whole as it's given. */
    did(step) {
      done.push({ ...step, at: clock() });
      if (done.length > MOST) done.shift();
      open = null;
      past(new Set(boardsOf(step)));
      save();
    },
    /** It was taken back or done again. other: what to go back by, or null when nothing was done. */
    took(step, other) {
      const again = undone.includes(step),
        from = again ? undone : done;
      from.splice(from.indexOf(step), 1);
      open = null;
      if (other) (again ? done : undone).push({ ...other, at: clock(), when: step.when || step.at });
      save();
    },
    /** A board went back to a version: its steps are about another one. */
    forget(id) {
      const others = (s) => !boardsOf(s).includes(id);
      done = done.filter(others);
      undone = undone.filter(others);
      open = null;
      save();
    },
  };
}
