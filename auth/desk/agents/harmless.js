// Which cards an agent may press or set without a yes, and what each lets it do. Harmless means that Hetu itself finds nothing with a risk on the card, or
// anywhere its cords lead, however far. No page in here, only the rules: the server decides by them (src/agents/harmless.js), and the open board looks once
// more just before it presses (harmless-press.js).
//
// - It's a list of what's allowed. A kind of card that isn't on it is a risk, so a new kind is never harmless by accident (test/agents/harmless.test.js goes through them all).
// - It says nothing of who asks, or of what's going on at the desk just now (a show, a lock, a hand): that's for whoever asks.
// - What goes in is one number within a control's range, or a press. There's no way to put words in.
import { ahead, isToolCord } from './uses.js';
import { limitsOf } from '../cards/number-rules.js';
import { CONTROL, portsOf } from '../cords/patch.js';
import { KNOBS } from '../sound/synth-rules.js';

/** What may be pressed or set, and what may lie ahead of it besides. */
export const PRESSED = new Set(['button', 'slider', 'wave', 'osc', 'env', 'tone', 'sample', 'volume', 'pads', 'made']);
export const ON_THE_WAY = new Set([...PRESSED, 'range', 'filter', 'scope', 'spectrum', 'mouse', 'piano']);
/** Those that make or shape sound: they're only for while sound plays because the person started it. */
export const SOUNDS = new Set(['osc', 'env', 'tone', 'sample', 'volume', 'pads']);

/** What other kinds of card bring with them. One that isn't here is 'unknown', which counts as every risk there is. */
const BRINGS = {
  ...Object.fromEntries(['ai', 'paint', 'shot', 'loop', 'ask', 'listen', 'spot', 'chain'].map((k) => [k, 'money'])),
  ...Object.fromEntries(
    ['camera', 'mic', 'screen', 'capture', 'gmail', 'notes', 'feedback'].map((k) => [k, 'personal']),
  ),
  ...Object.fromEntries(['records', 'note', 'tasks', 'items', 'act'].map((k) => [k, 'changes'])),
  ...Object.fromEntries(['homelight', 'lights'].map((k) => [k, 'devices'])),
  ...Object.fromEntries(['browser', 'job', 'source', 'repo'].map((k) => [k, 'computer'])),
  send: 'sends',
  site: 'sends',
  hook: 'internet',
  key: 'access',
};

/** What a custom card's code may call without being a risk by that. Anything else, or the whole of hetu handed on, is unknown. */
const CALLS = new Set(
  'on send ready save convert draw tell seen whenSeen name size icon control display chart axes slider notes space gumball look sheet spots item photo show live follow picture when'.split(
    ' ',
  ),
);
/** The risks that a custom card's code and sockets bring by themselves: [kind]. drawn: whether some chart is drawn by a component someone wrote (components.js). */
export function codeRisks({ code, ports, hosts = [] }, drawn = false) {
  const found = new Set();
  if (hosts.length) found.add('internet');
  for (const [, dot, name] of String(code).matchAll(/\bhetu\b(?:\s*(\?\.|\.)\s*([\w$]+))?/g)) {
    if (name === 'fetch') found.add('internet');
    else if (name === 'tick' || name === 'room' || name === 'store') found.add('changes');
    else if (!dot || !CALLS.has(name)) found.add('unknown');
    if (drawn && (name === 'chart' || name === 'draw')) found.add('unknown');
  }
  // Its sound can be made louder by its code, and what a MIDI or power cord does is for things on a table.
  for (const p of [...(ports?.in || []), ...(ports?.out || [])])
    if (['sound', 'midi', 'power', 'video'].includes(p.type)) found.add('unknown');
  return [...found];
}

/**
 * What pressing or setting this card could reach: [{ kind, by }], by being the card that brings it. Nothing means harmless.
 * boards: all of the person's, as joined(boards, true) gives them (nest.js), so that cords over board cards count.
 * card(pane): the risks of a custom card by its code and what it was given. other(pane): what else the asker knows of any card, as risks.
 */
export function risksOf(boards, id, { card = () => ['unknown'], other = () => [] } = {}) {
  const found = new Map(),
    add = (kind, by) => found.set(`${kind} ${by}`, { kind, by }),
    all = ahead(boards, id);
  if (!all.length) add('unknown', id);
  for (const { board, pane: p } of all) {
    if (!ON_THE_WAY.has(p.app) || (p.id === id && !PRESSED.has(p.app)))
      add(Object.hasOwn(BRINGS, p.app) ? BRINGS[p.app] : 'unknown', p.id);
    // In a stack, a board card, or not chosen yet: these have ways of their own that cords don't show.
    if (p.folder || p.board || p.empty || p.id.includes('.')) add('unknown', p.id);
    if (p.app === 'made') for (const kind of card(p)) add(kind, p.id);
    for (const kind of other(p)) add(kind, p.id);
    for (const c of board.layout.cables) {
      if ((c.from === p.id || c.to === p.id) && isToolCord(board.layout, c)) add('unknown', p.id);
      // How loud it is stays with the person: nothing on the way may turn it.
      if (
        c.to === p.id &&
        p.id !== id &&
        p.app === 'volume' &&
        c.in !== 'sound' &&
        all.some((x) => x.pane.id === c.from)
      )
        add('unknown', p.id);
    }
  }
  return [...found.values()];
}

const number = (name, port, label, from = 0, to = 1) => ({ name, type: 'number', port, label, from, to }),
  trigger = (name, port, label) => ({ name, type: 'trigger', port, label });
const ON_TOP = new Set(['tune', 'cutoff', 'level']);
/** What of a card can be set or pressed: [{ name, type, port, label, from, to }]. A custom card has controls of its own besides, which only its page knows (OWN). */
export function controlsFor(p) {
  if (p?.app === 'slider') {
    const { low, high } = limitsOf(p);
    return [number('level', 'at-value', 'Level', low, high)];
  }
  if (p?.app === 'wave') return [number('speed', 'at-value', 'Speed')];
  if (p?.app === 'button') return [trigger('press', 'at-go', 'Press')];
  if (p?.app === 'pads')
    return Array.from({ length: 16 }, (_, i) => trigger(`pad_${i + 1}`, `at-${i + 1}`, `Pad ${i + 1}`));
  if (SOUNDS.has(p?.app))
    return Object.keys(KNOBS[p.app])
      .filter((k) => !k.endsWith('Bend'))
      .map((k) => number(k, ON_TOP.has(k) ? k : `at-${k}`, k[0].toUpperCase() + k.slice(1)));
  if (p?.app !== 'made') return [];
  return portsOf(p)
    .in.filter((x) => !x.side && ['number', 'trigger'].includes(x.type))
    .map((x) =>
      x.type === 'number' ? number(x.name, x.name, x.label, x.from ?? 0, x.to ?? 1) : trigger(x.name, x.name, x.label),
    );
}
/**
 * The cards of these boards that have something to press, for the agents' list: [{ b, p }]. Last come custom cards whose controls only their page knows.
 * codeOf(pane): a custom card's code. It names controls in these words or not at all, since codeRisks refuses code that hands hetu on.
 */
export function pressable(boards, codeOf) {
  const all = boards.flatMap((b) => b.layout.panes.filter((p) => PRESSED.has(p.app)).map((p) => ({ b, p }))),
    has = ({ p }) => controlsFor(p).length > 0,
    own = ({ p }) => p.app === 'made' && /\bhetu\s*(\?\.|\.)\s*control\b/.test(String(codeOf(p)));
  return [...all.filter(has), ...all.filter((x) => !has(x) && own(x))];
}
/** A custom card's own control of this name, as its page has it: 0 to 1, or a press. */
export const ownControl = (name) => (CONTROL.test(`at-${name}`) ? `at-${name}` : '');
/** The inlet that a cord into this control would take. */
export const inletOf = (p, port) => (p.app === 'wave' && port === 'at-value' ? 'speed' : port);
/** Whether a cord sets it, so that no hand can. */
export const isDriven = (layout, p, port) => layout.cables.some((c) => c.to === p.id && c.in === inletOf(p, port));
