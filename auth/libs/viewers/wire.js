// First thing in every viewer's page: the page may reach no address (../../src/viewers.js), but that rule doesn't cover calls
// between browsers. As in ../../desk/made-frame.js.
for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCIceGatherer', 'WebTransport']) { try { Object.defineProperty(window, k, { value: undefined, configurable: false }); } catch {} }

/** Says the page is there, takes one file over a channel, and answers with what was found. show(what, tell): draws it, and gives
 *  { says }, a few words about it, or throws. tell({ text }): the words in it, tell({ view }, [view]): a picture of how it looks now. on: what the card's buttons do. */
export function wire(show, on = {}) {
  const { port1, port2 } = new MessageChannel(), tell = (x, handed = []) => port1.postMessage(x, handed);
  port1.onmessage = async ({ data }) => {
    if (data.ping) return tell({ alive: true });
    if (data.press) return on[data.press]?.();
    if (data.dark !== undefined) { document.documentElement.style.colorScheme = data.dark ? 'dark' : 'light'; on.dark?.(data.dark); }
    if (!data.show) return;
    try { tell({ shown: await show(data.show, tell) }); } catch (e) { tell({ failed: String(e?.message ?? e).slice(0, 300) }); }
  };
  // A trackpad's pinch zooms what's shown. Safari tells of it in its own way, which would magnify the whole page: here it becomes the
  // wheel that other browsers make of it. As in ../../desk/still.js.
  let spread = 1, fingers = 0;
  for (const k of ['touchstart', 'touchend', 'touchcancel']) addEventListener(k, (e) => { fingers = e.touches.length; }, { capture: true, passive: true });
  addEventListener('gesturestart', (e) => { spread = 1; e.preventDefault(); });
  addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (fingers || !(e.scale > 0)) return;
    const by = e.scale / spread; spread = e.scale;
    e.target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 * Math.log(by), clientX: e.clientX, clientY: e.clientY }));
  });
  addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  // A file let go over a card would otherwise open in its place.
  for (const k of ['dragover', 'drop']) addEventListener(k, (e) => e.preventDefault());
  parent.postMessage({ hetu: 'viewer' }, '*', [port2]);
}
