// What a touch cord and a light cord carry between custom cards. No page in here, only the rules and the traffic, so tests can run
// both. A touch is events, and each one counts: every finger that goes down comes up. Light is a state: only the newest matters.

export const MAX_POINTS = 64,
  MAX_TOUCHES = 10,
  MAX_DOWNS = 20,
  BEAT = 33; // BEAT: ms between two messages on a cord, about 30 a second
const MAX_FADE = 14_400,
  DAY = 86_400; // seconds
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const within = (v, lo, hi, fine = 1e5) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v)) * fine) / fine : null;
const barOf = (v) => (Number.isInteger(v) && v >= 0 && v < 16 ? v : 0);

/** Places along a light made safe, or null: [{ at?, level, cct? or xy? }, …]. */
function safePoints(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_POINTS) return null;
  const points = [];
  // One step of a 16-bit light is 0.000015, so level is rounded finer than the rest.
  for (const p of list) {
    const level = within(p?.level, 0, 1, 1e7),
      at = p?.at === undefined ? undefined : within(p.at, 0, 1);
    if (level === null || at === null) return null;
    const cct = within(p.cct, 1000, 20_000),
      xy = Array.isArray(p.xy) && p.xy.length === 2 ? p.xy.map((n) => within(n, 0, 1)) : null;
    points.push({
      ...(at === undefined ? {} : { at }),
      level,
      ...(xy && !xy.includes(null) ? { xy } : cct !== null ? { cct } : {}),
    });
  }
  return points;
}

/** Light made safe, or null when it isn't light: { v, bar, points, fade, bend, from?, age, hold? }. */
export function safeLight(v) {
  const points = isObject(v) ? safePoints(v.points) : null,
    from = v?.from === undefined ? undefined : safePoints(v.from);
  if (!points || from === null) return null;
  const hold = within(v.hold, 0, DAY);
  return {
    v: 1,
    bar: barOf(v.bar),
    points,
    fade: within(v.fade, 0, MAX_FADE) ?? 0,
    bend: within(v.bend, -1, 1) ?? 0,
    ...(from ? { from } : {}),
    age: within(v.age, 0, DAY) ?? 0,
    ...(hold === null ? {} : { hold }),
  };
}

/** A touch made safe, or null: { v, bar, id, kind, at, press }. id is the sender's own name for that finger. */
export function safeTouch(v) {
  if (!isObject(v) || !['down', 'move', 'up'].includes(v.kind)) return null;
  const at = within(v.at, 0, 1),
    id = v.id === undefined ? '0' : ['string', 'number'].includes(typeof v.id) ? String(v.id).slice(0, 40) : null;
  if (at === null || id === null) return null;
  return { v: 1, bar: barOf(v.bar), id, kind: v.kind, at, press: v.kind === 'up' ? 0 : (within(v.press, 0, 1) ?? 1) };
}

/**
 * The traffic. cords(): the touch and light cords that may carry something now, each { from, out, to, in, type }.
 * give(card, message): hands a card { in, touch: [event, …] } or { in, light }; answers whether it took it.
 */
export function makeSignals({
  cords,
  give,
  now = () => performance.now(),
  wall = () => Date.now(),
  later = setTimeout,
}) {
  const outs = new Map(); // `${card} ${outlet}` → what it gives: { from, out, light, lit, queue, down, downs, sent, timer }
  const ends = new Map(); // a cord → what its inlet has of it: { cord, held: finger → its last event, light }
  let ids = 0;
  const keyOf = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`;
  const outOf = (from, out) => {
    const k = `${from} ${out}`;
    if (!outs.has(k))
      outs.set(k, { from, out, light: null, lit: 0, queue: [], down: new Map(), downs: 0, sent: -1e9, timer: 0 });
    return outs.get(k);
  };
  const endOf = (c) => {
    const k = keyOf(c);
    if (!ends.has(k)) ends.set(k, { cord: c, held: new Map(), light: null });
    return ends.get(k);
  };

  /** Light goes to an inlet when it's new there. One that joins later hears how long ago it went out (lit), so it can take up a fade on its way. */
  function shine(o, c) {
    const e = endOf(c);
    if (!o.light || e.light === o.light) return;
    const age = within(o.light.age + Math.max(0, wall() - o.lit) / 1000, 0, DAY);
    if (give(c.to, { in: c.in, light: { ...o.light, age } })) e.light = o.light;
  }
  /** Only a finger whose down an inlet got moves and comes up there. */
  function touch(c, events) {
    const e = endOf(c),
      had = new Map(e.held),
      pass = [];
    for (const x of events) {
      if (x.kind !== 'down' && !e.held.has(x.id)) continue;
      if (x.kind === 'up') e.held.delete(x.id);
      else e.held.set(x.id, x);
      pass.push(x);
    }
    if (pass.length && !give(c.to, { in: c.in, touch: pass })) e.held = had;
  }
  /** Everyone's fingers off: what an inlet still holds comes up. */
  function lift(e) {
    const events = [...e.held.values()].map((x) => ({ ...x, kind: 'up', press: 0, t: wall() }));
    e.held.clear();
    if (events.length) give(e.cord.to, { in: e.cord.in, touch: events });
  }
  function flush(o) {
    o.timer = 0;
    o.sent = now();
    o.downs = 0;
    if (o.light && !o.lit) o.lit = wall();
    const events = o.queue;
    o.queue = [];
    for (const c of cords())
      if (c.from === o.from && c.out === o.out) {
        if (c.type === 'light') shine(o, c);
        else if (events.length) touch(c, events);
      }
  }
  /** At once when the cord has been quiet, or else with the next beat. */
  function soon(o) {
    if (o.timer) return;
    const wait = BEAT - (now() - o.sent);
    if (wait <= 0) flush(o);
    else o.timer = later(() => flush(o), wait);
  }

  return {
    /** Something a card gives out. Answers what's wrong with it, or ''. */
    send(from, out, type, value) {
      const o = outOf(from, out);
      if (type === 'light') {
        const light = safeLight(value);
        if (!light)
          return `“${out}” takes light: { points: [{ at, level }], fade }, up to ${MAX_POINTS} points, with at and level from 0 to 1.`;
        o.light = light;
        o.lit = 0;
        soon(o);
        return '';
      }
      const x = safeTouch(value);
      if (!x)
        return `“${out}” takes a touch: { id, kind, at, press }, with kind "down", "move" or "up", and at and press from 0 to 1.`;
      const finger = o.down.get(x.id),
        put = (kind, id, more = x) => o.queue.push({ ...more, kind, id, t: wall() });
      if (x.kind === 'down') {
        if (finger)
          put('up', finger, { ...x, press: 0 }); // it never said that this one came up
        else if (o.down.size >= MAX_TOUCHES) return '';
        o.down.delete(x.id);
        if (o.downs < MAX_DOWNS) {
          o.downs++;
          o.down.set(x.id, ++ids);
          put('down', ids);
        }
      } else if (!finger) return '';
      else if (x.kind === 'up') {
        o.down.delete(x.id);
        put('up', finger);
      } else {
        const last = o.queue.findLastIndex((e) => e.id === finger);
        if (last >= 0 && o.queue[last].kind === 'move') o.queue[last] = { ...x, id: finger, t: wall() };
        else put('move', finger);
      }
      if (o.queue.length) soon(o);
      return '';
    },
    /** The cords may be others now: light reaches a new one at once, and one that was pulled out lets go. */
    sync() {
      const there = new Map(cords().map((c) => [keyOf(c), c])),
        dark = [];
      for (const [k, e] of ends)
        if (!there.has(k)) {
          ends.delete(k);
          lift(e);
          if (e.light) dark.push(e.cord);
        }
      // Light has no cord left there, so the card hears that, and goes back to what it does by itself.
      for (const c of dark)
        if (![...there.values()].some((x) => x.to === c.to && x.in === c.in)) give(c.to, { in: c.in, light: null });
      for (const c of there.values())
        if (c.type === 'light') {
          const o = outs.get(`${c.from} ${c.out}`);
          if (o && !o.timer) shine(o, c);
        }
    },
    /** A card starts anew or is gone: its fingers come up everywhere, and what it was given is forgotten. */
    stopped(id) {
      for (const [k, o] of outs)
        if (o.from === id) {
          outs.delete(k);
          o.queue = [];
        }
      for (const [k, e] of ends)
        if (e.cord.to === id) ends.delete(k);
        else if (e.cord.from === id) lift(e);
    },
  };
}
