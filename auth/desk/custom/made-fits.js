// What each cord into a custom card brings, remembered by its shape (fits.js), so the card can say when something else than before comes in. Only text that is JSON has one:
// for a number, a video or a sound its type says it all.
import { ownId } from '../boards/nest.js';
import { askButton, twoInChat, twoToAgent } from './broken.js';
import { shapeOf, merged, differs, readShape, ofAnotherKind, few } from './fits.js';

const NAMES = 60, // of one cord
  SURE = 8, // so many texts before a name that was in all of them counts as always there. After new code of the card before it, one is enough
  EVERY = 500, // ms between two looks at a cord, since a text can change many times a second
  STAYS = 3000, // ms something has to stay different before the card says so: cards often begin with less than they give later
  LONGEST = 64_000;

/** The shape of a text that came in, or null when it says nothing. known: whether it was JSON before. */
export function shapeIn(text, known) {
  const t = String(text ?? '').trim();
  if (!t || t.length > LONGEST) return null;
  if (/^[[{]/.test(t))
    try {
      return shapeOf(JSON.parse(t), NAMES);
    } catch {
      // half a JSON text is only text
    }
  return known ? { k: ['text'] } : null;
}
/** Take a new shape in: { row } to keep, or { off } when it's not what always came. row: { s, n, v } or undefined, v being the version of the code that gives it (0: no custom card). sure: take it whatever it is. */
export function learned(row, s, v, sure = false) {
  if (!row) return { row: { s, n: 1, v } };
  const d = differs(row.s, s);
  if (!sure && (d.kinds.length || d.gone.length) && (row.n >= SURE || (row.v && v && row.v !== v))) return { off: d };
  return { row: { s: merged(row.s, s), n: Math.min(99, row.n + 1), v } };
}
/** What's different, in a sentence or two. from: the card it comes from. */
export const inWords = (from, d) => {
  const said = whatsNew(d);
  return said && `From ${from}: ${said}`;
};
/** The same without the card's name. */
export const whatsNew = (d) =>
  [
    ...ofAnotherKind(d, (now, was) => `is ${now}, and was ${was}.`),
    d.gone.length
      ? `${few(d.gone)} ${d.gone.length === 1 ? 'is' : 'are'} gone${d.more.length ? `, ${few(d.more)} ${d.more.length === 1 ? 'is' : 'are'} new` : ''}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

/** troubled(): what there is to say of the card has changed. root: where the card says it. others: { titleOf(id), of(id): a custom card's view, versionsOf(id): open its Versions window }. later: sends it to the server a moment on (made-saved.js). */
export function makeFits({
  el,
  fill,
  root,
  v,
  inlets,
  others: { titleOf, of, versionsOf },
  later,
  away,
  troubled = () => {},
}) {
  let known = new Map(), // "inlet card nth" → { s, n, v }
    seen = new Map(), // the same → the text looked at last
    off = new Map(), // the same → { from, port, s, v, d, at }
    waiting = null,
    timer = 0,
    drawn = '';
  // What this page learned counts for as long as it's open: the card can open anew before the server has it.
  let own = null;
  const keep = () => {
    own = Object.fromEntries(known);
    later('shapes', () => ({ shapes: own || {}, version: v.version }));
  };
  function look(port, parts) {
    const nth = new Map();
    for (const x of parts) {
      const from = ownId(x.id),
        i = nth.get(from) || 0,
        key = `${port} ${from} ${i}`;
      nth.set(from, i + 1);
      if (seen.get(key) === x.text) continue;
      seen.set(key, x.text);
      const row = known.get(key),
        s = shapeIn(x.text, !!row);
      if (!s) {
        off.delete(key);
        continue;
      }
      const code = of(x.id)?.version || 0,
        r = learned(row, s, code);
      if (r.off) {
        off.set(key, { from: x.id, port, s, v: code, d: r.off, at: off.get(key)?.at || performance.now() });
        continue;
      }
      off.delete(key);
      known.delete(key); // the newest last, since the server keeps so many
      known.set(key, r.row);
      if (!row || row.n < SURE || row.v !== code || JSON.stringify(row.s) !== JSON.stringify(r.row.s)) keep();
    }
    // A cord that was pulled out says nothing any more. What it brought stays known, for when it's back.
    for (const key of off.keys()) {
      const [p, from, i] = key.split(' ');
      if (p === port && !(Number(i) < (nth.get(from) || 0))) off.delete(key);
    }
  }
  /** What stayed different long enough to be said. */
  const says = (now = performance.now()) => [...off].filter(([, x]) => now - x.at >= STAYS);
  /** Take what a cord brings now as right too. as: how it differed when they were asked, so what came since isn't taken with it. */
  function fine(k, as = null) {
    const x = off.get(k);
    if (!x || (as && JSON.stringify(as) !== JSON.stringify(x.d))) return;
    known.set(k, learned(known.get(k), x.s, x.v, true).row);
    off.delete(k);
    keep();
    draw();
  }
  function draw() {
    const now = performance.now(),
      all = says(now),
      soon = [...off.values()].filter((x) => now - x.at < STAYS).map((x) => STAYS - (now - x.at));
    clearTimeout(timer);
    if (soon.length) timer = setTimeout(draw, Math.min(...soon) + 20);
    const first = all[0],
      key = first ? JSON.stringify(all.map(([k, x]) => [k, x.v, x.d])) : '';
    if (key === drawn) return;
    drawn = key;
    troubled();
    if (!first) return fill(root);
    const [k, x] = first,
      from = titleOf(x.from) || 'the card before it',
      label = inlets(v.id).find((p) => p.name === x.port),
      new_ = x.v && known.get(k)?.v && known.get(k).v !== x.v;
    const button = (text, onclick) => el('button', { type: 'button', class: 'plain', onclick }, text);
    fill(
      root,
      el(
        'p',
        { role: 'status' },
        el('b', {}, `${label?.short || label?.label || x.port} gets something else than before. `),
        inWords(from, x.d),
        new_ ? ` It came with version ${x.v} of ${from}.` : '',
        all.length > 1 ? ` ${all.length - 1} more ${all.length === 2 ? 'cord does' : 'cords do'} too.` : '',
      ),
      x.v ? button(`${from.length > 24 ? `${from.slice(0, 23)}…` : from}’s versions…`, () => versionsOf(x.from)) : null,
      // It has no name out of the data: the code wrote those (broken.js).
      x.v
        ? askButton(
            el,
            {
              card: v.id,
              say: () => twoInChat(ownId(x.from)),
              words: () => twoToAgent({ from: of(x.from)?.made, version: x.v, to: v.made }),
            },
            'plain',
          )
        : null,
      button('It’s fine', () => fine(k)),
    );
  }
  let late = 0;
  return {
    says,
    fine,
    /** The card opened: what the server kept of it. */
    start(shapes) {
      known = new Map(
        Object.entries(own || shapes || {})
          .map(([k, r]) => [k, { s: readShape(r?.s), n: Number(r?.n) || 0, v: Number(r?.v) || 0 }])
          .filter(([, r]) => r.s),
      );
      seen = new Map();
      off = new Map();
      draw();
    },
    /** What the card saved before was deleted, and with it what's known of its cords. */
    forget() {
      own = {};
      known = new Map();
      seen = new Map();
      off = new Map();
      draw();
    },
    /** Text came into one of its inlets: parts as [{ id, text }]. */
    came(port, parts) {
      if (v.trial) return;
      waiting ||= new Map();
      waiting.set(port, parts);
      late ||= setTimeout(() => {
        late = 0;
        const all = waiting;
        waiting = null;
        if (v.trial || !v.port || away(v.id)) return;
        for (const [p, x] of all) look(p, x);
        draw();
      }, EVERY);
    },
  };
}

/** What custom cards say of themselves, for the board's list of things to fix (../boards/wrong.js). views: all of them. */
export function noticesOf(views, { away, titleOf, madeOf }) {
  const here = () => [...views].filter((v) => !v.trial && v.root.isConnected && !away(v.id));
  return {
    /** The cards whose code has a problem now. */
    problems: () =>
      here()
        .filter((v) => v.problem)
        .map((v) => ({ id: v.id, problem: v.problem, made: v.made, version: v.version })),
    /** The cords that bring something else than before. made: the artifacts of the two cards, '' where one is no custom card. */
    changes: () =>
      here().flatMap((v) =>
        v.fits.says().map(([key, x]) => ({
          id: v.id,
          key,
          from: x.from,
          name: titleOf(x.from) || 'A card before it',
          says: whatsNew(x.d),
          version: x.v,
          d: x.d,
          made: { from: madeOf(x.from) || '', to: v.made },
        })),
      ),
    /** "It's fine", to one of those changes as it was shown. */
    fine: ({ id, key, d }) => [...views].find((v) => v.id === id)?.fits.fine(key, d),
  };
}

/** Under the words of a card's error: what in its data isn't as before, if anything. It may have nothing to do with it, so it only says what's different. What comes in by a cord says so itself, above.
 *  why: where it says so, in said, the notice. before: the button of the notice that comes after the one to the older data. */
export function makeWhy({ el, v, id, why, said, before, versionsOf }) {
  return async (version) => {
    // Code can have one problem after the other, so the server is asked once for each version of it.
    if (v.explained === version) return;
    v.explained = version;
    why.textContent = '';
    const r = await v.changed();
    if (!r || !v.problem || v.version !== version) return;
    why.textContent = [
      r.stated
        ? 'What it saved doesn’t fit this version of its code:'
        : `What it saves changed after version ${r.code} of its code:`,
      ...ofAnotherKind(r.fit, (now, was) => `is ${now}, and ${r.stated ? 'should be' : 'was'} ${was}.`),
      r.fit.gone.length
        ? `${few(r.fit.gone)} ${r.fit.gone.length === 1 ? 'is' : 'are'} ${r.stated ? 'missing' : 'gone'}.`
        : '',
      r.fit.other ? 'It was saved as another kind of data.' : '',
    ].join(' ');
    if (before.isConnected && !said.querySelector('.before'))
      before.before(
        el('button', { type: 'button', class: 'before', onclick: () => versionsOf(id) }, 'Data from before…'),
      );
  };
}
