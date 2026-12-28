// The yeses that only this browser has: which version of a card's code opens here, and in which notes a card may tick boxes. No server knows of them,
// so the list of what's allowed (agents/allowed.js) reads them here, and other browsers have their own.
import { api } from '../shared/api.js';

const OK = 'hetu-made-ok:',
  TICKS = 'hetu-made-ticks:';
/** Where a yes to a version of an artifact is kept. times: how often they took back their yes to it: one is for that count only. */
export const okKey = (made, version, times) => `${OK}${made}:${version}${times ? `:${times}` : ''}`;
/** Where it's kept which notes a card may tick boxes in: { stamp, notes }. */
export const tickKey = (id) => `${TICKS}${id}`;

/** Those that count: [{ kind: 'opens', id: the artifact, by: '1' they pressed yes, 't' its agent was trusted } or { kind: 'ticks', id: the card, n }]. backs: { artifact: times }. */
export function yesesHere(disk, backs = {}) {
  const opens = new Map(),
    ticks = [];
  for (let i = 0; i < disk.length; i++) {
    const k = disk.key(i);
    if (k.startsWith(OK)) {
      const [made, version] = k.slice(OK.length).split(':');
      if (k === okKey(made, version, backs[made]) && opens.get(made) !== '1') opens.set(made, disk.getItem(k));
    } else if (k.startsWith(TICKS))
      try {
        const n = JSON.parse(disk.getItem(k)).notes.length;
        if (n) ticks.push({ kind: 'ticks', id: k.slice(TICKS.length), n });
      } catch {}
  }
  return [...[...opens].map(([id, by]) => ({ kind: 'opens', id, by })), ...ticks];
}

const get = async (path, more) => {
  const r = await api(`/desk/api/made${path}`, more);
  return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
};
/** The same, with how often each was taken back as the server has it now. Null when that can't be asked. */
export async function readHere() {
  try {
    const r = await get('/backs');
    return r.ok ? yesesHere(localStorage, r.backs) : null;
  } catch {
    return null;
  }
}
/** What the page itself goes by, as the server has it now: { backs, trusts }. */
export async function readLive() {
  const [b, t] = await Promise.all([get('/backs').catch(() => ({})), get('/trust').catch(() => ({}))]);
  return { backs: b.backs, trusts: t.trusts };
}
/** End one of them. For code that's the same as in Access: it ends in their other browsers too, with the card's yeses for sites and keys. Answers what went wrong, or ''. */
export async function endHere({ kind, id }) {
  const WRONG = 'That didn’t work. Try again.';
  try {
    if (kind === 'ticks') return localStorage.removeItem(tickKey(id)) || '';
    const a = await get(`/${id}`);
    if (!a.ok) return a.error || WRONG;
    const r = await get(`/${id}/back`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stamp: a.stamp }),
    });
    return r.ok ? '' : r.error || WRONG;
  } catch {
    return 'You seem to be offline, so nothing changed.';
  }
}
