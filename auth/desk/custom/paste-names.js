// Pasting what one custom card saved into another, name by name: what one saved under a name goes to the other under the same name. No page in here, only the
// rules, for the server (src/custom/made-paste.js). Hetu's own cards have theirs in boards/paste-rules.js.
import { shapeOf, differs } from './fits.js';

export const BIG = 4000, // characters: more than this is a picture or a font, and comes only when it's ticked
  LONG = 200, // a text longer than this is something written
  MOST = 200; // names in one card
/** Names under which a card keeps which one it is. Two cards with the same would be taken for one, by a Camera for instance. */
const OWN = /^(?:id|uid|uuid|key)$|[a-z]Id$|_id$/;
export const isOwn = (name) => OWN.test(name);
const isGroup = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
/** The names in what a card saved, or null when it isn't kept by name. */
export const namesOf = (state) =>
  isGroup(state) && Object.keys(state).length <= MOST ? Object.keys(state).filter((n) => n !== '__proto__') : null;
const has = (x, n) => isGroup(x) && Object.hasOwn(x, n);

/**
 * How what one custom card saved meets another. alike: they have the same code. For each name: 'same' (it has that already), 'comes', 'kind' (there it's
 * something else, like a text for a number) or 'none' (the other card has nothing by that name, and other code, so it wouldn't know it).
 */
export function meets(state, other, alike) {
  const out = {};
  for (const n of namesOf(state) || []) {
    if (!has(other, n)) out[n] = alike ? 'comes' : 'none';
    else if (JSON.stringify(state[n]) === JSON.stringify(other[n])) out[n] = 'same';
    else out[n] = differs(shapeOf(other[n]), shapeOf(state[n])).kinds.length ? 'kind' : 'comes';
  }
  return out;
}
/** What of a value is said in the window, and whether it's ticked at first: { text, size, why: '' | 'own' | 'big' | 'long' }. */
export function told(name, value) {
  const json = JSON.stringify(value) ?? '',
    size = json.length,
    text =
      typeof value === 'number'
        ? String(Math.round(value * 1000) / 1000)
        : typeof value === 'boolean'
          ? value
            ? 'on'
            : 'off'
          : value === null
            ? 'nothing'
            : Array.isArray(value)
              ? `a list of ${value.length}`
              : isGroup(value)
                ? `${Object.keys(value).length} values`
                : `“${String(value).slice(0, 60)}${value.length > 60 ? '…' : ''}”`;
  const why = isOwn(name) ? 'own' : size > BIG ? 'big' : typeof value === 'string' && value.length > LONG ? 'long' : '';
  return { text, size, why };
}
/** What a card has with these names taken over from another. */
export function joined(state, other, names) {
  const out = isGroup(other) ? { ...other } : {};
  for (const n of names) if (n !== '__proto__' && has(state, n)) out[n] = structuredClone(state[n]);
  return out;
}
