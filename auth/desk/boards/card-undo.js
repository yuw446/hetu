// Undo for one card, the rules (card-steps.js has the buttons). There's one list of steps for the board and all its cards (undo.js): a card's Undo takes
// the newest of them that's about that card alone. So nothing is taken back twice, whichever Undo it was.
//
// A custom card keeps what it likes, as JSON. A step holds only what differs, value by value, and each goes back only while it's still as they left it.
import { KEY } from '../cards/shape-rules.js';
import { asksFor } from './undo.js';
import { wordsBack, wordsOf, wordsTurned } from './written.js';

const MANY = 200, // values that differ, before the whole is taken as one
  LARGE = 60_000; // characters one step may take of what a tab keeps for all of them (ROOM in undo.js)
const holds = (x) => typeof x === 'object' && x !== null;
const has = (x, k) => Object.hasOwn(x, k);
/** Two groups to be looked through value by value: lists only while they're as long as each other. */
const alike = (a, b) =>
  holds(a) && holds(b) && Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || a.length === b.length);
/** A value as text, '' when there's none. */
const text = (x, k) => (has(x, k) ? JSON.stringify(x[k]) : '');

function look(was, now, at, out) {
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const a = text(was, k),
      b = text(now, k);
    if (a === b) continue;
    if (alike(was[k], now[k])) look(was[k], now[k], [...at, k], out);
    else out.push([JSON.stringify([...at, k]), a, b]);
  }
}
/** What differs between two states of what a card saved: { place: part }, as wordsOf gives it, or null when nothing does, or it's too much to keep. */
export function savedOf(was, now) {
  const from = { all: was ?? null },
    to = { all: now ?? null };
  let out = [];
  look(from, to, [], out);
  if (out.length > MANY) out = [[JSON.stringify(['all']), text(from, 'all'), text(to, 'all')]];
  const words = wordsOf(
    Object.fromEntries(out.map(([k, a]) => [k, a])),
    Object.fromEntries(out.map(([k, , b]) => [k, b])),
  );
  return words && JSON.stringify(words).length <= LARGE ? words : null;
}
/**
 * Put it back into what the card has now. Answers { state, words, kept }: words, what does it again; kept, how many values stay since they're different by
 * now. Or null when none could go back.
 */
export function savedBack(words, state) {
  const doc = { all: structuredClone(state ?? null) },
    did = {};
  let kept = 0;
  for (const [place, w] of Object.entries(words)) {
    const at = JSON.parse(place),
      k = at.pop();
    let x = doc;
    for (const step of at) x = holds(x) && has(x, step) ? x[step] : null;
    const back = holds(x) && (!Array.isArray(x) || has(x, k)) ? wordsBack({ v: w }, { v: text(x, k) }) : null;
    if (!back) {
      kept++;
      continue;
    }
    if (back.v === '') delete x[k];
    else
      Object.defineProperty(x, k, { value: JSON.parse(back.v), writable: true, enumerable: true, configurable: true });
    did[place] = w;
  }
  return Object.keys(did).length ? { state: doc.all, words: wordsTurned(did), kept } : null;
}
/** The one setting a step is about, to call it by its name, or ''. */
export function settingOf(words) {
  // A value for one shape of screen lies deeper, under its own name (cards/shape-rules.js).
  const names = new Set(
    Object.keys(words).map((place) => ((at) => (at[1] === KEY ? at[3] : at[1]))(JSON.parse(place))),
  );
  return names.size === 1 ? String([...names][0] ?? '') : '';
}

/** A value to read in one glance, or ''. Not a long text, a list or a group, nor one with marks that turn the rest of the line round. */
function brief(v) {
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') return String(Number(v.toFixed(3)));
  return typeof v === 'string' && v.trim() && v.length <= 24 && !/[\p{Cc}\p{Bidi_Control}]/u.test(v) ? `“${v}”` : '';
}
/** What the one setting a step is about was and became, for the card's history: { shows: [was, now] }, or nothing. */
export function shownAs(was, now, words) {
  const name = settingOf(words),
    shows = name && [was, now].map((x) => (holds(x) && has(x, name) ? brief(x[name]) : ''));
  return shows && shows.some(Boolean) ? { shows } : {};
}
/** What a setting is after this step: as the step left it, or for one that was taken back, as it will be once it's done again. */
function after(step, again) {
  const at = again ? 0 : 1;
  if (step.words) return step.words.shows?.[at] || '';
  const f = step.parts[0].d.set[0].f;
  return f.length === 1 && typeof f[0][1 + at] === 'number' ? brief(f[0][1 + at]) : '';
}
/** What a step did, said in its own card's history: without the card's name, and with what the setting became. */
export function saidIn(step, again) {
  // 'changed “Speed” in “Lamp”' is 'changed “Speed”' there, and 'changed “Lamp”' is 'changed it'.
  const to = after(step, again),
    [, setting] = /^(.*“.*”) in “.*”$/.exec(step.says) || [],
    says = setting || step.says.replace(/“.*”$/, 'it');
  return `${says[0].toUpperCase()}${says.slice(1)}${to ? ` to ${to}` : ''}`;
}
/** How long ago, in a few letters. */
export function sinceOf(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'just now';
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
}
/**
 * A card's history as a list, the newest first: what was taken back, what it has now, what was before, and how it began.
 * done, undone: its steps, the one that goes first before the others. Each: { step, now, again, to }, to being the last step to take to get there, null for where it is.
 */
export const historyOf = (done, undone) => [
  ...[...undone].reverse().map((step) => ({ step, again: true, now: false, to: step })),
  ...[...done, null].map((step, i) => ({ step, again: false, now: !i, to: done[i - 1] || null })),
];

/** Whether a cord came or went with a Switch's sockets: deciding another way, or an option more or less, has other sockets (cords/switch-rules.js). */
const ownCord = ({ id, f }, c) => (c.from === id || c.to === id) && f.some(([k]) => k === 'by' || k === 'ways');

/** Whether a step is about this card and nothing else: what's in it or its settings, not where it stands or how it looks. id: its own. */
export function onlyOf(step, id) {
  if (step.far || step.tidy || step.parts.length > 1) return false;
  if (step.words) return step.words.card === id && !(step.words.cards?.length > 1);
  const d = step.parts[0]?.d;
  return (
    !!d &&
    d.set.length === 1 &&
    d.set[0].id === id &&
    !d.name &&
    ![d.added, d.gone, d.hidden, d.look].some((x) => x.length) &&
    [...d.plugged, ...d.pulled].every((c) => ownCord(d.set[0], c)) &&
    asksFor(d).has(id)
  );
}
