// A locked board: they use it, and can't change how it's made by mistake. This only guards against slips. What's private or
// risky has sensitive cards (sensitive.js) and safe mode (safe.js), and an agent they let change a board still can.
// Only the rules are in here, so tests can run them; desk.js asks them before it does something.
//
// Use is what a card is for: its sliders, knobs and pads, Start and Stop, a chat, rows, tasks, reading notes, going in and out of
// stacks. What it's made of stays: where cards stand, their size and look, their cords, and the settings on them.

/** The fields of a card that are settings. A new setting that a card keeps in the board goes in here. */
export const SETS = new Set([
  'who',
  'model',
  'hurry',
  'auto',
  'alone',
  'rounds',
  'evolve',
  'pinned',
  'frame',
  'fine',
  'secs',
  'res',
  'by',
  'ways',
  'question',
  'sure',
  'board',
  'busy',
  'every',
  'daily',
  'tz',
  'watch',
  'look',
  'lang',
  'calls',
  'key',
  'service',
  'repo',
  'what',
  'limit',
  'of',
  'shape',
  'mode',
  'pad',
  'knob',
  'item',
  'box',
  'tags',
  'picks',
  'follow',
  'skips',
  'flip',
  'dial',
  'span',
  'shapes',
  'leaving',
]);
/** Where a card stands, and how it looks. */
const STANDS = new Set([
  'x',
  'y',
  'w',
  'h',
  'fits',
  'folder',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'name',
  'sockets',
  'view',
  'faces',
  'front',
  'names',
  'controls',
  'app',
  'frozen',
]);
const same = (a, b) => (a ?? null) === (b ?? null) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const one = (k, was, now) => (k === 'filter' ? was?.kind !== now?.kind : SETS.has(k) && !same(was, now));

/** Whether a change to a card is a change to its settings. A filter's amount is use, which filter it is isn't. A Sample card's shape is the sound in it, and recording is use. */
export const setsIt = (p, change) =>
  Object.keys(change).some((k) => !(k === 'shape' && p.app === 'sample') && one(k, p[k], change[k]));
/** Whether a step of undo.js was only use, so it can be taken back on a locked board. */
export const onlyUse = (d) =>
  !d.name &&
  ![d.added, d.gone, d.plugged, d.pulled, d.hidden, d.look].some((x) => x.length) &&
  d.set.every((s) => s.f.every(([k, was, now]) => !STANDS.has(k) && !one(k, was, now)));

/** Whether what a step of undo.js changed inside a card is a setting: a prompt, a video's length, a list's columns. Rows, tasks and notes are use. */
export const setsWords = (words) =>
  words.kind === 'ask' ||
  words.kind === 'shot' ||
  words.kind === 'style' ||
  words.kind === 'paste' ||
  (words.kind === 'rows' && words.was.some((x) => x.column));

/** A line of a menu that opens a submenu, or none when there's nothing in it. In play mode it opens unless all in it would change the board. */
export function group(label, icon, items) {
  const all = items.filter(Boolean),
    some = all.filter((x) => x !== 'sep' && !x.hint);
  return some.length ? { label, icon, fix: some.every((x) => x.fix), items: () => all } : null;
}
/** A menu without what can't be used now, nor a submenu with nothing in it but that, nor a line at its end. */
export function usable(items) {
  const some = (all) => all.some((x) => x && x !== 'sep' && !x.hint),
    kept = items.filter((x) => x && (x === 'sep' || (!x.disabled && (!x.items || some(x.items())))));
  while (kept.at(-1) === 'sep') kept.pop();
  return kept;
}

/** The kinds of card whose own fields are settings: a prompt, who answers, how often. In the others a field is for use, as in a note or a list. */
const SET_UP = new Set([
  'ai',
  'paint',
  'shot',
  'style',
  'places',
  'route',
  'chain',
  'loop',
  'enter',
  'leave',
  'timer',
  'arrival',
  'hook',
  'send',
  'job',
  'listen',
  'spot',
  'ais',
  'usage',
  'wave',
  'filter',
  'key',
  'repo',
  'source',
  'api',
  'osc',
  'env',
  'tone',
  'piano',
  'pads',
  'sample',
  'volume',
  'scope',
  'spectrum',
]);
export const isSetUp = (app) => SET_UP.has(app);
/** A setting on a card, as it stands on the page. data-use and data-free mark a field that's for use all the same, data-set a button that isn't. */
const IN = '.pane[data-sets] .pane-body',
  FREE = ':not([data-use], [data-use] *, [data-free], [data-free] *)';
export const CHOICES = [
  `${IN} :is(select, input:is([type="checkbox"], [type="radio"], [type="number"], [type="time"]))${FREE}`,
  '.records-more select',
  '.records-columns button',
  '.pane-body [data-set]',
].join(', ');
export const WORDS = [
  `${IN} :is(textarea, input:is([type="text"], [type="url"], :not([type])))${FREE}`,
  '.records-more input',
].join(', ');

/** What someone presses, drags or types in on a card, which takes nothing while a board's controls are locked (clamping.js; clamped.css has the same list). */
export const PRESSED =
  'button, input, select, textarea, label, summary, canvas, [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="tab"], [contenteditable], .pads, .piano, .env-chart, .web-page:not(:has(> iframe))';
/** What still takes a press there: links, a question that waits for a yes, the card's chat, filling the window, stopping a stack, and sockets, whose menus say what can be done. */
export const FREE_STILL =
  'a[href], [data-asks], .talk, [data-act="focus"], [data-act="halt"], .talk-sign, .port, .side-tab, .agent-point';

/** Which boards are locked, for this person. ids: what the server or this device keeps. What was pressed here stands until it's saved. */
export function makeFixed(ids = []) {
  let kept = new Set(ids),
    turn = 0;
  const waits = new Map(); // a board's id → whether it's locked, not saved yet
  return {
    has: (id) => waits.get(id) ?? kept.has(id),
    list: () => [...new Set([...kept, ...waits.keys()])].filter((id) => waits.get(id) ?? kept.has(id)),
    set(id, on) {
      waits.set(id, on);
      turn++;
    },
    /** The next one to save, [id, on], or null. */
    next: () => [...waits][0] || null,
    saved(id, on, ids) {
      kept = new Set(ids);
      if (waits.get(id) === on) waits.delete(id);
      turn++;
    },
    drop(id) {
      waits.delete(id);
      turn++;
    },
    /** When a question to the server began, to tell an answer that's older than a press here. */
    turn: () => turn,
    /** What the server says. Answers whether something is different now. */
    hear(ids, since = turn) {
      if (since !== turn || !Array.isArray(ids)) return false;
      const was = JSON.stringify(this.list().sort());
      kept = new Set(ids);
      return JSON.stringify(this.list().sort()) !== was;
    },
  };
}
