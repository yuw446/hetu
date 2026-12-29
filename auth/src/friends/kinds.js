// Which kinds of card can be shown to friends besides those that go on a website too (cards/site-board.js), and why another one can't. What goes out of each is in may.js and results.js.

/** Shown by what they came to, and only to look at: the last answer, picture, clip or file (results.js). */
export const RESULTS = { ai: ['result'], paint: ['result'], shot: ['result'], api: ['result'], file: ['result'] };
export const isResult = (app) => Object.hasOwn(RESULTS, app);
/** Set like a slider, and run in each friend's own browser: only where they work together, since the page to watch has none of these. */
export const SIGNALS = new Set([
  'range',
  'wave',
  'scope',
  'spectrum',
  'filter',
  'osc',
  'env',
  'tone',
  'piano',
  'pads',
  'volume',
]);
const SITE = new Set(['made', 'slider', 'button', 'note']);

/** Kinds of file that are never shown, by the kind the card has of itself (desk/cards/file-ends.js). */
const FILES = new Set(['model', 'pdf', 'drawing', 'other']);
const OTHER = 'This kind of card can’t be shown live yet.',
  FILE = 'This kind of file can’t be shown live yet.',
  TOGETHER = 'This kind of card shows only in Work together.',
  WHY = {
    media: 'Its file is only in your browser. Put it in a File card to show it.',
    sample: 'Its sound can’t be shown live yet.',
  };

/** Those that can go, with what goes besides the fields in may.js: for the rules of site-board.js. */
export const moreFor = (together) =>
  together ? { ...RESULTS, ...Object.fromEntries([...SIGNALS].map((app) => [app, []])) } : RESULTS;
/** Why this card can't be shown, or ''. What's private or sensitive is looked at apart. */
export function whyNot(p, together) {
  if (p.app === 'file' && FILES.has(p.file)) return FILE;
  if (!together && (SIGNALS.has(p.app) || p.app === 'folder')) return TOGETHER;
  if (SIGNALS.has(p.app) || p.app === 'folder') return '';
  return SITE.has(p.app) || isResult(p.app) ? '' : WHY[p.app] || OTHER;
}
export const NO_FILE = FILE;
