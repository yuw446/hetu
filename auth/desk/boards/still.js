// A pinch, or Ctrl or ⌘ and the wheel, is for the board and never for the whole page: Hetu's own parts would go out of view, and
// a second pinch, over the board, wouldn't bring them back. So anywhere on the desk it zooms the board or does nothing. The
// browser's own zoom (⌘ or Ctrl with +, - and 0) is left alone, for reading. On a phone fingers still magnify the page, whose
// column has no zoom of its own. A page that got magnified all the same, as over another app's frame in Safari, is put back (page-size.js),
// and where that can't be, it goes back with a pinch anywhere.
import { growing, holdPage, magnified, putBack } from '../shared/page-size.js';

const CALM = 250; // ms without a turn of the wheel, after which the next one begins another pinch
const LIFTED = 300; // ms a magnified page stays the same before it's put back: over an app's frame nothing tells when the fingers lift

/** What a pinch in Safari says, as the wheel that other browsers make of it. by: how much further apart since the last time. */
export const asWheel = (e, by) =>
  new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
    deltaY: -100 * Math.log(by),
    clientX: e.clientX,
    clientY: e.clientY,
    screenX: e.screenX,
    screenY: e.screenY,
  });

/**
 * stage: the board's element. can(): whether the board zooms now. zoom(factor, x, y): zoom it about that point of the stage.
 * changed(): the page began or ended being magnified. phone: whether it's the phone's column, as a media query.
 */
export function keepStill({ stage, can, zoom, changed, phone }) {
  const zooming = (e) => e.ctrlKey || e.metaKey;
  let last = -CALM,
    back = false,
    fingers = 0,
    spread = 0; // back: this pinch makes a magnified page smaller; spread: Safari's, at its last word
  // Before anything else hears it: it's the page's own way back, up to the end of the pinch.
  addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey || !e.isTrusted) return;
      if (e.timeStamp - last > CALM) back = false;
      back ||= magnified();
      last = e.timeStamp;
      if (!back) return;
      e.stopImmediatePropagation();
      if (e.deltaY < 0) e.preventDefault();
    },
    { capture: true, passive: false },
  );
  addEventListener(
    'wheel',
    (e) => {
      if (!zooming(e) || e.defaultPrevented) return; // the board, or a card, has made use of it
      e.preventDefault();
      if (!can() || stage.contains(e.target) || document.querySelector('dialog[open]')) return;
      const r = stage.getBoundingClientRect(),
        within = (v, most) => Math.max(0, Math.min(most, v));
      zoom(Math.exp(-e.deltaY * 0.01), within(e.clientX - r.left, r.width), within(e.clientY - r.top, r.height));
    },
    { passive: false },
  );

  // Safari tells of a trackpad's pinch this way, and of two fingers on the screen as well. On the board it's pinch.js's.
  for (const type of ['touchstart', 'touchend', 'touchcancel'])
    addEventListener(
      type,
      (e) => {
        fingers = e.touches.length;
        if (!fingers) soon();
      },
      { capture: true, passive: true },
    );
  const ours = (e) => !e.defaultPrevented && !(fingers && (growing() || document.body.classList.contains('phone')));
  let native = false;
  for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
    addEventListener(
      type,
      (e) => {
        if (type === 'gesturestart') native = magnified();
        if (native) e.stopImmediatePropagation();
      },
      true,
    );
  addEventListener('gesturestart', (e) => {
    spread = 0;
    if (ours(e)) {
      e.preventDefault();
      if (!fingers) spread = 1;
    }
  });
  addEventListener('gesturechange', (e) => {
    if (!ours(e)) return;
    e.preventDefault();
    if (spread && e.scale > 0) {
      const by = e.scale / spread;
      spread = e.scale;
      e.target.dispatchEvent(asWheel(e, by));
    }
  });

  holdPage(!phone.matches);
  phone.addEventListener('change', () => holdPage(!phone.matches));
  let was = false,
    timer = 0;
  function soon() {
    clearTimeout(timer);
    if (magnified()) timer = setTimeout(() => fingers || putBack(), LIFTED);
  }
  const look = () => {
    soon();
    const is = magnified();
    if (is === was) return;
    was = is;
    document.body.classList.toggle('magnified', is);
    changed();
  };
  globalThis.visualViewport?.addEventListener('resize', look);
  look();
}
