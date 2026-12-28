// What nobody handled: an error in a card's code or in the desk's shows where it happened, with what to do and a way to
// report it, instead of only in the browser's console. Expected failures don't come here: each card says those itself.
//
// What's reported is the kind of card, the kind of error, and where in Hetu's own code it was. Never the error's message:
// that can quote what someone typed or said, or a key.
import { fleeting } from '../boards/fleeting.js';

const LOST = /failed to fetch|load failed|networkerror|network connection was lost/i;
const RECENT = 10 * 60_000;
const STAYS = 12_000; // over the board. On a card it stays, since it says which card needs a look
const PLACE = /\/desk\/(?:v\/([0-9a-f]+)\/)?((?:[a-z]+\/)?[\w-]+\.js):(\d+)/g;

/** What an error is, for the report and for telling two apart: { name, lost, places, version }. at: an ErrorEvent's own "file:line". */
export function noted(error, at = '') {
  const found = [...`${error?.stack || ''}\n${at}`.matchAll(PLACE)].filter((m) => m[2] !== 'custom/trouble.js'),
    name = String(error?.name || '');
  return {
    name: /^\w{1,40}$/.test(name) ? name : 'Error',
    lost: error instanceof TypeError && LOST.test(error.message),
    places: [...new Set(found.map((m) => `${m[2]}:${m[3]}`))].slice(0, 4),
    version: found.find((m) => m[1])?.[1] || '',
  };
}
/** The lines a report starts with. where: "a Listen card". */
export const reportText = (n, where) =>
  `Hetu noted: ${n.name} in ${where}${n.places.length ? `, at ${n.places.join(', ')}` : ''}${n.version ? ` (version ${n.version})` : ''}.`;

/** h: { el, iconButton }. kindOf(pane element): "a Listen card". report(text, button): open the feedback form with it, or null where there is none. */
export function makeTrouble({ el, iconButton, kindOf, report }) {
  const HOST = '.pane, dialog',
    shown = new Map(); // host element → { key, strip, since }
  const closed = new Set(); // troubles put away, which come back only after a press
  const before = new Map(); // card id ('' for the board) → { n, at }, its last fault, for a report made after it was put away
  let last = null,
    at = -1e9; // where the last press was, and when

  function away(host) {
    const s = shown.get(host);
    if (!s) return;
    shown.delete(host);
    s.strip.hidden = true;
    setTimeout(() => s.strip.remove(), 300); // once it has faded
  }
  // A new press in the same place is a new try: what went wrong before makes way.
  const pressed = (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('.trouble')) return;
    last = target.closest(HOST);
    at = performance.now();
    const host = last || document.body;
    if (at - shown.get(host)?.since > 500) away(host); // not the end of the press that went wrong: a slider's input, then its change
  };
  addEventListener('click', pressed, true);
  addEventListener('change', pressed, true);

  /** Show an error. node: what it came from, if known. */
  function show(error, { node = null, place = '', press = false } = {}) {
    if (error?.name === 'AbortError') return; // something was stopped on purpose
    const n = noted(error, place),
      recent = performance.now() - at < 10_000;
    const host =
      node?.closest(HOST) ||
      (recent && last?.isConnected ? last : null) ||
      document.querySelector('dialog[open]') ||
      document.body;
    const pane = host.matches('.pane') ? host : null;
    if (!n.lost) before.set(pane?.dataset.id || '', { n, at: performance.now() });
    const key = `${n.name} ${n.places.join()} ${n.lost}`;
    if (shown.get(host)?.key === key || (closed.has(key) && !press && !recent)) return;
    shown.get(host)?.strip.remove();
    const said = n.lost
      ? 'Hetu can’t be reached just now. Check your connection, then try again.'
      : `Something went wrong${pane ? ' in this card' : ''}. Try again, or reload the page if it stays.`;
    const strip = el(
      'div',
      { class: 'trouble card-fade', role: 'alert' },
      el('p', {}, said),
      n.lost || !report
        ? null
        : el(
            'button',
            {
              type: 'button',
              title: 'Opens the feedback form. Nothing is sent until you send it.',
              onclick: (e) => report(reportText(n, pane ? kindOf(pane) : 'the desk'), e.currentTarget),
            },
            'Report this',
          ),
      iconButton('close', 'Put this away', () => {
        closed.add(key);
        away(host);
      }),
    );
    shown.set(host, { key, strip, since: performance.now() });
    (pane?.querySelector('.pane-body') || host.querySelector('.connect-body') || host).append(strip);
    if (host === document.body)
      fleeting(strip, STAYS, () => {
        if (shown.get(host)?.strip === strip) {
          closed.add(key);
          away(host);
        }
      });
  }
  // Only what comes from Hetu's own code: a browser extension's errors arrive here too.
  addEventListener('error', (e) => {
    const place = `${e.filename}:${e.lineno}`;
    if (e.error && noted(e.error, place).places.length) show(e.error, { place });
  });
  addEventListener('unhandledrejection', (e) => {
    if (noted(e.reason).places.length) show(e.reason);
  });

  /** A control's handler, so that an error in it shows on its own card, and the control stays held while it works (guide/pressed.css). */
  const guard = (node, fn) =>
    function guarded(e) {
      const fail = (error) => {
        console.error(error);
        show(error, { node, press: true });
      };
      let r;
      try {
        r = fn.call(this, e);
      } catch (error) {
        return fail(error);
      }
      if (typeof r?.then !== 'function') return;
      const button = node.matches('button') ? node : e.submitter;
      button?.setAttribute('aria-busy', 'true'); // at once, so nothing of the press seems to let go between
      r.then(null, fail).finally(() => button?.removeAttribute('aria-busy'));
    };
  /** What a report says of a card's last fault, or '' with none in the last while. id: the card, or '' for the board. where: "a Listen card". */
  const recent = (id, where) => {
    const b = before.get(id);
    return b && performance.now() - b.at < RECENT ? reportText(b.n, where) : '';
  };
  return { show, guard, recent };
}
