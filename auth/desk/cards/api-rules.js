// What an API call card (api-call.js, and src/cards/api-calls.js on the server) asks of a service, and how what comes in is put into it.
// No page in here, so the server and tests read it too.
//
// The address and the JSON it sends may have placeholders, written as in a prompt (../agents/blanks.js): {{city}}, or {{city: Berlin}}. What's put in can't break out of
// its place: in an address it's percent-encoded, slashes and all, and in JSON it's written as a JSON text. So it never picks the site, the path's shape or another field.
import { blanksIn, blanksFor, safeBlanks } from '../agents/blanks.js';

/** What it can do, by method. changes: it can change something at the other end. */
export const DOES = {
  GET: { name: 'Read', changes: false },
  POST: { name: 'Send', changes: true },
  PUT: { name: 'Change', changes: true },
  PATCH: { name: 'Change a part', changes: true },
  DELETE: { name: 'Delete', changes: true },
};
export const LIMITS = { address: 2000, body: 20_000, picks: 5, heads: 5, choices: 20, day: 100, mostDay: 500 };
/** The headers a card may set. Any other is Hetu's own, carries a sign-in, or isn't known to be harmless. */
export const HEADS = [
  'accept',
  'accept-language',
  'prefer',
  'api-version',
  'x-api-version',
  'x-github-api-version',
  'notion-version',
  'anthropic-version',
  'stripe-version',
];
export const PICK_PORT = /^p[1-5]$/;
/** A part of an address with a name like this holds a secret, so it belongs in API keys. */
const SECRET =
  /(^|[_.-])(api[_-]?key|key|token|secret|password|passwd|pwd|auth|authorization|signature|sig|credential)s?$/i;
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const INSIDE = /\.(local|localhost|internal|ts\.net|home\.arpa)$/;
const line = (v, most) =>
  String(v ?? '')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, most);

/** Text with each placeholder swapped for a plain word that isn't in it: { text, marks: [{ mark, name }] }. */
function marked(text) {
  let stem = 'hetublank';
  while (text.toLowerCase().includes(stem)) stem += 'z';
  let out = '',
    at = 0;
  const marks = [];
  for (const b of blanksIn(text)) {
    const mark = `${stem}${marks.length}x`;
    marks.push({ mark, name: b.name, from: b.from });
    out += text.slice(at, b.from) + mark;
    at = b.to;
  }
  return { text: out + text.slice(at), marks, stem };
}

/** An address as typed: { host, path, marks }, the path with marks for its placeholders, or { error }. */
export function readAt(typed) {
  const said = String(typed ?? '').trim();
  if (!said) return { error: 'Type the address first.' };
  if (said.length > LIMITS.address) return { error: `An address has at most ${LIMITS.address} characters.` };
  if (/^http:/i.test(said)) return { error: 'The address has to start with https://.' };
  const { text, marks, stem } = marked(said.replace(/^https:\/\//i, ''));
  if (/\{\{|\}\}/.test(text)) return { error: 'A placeholder looks like {{city}}, and a card has six at most.' };
  if (/[\s\\\p{Cc}\p{Cf}]/u.test(text)) return { error: 'An address has no spaces in it.' };
  const [name] = text.split(/[/?#]/);
  if (name.toLowerCase().includes(stem)) return { error: 'The site’s name can’t have a placeholder in it.' };
  if (text.includes('#')) return { error: 'Leave out the # and what follows it. Services don’t get that part.' };
  let u = null;
  try {
    u = new URL(`https://${text}`);
  } catch {}
  if (u && (u.username || u.password || name.includes('@')))
    return { error: 'Leave out the name and password in front of the @.' };
  if (u?.port || /:\d*$/.test(name)) return { error: 'Hetu can’t ask an address with a port number in it.' };
  const host = u ? u.hostname.replace(/\.$/, '') : '';
  if (!HOST.test(host) || INSIDE.test(host)) return { error: 'The address should look like api.example.com/v1/…' };
  for (const [k, v] of u.searchParams)
    if (v && SECRET.test(k))
      return { error: `“${line(k, 30)}” looks like a secret. Keep it as a key in Settings, API keys.`, secret: true };
  return { host, path: u.pathname + u.search, marks };
}

/** JSON with placeholders, as typed: { text, marks: [{ mark, name, bare }] }, or { error }. bare: it stands for a whole value, not inside a text. */
function readBody(typed) {
  const { text, marks } = marked(String(typed ?? ''));
  let out = '',
    quoted = false,
    escaped = false;
  for (let i = 0; i < text.length; i++) {
    const m = marks.find((x) => text.startsWith(x.mark, i));
    if (m) {
      m.bare = !quoted;
      out += quoted ? m.mark : `"${m.mark}"`;
      i += m.mark.length - 1;
      escaped = false;
      continue;
    }
    const c = text[i];
    out += c;
    if (escaped) escaped = false;
    else if (c === '\\') escaped = quoted;
    else if (c === '"') quoted = !quoted;
  }
  let is;
  try {
    is = JSON.parse(out);
  } catch {
    return { error: 'What it sends isn’t JSON yet. A text goes in "quotes", and names too.' };
  }
  let no = '';
  const has = (s) => marks.some((m) => s.includes(m.mark));
  const look = (v, depth) => {
    if (depth > 20) no ||= 'What it sends has too many layers.';
    else if (typeof v === 'number' && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))))
      no ||= 'A number in what it sends is too long. Put it in "quotes".';
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (!Array.isArray(v) && has(k)) no ||= 'A placeholder can stand for a value, not for a name.';
        look(x, depth + 1);
      }
  };
  look(is, 0);
  return no ? { error: no } : { is, marks };
}

const NUMBER = /^-?\d{1,15}(\.\d{1,15})?$/;
const digits = (s) => s.replace(/\D/g, '').length;
/** What's wrong with a value for a placeholder, or ''. fill: { is, of } as the card has it. */
export function wrongFill(name, value, fill) {
  if (value.isWellFormed?.() === false) return `What came in for “${name}” has a broken character in it.`;
  if (fill?.is === 'number' && !(NUMBER.test(value) && digits(value) <= 15))
    return `“${name}” takes a number, and something else came in.`;
  if (fill?.is === 'one' && !fill.of.includes(value))
    return `“${name}” takes one of its list, and something else came in.`;
  return '';
}

/** All of a card's placeholders, by name: [{ name, otherwise }]. */
export function blanksOf(p) {
  const all = new Map();
  for (const text of [p?.at, takesBody(p) ? p.sends : ''])
    for (const b of blanksIn(text || '')) if (all.get(b.name) === undefined) all.set(b.name, b.otherwise);
  return [...all].map(([name, otherwise]) => ({ name, otherwise }));
}
export const takesBody = (p) => ['POST', 'PUT', 'PATCH'].includes(p?.does);
export const changes = (p) => DOES[p?.does]?.changes !== false;
/** Which inlet each placeholder has, going by which it had. */
export const inletsFor = (p) =>
  blanksFor(
    blanksOf(p)
      .map((b) => `{{${b.name}}}`)
      .join(''),
    p.blanks || [],
  );

/** What's wrong with how a card is set up, or ''. */
export function wrongSetup(p) {
  const at = readAt(p.at);
  if (at.error) return at.error;
  if (blanksOf(p).length > 6) return 'A card has six placeholders at most.';
  if (takesBody(p) && p.sends?.trim()) return readBody(p.sends).error || '';
  return '';
}

/** The request with everything put in: { host, method, path, headers, body }, or { error }. values: Map(name → text). */
export function requestOf(p, values) {
  const no = wrongSetup(p);
  if (no) return { error: no };
  for (const { name } of blanksOf(p)) {
    const v = values.get(name);
    if (typeof v !== 'string') return { error: `Nothing has come in for “${name}” yet.` };
    const wrong = wrongFill(
      name,
      v,
      p.fills?.find((f) => f.name === name),
    );
    if (wrong) return { error: wrong };
  }
  const { host, path: bare, marks } = readAt(p.at);
  const path = inPlace(bare, marks, (name) => encodeURIComponent(values.get(name)));
  if (path.length > LIMITS.address)
    return { error: `With what came in, the address is over ${LIMITS.address} characters.` };
  // A lone dot or two would climb out of its folder, in the address or at the other end.
  const [folders] = path.split('?');
  if (marks.length && folders.split('/').some((x) => /^(\.|%2e){1,2}$/i.test(x)))
    return { error: 'What came in would lead to another part of the site.' };
  const u = new URL(path, `https://${host}`);
  if (u.host !== host || u.pathname + u.search !== path)
    return { error: 'With what came in, the address can’t be read.' };
  const headers = { accept: 'application/json', ...Object.fromEntries((p.heads || []).map((h) => [h.name, h.value])) };
  let body;
  if (takesBody(p) && p.sends?.trim()) {
    const b = readBody(p.sends);
    const filled = (v) => {
      if (typeof v === 'string') {
        const whole = b.marks.find((m) => m.bare && m.mark === v);
        if (!whole)
          return b.marks.some((m) => v.includes(m.mark)) ? inPlace(v, b.marks, (name) => values.get(name)) : v;
        const got = values.get(whole.name);
        return NUMBER.test(got) && String(Number(got)) === got ? Number(got) : got;
      }
      if (Array.isArray(v)) return v.map(filled);
      return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, filled(x)])) : v;
    };
    body = JSON.stringify(filled(b.is));
    if (new TextEncoder().encode(body).length > LIMITS.body)
      return { error: `That’s too much to send: ${LIMITS.body / 1000} KB at most.` };
    headers['content-type'] = 'application/json';
  }
  return { host, method: p.does, path, headers, body };
}
/** A text with its marks swapped once, left to right: a mark that a value happens to spell stays a word. */
function inPlace(text, marks, put) {
  let out = '',
    i = 0;
  while (i < text.length) {
    const m = marks.find((x) => text.startsWith(x.mark, i));
    out += m ? put(m.name) : text[i];
    i += m ? m.mark.length : 1;
  }
  return out;
}

// ---------- what comes back ----------
const MOST = { depth: 40, parts: 50_000 };
/** JSON from outside, read only when it isn't built to fill the memory: { is }, or { error }. */
export function readAnswer(text) {
  let depth = 0,
    parts = 0,
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (quoted) {
      if (c === 92) i++;
      else if (c === 34) quoted = false;
    } else if (c === 34) quoted = true;
    else if (c === 123 || c === 91) {
      if (++depth > MOST.depth) return { error: 'The answer has too many layers to read.' };
      parts++;
    } else if (c === 125 || c === 93) depth--;
    else if (c === 44) parts++;
    if (parts > MOST.parts) return { error: 'The answer has too many parts to read.' };
  }
  try {
    return { is: JSON.parse(text) };
  } catch {
    return { error: 'The answer isn’t JSON.' };
  }
}
const goodPath = (path) =>
  Array.isArray(path) &&
  path.length > 0 &&
  path.length <= 12 &&
  path.every((k) =>
    typeof k === 'number' ? Number.isInteger(k) && k >= 0 && k < 100_000 : typeof k === 'string' && k.length <= 200,
  );
/** One part of an answer as text, by the way to it, or undefined when there's none. */
export function partAt(is, path) {
  let v = is;
  for (const k of path) {
    if (v === null || typeof v !== 'object' || !Object.hasOwn(v, k)) return undefined;
    v = v[k];
  }
  return v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
}
/** The way to a part, for reading: current.temp, rows[0].name. */
export const saidPath = (path) =>
  path.map((k, i) => (typeof k === 'number' ? `[${k}]` : `${i ? '.' : ''}${line(k, 40)}`)).join('');

/** Whether this part of an answer only says what the others are counted in, as current_units does in some. */
const isUnits = (path) => path.slice(0, -1).some((k) => /units?$/i.test(k));
/** The parts of an answer under what they're in: [{ of, rows }], as they came, but those that only name units last. */
export function grouped(rows) {
  const all = new Map();
  for (const r of rows) {
    const of = saidPath(r.path.slice(0, -1));
    if (!all.has(of)) all.set(of, { of, rows: [], units: isUnits(r.path) });
    all.get(of).rows.push(r);
  }
  return [...all.values()].sort((a, b) => a.units - b.units).map(({ of, rows }) => ({ of, rows }));
}
/** What a part is called on its outlet: its own name, with what it's in when that's taken, or a number after it. */
export function pickName(path, picks = []) {
  const last = [...path].reverse().find((k) => typeof k === 'string') || saidPath(path),
    own = isUnits(path) ? `${last.slice(0, 21)} unit` : last.slice(0, 26),
    taken = (n) => picks.some((k) => k.name === n),
    whole = saidPath(path);
  if (!taken(own)) return own;
  if (whole.length <= 26 && !taken(whole)) return whole;
  let n = 2;
  while (taken(`${own} ${n}`)) n++;
  return `${own} ${n}`;
}

// ---------- as the board keeps it ----------
/** An API call card's own fields, made safe (layout.js). */
export function apiFields(p) {
  const does = Object.hasOwn(DOES, p.does ?? '') ? p.does : 'GET',
    at = typeof p.at === 'string' ? p.at.slice(0, LIMITS.address) : '',
    sends = typeof p.sends === 'string' ? p.sends.slice(0, LIMITS.body) : '';
  const blanks = safeBlanks(p.blanks),
    seen = new Set(),
    fills = [],
    heads = [],
    picks = [];
  for (const f of Array.isArray(p.fills) ? p.fills.slice(0, 20) : []) {
    if (!f || typeof f.name !== 'string' || seen.has(f.name) || !blanks.some((b) => b.name === f.name)) continue;
    const of = f.is === 'one' && Array.isArray(f.of) ? f.of.slice(0, LIMITS.choices).map((x) => line(x, 60)) : [];
    if (f.is !== 'number' && !of.some(Boolean)) continue;
    seen.add(f.name);
    fills.push(
      f.is === 'number'
        ? { name: f.name, is: 'number' }
        : { name: f.name, is: 'one', of: [...new Set(of.filter(Boolean))] },
    );
  }
  for (const h of Array.isArray(p.heads) ? p.heads.slice(0, 20) : []) {
    const name = String(h?.name ?? '').toLowerCase();
    if (!HEADS.includes(name) || heads.some((x) => x.name === name)) continue;
    if (typeof h.value === 'string' && /^[\x20-\x7e]{1,200}$/.test(h.value)) heads.push({ name, value: h.value });
  }
  for (const x of Array.isArray(p.picks) ? p.picks.slice(0, 20) : []) {
    if (!PICK_PORT.test(x?.port ?? '') || !goodPath(x.path) || picks.some((y) => y.port === x.port)) continue;
    const name = line(x.name, 30) || line(saidPath(x.path), 30);
    if (name && picks.length < LIMITS.picks) picks.push({ port: x.port, name, path: [...x.path] });
  }
  const most = Number(p.most);
  return {
    does,
    ...(at ? { at } : {}),
    ...(sends ? { sends } : {}),
    ...(blanks.length ? { blanks } : {}),
    ...(fills.length ? { fills } : {}),
    ...(heads.length ? { heads } : {}),
    ...(p.keyed === true ? { keyed: true } : {}),
    ...(picks.length ? { picks } : {}),
    ...(Number.isInteger(most) && most >= 1 && most <= LIMITS.mostDay && most !== LIMITS.day ? { most } : {}),
  };
}
/** A page from before version 83 doesn't know these fields, so what it sends of such a card keeps those that are stored (layout.js). */
export function keepCalls(sent, stored) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'api').map((p) => [p.id, apiFields(p)]));
  return had.size && Array.isArray(sent.panes)
    ? { ...sent, panes: sent.panes.map((p) => (p?.app === 'api' && had.has(p.id) ? { ...p, ...had.get(p.id) } : p)) }
    : sent;
}
/** The risks of one request (../agents/risks.js), the hardest to take back first: what it does (its method), and whether it goes on an account of theirs (key). */
export const risksOf = ({ does, key, fills = [], sends = '' }) => [
  ...(does === 'DELETE' ? ['deletes'] : []),
  ...(key ? ['money'] : []),
  ...(!['GET', 'DELETE'].includes(does) || fills.length || sends ? ['sends'] : []),
  'internet',
];
/** The site a card asks, as a list like a custom card's hosts. */
export const hostsAsked = (p) => [readAt(p.at).host].filter(Boolean);
/** The next free outlet for a part of the answer, or ''. */
export const freePick = (picks = []) =>
  [1, 2, 3, 4, 5].map((n) => `p${n}`).find((x) => !picks.some((p) => p.port === x)) || '';
/** What an answer belongs to: another request's isn't this card's any more. */
export const askedKey = (p) => JSON.stringify([p.does, p.at || '', p.sends || '', !!p.keyed, p.heads || []]);
/** The same card with that text written in as what a placeholder has when nothing is plugged in: { at, sends }. '' takes it out. */
export function withOtherwise(p, name, text) {
  const said = line(text, 200).replace(/[{}]/g, ''),
    mark = said ? `{{${name}: ${said}}}` : `{{${name}}}`;
  const put = (t) => {
    let out = '',
      at = 0;
    for (const b of blanksIn(t)) {
      out += t.slice(at, b.from) + (b.name === name ? mark : t.slice(b.from, b.to));
      at = b.to;
    }
    return out + t.slice(at);
  };
  return { at: put(p.at || '') || undefined, sends: put(p.sends || '') || undefined };
}
/** What a card is called before it has a name: the site it asks. */
export const apiTitle = (p) => (readAt(p.at).host || '').replace(/^(api|www)\.(?=[^.]+\.)/, '');
/** Headers as typed, a line each: { heads }, or { error }. */
export function readHeads(typed) {
  const heads = [];
  for (const row of String(typed ?? '').split('\n')) {
    if (!row.trim()) continue;
    const [, name = '', value = ''] = row.match(/^\s*([^:\s]+)\s*:\s*(.*?)\s*$/) || [];
    if (!HEADS.includes(name.toLowerCase()))
      return {
        error: `A card can’t set “${line(name || row, 30)}”. It can set ${HEADS.slice(0, 3).join(', ')} and versions.`,
      };
    if (!/^[\x20-\x7e]{1,200}$/.test(value)) return { error: `“${name}” needs a value in plain letters.` };
    if (heads.length >= LIMITS.heads) return { error: `A card has ${LIMITS.heads} headers at most.` };
    heads.push({ name: name.toLowerCase(), value });
  }
  return { heads };
}
