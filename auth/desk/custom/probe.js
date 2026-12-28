// What developer mode notes about each custom card while this page is open: how often something goes through its cords, which sites it asks,
// and what went wrong. Counts and sizes, and the last thing on each cord, shortened. Nothing here is saved or sent anywhere, and what a card says
// about itself (its problems, its frames) is only its word. devtools.js draws it.
const PORTS = 64,
  LINES = 60,
  WORDS = 300;
const short = (x, n) => {
  const s = String(x);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};
const KINDS = ['text', 'number', 'trigger', 'picture', 'pictures', 'files', 'midi', 'touch', 'light', 'power', 'value'];
/** What a message on a cord held, in a few words. */
export function wordsOf(kind, value) {
  if (kind === 'trigger') return 'a trigger';
  if (kind === 'picture') return 'a picture';
  if (kind === 'pictures') return value === 1 ? '1 picture' : `${value} pictures`;
  if (kind === 'files') return value === 1 ? '1 file' : `${value} files`;
  if (typeof value === 'number') return String(+value.toFixed(3));
  if (typeof value === 'string')
    return value.trim() ? short(value.trim().replace(/\s+/g, ' ').slice(0, 200), 80) : 'nothing';
  if (value === undefined || value === null) return 'a trigger';
  try {
    return short(JSON.stringify(value), 80);
  } catch {
    return 'something';
  }
}
/** Bytes, as people say them. */
export const sizeOf = (n) =>
  n < 1000 ? `${n} B` : n < 999_500 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const bytes = (s) => new TextEncoder().encode(String(s ?? '')).length;

/** What a card said about a second of its frames, as figures that can be drawn: { work: ms in one frame, frames: a second, longest }, or null. */
export function frameFigures(m) {
  const [ms, frames, longest, per] = ['ms', 'frames', 'longest', 'per'].map((k) => Number(m?.[k]));
  if (![ms, frames, longest, per].every((n) => Number.isFinite(n) && n >= 0) || per < 1) return null;
  return {
    work: frames ? Math.min(ms / frames, 60_000) : 0,
    frames: Math.min(Math.round((frames * 1000) / per), 1000),
    longest: Math.min(longest, 60_000),
  };
}

const MARK = 'hetu:kept'; // as in made-frame.js
/** What a card keeps, by name and size, never what's in it: { total, rows: [{ name, how, size }] }. state: as it's saved. */
export function keptOf(state) {
  const rows = [],
    put = (name, how, value) =>
      rows.push({
        name: short(name, 60),
        how,
        size: typeof value === 'string' ? value.length : JSON.stringify(value).length,
      });
  const s =
    state && typeof state === 'object' && state[MARK] && typeof state[MARK] === 'object'
      ? state[MARK]
      : { value: state };
  if (s.value !== null && s.value !== undefined) put('Its own', 'hetu.save', s.value);
  for (const [k, v] of Object.entries(s.local || {})) put(k, 'localStorage', v);
  for (const [k, v] of Object.entries(s.claude || {})) put(k, 'window.storage', v);
  return { total: state === null || state === undefined ? 0 : JSON.stringify(state).length, rows };
}

export function makeProbe({ now = () => Date.now() } = {}) {
  const cards = new Map();
  const of = (id) => {
    let c = cards.get(id);
    if (!c) cards.set(id, (c = { since: now(), ports: new Map(), sites: new Map(), log: [] }));
    return c;
  };
  function count(id, way, name, kind, value) {
    const c = of(id),
      key = `${way} ${name}`,
      had = c.ports.get(key);
    if (!had && c.ports.size >= PORTS) return;
    const x = had || { way, name: short(name, 40), n: 0 };
    // Only what's needed to say it later: a card may give out something many times a second.
    x.n++;
    x.kind = kind;
    x.value =
      kind === 'picture' || kind === 'trigger'
        ? null
        : kind === 'pictures' || kind === 'files'
          ? (value?.length ?? 0)
          : typeof value === 'string'
            ? value.slice(0, 200)
            : value;
    x.at = now();
    c.ports.set(key, x);
  }
  function note(id, is, text) {
    const { log } = of(id),
      last = log.at(-1),
      says = short(text, WORDS);
    if (last?.is === is && last.text === says) {
      last.n++;
      last.at = now();
      return;
    }
    log.push({ is, text: says, n: 1, at: now() });
    if (log.length > LINES) log.shift();
  }
  return {
    /** Its page starts, afresh: the counts begin again, and what went wrong before stays to be read. */
    start(id) {
      const c = of(id);
      c.since = now();
      c.ports.clear();
      c.sites.clear();
      note(id, 'start', 'It started');
    },
    /** The desk's end of the line to a card, counting what goes in. */
    tap: (id, port) => ({
      postMessage(m, ...more) {
        if (typeof m?.in === 'string') {
          const kind = KINDS.find((k) => k in m) || 'value';
          count(id, 'in', m.in, kind, m[kind]);
        }
        port.postMessage(m, ...more);
      },
      close: () => port.close(),
    }),
    /** Something from the card. */
    heard(id, m) {
      if (typeof m?.out === 'string') count(id, 'out', m.out, m.picture !== undefined ? 'picture' : 'value', m.value);
    },
    problem: (id, text) => note(id, 'problem', text),
    /** It asks a site. Call what this gives with how that went: the answer ({ status, body, base64 }), or { error }. */
    asked(id, host, request) {
      const c = of(id),
        s = c.sites.get(host) || { host, n: 0, sent: 0, got: 0, last: null, ms: 0 },
        from = now();
      c.sites.set(host, s);
      s.n++;
      s.sent +=
        bytes(request.path) + bytes(request.body) + (request.headers ? bytes(JSON.stringify(request.headers)) : 0);
      s.last = null;
      return ({ status, body, base64, error }) => {
        s.ms = now() - from;
        s.last = error ? 'no' : Number(status) || 0;
        if (!error) s.got += base64 ? Math.floor((String(body).length * 3) / 4) : bytes(body);
        if (error) note(id, 'request', `${host}: ${error}`);
        else if (s.last >= 400) note(id, 'request', `${host} answered ${s.last}`);
      };
    },
    /** { since, ports: [{ way, name, n, kind, value, at }], sites: [{ host, n, sent, got, last, ms }], log: [{ is, text, n, at }] } */
    of: (id) => {
      const c = cards.get(id);
      return {
        since: c?.since ?? null,
        ports: [...(c?.ports.values() || [])],
        sites: [...(c?.sites.values() || [])],
        log: [...(c?.log || [])],
      };
    },
  };
}
