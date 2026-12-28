// A schema: the shape some data should have, stated by the code that writes or reads it, as a small part of JSON Schema. What a card saves is stated in its code, in a script of
// the type hetu/saves. To compare, it becomes a shape (fits.js), the same as one learned from the data itself. The server uses it too (src/custom/made-saves.js, made-tools.js).
import { shapeOf, differs, byName, few, NAMES, DEEP } from './fits.js';

const LONGEST = 4000, // characters, written down
  TYPES = {
    string: 'text',
    number: 'number',
    integer: 'number',
    boolean: 'yes or no',
    array: 'list',
    object: 'group',
    null: 'nothing',
  },
  WORDS = ['type', 'properties', 'required', 'items', 'additionalProperties', 'enum', 'title', 'description'],
  KIND = /^(?=.{1,24}$)[a-z][a-z0-9-]*( [a-z0-9-]+)?$/;
const isGroup = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/** What's wrong with a schema, in words for whoever wrote it, or ''. */
function troubleIn(schema) {
  let names = 0;
  const look = (s, at, deep) => {
    if (!isGroup(s)) return `${at} has to be a group, like { "type": "string" }.`;
    const odd = Object.keys(s).find((k) => !WORDS.includes(k));
    if (odd) return `${at} has “${odd.slice(0, 40)}”. A schema here takes only ${WORDS.join(', ')}.`;
    const types = [s.type ?? []].flat();
    if (types.some((t) => typeof t !== 'string' || !Object.hasOwn(TYPES, t)))
      return `${at}: type is one or more of ${Object.keys(TYPES).join(', ')}.`;
    if (deep > DEEP && (s.properties || s.items)) return `${at} is too deep: ${DEEP} levels at most.`;
    if (s.required !== undefined && !(Array.isArray(s.required) && s.required.every((k) => typeof k === 'string')))
      return `${at}: required is a list of names.`;
    if (s.properties !== undefined && !isGroup(s.properties)) return `${at}: properties is a group.`;
    const lost = (s.required || []).find((k) => !Object.hasOwn(s.properties || {}, k));
    if (lost !== undefined) return `${at}: “${lost.slice(0, 40)}” is required, and isn’t in properties.`;
    // A learned shape keeps no such names, so a stated one with them would never be the same.
    const all = Object.keys(s.properties || {}),
      no = all.find((k) => byName([k]));
    if (no !== undefined || byName(all))
      return `${at}: ${no === undefined ? 'more than 24 names in one group are' : `“${no.slice(0, 40)}” is`} taken for things listed by name, not for names of the code’s own. Say what they hold with additionalProperties.`;
    for (const [k, x] of Object.entries(s.properties || {})) {
      if (++names > NAMES) return `A schema has ${NAMES} names at most.`;
      const no = look(x, at === 'It' ? `“${k}”` : `${at} › “${k}”`, deep + 1);
      if (no) return no;
    }
    if (s.items !== undefined) {
      const no = look(s.items, `${at}, its items`, deep + 1);
      if (no) return no;
    }
    return isGroup(s.additionalProperties)
      ? look(s.additionalProperties, `${at}, its additionalProperties`, deep + 1)
      : '';
  };
  return tooLong(schema) ? `A schema has ${LONGEST} characters at most.` : look(schema, 'It', 0);
}
/** One nested thousands deep can't even be written down. */
function tooLong(schema) {
  try {
    return JSON.stringify(schema ?? null).length > LONGEST;
  } catch {
    return true;
  }
}

/** A schema somebody wrote: { schema }, or { problem }, in words for whoever wrote it. */
export function readSchema(schema) {
  const problem = troubleIn(schema);
  return problem ? { problem } : { schema };
}
/** A schema as a shape. A name that isn't required isn't always there. */
export function shapeOfSchema(s, deep = 0) {
  const types = [s.type ?? (s.properties ? 'object' : s.items ? 'array' : [])].flat(),
    k = types.length ? [...new Set(types.map((t) => TYPES[t]))] : [...new Set(Object.values(TYPES))],
    out = { k };
  if (deep >= DEEP) return k.includes('list') || k.includes('group') ? { ...out, x: true } : out;
  if (s.items) out.i = shapeOfSchema(s.items, deep + 1);
  if (s.properties) {
    out.n = Object.create(null);
    for (const [name, x] of Object.entries(s.properties))
      out.n[name] = { ...shapeOfSchema(x, deep + 1), ...(s.required?.includes(name) ? {} : { o: true }) };
    if (s.additionalProperties) out.x = true;
  } else if (isGroup(s.additionalProperties)) {
    out.m = true;
    out.i ||= shapeOfSchema(s.additionalProperties, deep + 1);
  }
  return out;
}

const SAVES = /<script\b[^>]{0,200}\btype\s*=\s*["']?hetu\/saves\b[^>]{0,200}>/i,
  CONVERTS = /\bhetu\s*\.\s*convert\s*\(/;
/** The text of that script, or undefined. The code can be long and anything, so it's read once and not matched as a whole. */
function textIn(code) {
  const m = SAVES.exec(code);
  if (!m) return undefined;
  const from = m.index + m[0].length,
    most = LONGEST * 4,
    text = code.slice(from, from + most),
    end = text.search(/<\/script/i);
  return end < 0 ? (text.length < most ? '' : text) : text.slice(0, end);
}
/** What a card's code says it saves: { kind, schema, shape, converts }, { problem } when that can't be used, or null when it says nothing. converts: whether it can turn older data into this. */
export function statedIn(code) {
  const text = textIn(String(code ?? ''));
  if (text === undefined) return null;
  if (text.trim().length > LONGEST)
    return { problem: `The script of the type hetu/saves has ${LONGEST} characters at most, spaces included.` };
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    return { problem: 'The script of the type hetu/saves isn’t JSON.' };
  }
  if (!isGroup(x) || !isGroup(x.schema))
    return { problem: 'The script of the type hetu/saves holds { "kind": "my card", "schema": { … } }.' };
  if (x.kind !== undefined && !(typeof x.kind === 'string' && KIND.test(x.kind)))
    return { problem: 'hetu/saves: kind is a word or two in small letters, up to 24 characters.' };
  const { problem } = readSchema(x.schema);
  if (problem) return { problem: `hetu/saves: ${problem}` };
  return { kind: x.kind || '', schema: x.schema, shape: shapeOfSchema(x.schema), converts: CONVERTS.test(code) };
}

/** What a card saved, without what Hetu wraps round it when a page from elsewhere uses localStorage (made-frame.js). */
const own = (state) => (isGroup(state) && isGroup(state['hetu:kept']) ? (state['hetu:kept'].value ?? null) : state);
/** What of some saved data doesn't fit what the code states: { kinds, gone, more, other }, or null when it fits or nothing is stated. kind: what the code that saved it called it, '' when nobody
 *  knows. other: it was called something else, so it can mean something else in the same shape. */
export function misfit(stated, state, kind = '') {
  const data = own(state);
  if (!stated?.shape || data === null || data === undefined) return null;
  const d = differs(stated.shape, shapeOf(data), true),
    other = !!kind && !!stated.kind && kind !== stated.kind;
  return d.kinds.length || d.gone.length || other ? { ...d, ...(other ? { other } : {}) } : null;
}
/** The same in words, for the code's own author: only names that the schema states. */
export const misfitWords = (d) =>
  [
    ...d.kinds
      .slice(0, 3)
      .map((x) => `${x.name ? `“${x.name}”` : 'all of it'} is ${x.now.join(' or ')} there, not ${x.was.join(' or ')}`),
    d.gone.length ? `${few(d.gone)} ${d.gone.length === 1 ? 'is' : 'are'} missing` : '',
    d.other ? 'it was saved as another kind' : '',
  ]
    .filter(Boolean)
    .join(', ');
