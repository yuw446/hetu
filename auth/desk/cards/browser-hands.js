// What a mouse and the keyboard do in the page of a Browser card besides pressing and typing (browser.js): resting somewhere, the right button, and copying.

const REST = 200; // ms the mouse stands still before the page hears where: what's sent is counted (browser-rules.js)
const PATIENCE = 5000; // ms for the words to come back

/** ready(e): the page takes what is done there. at(e): where that is in it. send(event), stop(): forget a press that has begun. */
export function makeHands({ screen, type, ready, at, send, stop }) {
  let timer = 0,
    was = { x: -9, y: -9 },
    touch = false,
    asked = 0,
    waits = null;
  screen.addEventListener('pointerdown', (e) => (touch = e.pointerType === 'touch'), true);
  screen.addEventListener('pointermove', (e) => {
    clearTimeout(timer);
    if (e.pointerType !== 'mouse' || e.buttons || !ready(e)) return;
    timer = setTimeout(() => {
      const to = at(e);
      if (!ready(e) || Math.hypot(to.x - was.x, to.y - was.y) < 3) return;
      send({ type: 'move', ...(was = to) });
    }, REST);
  });
  for (const what of ['pointerleave', 'pointerdown', 'wheel'])
    screen.addEventListener(what, () => clearTimeout(timer), { passive: true });
  // The card's own menu is on its title bar. With Shift it's the browser's, as anywhere on the desk.
  screen.addEventListener('contextmenu', (e) => {
    if (touch || e.shiftKey || e.target === type || !ready(e)) return;
    e.preventDefault();
    e.stopPropagation();
    stop();
    send({ type: 'right', ...at(e) });
  });

  /** The words that are marked in the page, on their way to the clipboard. It's asked for at once, since a browser lets a page write there only right after a press. */
  function copy() {
    const n = ++asked,
      words = new Promise((yes, no) => {
        waits = { n, yes, no };
        setTimeout(no, PATIENCE);
      });
    send({ type: 'copy', n });
    const put = globalThis.ClipboardItem
      ? navigator.clipboard?.write([
          new ClipboardItem({ 'text/plain': words.then((t) => new Blob([t], { type: 'text/plain' })) }),
        ])
      : words.then((t) => navigator.clipboard?.writeText(t));
    words.catch(() => {});
    put?.catch(() => {}); // nothing was marked, or the browser said no: what's in the clipboard stays
  }
  return {
    copy,
    /** What the page answered. */
    copied({ n, text }) {
      if (waits?.n !== n) return;
      if (text) waits.yes(text);
      else waits.no();
      waits = null;
    },
    end: () => clearTimeout(timer),
  };
}
