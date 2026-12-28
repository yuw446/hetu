// The page a chart of somebody's own runs in, sealed and out of sight (components.js puts it together). All of it is Hetu's: the person's code is only in the
// worker it starts. It hears the desk alone (desk/custom/draws.js), hands on one drawing at a time, and ends the worker when that takes too long.
(() => {
  const PART = '',
    CODE = '',
    MAX = 0,
    START = 1500,
    LIMIT = 200,
    GRACE = 60;
  let begun = false;
  addEventListener('message', ({ data, source, ports: [desk] }) => {
    if (begun || source !== parent || data?.hetu !== 'draws' || !desk) return;
    begun = true;
    let worker = null,
      timer = 0,
      ready = false,
      now = 0,
      loose = 0;
    const over = () => {
      clearTimeout(timer);
      worker?.terminate();
      worker = null;
      desk.postMessage({ over: true });
    };
    // An answer that came while this page was held up is heard first.
    const within = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = setTimeout(over, GRACE);
      }, ms);
    };
    try {
      worker = new Worker(URL.createObjectURL(new Blob([PART], { type: 'text/javascript' })));
    } catch {
      return over();
    }
    worker.onerror = (e) => {
      e.preventDefault();
      if (!ready) over();
    };
    worker.onmessage = ({ data: m }) => {
      if (!worker) return;
      if (!ready) {
        if (m !== 'ready') return over();
        ready = true;
        clearTimeout(timer);
        return desk.postMessage({ ready: true });
      }
      if (!now) {
        if (++loose > 50) over();
        return;
      }
      const n = now;
      now = 0;
      clearTimeout(timer);
      desk.postMessage({ n, text: typeof m === 'string' && m.length <= MAX ? m : '' });
    };
    desk.onmessage = ({ data: m }) => {
      if (!worker || !ready || !m?.n) return;
      now = m.n;
      within(LIMIT);
      worker.postMessage(m.ask);
    };
    within(START);
    worker.postMessage(CODE);
  });
})();
