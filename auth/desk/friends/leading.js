// What friends see of this page while it's the one that's shown: what the shared cards hear, save and are set to, which of them are in view, and the card they're at.
// What a card says it shows (hetu.live, custom/live-play.js) goes along, a few states at a time. Only what changed is sent, ten times a second at most. The server lets through what it knows may go (src/friends/filter.js).
import { valueOf } from '../cards/numbers.js';
import { api } from '../shared/api.js';
import { makeMyHold } from './my-hold.js';
import { makePointing } from './pointing.js';

const PACE = 100,
  AT_ONCE = 8, // states of one card that go together: more came while the connection was slow, and the newest count
  MUCH = 32_000, // characters of states in one update. Past that only each card's last goes
  STILL = 4000, // said at least this often, so that they know they're here
  LIVES = new Set(['number', 'text', 'light']);

export function makeLeading(h, { page, now, lost, told }) {
  const pointing = makePointing(h, { now }),
    mine = makeMyHold({ now });
  const sent = new Map(), // `${card} ${what}` → as it went last, in JSON
    ears = new Map(), // a card's view → its ear
    plays = new Map(); // a card → { wire: the page that was told it's watched, states: those not sent yet, last }
  let cards = now.cards,
    events = [],
    last = 0,
    rests = 0,
    seen = '',
    was = 'null',
    held = null,
    room = 0,
    busy = false,
    over = false;
  const fresh = (id, what, v) => {
    const key = `${id} ${what}`,
      s = JSON.stringify(v);
    if (sent.get(key) === s) return false;
    sent.set(key, s);
    return true;
  };
  /** Hear what comes into each shared card. What only happens once is kept until the next time something is sent. */
  function listen() {
    for (const v of h.made.views?.() || []) {
      if (ears.has(v) || !cards.includes(v.id)) continue;
      const ear = (m) => {
        if ((m.trigger || m.touch) && typeof m.in === 'string' && events.length < 40)
          events.push([v.id, m.in, m.trigger ? { trigger: true } : { touch: m.touch }]);
      };
      (v.tells ||= new Set()).add(ear); // made-port.js tells them
      ears.set(v, ear);
    }
    for (const v of ears.keys()) watch(v, cards.includes(v.id) && !now.held.includes(v.id));
  }
  /** Ask a card's page to say what it shows, or to stop. A page that began anew is asked again. */
  function watch(v, on) {
    const had = plays.get(v);
    if (!on) {
      if (had?.wire === v.port) v.port?.postMessage({ watched: false });
      v.live = v.points = null;
      return void plays.delete(v);
    }
    if (!v.port || had?.wire === v.port) return;
    const its = { wire: v.port, states: [], last: null };
    plays.set(v, its);
    v.live = (x) => {
      its.last = x;
      its.states = [...its.states, x].slice(-AT_ONCE);
    };
    v.points = (m) => pointing.from(v.id, m);
    v.port.postMessage({ watched: true });
  }
  function newsOf(id) {
    const p = h.paneById(id);
    if (!p) return null;
    if (p.app === 'slider') return fresh(id, 'value', valueOf(p)) ? { value: valueOf(p) } : null;
    const v = [...ears.keys()].find((x) => x.id === id);
    if (!v?.port || v.trial) return null; // code that isn't saved stays here
    const hears = {},
      out = {};
    for (const [name, x] of v.values || [])
      if (x !== null && fresh(id, name, x)) hears[name] = typeof x === 'string' ? { text: x } : { number: x };
    for (const [name, m] of v.now) {
      const kind = Object.keys(m).find((k) => LIVES.has(k));
      if (!kind || name.startsWith(' ')) continue;
      // Each text by itself where several cards gave one, without their titles.
      const parts = kind === 'text' && m.parts?.length > 1 ? { parts: m.parts.map((x) => String(x.text ?? '')) } : {},
        news = { [kind]: m[kind], ...parts };
      if (fresh(id, name, parts.parts ? news : m[kind])) hears[name] = news;
    }
    if (Object.keys(hears).length) out.hears = hears;
    const play = plays.get(v);
    if (play?.last && fresh(id, 'live', play.last)) {
      const size = play.states.reduce((n, x) => n + String(x?.[1]).length, 0);
      out.live = play.states.length && (room -= size) > 0 ? play.states : [play.last];
      play.states = [];
    }
    if (fresh(id, 'saved', v.state ?? null)) out.saved = JSON.stringify(v.state ?? null);
    return Object.keys(out).length ? out : null;
  }
  /** The shared cards of which at least a third is in sight. */
  function inSight() {
    return cards.filter((id) => {
      const r = h.paneEls.get(id)?.getBoundingClientRect();
      if (!r?.width) return false;
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0),
        t = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      return w > 0 && t > 0 && w * t > Math.min(r.width * r.height, innerWidth * innerHeight) / 3;
    });
  }

  function unsaid() {
    sent.clear();
    held = undefined;
  }
  async function go() {
    if (busy || over || performance.now() < rests) return;
    listen();
    pointing.beat();
    const b = h.S.boards.find((x) => x.id === now.board),
      open = h.board()?.id === now.board,
      m = {};
    if (!b) return;
    if (open && !h.unsaved?.(b.id)) {
      // Until the board is saved Hetu doesn't know its cords, so what came along a new one waits.
      room = MUCH;
      const news = Object.fromEntries(cards.map((id) => [id, newsOf(id)]).filter(([, x]) => x));
      if (Object.keys(news).length) m.cards = news;
      if (events.length) m.events = events;
    }
    events = [];
    const see = open ? inSight() : [];
    if (see.join() !== seen) m.seen = see;
    seen = see.join();
    const its = open ? pointing.hand() : null;
    if (JSON.stringify(its) !== was) m.hand = its;
    was = JSON.stringify(its);
    const holds = open ? mine.of(its) : null;
    if (holds !== held) m.holds = holds;
    held = holds;
    if (!Object.keys(m).length && performance.now() - last < STILL) return;
    busy = true;
    last = performance.now();
    try {
      const r = await api('/desk/api/friends/live', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page, version: b.version, ...m }),
        signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) {
        const said = await r.json();
        if (said.missed) {
          // The board was saved elsewhere, and this page hears of that soon: all of it goes again then.
          sent.clear();
          rests = performance.now() + 500;
        }
        if (!over && said.watching !== now.watching) told(said.watching);
      } else if ([404, 409].includes(r.status) && !over) lost();
      else unsaid();
    } catch {
      unsaid(); // all of it goes again
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(go, PACE);
  return {
    about(x) {
      if (x.cards.join() !== cards.join() || x.held.join() !== now.held.join()) sent.clear();
      if (x.turn !== now.turn) {
        // Update was pressed: the server began anew, so it needs to hear everything once more.
        unsaid();
        seen = was = null;
      }
      now = x;
      cards = x.cards;
      pointing.about(x);
      mine.about(x);
    },
    end() {
      over = true;
      clearInterval(timer);
      pointing.end();
      for (const [v, ear] of ears) {
        v.tells.delete(ear);
        watch(v, false);
      }
    },
  };
}
