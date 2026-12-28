// What a power cord carries between custom cards: how many volts and watts each end gives or needs. Like a real cable it has two
// ends that know of each other, so it's the one cord that carries both ways: a supply hears what it feeds, and what it feeds hears
// the supply. Only numbers go along it, never text. No page in here, so tests can run it.

export const POWER_IN = 'power',
  POWER_OUT = 'feeds',
  PAUSE = 1000; // PAUSE: ms between two messages to one port
const figure = (v, most) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= most ? Math.round(v * 100) / 100 : undefined;

/** What one end says made safe, or null when it isn't that: { volts?, watts? }. A figure it leaves out isn't known. */
export function safePower(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const volts = figure(v.volts, 1000),
    watts = figure(v.watts, 100_000);
  if ((v.volts !== undefined && volts === undefined) || (v.watts !== undefined && watts === undefined)) return null;
  return { ...(volts === undefined ? {} : { volts }), ...(watts === undefined ? {} : { watts }) };
}

/**
 * cords(): the power cords on the board, each { from, out, to, in }. give(card, message): hands a card { in, power: [{ volts?, watts? }, …] },
 * one for each cord at that port, in the order they were plugged in; answers whether it took it.
 */
export function makePower({ cords, give, now = () => performance.now(), later = setTimeout }) {
  const said = new Map(),
    given = new Map(),
    timers = new Map(); // by `${card} ${port}`: what it says, what it heard last, and when it may hear more
  function hear(key, card, port, list) {
    const text = JSON.stringify(list),
      g = given.get(key);
    if ((g?.text ?? '[]') === text || timers.has(key)) return;
    const wait = g ? PAUSE - (now() - g.at) : 0;
    if (wait > 0)
      return void timers.set(
        key,
        later(() => {
          timers.delete(key);
          sync();
        }, wait),
      );
    if (give(card, { in: port, power: list })) given.set(key, { card, port, text, at: now() });
  }
  /** Everyone hears what's new at the other ends. */
  function sync() {
    const ends = new Map([...given].map(([key, { card, port }]) => [key, { card, port, list: [] }]));
    const add = (card, port, from, its) => {
      const key = `${card} ${port}`;
      if (!ends.has(key)) ends.set(key, { card, port, list: [] });
      ends.get(key).list.push(said.get(`${from} ${its}`) || {});
    };
    for (const c of cords()) {
      add(c.to, c.in, c.from, c.out);
      add(c.from, c.out, c.to, c.in);
    }
    for (const [key, { card, port, list }] of ends) hear(key, card, port, list);
  }
  return {
    sync,
    /** What a card says of itself at one of its power ports. Answers what's wrong with it, or ''. */
    send(card, port, value) {
      const v = safePower(value);
      if (!v) return `“${port}” takes power: { volts, watts }, as numbers. Leave out what isn’t known.`;
      said.set(`${card} ${port}`, v);
      sync();
      return '';
    },
    /** A card starts anew or is gone: what it said and heard is forgotten. */
    stopped(card) {
      for (const m of [said, given]) for (const key of [...m.keys()]) if (key.startsWith(`${card} `)) m.delete(key);
    },
  };
}
