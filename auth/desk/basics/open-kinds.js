// Which of Hetu's own cards have code that anyone may read and change (host.js, src/basics/), and what such a card keeps.

/** kind → what it keeps on the board, by name, with what each is when the board says nothing (undefined: the card's own code decides). */
export const OPEN_KINDS = {
  slider: { value: undefined, low: 0, high: 1 },
  wave: { value: undefined, shape: 'sine', flip: false },
  range: { low: 0, high: 1, flip: false },
  filter: { kind: undefined, amount: undefined },
  button: { busy: 'queue' },
};
/** Those that keep it together, under one name on the board. */
const WITHIN = { filter: 'filter' };
export const isOpenKind = (app) => Object.hasOwn(OPEN_KINDS, app);

/** What a card keeps, as its code gets it from hetu.ready: all of it, or null while it was never set. */
export function savedOf(pane) {
  const keeps = Object.entries(OPEN_KINDS[pane.app]),
    on = WITHIN[pane.app] ? pane[WITHIN[pane.app]] || {} : pane,
    had = keeps.filter(([k]) => on[k] !== undefined);
  return had.length ? Object.fromEntries(keeps.map(([k, usual]) => [k, on[k] ?? usual])) : null;
}
/** The other way: what to put on the board for what the code gave to hetu.save. What's as usual isn't kept (undefined). */
export function boardOf(app, saved) {
  const all = Object.fromEntries(
    Object.entries(OPEN_KINDS[app]).map(([k, usual]) => [
      k,
      saved?.[k] === usual ? undefined : (saved?.[k] ?? undefined),
    ]),
  );
  if (!WITHIN[app]) return all;
  return { [WITHIN[app]]: Object.values(all).some((v) => v !== undefined) ? all : undefined };
}
