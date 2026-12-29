// Copying the settings of a card onto others that are there already. No page in here, only the rules, for the open board (pasting.js).
//
// Two of Hetu's own cards of one kind share what TAKES lists, which is kept in the board. A custom card keeps its settings itself, in what it saves, so
// there it goes by name (custom/paste-names.js).

import { filterOf } from '../video/filters.js';

/** What goes from one of Hetu's own cards to another of its kind. Never what it holds or stands for (a note, a file, a prompt, a key), what it was allowed, nor whether it's on. */
export const TAKES = {
  camera: ['framing'],
  filter: ['filter'],
  mic: ['value'],
  slider: ['value', 'low', 'high', 'dial'],
  wave: ['value', 'shape', 'flip'],
  range: ['flip', 'low', 'high'],
  scope: ['span'],
  midi: ['knob'],
  piano: ['octave'],
  osc: ['shape', 'octave', 'knobs'],
  env: ['knobs'],
  tone: ['mode', 'knobs'],
  volume: ['knobs'],
  sample: ['knobs', 'mode'],
  ai: ['who', 'model', 'hurry', 'evolve'],
  paint: ['frame', 'fine', 'who', 'model', 'hurry'],
  route: ['by', 'who', 'model'],
  loop: ['rounds'],
  timer: ['every', 'daily', 'tz'],
  listen: ['lang'],
  tasks: ['shows'],
  thoughts: ['shows'],
};
/** What a new card has of these from the start (adding.js). Of all others it has none. */
const STARTS = { loop: { rounds: 10 }, timer: { every: 60 }, filter: { filter: filterOf(null) } };
/** Kinds with something in KEEPS (copy.js) and nothing to paste: all of it is what the card holds, stands for or sets off. A test wants each kind in one of the two. */
export const NOT_PASTED = [
  'places',
  'note',
  'file',
  'lights',
  'homelight',
  'happen',
  'act',
  'pd',
  'ask',
  'send',
  'chain',
  'enter',
  'leave',
  'button',
  'arrival',
  'spot',
  'hook',
  'ais',
  'usage',
  'repo',
  'source',
  'api',
  'part',
  'step',
  'told',
  'browser',
  'site',
  'records',
  'item',
  'items',
  'inventory',
  'thought',
  'entry',
  'shot',
  'style',
  'flyer',
  'key',
  'folder',
];

/** Whether a card has settings that can be copied. */
export const canCopy = (p) => !!p && !p.frozen && (p.app === 'made' || Object.hasOwn(TAKES, p.app));
/** Those of these cards that settings from a card of this kind can go to. */
export const takers = (app, panes) => panes.filter((p) => p.app === app && canCopy(p));
/** The settings of one of Hetu's own cards. */
export const settingsOf = (p) =>
  Object.fromEntries(TAKES[p.app].filter((k) => p[k] !== undefined).map((k) => [k, structuredClone(p[k])]));
const startOf = (p, k) => STARTS[p.app]?.[k];
/** Those that aren't as on a new card, by name. */
export const tweaksOf = (p) =>
  Object.hasOwn(TAKES, p.app)
    ? TAKES[p.app].filter((k) => p[k] !== undefined && JSON.stringify(p[k]) !== JSON.stringify(startOf(p, k)))
    : [];
/** Make them what a new card has. */
export function asNew(p) {
  for (const k of TAKES[p.app]) {
    if (startOf(p, k) === undefined) delete p[k];
    else p[k] = structuredClone(startOf(p, k));
  }
}
/** What to add when a paste made cards paid by use that were free or on a plan before, so nothing goes to a paid AI unsaid. n: how many, of all that changed. */
export const paidSays = (n, all) =>
  !n
    ? ''
    : all === 1
      ? ' It’s now paid by use.'
      : ` ${n === all ? (n === 2 ? 'Both' : `All ${n}`) : `${n} of them`} ${n === 1 ? 'is' : 'are'} now paid by use.`;
/** Give a card these settings. One that the first card doesn't have is as a new card has it, so it goes here too. Answers whether anything changed. */
export function giveSettings(p, set) {
  let some = false;
  for (const k of TAKES[p.app]) {
    if (JSON.stringify(p[k]) === JSON.stringify(set[k])) continue;
    some = true;
    if (set[k] === undefined) delete p[k];
    else p[k] = structuredClone(set[k]);
  }
  return some;
}
