/* global plainShapes */
// A chart somebody wrote themselves, at work (desk/custom/shapes.js): it runs in a worker of Hetu's own small page (draw-page.js), one for each card that asks.
// It has the numbers of that one drawing, no page, no card, no way to other frames, and the page's policy, which reaches no address.
(() => {
  // Ways around that, or to keep something for later.
  for (const k of ['Worker', 'SharedWorker', 'WebTransport', 'BroadcastChannel', 'indexedDB', 'caches']) {
    try {
      Object.defineProperty(self, k, { value: undefined, configurable: false });
    } catch {}
  }
  const give = self.postMessage.bind(self);
  let draw = null;
  self.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') {
      try {
        draw = (0, eval)(`${data}\n;typeof draw === 'function' ? draw : null`);
      } catch {}
      return give(draw ? 'ready' : '');
    }
    let out = '';
    try {
      out = JSON.stringify(plainShapes(draw(data))) || '';
    } catch {}
    give(out);
  });
})();
