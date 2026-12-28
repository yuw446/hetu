// The video filters by name, for what isn't the card itself: its title, the lists of cards, board files and agents. What each one does to a picture is in the
// card's own open code, basics/filter.html. test/custom/open-rules.test.js holds the two against each other.
// start is where the slider is at first; one without it has no slider. remembers: it looks back at what it gave out one frame ago, so it has to see every one.
export const FILTERS = {
  trails: { label: 'Trails', start: 0.7, remembers: true },
  glow: { label: 'Glow', start: 0.5 },
  edges: { label: 'Edges', start: 0.5 },
  pixels: { label: 'Pixels', start: 0.3 },
  kaleidoscope: { label: 'Kaleidoscope', start: 0.4 },
  hue: { label: 'Hue', start: 0.33 },
  mono: { label: 'Black and white', start: 1 },
  threshold: { label: 'Threshold', start: 0.5 },
  posterize: { label: 'Posterize', start: 0.6 },
  invert: { label: 'Invert', start: 1 },
  blur: { label: 'Blur', start: 0.4 },
  mirror: { label: 'Mirror' },
};
export const FIRST = 'trails';

/** A pane's filter, made whole: a kind this page doesn't know, or none, is the first one. */
export function filterOf(pane) {
  const f = pane?.filter || {},
    kind = Object.hasOwn(FILTERS, f.kind) ? f.kind : FIRST;
  const amount =
    Number.isFinite(f.amount) && kind === f.kind ? Math.max(0, Math.min(1, f.amount)) : (FILTERS[kind].start ?? 0);
  return { kind, amount };
}
