// What a Browser card makes of what's typed in its address field, for the card (browser.js) and for the server (src/cards/browsers.js).

const NAMED = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+\.?$/i;
/** A web address from what was typed, or '' when it isn't one. "example.org/a" is https; a name and password in it are left out. */
export function addressOf(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!t || /\s/.test(t) || t.length > 2000) return '';
  const said = /^https?:\/\//i.test(t);
  if (!said && /^[a-z][a-z0-9+.-]*:(?!\d+(\/|$))/i.test(t)) return ''; // javascript:, file:, mailto:
  let u;
  try {
    u = new URL(said ? t : `https://${t}`);
  } catch {
    return '';
  }
  if (!said && !NAMED.test(u.hostname) && !/^\d+(\.\d+){3}$/.test(u.hostname)) return ''; // one word is something to search for
  u.username = '';
  u.password = '';
  return u.href;
}
/** Where typing goes: the address, or a search for the words. */
export const destination = (text) =>
  addressOf(text) ||
  (String(text ?? '').trim()
    ? `https://duckduckgo.com/?q=${encodeURIComponent(String(text).trim().slice(0, 500))}`
    : '');
/** An address as the field shows it while nobody types there: without https:// and a lone slash. */
export const shown = (url) =>
  String(url || '')
    .replace(/^https:\/\//, '')
    .replace(/^([^/?#]+)\/$/, '$1');

/**
 * The address to put in a frame. A YouTube video's own page can't be shown elsewhere, but the player made for that can.
 */
export function frameOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const site = u.hostname.replace(/^(www|m|music)\./, '');
  const id =
    site === 'youtu.be'
      ? u.pathname.slice(1)
      : site === 'youtube.com'
        ? u.pathname === '/watch'
          ? u.searchParams.get('v')
          : /^\/(?:shorts|live)\/([^/]+)/.exec(u.pathname)?.[1]
        : '';
  return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube-nocookie.com/embed/${id}` : url;
}

const HOLD = 12,
  REFILL = 1.5,
  GAP = 60; // what's pressed goes in batches: 12 at once, then 1.5 a second (nginx allows 2)
/** What they do, sent in batches and in order. send(events) answers whether they arrived. */
export function makeQueue(send, { now = () => performance.now(), later = setTimeout } = {}) {
  let events = [],
    going = false,
    room = HOLD,
    at = now(),
    last = -1e9;
  function add(e) {
    const p = events.at(-1);
    if (e.type === 'scroll' && p?.type === 'scroll')
      Object.assign(p, { x: e.x, y: e.y, dx: p.dx + e.dx, dy: p.dy + e.dy });
    else if (e.type === 'move' && p?.type === 'move') Object.assign(p, e);
    else if (e.type === 'text' && p?.type === 'text') p.text += e.text;
    else events.push(e);
    go();
  }
  async function go() {
    if (going || !events.length) return;
    going = true;
    const t = now();
    room = Math.min(HOLD, room + ((t - at) / 1000) * REFILL);
    at = t;
    const wait = Math.ceil(Math.max(GAP - (t - last), room < 1 ? ((1 - room) / REFILL) * 1000 : 0)); // whole ms, or a rounding error waits for nothing, for ever
    if (wait > 0) {
      later(() => {
        going = false;
        go();
      }, wait);
      return;
    }
    room -= 1;
    last = t;
    const batch = events.splice(0, 60);
    try {
      await send(batch);
    } finally {
      going = false;
      go();
    }
  }
  return {
    add,
    clear: () => {
      events = [];
    },
  };
}
