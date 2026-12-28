import { ownId } from '../boards/nest.js';
import { portsOf } from '../cords/patch.js';
import { api, OPEN } from '../shared/api.js';
import { keyboard } from '../settings/safe.js';
import { aboutToChange } from '../boards/changed.js';
// What a custom card keeps, saved a moment later: sent, cleared, and taken back to an older time.

const AT_ONCE = 40_000, // characters that go whole, and bytes of a part: nginx lets 64 KB through at once
  PIECE = 48_000;
let turn = Promise.resolve(); // what's large goes one at a time: the server holds the parts of only a few at once
/** What a card keeps, on its way to the server: { ok, status, … }, as call answers. What's long goes packed and in parts. */
export async function bring(call, id, body) {
  const text = JSON.stringify(body),
    path = `/cards/${ownId(id)}`;
  if (OPEN) return call(path, 'PUT', body); // it stays in this browser
  if (text.length < AT_ONCE && new Blob([text]).size < 60_000) return call(path, 'PUT', body);
  return (turn = turn.then(() => inParts(path, text)));
}
async function inParts(path, text) {
  try {
    const packed = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob(),
      of = Math.ceil(packed.size / PIECE),
      key = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('');
    let r;
    for (let n = 0; n < of; n++) {
      r = await api(`/desk/api/made${path}/parts/${key}?n=${n}&of=${of}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: packed.slice(n * PIECE, (n + 1) * PIECE),
      });
      if (!r.ok) break;
    }
    const got = await r.json().catch(() => ({}));
    // Every part went and the server still waits for some: it let go of the first ones meanwhile, so nothing is saved.
    if (r.ok && got.more) return { ok: false, status: 503, error: 'That didn’t arrive whole. Try again.' };
    return { ok: r.ok, status: r.status, ...got };
  } catch {
    return { ok: false, status: 0, error: 'You seem to be offline.' };
  }
}

export function makeSaved(kit) {
  const {
    cardSteps,
    call,
    layout,
    pane,
    away,
    fill,
    stopped,
    heard,
    readByAi,
    textOf,
    versions,
    p,
    holder,
    v,
    complain,
  } = kit;
  // What's kept on the server goes there a moment after it changes, and before a chain that needs it.
  const waiting = new Map();
  let timer = 0,
    sending = Promise.resolve();
  function later(key, body) {
    waiting.set(key, body);
    timer ||= setTimeout(v.flush, 2000);
  }
  /** Delete what the card saved before, and leave what it has now. Answers { older: how many } or { error }. */
  v.forget = async () => {
    waiting.delete('shapes');
    const r = await call(`/cards/${ownId(p.id)}/saved/older`, 'DELETE');
    if (r.ok) {
      v.fits.forget();
      cardSteps?.forget(p.id);
    }
    return r.ok ? r : { error: r.error || 'That didn’t work. Try again in a moment.' };
  };
  /** Empty what the card keeps, its older saves too, and start it afresh. Its code is stopped first, or it could save the same again. Answers what went wrong, or ''. */
  v.clear = async () => {
    if (v.trial) return 'Its code is being edited just now. Close the editor first.';
    const mine = ++v.turn;
    heard?.leave(p.id);
    v.port?.close();
    v.port = null;
    v.frame = null;
    fill(holder);
    waiting.delete('state');
    waiting.delete('shapes');
    v.fits.forget();
    stopped(p.id);
    await v.flush();
    const r = await call(`/cards/${ownId(p.id)}/saved/all`, 'DELETE');
    if (r.ok) cardSteps?.forget(p.id);
    if (mine === v.turn) v.open({ force: true });
    return r.ok ? '' : r.error || 'That didn’t work. Try again in a moment.';
  };
  /** What this card has now that isn't as it was before its code changed, for its error: { code, fit } or null (changedOf in src/custom/made-saves.js). */
  v.changed = async () => {
    await v.flush(); // what it saved just before it broke counts
    const r = await call(`/cards/${ownId(p.id)}/saved/changed`);
    return r.ok && r.fit ? r : null;
  };
  /** Go back to an older save (goBack in src/custom/made-saves.js), with a version of the code unless code is 0. Its code is stopped first, once what it has now is saved. Answers what the server says. */
  v.goBack = async (n, code) => {
    if (v.trial) return { error: 'Its code is being edited just now. Close the editor first.' };
    const mine = ++v.turn,
      from = v.version;
    v.drop();
    stopped(p.id);
    await v.flush();
    const r = await call(`/cards/${ownId(p.id)}/saved/${n}/back`, 'POST', { from, ...(code ? { code } : {}) });
    if (r.ok && r.version !== from) versions({ [v.made]: r.version }, v.made);
    else if (mine === v.turn) v.open({ force: true });
    return r.ok ? r : { error: r.error || 'That didn’t work. Try again in a moment.' };
  };
  /** Stop its code and save what it has, before the server gives it other data (boards/pasting.js). Answers what starts it again, or null while its code is being edited. */
  v.rest = async () => {
    if (v.trial) return null;
    const mine = ++v.turn;
    v.drop();
    stopped(p.id);
    await v.flush();
    return () => mine === v.turn && v.open({ force: true });
  };
  /** Give it back what it had (boards/card-steps.js). how(state): { state, words, kept } from what it has now, or null when that can't be done. Its code is stopped first and starts again
   *  with it. It's a save like any other, so what it has now is kept as an older one. Answers { words, kept }, { changed: true } or { error }. */
  v.putBack = async (how) => {
    if (v.trial) return { error: 'Its code is being edited just now. Close the editor first.' };
    if (!v.port) return { error: 'The card isn’t running.' };
    if (!how(v.whole)) return { changed: true };
    aboutToChange([p.id], { mine: true });
    const keys = keyboard.holds(v.frame),
      start = await v.rest(),
      put = how(v.whole),
      r =
        put &&
        (await bring(call, p.id, {
          state: JSON.stringify(put.state),
          version: v.version,
          by: 'you',
          turn: v.savedTurn,
        }));
    await start();
    if (keys && v.frame) keyboard.give(v.frame);
    if (!put || r.turned) return { changed: true };
    return r.ok
      ? { words: put.words, kept: put.kept }
      : { error: r.error || 'That didn’t work. Try again in a moment.' };
  };
  /** Elsewhere what it saved was replaced. */
  v.replaced = (turn) => {
    if (v.savedTurn === undefined || !(turn > v.savedTurn) || v.trial) return;
    v.savedTurn = turn;
    waiting.delete('state');
    if (away(p.id)) v.end();
    else if (v.frame) {
      aboutToChange([p.id]);
      v.open({ force: true });
    }
  };
  v.flush = () => {
    clearTimeout(timer);
    timer = 0;
    const now = [...waiting];
    waiting.clear();
    return (sending = sending.then(async () => {
      for (const [key, body] of now) {
        const r = await bring(call, p.id, body());
        // Another page went back to an older save, or emptied the card: this one starts anew with that.
        if (r.turned) {
          if (v.frame && !v.trial) v.open({ force: true });
          continue;
        }
        // Not taken just now: again in a while, unless something newer took its place.
        if (!r.ok && (!r.status || r.status === 429 || r.status >= 500) && !waiting.has(key)) {
          waiting.set(key, body);
          timer ||= setTimeout(v.flush, 5000);
        } else if (!r.ok && r.status === 413 && key === 'state') complain(`This isn’t saved. ${r.error || ''}`.trim());
      }
    }));
  };
  /** Keep the text that Semantic cards read. all: whatever is plugged in anywhere, for a website that takes it along (site.js). */
  v.keepOuts = (all = false) => {
    if (v.trial) return;
    for (const port of portsOf(pane(p.id)).out) {
      const text = textOf(p.id, port.name);
      if (
        port.type !== 'text' ||
        text === undefined ||
        v.saved.get(port.name) === text ||
        !(readByAi(p.id, port.name) || (all && layout().cables.some((c) => c.from === p.id && c.out === port.name)))
      )
        continue;
      v.saved.set(port.name, text);
      later(`out ${port.name}`, () => ({ out: { name: port.name, text } }));
    }
  };

  return { waiting, later };
}
