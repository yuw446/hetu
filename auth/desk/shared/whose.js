// Whose boards this page has open, said with everything it asks of Hetu. All tabs of a browser share one sign-in, so another tab may open the other
// profile, or sign in as someone else, while this page still has the first one's boards. The server then answers 409 and does nothing
// (src/routes/api.js), and this page keeps what wasn't sent on this device, under whose it is, and loads again.
//
// It's a mark that the server gave with the boards. The server only compares it, and never opens a profile because of it.
import { api } from './api.js';

const HEAD = 'x-hetu-whose';

let mine = '',
  gone = false,
  leave = () => {},
  line = null;
const keeps = new Set(); // what saves something that's still being written

/** The same address with the mark in it, for what takes no headers. */
function marked(what) {
  const url = new URL(what, location.href);
  if (!mine || url.origin !== location.origin || !url.pathname.startsWith('/desk/api/')) return what;
  url.searchParams.set('whose', mine);
  return url.href;
}
function another() {
  if (gone) return;
  gone = true;
  leave();
}

/** save(): sends what this part of the page hasn't sent yet. It's asked before another profile opens, in every tab. Answers how to take it back. */
export function keepWith(save) {
  keeps.add(save);
  return () => keeps.delete(save);
}
/** Answers whether everything was saved. */
const keepAll = () =>
  Promise.race([
    Promise.allSettled([...keeps].map(async (save) => save())).then((all) =>
      all.every((x) => x.status === 'fulfilled'),
    ),
    new Promise((go) => {
      setTimeout(() => go(false), MOST);
    }),
  ]);

// ---------- before another profile opens, the other tabs save what's theirs: afterwards they can't ----------
const HEARD = 250, // ms for the other tabs to say they're there
  MOST = 4000; // and for them to be done
let waits = null;
async function answer(id) {
  const tab = Math.random();
  line.postMessage({ id, tab, busy: true });
  const saved = await keepAll();
  line.postMessage({ id, tab, busy: false, saved });
}
/** Answers whether every tab said it saved everything. */
function othersKeep() {
  if (!line) return true;
  const id = Math.random(),
    busy = new Set();
  return new Promise((done) => {
    let heard = false,
      good = true;
    const look = () => heard && !busy.size && done(good);
    waits = (m) => {
      if (m?.id !== id) return;
      if (m.busy) busy.add(m.tab);
      else {
        busy.delete(m.tab);
        if (!m.saved) good = false;
      }
      look();
    };
    setTimeout(() => {
      heard = true;
      look();
    }, HEARD);
    setTimeout(() => done(false), MOST);
    line.postMessage({ ask: 'keep', id });
  }).finally(() => {
    waits = null;
  });
}
/** Open the other profile in this browser: 'work' or 'personal'. The page loads again, and the other tabs once it has. Answers false when it couldn't. */
export const openProfile = async (open) => (await changeProfile({ open })).ok;
/** The same for whatever the server takes about it (src/routes/api/profile.js). whole: only once everything is saved, since what's on this device goes.
 *  Answers { ok, error, cancelled }. */
export async function changeProfile(what, { whole = false } = {}) {
  const saved = await Promise.all([keepAll(), othersKeep()]);
  if (whole && !saved.every(Boolean))
    return { ok: false, error: 'Something here or in another tab isn’t saved yet. Try again in a moment.' };
  const r = await api('/desk/api/profile', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(what),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (gone) return { ok: true }; // another tab was first, and this one is loading already
  if (!r?.ok) return { ok: false, ...(await r?.json().catch(() => ({}))) };
  another();
  return { ok: true };
}

/** Everything on the page asks through these, also what's written later and doesn't know of it. */
function wrap() {
  const plain = window.fetch.bind(window);
  window.fetch = async (what, how = {}) => {
    const url = new URL(what instanceof Request ? what.url : what, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/desk/api/')) return plain(what, how);
    if (gone) throw new Error('Another profile is open in this browser.');
    const headers = new Headers(how.headers || (what instanceof Request ? what.headers : undefined));
    headers.set(HEAD, mine);
    const r = await plain(what, { ...how, headers });
    if (r.status === 409 && r.headers.get(HEAD) === 'another') another();
    return r;
  };
  const Stream = window.EventSource;
  window.EventSource = class extends Stream {
    constructor(what, how) {
      super(marked(what), how);
    }
  };
  const beacon = navigator.sendBeacon?.bind(navigator);
  if (beacon) navigator.sendBeacon = (what, data) => beacon(marked(what), data);
  const { open } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, what, ...rest) {
    return open.call(this, method, marked(what), ...rest);
  };
}

/** mark: what the server gave with the boards, or what was kept with them. told: whether the server said so just now. away(): keep what isn't
 *  saved, and load the page again. */
export function beginWhose(mark, { told, away }) {
  if (!mark || mine) return;
  mine = mark;
  leave = away;
  wrap();
  if (typeof BroadcastChannel === 'undefined') return;
  // The other tabs hear at once which one is open now. A page that opened from this device's copy doesn't know, so it only listens.
  line = new BroadcastChannel('hetu-whose');
  line.onmessage = ({ data }) => {
    if (typeof data === 'string') {
      if (data !== mine) another();
    } else if (data?.ask === 'keep') answer(data.id);
    else waits?.(data);
  };
  if (told) line.postMessage(mine);
}
