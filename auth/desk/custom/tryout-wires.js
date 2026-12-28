// The cords between cards that are tested together (tryout.js). They carry as the board's do, by the same rules, and only from one copy to another.
import { makeSignals } from '../cords/signals.js';
import { makePower } from '../cords/power.js';
import { UNIT, heldIn } from '../cards/number-rules.js';
import { stepsIn } from '../cords/patch.js';

const TEXTS = 200, // ms: text goes on at most five times a second, as on the board (made.js)
  FRAME = 16,
  MOST = 500, // values a second out of one outlet: more is two cards that answer each other without end
  STILL = 250; // ms without anything on its way, after which the cards count as quiet
const START = JSON.stringify([]);

/** cords: [{ from, out, to, in, type, list, gives, takes }], as the board has them. gives, takes: { low, high }, a number's ends when they aren't 0 and 1. copies(): Map(card → its copy, tryout-card.js). names(card): what it's called. */
export function makeWires({ cords, copies, names, now = () => performance.now(), later = setTimeout }) {
  const texts = new Map(), // `${card} ${outlet}` → its text, or its number below
    numbers = new Map(),
    given = new Map(), // `${card} ${inlet}` → what it got last
    timers = new Set();
  const counts = new Map(); // `${card} ${outlet}` → [the second, how many in it]
  let on = false,
    stopped = '',
    last = -Infinity,
    flowing = false,
    moving = false;
  const of = (type) => cords.filter((c) => c.type === type);
  function tooMany(card, name) {
    const key = `${card} ${name}`,
      second = Math.floor(now() / 1000),
      [of, n] = counts.get(key) || [];
    counts.set(key, [second, of === second ? n + 1 : 1]);
    if (of !== second || n < MOST) return false;
    stopped = `More than ${MOST} values a second came out of “${name}” of “${names(card)}”, so the test was stopped. Look for cards that answer each other without end.`;
    end();
    return true;
  }
  function end() {
    on = false;
    for (const t of timers) clearTimeout(t);
    timers.clear();
  }
  const give = (card, m, handed) => {
    if (!on) {
      for (const x of handed || []) x.close();
      return false;
    }
    const took = copies().get(card).into(m, handed);
    if (took) last = now();
    return !!took;
  };
  const signals = makeSignals({ cords: () => (on ? cords : []).filter((c) => /^(touch|light)$/.test(c.type)), give });
  const power = makePower({ cords: () => (on ? of('power') : []), give });
  const soon = (fn, ms) => {
    const t = later(() => {
      timers.delete(t);
      if (on) fn();
    }, ms);
    timers.add(t);
  };
  /** Each inlet once, with the cords into it. */
  const inlets = (type) => {
    const all = new Map();
    for (const c of of(type)) all.set(`${c.to} ${c.in}`, [...(all.get(`${c.to} ${c.in}`) || []), c]);
    return all;
  };
  function flow() {
    flowing = false;
    for (const [key, from] of inlets('text')) {
      const { to, in: name, list } = from[0],
        parts = from.map((c) => ({ title: names(c.from), text: texts.get(`${c.from} ${c.out}`) ?? '' }));
      if (list) {
        const seen = given.get(key) || new Map(),
          step = stepsIn(
            parts.map((x) => x.text),
            seen,
          );
        given.set(key, seen);
        if (step) give(to, { in: name, step });
        continue;
      }
      const is = JSON.stringify(parts);
      if ((given.get(key) ?? START) === is) continue;
      given.set(key, is);
      const text = parts
        .map((x) => x.text)
        .filter((x) => x.trim())
        .join('\n\n');
      give(to, { in: name, text, parts });
    }
  }
  function move() {
    moving = false;
    for (const [key, from] of inlets('number')) {
      const { from: card, out, to, in: name, takes = UNIT, gives = UNIT } = from.at(-1),
        gave = numbers.get(`${card} ${out}`) ?? null,
        n = gave === null ? null : heldIn(gave, takes),
        had = given.get(key) ?? null,
        far = takes.high - takes.low,
        least = 0.0005 * Math.min(far, gives.high - gives.low || far);
      if (n === had || (n !== null && had !== null && Math.abs(n - had) < least)) continue;
      given.set(key, n);
      give(to, {
        in: name,
        number: n,
        ...(n === null || gives === UNIT ? {} : { ends: { from: gives.low, to: gives.high } }),
        ...(n === null || takes === UNIT ? {} : { place: (n - takes.low) / far }),
      });
    }
  }
  return {
    /** Every card is up: what they gave out so far goes on, and from here all of it does. */
    begin() {
      on = true;
      flow();
      move();
      signals.sync();
      power.sync();
    },
    end,
    /** Why nothing goes along the cords any more, or ''. */
    stopped: () => stopped,
    /** What a card gives out, once it's known to be what that outlet takes. */
    send(card, out, value, picture) {
      const mine = cords.filter(
        (c) => (c.from === card && c.out === out) || (c.type === 'power' && c.to === card && c.in === out),
      );
      // Numbers and texts go on a few times a second, however many come.
      if (on && mine.length && !['number', 'text'].includes(mine[0].type) && tooMany(card, out))
        return picture?.close();
      if (picture) {
        const to = on ? mine : [];
        Promise.all(
          to.map(async (c) => {
            const x = await createImageBitmap(picture);
            on ? copies().get(c.to).film(c.in, x) : x.close();
          }),
        )
          .catch(() => {})
          .then(() => picture.close());
        return;
      }
      if (!mine.length) return;
      const { type } = mine[0],
        key = `${card} ${out}`;
      if (type === 'text') {
        const text = value === null ? 'null' : String(value ?? '');
        if (texts.get(key) === text) return;
        texts.set(key, text);
        last = now();
        if (!flowing) soon(flow, TEXTS);
        flowing = true;
      } else if (type === 'number') {
        if (value === null) numbers.delete(key);
        else numbers.set(key, heldIn(Number(value), mine[0].gives || UNIT));
        if (!moving) soon(move, FRAME);
        moving = true;
      } else if (type === 'touch' || type === 'light') signals.send(card, out, type, value);
      else if (type === 'power') power.send(card, out, value);
      else if (type === 'trigger') for (const c of mine) give(c.to, { in: c.in, trigger: true });
    },
    busy: () => flowing || moving || now() - last < STILL,
  };
}
