// Charts people wrote themselves, drawn for the cards on the board (shapes.js). Each card that asks gets a sealed page of its own for each chart, out of sight
// (src/custom/draw-page.js), so nothing goes from one card to another by way of the chart. What comes back is checked here. Where it fails, takes too long, or too
// many run already, the card keeps Hetu's own chart, and only this file knows.
import { askFor, cleanShapes, MAX_ANSWER } from './shapes.js';

const MOST = 12,
  IDLE = 30_000,
  SPARE = 2000,
  BACKUP = 4000,
  TRIES = 3,
  QUEUE = 24;
/** el: the desk's. list(): what's in use ({ as, key }). now(): { look, dark, still }. */
export function makeDraws({ el, list, now, room = document.body, most = MOST, idle = IDLE }) {
  const homes = new Map(),
    failed = new Map(); // "card key" → its page, and how often in a row it failed there
  let count = 0;
  function end(h) {
    if (homes.get(h.id) !== h) return;
    homes.delete(h.id);
    clearTimeout(h.timer);
    clearTimeout(h.rest);
    h.port?.close();
    h.frame.remove();
    for (const x of h.jobs.splice(0)) x.done(null);
  }
  /** It didn't start, hung, or gave something that can't be drawn. */
  function fails(h) {
    failed.set(h.id, (failed.get(h.id) || 0) + 1);
  }
  function next(h) {
    clearTimeout(h.timer);
    clearTimeout(h.rest);
    const job = h.jobs[0];
    if (!job) {
      h.used = performance.now();
      h.rest = setTimeout(end, idle, h);
      return;
    }
    h.timer = setTimeout(() => {
      fails(h);
      end(h);
    }, BACKUP);
    if (h.ready) h.port.postMessage({ n: job.n, ask: job.ask });
  }
  function start(id, x) {
    const { port1, port2 } = new MessageChannel(),
      h = { id, port: port1, ready: false, jobs: [], used: 0 };
    h.frame = el('iframe', {
      src: `/desk/made/draws/${x.key}`,
      title: '',
      tabindex: '-1',
      inert: '',
      'aria-hidden': 'true',
      hidden: true,
      sandbox: 'allow-scripts',
      referrerpolicy: 'no-referrer',
      class: 'draws',
      onload: () => h.frame.contentWindow?.postMessage({ hetu: 'draws' }, '*', [port2]),
    });
    port1.onmessage = ({ data: m }) => {
      if (homes.get(id) !== h) return;
      if (m?.over) {
        fails(h);
        return end(h);
      }
      if (m?.ready) {
        h.ready = true;
        return next(h);
      }
      const job = h.jobs[0];
      if (!job || m?.n !== job.n) return;
      h.jobs.shift();
      const { shapes } = cleanShapes(typeof m.text === 'string' && m.text.length <= MAX_ANSWER ? m.text : '');
      if (shapes) failed.delete(id);
      else fails(h);
      job.done(shapes || null);
      if ((failed.get(id) || 0) >= TRIES) end(h);
      else next(h);
    };
    homes.set(id, h);
    room.append(h.frame);
    return h;
  }
  return {
    /** A card's chart: { shapes }, { none: true } when nothing is in use for it, or {} for Hetu's own this time. */
    async ask(card, raw) {
      const all = list(),
        x = all.find((d) => d.as === raw?.as) || all.find((d) => d.as === 'chart');
      if (!x) return { none: true };
      const id = `${card} ${x.key}`;
      if ((failed.get(id) || 0) >= TRIES) return { none: true };
      const ask = askFor(raw, now());
      if (!ask || !ask.values.length) return {};
      let h = homes.get(id);
      if (!h) {
        if (homes.size >= most) {
          const old = [...homes.values()]
            .filter((o) => !o.jobs.length && performance.now() - o.used > SPARE)
            .sort((a, b) => a.used - b.used)[0];
          if (!old) return {};
          end(old);
        }
        h = start(id, x);
      }
      if (h.jobs.length >= QUEUE) return {};
      const shapes = await new Promise((done) => {
        h.jobs.push({ n: ++count, ask, done });
        if (h.jobs.length === 1) next(h);
      });
      return shapes ? { shapes } : {};
    },
    /** A card was closed or opened anew: its pages end, and what failed may try again. */
    forget(card) {
      for (const h of [...homes.values()]) if (h.id.startsWith(`${card} `)) end(h);
      for (const id of [...failed.keys()]) if (id.startsWith(`${card} `)) failed.delete(id);
    },
    /** Something else is in use: what no longer is ends at once. */
    changed() {
      const keys = new Set(list().map((d) => d.key));
      for (const h of [...homes.values()]) if (!keys.has(h.id.split(' ')[1])) end(h);
    },
    count: () => homes.size,
  };
}
