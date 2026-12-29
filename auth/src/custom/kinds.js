// What an agent may put on a board besides an artifact (made.js), how big each is, and what it can be set to while it's added.
//
// Every kind of card in Hetu is either in KINDS or in NOT_FOR_AGENTS with the reason, and a test holds both to the desk's own list
// (test/custom/kinds.test.js). So a new card can't be left out by accident, as the synth cards once were.
import { leavingOf } from '../../desk/cards/leaving-rules.js';
import { shapesOf } from '../../desk/cards/shape-rules.js';
import { FARTHEST } from '../../desk/cards/number-rules.js';
import { SHAPES } from '../../desk/cards/numbers.js';
import { withoutTheirs } from '../../desk/cards/dial-rules.js';
import { DIAL_SETS, dialled, stepWrong } from './slider-set.js';
import { isDeepStrictEqual } from 'node:util';
import { LEAST, MOST_BOXES, placesOf } from '../../desk/cards/places-rules.js';
import { SPANS } from '../../desk/cards/number-rules.js';
import { DRUMS, KNOBS, MODES, OCTAVES, PADS, PLAYS } from '../../desk/sound/synth-rules.js';

// The cards of a chain cost money when they run, so
// those an agent places, changes or plugs something into wait (wait: true in the pane, checked in ai.js) until Fran presses
// Start on the board. Only the desk page can lift that: no tool here does, and a custom card's code can't reach the page.
// A Send webhook, File, Browser or Pd card comes empty: its address, file or patch is Fran's to give, so no setting here takes one.
export const KINDS = {
  note: [360, 288],
  camera: [360, 288],
  screen: [360, 288],
  media: [360, 288],
  filter: [360, 288],
  capture: [360, 288],
  mic: [288, 216],
  mouse: [288, 168],
  slider: [288, 168],
  wave: [288, 216],
  range: [336, 264],
  homelight: [480, 216],
  midi: [360, 240],
  piano: [480, 216],
  osc: [336, 264],
  env: [336, 264],
  tone: [336, 288],
  scope: [336, 240],
  spectrum: [384, 288],
  volume: [288, 168],
  pads: [336, 360],
  sample: [336, 336],
  records: [480, 384],
  made: [360, 288],
  ai: [480, 288],
  loop: [480, 336],
  ask: [360, 288],
  route: [360, 288],
  button: [288, 192],
  timer: [360, 192],
  arrival: [360, 336],
  spot: [360, 384],
  listen: [360, 312],
  hook: [360, 336],
  paint: [360, 408],
  style: [672, 504],
  places: [624, 432],
  shot: [624, 432],
  chain: [360, 288],
  enter: [288, 264],
  leave: [288, 192],
  usage: [360, 288],
  send: [360, 312],
  api: [408, 456],
  file: [408, 336],
  browser: [720, 528],
  site: [480, 360],
  pd: [360, 288],
  repo: [408, 312],
  source: [408, 312],
  item: [264, 312],
  items: [360, 456],
  tasks: [744, 528],
  thoughts: [816, 600],
};
/** The cards only a person puts on a board, and why. */
export const NOT_FOR_AGENTS = {
  key: 'it stands for a saved API key',
  happen: 'it follows what the person does on the desk',
  act: 'it does things on the desk',
  lights: 'it can drive real lamps',
  ais: 'it shows what the AIs do, for the person to watch',
  notes: 'it’s the notes app',
  feedback: 'it shows what people wrote',
  inventory: 'it shows the person’s own boxes and items',
  entry: 'it shows one of the person’s things, and the desk makes it',
  thought: 'it shows one of the person’s thoughts, and the desk makes it',
  invites: 'it shows who invited whom',
  flyer: 'it’s a page for guests',
  gmail: 'it writes in the person’s mailbox',
  apppage: 'it shows a page the person chose from an app they connected',
  system: 'it shows Hetu itself',
  step: 'it tells agents how to work, so only the person writes it',
  told: 'it tells agents how to work, so only the person writes it',
  job: 'it gives an agent work, so only the person adds one',
  routine: 'it starts an agent, so only the person adds one',
  guide: 'Hetu puts it on a new person’s board',
  terms: 'Hetu puts it on a new person’s board',
  part: 'a Repo card makes it',
};

// ---------- settings ----------
const oneOf = (list) => ({
  ok: (v) => list.includes(v),
  is: `one of: ${list.map((x) => JSON.stringify(x)).join(', ')}`,
});
const PART = { ok: (v) => Number.isFinite(v) && v >= 0 && v <= 1, is: 'a number from 0 to 1' },
  ANY = {
    ok: (v) => Number.isFinite(v) && Math.abs(v) <= FARTHEST,
    is: `a number from -${FARTHEST} to ${FARTHEST}`,
  },
  YES = { ok: (v) => typeof v === 'boolean', is: 'true or false' };
const knobs = (app) => {
  const names = Object.keys(KNOBS[app]);
  return {
    ok: (v) =>
      !!v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.entries(v).every(([k, n]) => names.includes(k) && PART.ok(n)),
    is: `an object with any of ${names.join(', ')}, each a number from 0 to 1`,
  };
};
// Fran presses play, and the first sound shouldn't be a shock: no louder than a new card is by itself.
const LOUD = {
  ok: (v) => knobs('volume').ok(v) && (v.level ?? 0) <= KNOBS.volume.level,
  is: `{ level }, from 0 to ${KNOBS.volume.level}: only Fran turns it up further`,
};
const shape = oneOf(Object.keys(SHAPES));
/** Boxes as places-rules.js keeps them, with nothing in them that it would leave out. */
const BOXES = {
  ok: (v) => Array.isArray(v) && isDeepStrictEqual(placesOf({ app: 'places', boxes: v }).boxes || [], v),
  is: `a list of at most ${MOST_BOXES} of { box: [top, left, bottom, right], name, words, what, was }. The numbers are whole, from 0 to 1000, and each side is ${LEAST} or more`,
};
/** What each can be set to: the same names and values as the desk keeps with the board. Nothing here turns a card on. */
export const SETS = {
  wave: { shape, flip: YES },
  places: { boxes: BOXES, frame: oneOf(['square', 'wide', 'tall']) },
  slider: { low: ANY, high: ANY, value: ANY, ...DIAL_SETS },
  range: { low: ANY, high: ANY, flip: YES },
  piano: { octave: oneOf(OCTAVES.filter((o) => o !== 'slow')) },
  osc: { shape, octave: oneOf(OCTAVES), knobs: knobs('osc') },
  env: { knobs: knobs('env') },
  tone: { mode: oneOf(Object.keys(MODES)), knobs: knobs('tone') },
  scope: { span: oneOf(SPANS) },
  volume: { knobs: LOUD },
  sample: {
    shape: oneOf(Object.keys(DRUMS)),
    mode: oneOf(Object.keys(PLAYS)),
    pad: { ok: (v) => Number.isInteger(v) && v >= 1 && v <= PADS, is: `a whole number from 1 to ${PADS}` },
    knobs: knobs('sample'),
  },
};
/** The settings an agent gave a new card: { set }, or { why } they can't be. */
export function setsOf(app, settings) {
  if (settings === undefined) return { set: {} };
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    return { why: 'settings is an object, like { "octave": "-1" }.' };
  const may = SETS[app];
  if (!may) return { why: 'settings isn’t for this kind of card.' };
  for (const [k, v] of Object.entries(settings)) {
    if (!Object.hasOwn(may, k))
      return { why: `This kind of card has no setting ${k.slice(0, 40)}. It has: ${Object.keys(may).join(', ')}.` };
    if (!may[k].ok(v)) return { why: `${k} is ${may[k].is}.` };
  }
  if (app === 'range' && (settings.low ?? 0) > (settings.high ?? 1)) return { why: 'low can’t be above high.' };
  if (app === 'slider') {
    const { low = 0, high = 1, value } = settings;
    if (low >= high) return { why: 'low has to be under high.' };
    if (value !== undefined && (value < low || value > high)) return { why: 'value lies between low and high.' };
    const why = stepWrong(settings);
    if (why) return { why };
    return { set: dialled(structuredClone(settings)) };
  }
  return { set: structuredClone(settings) };
}
/** The settings a card has, for the agent to read, or null. */
export function setOf(p) {
  if (p.app === 'site') return { shapes: shapesOf(p).map((id) => id || 'wide'), leaving: leavingOf(p) };
  if (p.app === 'slider') p = { ...p, ...withoutTheirs(p).dial };
  const has = Object.keys(SETS[p.app] || {}).filter((k) => p[k] !== undefined);
  return has.length ? Object.fromEntries(has.map((k) => [k, p[k]])) : null;
}

/** How far from the middle of a board an agent may put a card. */
export const FAR = 20_000;
/** Where an agent would like a card's top left corner (nearFree in made.js takes the nearest room to it): { x, y }, null when it doesn't say, or { why } it can't be. */
export function spotOf(at) {
  if (at === undefined) return null;
  const ok = (n) => Number.isInteger(n) && Math.abs(n) <= FAR;
  return ok(at?.x) && ok(at?.y)
    ? { x: at.x, y: at.y }
    : { why: `at is { x, y }, the card’s top left corner: whole numbers from -${FAR} to ${FAR}.` };
}
