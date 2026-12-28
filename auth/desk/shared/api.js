// Where the desk's data comes from: Hetu's server, or, for someone who hasn't signed in, this browser (local.js).
// Both answer the same requests with a Response, so the rest of the desk doesn't know which it is. Another place to keep
// things, such as a visitor's own database, would go here too.

/** The open board: no sign-in, and nothing sent to the server (its page's rules don't allow it either, src/system/open.js). Its Semantic
 *  cards ask the AI from the browser (local-ai.js). */
export const OPEN = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-open');

/** The same desk as the page of somebody who works together on a board (src/friends/room.js): it has that one board, keeps nothing, and speaks with friends/visiting.js only. OPEN is on there as well. */
export const WITH = OPEN && document.documentElement.hasAttribute('data-with');

/** Its file, asked for again if it's refused: the page may not fetch it, so each new try is another address. */
const getLocal = (n = 1) =>
  import(n === 1 ? '../boards/local.js' : `../boards/local.js?again=${n}`).catch(async (e) => {
    if (n >= 4) throw e;
    await new Promise((go) => setTimeout(go, 1500 * n));
    return getLocal(n + 1);
  });
const local = WITH
  ? import('../friends/visiting.js').then((m) => m.makeVisiting())
  : OPEN
    ? getLocal().then((m) => m.makeLocal())
    : null;
let asking = null; // one dialog, however many requests need it
/** The server wants to know first that it's really them (src/people/check.js): ask, and send the same again. Something on sensitive cards of several boards asks for each. A time limit it had ran on meanwhile, so it goes without. */
async function sure(r, path, options, again = 4) {
  const { check } = await r.json().catch(() => ({})); // { way, step, of }
  asking ||= import('./parts.js')
    .then((m) => m.get('settings/check.js'))
    .then((m) => m.confirmYou(check))
    .catch(() => false)
    .finally(() => {
      asking = null;
    });
  if (await asking) {
    const next = await fetch(path, { ...options, signal: undefined });
    return next.status === 428 && again > 0 ? sure(next, path, options, again - 1) : next;
  }
  return new Response(
    JSON.stringify({ error: 'Nothing was changed, since it wasn’t confirmed that it’s you.', cancelled: true }),
    { status: 403, headers: { 'content-type': 'application/json' } },
  );
}
export const api = OPEN
  ? async (path, options) => (await local)(path, options)
  : async (path, options) => {
      const r = await fetch(path, options);
      return r.status === 428 ? sure(r, path, options) : r;
    };

const NAMED = 60; // more boards than this would make the address too long
/** The desk as the server has it, and of the boards only these, by id: a page that knows which ones changed doesn't fetch the others again. */
export const stateWith = (ids, options) =>
  api(`/desk/api/state${ids.length > NAMED ? '' : `?boards=${ids.join()}`}`, options);
