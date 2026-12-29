// Fields: a control on a Semantic or a Picture card for a placeholder in its prompt (blanks.js). What's set there is put in the prompt where {{tone}} stands.
// A card's pane keeps them as fields, by the placeholder's name, so they go wherever the card does, and a chain has them with the board closed:
//   { name, kind: 'choice', options, value? }   one of up to 12 texts. Without a value it's the first
//   { name, kind: 'slider', low, high, step, value? }   a number. Without one it's the lowest
//   { name, kind: 'switch', on, off, value? }   one text or the other. off may be empty
//   { name, kind: 'line', value? }   a text of one line
// What comes in through the placeholder's cord goes before its field, and the field before what's written after the colon in the prompt.
// A page isn't needed to read this file: the server fills prompts with it (src/agents/fill-in.js) and checks boards (boards/layout.js).
import { blanksIn, filledIn, goodName, safeBlanks } from './blanks.js';

export const FIELD_KINDS = ['choice', 'slider', 'switch', 'line'];
export const MAX_FIELDS = 12, // a few more than a prompt can show, so that one cut out and pasted back finds its field again
  MAX_OPTIONS = 12,
  MAX_OPTION = 80,
  MAX_WORDS = 200,
  MAX_LINE = 400;
const FAR = 1e6;

/** A text on one line, without what can't be seen. */
const lineOf = (x, most) =>
  typeof x === 'string'
    ? x
        .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
        .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
        .slice(0, most)
    : '';
const trimmed = (x, most) => lineOf(x, most).trim();
const near = (x) => Math.max(-FAR, Math.min(FAR, x));
/** A slider's number on one of its steps. */
const onStep = (f, x) => {
  const n = f.low + Math.round((Math.max(f.low, Math.min(f.high, x)) - f.low) / f.step) * f.step;
  return +Math.min(f.high, n).toFixed(6);
};

/** One field made safe, or null when it can't be one. */
export function safeField(f) {
  if (!f || !goodName(f.name)) return null;
  const { name, kind } = f;
  if (kind === 'choice') {
    const options = [
      ...new Set((Array.isArray(f.options) ? f.options : []).map((o) => trimmed(o, MAX_OPTION)).filter(Boolean)),
    ].slice(0, MAX_OPTIONS);
    if (!options.length) return null;
    return { name, kind, options, ...(options.indexOf(f.value) > 0 ? { value: f.value } : {}) };
  }
  if (kind === 'slider') {
    if (![f.low, f.high].every(Number.isFinite)) return null;
    const low = near(f.low),
      high = near(f.high);
    if (!(high > low)) return null;
    const step = Number.isFinite(f.step) && f.step > 0 ? Math.min(f.step, high - low) : stepFor(low, high),
      its = { name, kind, low, high, step },
      value = Number.isFinite(f.value) ? onStep(its, f.value) : low;
    return { ...its, ...(value === low ? {} : { value }) };
  }
  if (kind === 'switch') {
    const on = trimmed(f.on, MAX_WORDS);
    return on ? { name, kind, on, off: trimmed(f.off, MAX_WORDS), ...(f.value === true ? { value: true } : {}) } : null;
  }
  if (kind === 'line') {
    const value = lineOf(f.value, MAX_LINE);
    return { name, kind, ...(value.trim() ? { value } : {}) };
  }
  return null;
}
/** Whole numbers from 10 on, hundredths of the way under that. */
export const stepFor = (low, high) => (high - low >= 10 ? 1 : +((high - low) / 100).toPrecision(1));

/** A stored or sent list, made safe. */
export function safeFields(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list.slice(0, 40) : []) {
    const f = safeField(x);
    if (f && out.length < MAX_FIELDS && !out.some((o) => o.name === f.name)) out.push(f);
  }
  return out;
}
/** What a field puts in the prompt, or undefined when nothing has been set in it. */
export function saysOf(f) {
  if (!f) return undefined;
  if (f.kind === 'choice') return f.value ?? f.options[0];
  if (f.kind === 'slider') return String(f.value ?? f.low);
  if (f.kind === 'switch') return f.value ? f.on : f.off;
  return f.value?.trim() || undefined;
}
/** All the texts somebody wrote in fields, one under the other, for whoever looks through them before they go anywhere. */
export const wordsOf = (fields) =>
  (fields || [])
    .flatMap((f) => [...(f.options || []), f.on, f.off, f.kind === 'line' ? f.value : ''])
    .filter(Boolean)
    .join('\n');
export const fieldOf = (pane, name) => pane?.fields?.find((f) => f.name === name);
/** The same list with one field changed, added, or with null taken out. Those whose placeholder isn't in the prompt stay, and go when there's no room. */
export function withField(list = [], name, field) {
  const at = list.findIndex((f) => f.name === name);
  if (!field) return list.filter((f) => f.name !== name);
  return at < 0 ? [...list.slice(-(MAX_FIELDS - 1)), field] : list.map((f, i) => (i === at ? field : f));
}
/** A field to begin with. says: what the prompt has after the colon, which it keeps. */
export function newField(name, kind, says = '') {
  const n = Number(says);
  return safeField(
    {
      choice: { name, kind, options: [says || 'First', 'Second'] },
      slider: { name, kind, low: 0, high: Math.max(100, says && Number.isFinite(n) ? n : 0), value: n },
      switch: { name, kind, on: says || 'yes', off: says ? '' : 'no', value: true },
      line: { name, kind, value: says },
    }[kind],
  );
}
/** Placeholders that got another name take their fields along: was and next are the inlets before and after (blanksFor). null when nothing changes. */
export function renamed(fields, was = [], next = []) {
  if (!fields?.length) return null;
  const to = new Map(
    was.flatMap((b) => {
      const n = next.find((x) => x.port === b.port)?.name;
      return n && n !== b.name && !next.some((x) => x.name === b.name) ? [[b.name, n]] : [];
    }),
  );
  if (!fields.some((f) => to.has(f.name))) return null;
  const moved = fields.map((f) => (to.has(f.name) ? { ...f, name: to.get(f.name) } : f));
  return safeFields([...moved.filter((f) => [...to.values()].includes(f.name)), ...moved]);
}
/** The placeholders of a prompt that nothing fills: no cord, no field, nothing after the colon. plugged(name). */
export const lacking = (text, pane, plugged) => [
  ...new Set(
    blanksIn(text)
      .filter((b) => b.otherwise === undefined && !plugged(b.name) && saysOf(fieldOf(pane, b.name)) === undefined)
      .map((b) => b.name),
  ),
];
/** A prompt with its placeholders filled. came(name): the text that came in by its cord, or ''. Answers { ask, lacks }, lacks being the first one with nothing. */
export function filledWith(text, pane, came) {
  let lacks = null;
  const ask = filledIn(text, (name) => {
    const says =
      came(name) ||
      (saysOf(fieldOf(pane, name)) ??
        blanksIn(text).find((b) => b.name === name && b.otherwise !== undefined)?.otherwise);
    if (says === undefined) lacks ??= name;
    return says ?? '';
  }).trim();
  return { ask, lacks };
}

// On a stack's front (boards/front.js) a slider and a line stand as they do there: a number from 0 to 1, and a text. A front has nothing for the other two.
/** What it is on a front: 'number', 'text' or null. No field is a text, as the placeholder is without one. */
export const onFront = (f) => (!f || f.kind === 'line' ? 'text' : f.kind === 'slider' ? 'number' : null);
export const readField = (f) =>
  f.kind === 'slider'
    ? { value: ((f.value ?? f.low) - f.low) / (f.high - f.low), says: saysOf(f) }
    : { value: f.kind === 'line' ? (f.value ?? '') : (saysOf(f) ?? ''), long: MAX_LINE };
/** The same for a placeholder, whether it has a field or not. text: the prompt. */
export const readBlank = (pane, name, text) =>
  fieldOf(pane, name)
    ? readField(fieldOf(pane, name))
    : { value: blanksIn(text).find((b) => b.name === name)?.otherwise ?? '', long: 200 };
export const writtenField = (fields, f, value) =>
  withField(fields, f.name, safeField({ ...f, value: f.kind === 'slider' ? f.low + value * (f.high - f.low) : value }));

// ---------- how the card is arranged ----------
// arrange, on the same two cards: { ask: 'top', text: 'small' | 'large', hides: ['past', …] }. Only how it looks. Whether the prompt is open is folded.
/** The buttons that can be put away. Never Run, Stop, who answers, what it costs or what goes out. */
export const HIDES = {
  ai: { evolve: 'Evolve', past: 'Content version history', pin: 'Pin', note: 'Keep as a note' },
  paint: { past: 'Content version history', pin: 'Pin', down: 'Download' },
};
export function safeArrange(p) {
  const a = p.arrange,
    can = HIDES[p.app];
  if (!can || !a || typeof a !== 'object') return null;
  const hides = Object.keys(can).filter((k) => Array.isArray(a.hides) && a.hides.includes(k)),
    out = {
      ...(a.ask === 'top' ? { ask: 'top' } : {}),
      ...(p.app === 'ai' && ['small', 'large'].includes(a.text) ? { text: a.text } : {}),
      ...(hides.length ? { hides } : {}),
    };
  return Object.keys(out).length ? out : null;
}

// ---------- on the board ----------
const HAVE = ['ai', 'paint'];
/** What the board keeps of all this for one card. */
export function cardFields(p) {
  if (!HAVE.includes(p.app)) return {};
  const blanks = safeBlanks(p.blanks),
    fields = safeFields(p.fields),
    arrange = safeArrange(p);
  return {
    ...(blanks.length ? { blanks } : {}),
    ...(fields.length ? { fields } : {}),
    ...(arrange ? { arrange } : {}),
  };
}
/** A page from before v91 doesn't know of it, so what it sends keeps what's stored. A Picture card's inlets were new then too. */
export function keepFields(sent, stored) {
  const had = new Map(
    (stored.panes || [])
      .filter((p) => HAVE.includes(p.app))
      .map((p) => [
        p.id,
        Object.fromEntries(
          ['fields', 'arrange', ...(p.app === 'paint' ? ['blanks'] : [])].filter((k) => p[k]).map((k) => [k, p[k]]),
        ),
      ])
      .filter(([, its]) => Object.keys(its).length),
  );
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  return {
    ...sent,
    panes: sent.panes.map((p) => (HAVE.includes(p?.app) && had.has(p.id) ? { ...p, ...had.get(p.id) } : p)),
  };
}
