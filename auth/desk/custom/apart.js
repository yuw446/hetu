// Performance mode: custom cards in up to four processes, so a heavy one can't slow the others. All of them share one otherwise. It takes more of the processor,
// and some memory, and makes no card lighter. Off at first, and kept in this browser, so each device has its own; Heavy work turns it on (settings/modes.js).
//
// A card's page comes from one of four addresses, which Chrome gives a process each. What the page is, and how it's sealed, stays as it was (src/custom/apart.js).
// It counts from when the page loads: a card that runs is never moved, since that would start it again.
import { modes } from '../settings/modes.js';
import { safe } from '../settings/safe.js';

const KEY = 'hetu-apart',
  LOADS = 'hetu-apart-loads',
  UNKNOWN = 50, // ms of code a second, for a card that hasn't told yet
  MOST = 300;
export const ELSEWHERE =
    'Not in this browser. It works in Chrome, Edge and other Chromium-based browsers, on a computer.',
  OLD = 'It needs a newer version of this browser.',
  NOT_SET_UP = 'This Hetu isn’t set up for it yet.',
  IN_SAFE = 'Safe mode leaves it off.';

/** Whether this browser is built on Chromium, as Chrome and Edge are, and on a computer, with which version, or 0. Firefox and Safari take names in front of one address for one site, and a phone has no memory to spare. */
const chromium = (says) =>
  !says || says.mobile || says.platform === 'Android'
    ? 0
    : Number((says.brands || []).find((b) => b.brand === 'Chromium')?.version) || 0;
export const canHere = (says = globalThis.navigator?.userAgentData) => chromium(says) >= 152;
/** It could, once it's updated. */
export const oldHere = (says = globalThis.navigator?.userAgentData) => chromium(says) > 0 && !canHere(says);

/** The cards over the lanes, each to the one with the least on it, the heaviest first. loads: [card, ms][]. sums: what each lane has already. Answers card → lane. */
export function spread(loads, sums) {
  const all = [...sums],
    to = new Map();
  for (const [id, ms] of loads.toSorted((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const n = all.indexOf(Math.min(...all));
    to.set(id, n);
    all[n] += ms;
  }
  return to;
}

export function makeApart({
  disk = () => localStorage,
  can = canHere,
  old = oldHere,
  mode = modes,
  safely = safe.on,
  now = Date.now,
} = {}) {
  const read = (key) => {
    try {
      return disk().getItem(key);
    } catch {
      return null;
    }
  };
  const write = (key, text) => {
    try {
      if (text === null) disk().removeItem(key);
      else disk().setItem(key, text);
    } catch {}
  };
  let names = [],
    on = false,
    failed = false,
    ids = () => [],
    wrote = 0;
  const lanes = new Map(),
    loads = new Map();
  const own = () => read(KEY) === '1';
  const load = (id) => Math.max(UNKNOWN, Math.round((loads.get(id) || 0) / 100) * 100); // in steps, so a card mostly keeps its address, and its page
  return {
    /** The page has loaded. list: the addresses the server has for it. cards(): the ids of the open board's custom cards. */
    begin(list, cards) {
      names = Array.isArray(list) ? list : [];
      ids = cards;
      on = !this.why() && mode.on('apart', own());
      try {
        for (const [id, ms] of Object.entries(JSON.parse(read(LOADS)) || {})) if (ms > 0) loads.set(id, ms);
      } catch {}
    },
    own,
    set: (yes) => write(KEY, yes ? '1' : null),
    /** Why it can't be on here, or ''. */
    why: () => (!names.length ? NOT_SET_UP : !can() ? (old() ? OLD : ELSEWHERE) : safely() ? IN_SAFE : ''),
    /** What may be suggested on a heavy board (boards/faster.js): 'off', it can be turned on; 'next', it's on once the page loads again; 'elsewhere' or 'old', not in this
     *  browser. '' for nothing: it's on, isn't set up, just failed, or they turned it off in the mode they're in, or safe mode has it off. */
    chance() {
      if (!names.length || safely() || failed || on) return '';
      if (!can()) return old() ? 'old' : 'elsewhere';
      if (mode.on('apart', own())) return 'next';
      return mode.holds('apart') ? '' : 'off';
    },
    ready: () => names.length > 0,
    /** The address this card's page comes from, or '' for Hetu's own. */
    at(id) {
      if (!on) return '';
      if (!lanes.has(id)) {
        const here = new Set([...ids(), id]),
          sums = names.map(() => 0);
        for (const x of here) if (lanes.has(x)) sums[lanes.get(x)] += load(x);
        const fresh = [...here].filter((x) => !lanes.has(x)).map((x) => [x, load(x)]);
        for (const [x, n] of spread(fresh, sums)) lanes.set(x, n);
      }
      return names[lanes.get(id)];
    },
    /** A page didn't come from there. All that open from now on come the old way, until this page loads again. */
    fails() {
      on = false;
      failed = true;
    },
    /** What a card said about its last second (boardload.js), for where it goes next time. Only its own word, and it decides nothing else. */
    heard(id, m) {
      const ms = (((m?.ms || 0) + (m?.between || 0)) * 1000) / (m?.per || 1000);
      if (!on || !(ms >= 0)) return;
      const was = loads.get(id);
      loads.delete(id); // the ones heard last are kept
      loads.set(id, was === undefined ? Math.min(ms, 1000) : was * 0.9 + Math.min(ms, 1000) * 0.1);
      if (now() - wrote < 10_000) return;
      wrote = now();
      write(LOADS, JSON.stringify(Object.fromEntries([...loads].slice(-MOST).map(([k, v]) => [k, Math.round(v)]))));
    },
  };
}
export const apart = makeApart();

export const ABOUT =
  'Spreads this board’s custom cards over four processes in place of one, so a heavy card doesn’t slow the others. Uses more of your processor, and some memory. For this browser, from the next time the page loads.';
/** Its row in Settings, or null where there's nothing to say. change(fn): does fn to a mode, and what follows from it (choices.js). */
export const apartRow = (change, owner) =>
  apart.ready() || owner
    ? {
        id: 'set-apart',
        name: 'Performance mode',
        about: ABOUT,
        on: !apart.why() && modes.on('apart', apart.own()),
        set: (yes) => {
          if (modes.holds('apart')) return change(() => modes.change('apart', yes));
          apart.set(yes);
          return apart.own() === yes;
        },
        no: apart.why(),
      }
    : null;
