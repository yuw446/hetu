import { controlAt } from '../cords/patch.js';
import { forgetEnds } from '../cords/live-ends.js';
import { get } from '../shared/parts.js';
import { pressedIn } from '../notes/note-lines.js';
import { onWaiting } from '../agents/waiting.js';
import { keyboard } from '../settings/safe.js';
import { whyOf } from './why.js';
// The line between the desk and a custom card's page.

const DRAWN = 900; // ms after a card's page answered until it's drawn, with what came in, so its size can be looked at

export function makePort(kit) {
  const {
    h,
    draws,
    opened,
    troubled,
    mods,
    probe,
    away,
    views,
    signals,
    power,
    stopped,
    soundStamp,
    heard,
    may,
    bring,
    loop,
    p,
    charts,
    ear,
    hears,
    v,
    report,
    alive,
  } = kit;
  /** The way to the card: its page, and its data part (src/custom/made-data.js) once it has one, which hears what comes in by the inlets too, except pictures and files. */
  const both = (port) => ({
    postMessage(m, t = []) {
      port.postMessage(m, t);
      came(m);
      if (v.data && typeof m.in === 'string' && !controlAt(m.in) && !m.picture && !m.pictures && !m.files)
        v.data.postMessage(m);
    },
    close() {
      port.close();
      v.unheard?.();
      v.unheard = null;
      v.data?.close();
      v.data = null;
      v.now.clear();
      for (const b of [...v.beside]) b.gone();
    },
  });
  /** What came in is also for those who look at the card with older data (card-versions.js), as the card itself got it. The last of each inlet is kept for one who comes
   *  later, and not what only happens once: a trigger, a key, a touch, a step. A picture goes there by a way of its own (v.film), since it can be handed over only once. */
  const came = (m) => {
    const key = typeof m.in === 'string' ? m.in : 'item' in m ? ' item' : m.driven ? ' driven' : '';
    if (!key || m.picture) return;
    if (m.number === null || m.light === null) v.now.delete(key);
    else if (!(m.trigger || m.midi || m.touch || m.step)) v.now.set(key, m);
    for (const b of v.beside) b.to(m);
    for (const tell of v.tells || []) tell(m);
  };
  /** Someone looks at the card with older data, in a sealed page of its own: to(m, handed) hears what comes in, first what's there now. gone(): the card itself stopped, so the look
   *  ends too. Answers { now(): the last of each inlet, seen(): it's done with a picture, pictures(a, reply): a picture that this card may see, end() }, or null while the card may be given nothing. */
  v.alongside = (to, gone) => {
    if (!may(v)) return null;
    const b = { to, busy: false, gone };
    v.beside.add(b);
    for (const m of v.now.values()) to(m);
    v.film?.(b);
    return {
      now: () => [...v.now.values()],
      seen: () => {
        b.busy = false;
      },
      pictures: (a, reply) => v.picturesFor(a, reply),
      end: () => v.beside.delete(b),
    };
  };
  /** Its data part is there, on a channel of its own, so nothing the page draws holds up what it gives out. From here it's only heard for that. */
  /** How much of what's in it doesn't fit, and the size its code asks for: { w, h, size: { width, height } }, or null when its page doesn't say. */
  v.lacks = async () => {
    for (let i = 0; ; i++) {
      const r = await v.hearLacks();
      if (
        !r ||
        i > 8 ||
        !v.frame ||
        (Math.abs(r.page[0] - v.frame.clientWidth) < 2 && Math.abs(r.page[1] - v.frame.clientHeight) < 2)
      )
        return r;
      await new Promise((go) => setTimeout(go, 40));
    }
  }; // until its page has the size the card has
  v.hearLacks = () =>
    new Promise((done) => {
      if (!v.port || v.trial) return done(null);
      v.asked?.(null);
      const late = setTimeout(() => {
          v.asked = null;
          done(null);
        }, 2000),
        n = (x, most) => (Number.isFinite(x) ? Math.max(0, Math.min(most, Math.round(x))) : 0);
      v.asked = (m) => {
        clearTimeout(late);
        done(
          !m || m.off
            ? null
            : {
                page: [n(m.page?.[0], 1e5), n(m.page?.[1], 1e5)],
                w: n(m.w, 4000),
                h: n(m.h, 4000),
                size: { width: n(m.size?.width, 1200), height: n(m.size?.height, 1200) },
              },
        );
      };
      v.port.postMessage({ measure: 1 });
    });
  /** A press on the Website card that shows its picture (visit.js): what its page says, or null when it isn't there or doesn't answer in time. */
  let visits = 0;
  v.visit = (how) =>
    new Promise((done) => {
      if (!v.port || v.silent || !may(v)) return done(null);
      const n = ++visits,
        over = (x) => {
          clearTimeout(late);
          v.visits.delete(n);
          done(x);
        },
        late = setTimeout(over, 1000, null);
      v.visits ||= new Map();
      v.visits.set(n, over);
      v.port.postMessage({ visit: { n, ...how } });
    });
  /** What it turned out to need, so the next card of it starts at that size. */
  v.sized = (w, h) => report({ size: [w, h] });
  v.connectData = (port) => {
    v.data?.close();
    v.data = port;
    port.onmessage = ({ data: m }) => {
      if (v.data !== port || !m || typeof m !== 'object') return;
      if (typeof m.out === 'string') kit.take({ out: m.out, value: m.value });
      else if (typeof m.problem === 'string') kit.take({ problem: m.problem });
    };
    v.given.clear();
    stopped(p.id);
    bring(v);
    signals.sync();
    power.sync();
    loop(); // it knows nothing yet
  };
  v.connect = (port) => {
    if (probe) probe.start(p.id);
    v.port?.close();
    forgetEnds(p.id);
    v.port = both(probe ? probe.tap(p.id, port) : port);
    v.hearsChanged = false; // made-saved.js
    v.looking = false;
    v.slow = false;
    v.framed = '';
    v.firstAsked = false; // for its first picture out of sight (keepPace)
    v.wears = 'null';
    v.drawsBy = '';
    v.given.clear();
    v.keys.clear();
    v.driven = '';
    v.sheet = null; // sheets.js
    v.sheeted = null;
    stopped(p.id); // a page that loaded itself again knows nothing yet
    if (v.late) {
      v.late = false;
      v.access();
    }
    if (v.problem) {
      v.problem = '';
      troubled();
    }
    port.onmessage = ({ data, ports }) => {
      if (data && typeof data === 'object') {
        if (data.data) {
          if (ports[0]) v.connectData(ports[0]);
        } else if (data.alive) alive(data.alive === 'up');
        else kit.take(data);
      }
    };
    port.postMessage({
      start: v.state,
      kind: v.savedAs,
      was: [...(v.values || [])].map(([name, n]) => [name.slice(3), n]),
    });
    v.unheard = onWaiting(p.id, (n, { forYes }) => v.port?.postMessage({ line: { n, forYes } }));
    v.shaped.mark();
    if (v.gauge || kit.loadHear) port.postMessage({ gauge: true });
    v.photo = null;
    v.gotItem = '';
    v.item();
    heard?.join({
      id: p.id,
      name: () => v.name,
      stamp: () => soundStamp(v),
      trial: () => !!v.trial,
      may: () => may(v),
      pressed: () => keyboard.holds(v.frame) && pressedIn(v.frame),
      send: (m) => v.port?.postMessage(m),
      row: ear,
      asks: hears,
      why: () => whyOf(v, 'microphone'),
    });
    v.dress();
    v.overs = 'null';
    v.over();
    if (v.chart && draws && !v.chartRow) {
      const turn = v.turn;
      get('custom/chart-row.js').then(
        ({ makeChartRow }) => {
          if (turn === v.turn && views.has(v) && !v.chartRow)
            v.chartRow = makeChartRow(h, {
              draws,
              root: charts,
              card: p.id,
              made: v.made,
              chart: v.chart,
              given: () => v.whose?.given,
            });
        },
        () => {},
      );
    }
    if (!v.trial) mods()?.version(v.made, v.version);
    setTimeout(() => port.postMessage({ ping: 'up' }), 1500);
    const wire = v.port;
    if (!v.trial)
      setTimeout(() => {
        if (v.port === wire && !v.trial && !away(p.id)) opened(p.id);
      }, DRAWN);
    bring(v);
    signals.sync();
    power.sync();
    loop();
  };
}
