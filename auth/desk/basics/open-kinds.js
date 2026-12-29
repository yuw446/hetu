// Which of Hetu's own cards have code that anyone may read and change (host.js, src/basics/), and what such a card keeps.

/** kind → what it keeps on the board, by name, with what each is when the board says nothing (undefined: the card's own code decides). */
export const OPEN_KINDS = {
  slider: { value: undefined, low: 0, high: 1, label: '', unit: '', step: 0, upright: false, look: 'line' },
  wave: { value: undefined, shape: 'sine', flip: false },
  range: { low: 0, high: 1, flip: false },
  filter: { kind: undefined, amount: undefined },
  button: { busy: 'queue' },
};
/** Those that keep it together, under one name on the board. */
const WITHIN = { filter: 'filter' };
/** Those that keep some of it together: the name on the board, and what's in there. */
const PARTLY = { slider: ['dial', ['label', 'unit', 'step', 'upright', 'look']] };
/** What's in such a part, and nothing of the card itself by the same name. */
const pick = (had, app) => Object.fromEntries(PARTLY[app][1].map((k) => [k, had?.[k]]));
export const isOpenKind = (app) => Object.hasOwn(OPEN_KINDS, app);

/** What a card keeps, as its code gets it from hetu.ready: all of it, or null while it was never set. */
export function savedOf(pane) {
  const keeps = Object.entries(OPEN_KINDS[pane.app]),
    [part] = PARTLY[pane.app] || [],
    on = WITHIN[pane.app] ? pane[WITHIN[pane.app]] || {} : part ? { ...pane, ...pick(pane[part], pane.app) } : pane,
    had = keeps.filter(([k]) => on[k] !== undefined);
  return had.length ? Object.fromEntries(keeps.map(([k, usual]) => [k, on[k] ?? usual])) : null;
}
/** A card as it stands when making it theirs is offered: its kind, name and settings. What it's set to, its place and its size may change meanwhile. */
export function markOf(pane) {
  if (!isOpenKind(pane?.app)) return '';
  const { value: _, ...set } = { ...OPEN_KINDS[pane.app], ...savedOf(pane) };
  return JSON.stringify([pane.app, pane.name || '', !!pane.frozen, set]);
}
/** The other way: what to put on the board for what the code gave to hetu.save. What's as usual isn't kept (undefined). */
export function boardOf(app, saved) {
  const all = Object.fromEntries(
    Object.entries(OPEN_KINDS[app]).map(([k, usual]) => [
      k,
      saved?.[k] === usual ? undefined : (saved?.[k] ?? undefined),
    ]),
  );
  const together = (some) => (Object.values(some).some((v) => v !== undefined) ? some : undefined);
  if (WITHIN[app]) return { [WITHIN[app]]: together(all) };
  if (!PARTLY[app]) return all;
  const [part, names] = PARTLY[app];
  return {
    ...Object.fromEntries(Object.entries(all).filter(([k]) => !names.includes(k))),
    [part]: together(pick(all, app)),
  };
}
