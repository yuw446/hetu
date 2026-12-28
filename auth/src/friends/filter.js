// What a friend's page may hear of a shared card while its owner uses it (shows.js). Everything is made anew from what's named here, so a field or a kind of cord
// that isn't named never goes out, whatever the owner's page sent.
//   - A value counts only for an inlet the card had when it was ticked and that has a cord now, or for a control in the card (`at-…`), and only as that inlet's kind.
//   - What a custom card says it shows (hetu.live) is plain data, small, and a few states at a time. Only the last is kept, for a page that comes later.
//   - Whose card a text came from stays here: it goes without its title. Several texts at one inlet stay several, since a card may read each by itself.
import { UNIT, heldIn } from '../../desk/cards/number-rules.js';
import { safeLight, safeTouch } from '../../desk/cords/signals.js';

export const MAX_SAVED = 16_000, // what hetu.save takes
  MAX_TEXT = 60_000, // of all that arrives at one inlet
  MAX_PARTS = 40,
  MAX_STATE = 1 << 20,
  MAX_HAPPENED = 40,
  MAX_LIVE = 1000, // characters of one state, as desk/custom/live-play.js sends it
  MAX_STATES = 8;
const CONTROL = /^at-[\w-]{1,40}$/,
  MAX_CONTROLS = 60;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** A number, never outside these ends, or null when it's none. */
const within = (n, ends) => (typeof n === 'number' && Number.isFinite(n) ? heldIn(n, ends) : null);
/** A number as an inlet between these ends hears it. place: where between them it is, for the control in the card that shows it. */
function numberFor(n, ends) {
  const number = within(n, ends);
  if (number === null) return null;
  return ends === UNIT ? { number } : { number, place: (number - ends.low) / (ends.high - ends.low) };
}

/** { text }, and { parts: [text] } when several cards gave one. */
function textsOf(m) {
  if (typeof m.text !== 'string') return null;
  const text = m.text.slice(0, MAX_TEXT),
    parts = Array.isArray(m.parts) ? m.parts.filter((x) => typeof x === 'string').slice(0, MAX_PARTS) : [];
  return parts.length > 1 && parts.reduce((n, x) => n + x.length, 0) <= MAX_TEXT ? { text, parts } : { text };
}
/** What an inlet of this kind got, made safe: { number }, { text } or { light }. Null when it's nothing of the kind. */
function heard(type, m, ends) {
  if (!isObject(m)) return null;
  if (type === 'number') return m.number === null ? { number: null } : numberFor(m.number, ends);
  if (type === 'text') return textsOf(m);
  if (type === 'light') {
    if (m.light === null) return { light: null };
    const light = safeLight(m.light);
    return light && { light };
  }
  return null;
}
/** What only happens once, such as a trigger. Null when it's nothing of the kind. */
function happened(type, m) {
  if (!isObject(m)) return null;
  if (type === 'trigger') return m.trigger ? { trigger: true } : null;
  if (type !== 'touch' || !Array.isArray(m.touch)) return null;
  const touch = m.touch.slice(0, 40).map(safeTouch).filter(Boolean);
  return touch.length ? { touch } : null;
}
/** The kind of an inlet of this card, or of a control in it. */
const typeOf = (card, name, m) =>
  card.kinds.get(name) ??
  (card.kind === 'made' && CONTROL.test(name) ? (typeof m?.text === 'string' ? 'text' : 'number') : '');

/** What a card said it shows: [[when, state, whether it jumped there]], the state as text. What isn't that is left out. */
function statesOf(list) {
  return list.slice(-MAX_STATES).flatMap((x) => {
    if (!Array.isArray(x) || !Number.isFinite(x[0]) || typeof x[1] !== 'string' || x[1].length > MAX_LIVE) return [];
    try {
      return [[Math.round(x[0]), JSON.parse(x[1]), ...(x[2] === true ? [true] : [])]];
    } catch {
      return [];
    }
  });
}
/** What the owner's page said of one card: { hears: { inlet: value }, live, saved, value }, without all that isn't named here. Null when nothing is left. */
export function cardNews(card, said) {
  if (!isObject(said)) return null;
  const out = {};
  if (card.kind === 'slider') {
    const value = within(said.value, card.limits || UNIT);
    return value === null ? null : { value };
  }
  if (card.kind !== 'made') return null;
  if (isObject(said.hears)) {
    const hears = Object.entries(said.hears)
      .slice(0, 100)
      .filter(([name]) => CONTROL.test(name) || card.corded.has(name))
      .map(([name, m]) => [name, heard(typeOf(card, name, m), m, card.ends?.get(name) || UNIT)])
      .filter(([, m]) => m);
    if (hears.length) out.hears = Object.fromEntries(hears);
  }
  if (Array.isArray(said.live)) {
    const live = statesOf(said.live);
    if (live.length) out.live = live;
  }
  if (typeof said.saved === 'string' && said.saved.length <= MAX_SAVED)
    try {
      out.saved = JSON.parse(said.saved);
    } catch {}
  return Object.keys(out).length ? out : null;
}
/** What happened once at these cards: [[card, inlet, value]]. find(id): the shared card, or nothing. */
export const eventsOf = (list, find) =>
  (Array.isArray(list) ? list : []).slice(0, MAX_HAPPENED).flatMap((x) => {
    const card = Array.isArray(x) && find(String(x[0])),
      name = String(x?.[1] ?? ''),
      m = card && card.corded.has(name) && happened(card.kinds.get(name), x[2]);
    return m ? [[card.id, name, m]] : [];
  });

/** Take what's new of a card into what's known of it. Answers whether there was room: a card's controls are counted too. */
export function takeIn(state, id, news) {
  const had = state.get(id) || {},
    now = { ...had, ...news, hears: { ...had.hears, ...news.hears } };
  if (news.live) now.live = news.live.slice(-1);
  if (Object.keys(now.hears).length > 100 + MAX_CONTROLS) return false;
  let size = JSON.stringify(now).length;
  for (const [other, x] of state) if (other !== id) size += x.size;
  if (size > MAX_STATE) return false;
  Object.defineProperty(now, 'size', { value: JSON.stringify(now).length }); // not sent along
  state.set(id, now);
  return true;
}
