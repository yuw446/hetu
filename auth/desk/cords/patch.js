// Patching on a board, like Pure Data: a card has inlets on its top edge and outlets on its bottom edge, and a cord
// from an outlet to an inlet carries data. No page in here, only the rules, so tests can run them.
//
// A cord is { from, out, to, in }: the pane it leaves, that pane's outlet, the pane it enters, that pane's inlet.

import { stepOf, stepsIn } from './list-steps.js';
import { APPS } from './app-ports.js';
import { SITE } from './site-ports.js';
import { fromSite, statsThatStart } from './site-stats.js';
import { BLANK_PORT } from '../agents/blanks.js';
import { blockPort } from './block-ports.js';
import { apiPorts, blankInlets } from './api-ports.js';
import { isSocket, isToolCord, toolOf, toolsOf, leadsTo } from '../agents/uses.js';
import { POWER_IN, POWER_OUT } from './power.js';
import { portKind } from './text-kinds.js';
import { FARTHEST, statedEnds } from '../cards/number-rules.js';
import { formsTrouble, kindOfForms, portForms } from './forms.js';
import { saidTakes, takesTrouble } from './takes.js';
import { opensTrouble, portOpens } from './port-opens.js';
import { asksOne, switchOut } from './switch-rules.js';
import { MAX_JOIN, boxesInto, cordNotes, isPlaces, picturesThrough } from './joined.js';
import { givesSeveral } from './passed.js';
import { filePorts, withFile } from './file-ports.js';
import { isDeskCard, joins } from '../cards/happen-rules.js';

/** What a press gets while the cards it would set off still wait for Start (src/agents/ai.js says it, and the page takes it down after Start). */
export const WAITS = 'An agent set this up. Press Start on the board first.';

// short: the port's name in the row that shows when you point at its card, where the label doesn't start with it (shortOf).
// single: an inlet that holds one cord, so plugging in another takes its place.
const TEXT_IN = { name: 'text', type: 'text', label: 'Text in' },
  TEXT_OUT = { name: 'text', type: 'text', label: 'Text out' };
const VIDEO_IN = { name: 'video', type: 'video', label: 'Video in', single: true },
  VIDEO_OUT = { name: 'video', type: 'video', label: 'Video out' };
const TRIGGER_OUT = { name: 'trigger', type: 'trigger', label: 'Trigger out' };
const number = (name, label) => ({ name, type: 'number', label });
const EVENTS_OUT = { name: 'events', type: 'event', label: 'Events out: plug into an Event trigger' };
// A still picture, as against live video: what a Semantic card can look at.
const IMAGE_OUT = { name: 'image', type: 'image', label: 'Picture out: the one it froze' };
const LEVEL_OUT = number('level', 'Level out');
const SOUND_IN = { name: 'sound', type: 'sound', label: 'Sound in' },
  SOUND_OUT = { name: 'sound', type: 'sound', label: 'Sound out' };
const NOTES_IN = { name: 'midi', type: 'midi', label: 'Notes in: from a Piano or a MIDI card', short: 'Notes' };
// A cord from a Key card (key.js) means "may use this key". Nothing runs through it, and only the person plugs one in. Their names have a dash,
// which no port of a custom card can have (PORT_NAME), so a card can't pass one of its own off as one.
export const KEY_IN = 'key-in',
  KEY_OUT = 'key-out';
const KEY = {
  name: KEY_IN,
  type: 'key',
  label: 'Key in: the one it may use, from a Key card',
  short: 'Key',
  single: true,
};
// An art style (style.js): its words, its rules and its pictures, all by one cord. A card follows one style at a time.
const STYLE_IN = {
  name: 'style',
  type: 'style',
  label: 'Style in: the look to follow, from a Style card',
  short: 'Style',
  single: true,
};
const BOX_IN = {
  name: 'box',
  type: 'box',
  label: 'Box in: the one picked on a Boxes card',
  short: 'Box',
  single: true,
};
/** By which part of the inventory a card shows. */
const INVENTORY_PORTS = {
  boxes: { in: [], out: [{ name: 'box', type: 'box', label: 'Box out: the one you picked', short: 'Box' }] },
  items: { in: [BOX_IN], out: [{ name: 'item', type: 'item', label: 'Item out: the one you picked', short: 'Item' }] },
  item: {
    in: [{ name: 'item', type: 'item', label: 'Item in: the one picked in a list', short: 'Item', single: true }],
    out: [],
  },
  add: { in: [{ ...BOX_IN, label: 'Box in: where new items go' }], out: [] },
};
/** What each kind of pane takes in and gives out. A cord joins only ports of the same type. */
const PORTS = {
  note: { in: [TEXT_IN], out: [TEXT_OUT] },
  camera: { in: [], out: [VIDEO_OUT] },
  screen: { in: [], out: [VIDEO_OUT] },
  media: { in: [], out: [VIDEO_OUT, { ...IMAGE_OUT, label: 'Picture out: the image, or the video as it is then' }] },
  filter: {
    in: [VIDEO_IN, { ...number('amount', 'Slider in: a number that moves it'), single: true }],
    out: [VIDEO_OUT],
  },
  // Lights that match the video (lights.js). A pretend room for now: nothing goes out to a real light.
  lights: {
    in: [
      VIDEO_IN,
      { ...number('level', 'Brightness in: a number that moves it'), short: 'Bright', single: true },
      { name: 'night', type: 'trigger', label: 'Good night in: the lights go out one by one', short: 'Night' },
    ],
    out: [],
  },
  // A real light at home (home-light.js). It plays only after a press on it.
  // Something the person does on the desk, and something the desk does then (happen.js). These two go into each other only (happen-rules.js).
  happen: { in: [], out: [{ ...TRIGGER_OUT, label: 'Trigger out: into a Desk action' }] },
  act: { in: [{ name: 'do', type: 'trigger', label: 'Do it: from a Desk event', short: 'Do' }], out: [] },
  homelight: {
    in: [
      {
        name: 'light',
        type: 'light',
        label: 'Light in: what the real light should show',
        short: 'Light',
        single: true,
      },
    ],
    out: [],
  },
  site: SITE,
  browser: {
    in: [], // a web page. What was on it when they pressed Take, and nothing by itself (src/cards/browser-taken.js)
    out: [
      { ...TEXT_OUT, label: 'Words out: those on the page when you pressed Take', short: 'Words' },
      { ...IMAGE_OUT, label: 'Picture out: the page when you pressed Take' },
    ],
  },
  capture: {
    in: [
      VIDEO_IN,
      { name: 'sound', type: 'sound', label: 'Sound in', single: true },
      { name: 'freeze', type: 'trigger', label: 'Trigger in: freezes a picture', short: 'Freeze' },
    ],
    out: [IMAGE_OUT],
  },
  // Numbers run from 0 to 1, or between the ends set on a Slider or a Range card (numbers.js).
  mic: { in: [], out: [LEVEL_OUT, { name: 'sound', type: 'sound', label: 'Sound out' }] },
  mouse: { in: [], out: [number('x', 'Across out'), number('y', 'Up out')] },
  slider: { in: [], out: [LEVEL_OUT] },
  wave: { in: [{ ...number('speed', 'Speed in: a number that moves it'), single: true }], out: [LEVEL_OUT] },
  // Gives a number on inverted, or between two others.
  range: {
    in: [{ ...number('level', 'Number in: the one to change'), single: true }],
    out: [{ ...LEVEL_OUT, label: 'Number out: inverted, or in its new range' }],
  },
  // A keyboard, pads or knobs plugged into the computer (midi.js).
  midi: {
    in: [],
    out: [
      { name: 'midi', type: 'midi', label: 'MIDI out: every event, for a custom card' },
      number('note', 'Note out: low to high'),
      number('force', 'Force out: how hard a key is struck, then pressed'),
      number('bend', 'Bend out: 0.5 is straight'),
      number('slide', 'Slide out: along the key, on keyboards that feel it'),
      number('knob', 'Knob out'),
      { name: 'hit', type: 'trigger', label: 'Hit out: each key or pad pressed' },
    ],
  },
  // The synth cards (synth.js). Several sounds plugged into one of their inlets are added up.
  piano: { in: [], out: [{ name: 'midi', type: 'midi', label: 'Notes out: the keys you press', short: 'Notes' }] },
  pads: { in: [], out: [{ name: 'midi', type: 'midi', label: 'Notes out: the pads you press', short: 'Notes' }] },
  // Its sound inlet is only for recording: what comes in doesn't go on.
  sample: {
    in: [
      { ...NOTES_IN, label: 'Notes in: from Pads, a Piano or a MIDI card' },
      { name: 'hit', type: 'trigger', label: 'Hit in: plays it without a note', short: 'Hit' },
      { ...SOUND_IN, label: 'Sound in: what it records', short: 'Record' },
      { ...number('tune', 'Tune in: a number that moves its pitch'), single: true },
    ],
    out: [SOUND_OUT],
  },
  osc: {
    in: [
      NOTES_IN,
      { name: 'bend', type: 'sound', label: 'Bend in: a wave that moves its pitch', short: 'Bend' },
      { ...number('tune', 'Tune in: a number that moves its pitch'), single: true },
    ],
    out: [SOUND_OUT],
  },
  env: {
    in: [
      SOUND_IN,
      NOTES_IN,
      { name: 'hit', type: 'trigger', label: 'Hit in: sets it off without a note', short: 'Hit' },
    ],
    out: [{ ...SOUND_OUT, label: 'Sound out: or its own shape, with no sound plugged in' }],
  },
  tone: {
    in: [
      SOUND_IN,
      { name: 'sweep', type: 'sound', label: 'Sweep in: a wave or an envelope that moves the cutoff', short: 'Sweep' },
      { ...number('cutoff', 'Cutoff in: a number that moves it'), single: true },
    ],
    out: [SOUND_OUT],
  },
  scope: {
    in: [SOUND_IN, { ...number('level', 'Number in: from a Wave, a Slider or a Mic, say'), single: true }],
    out: [
      { ...SOUND_OUT, label: 'Sound out: just as it came in' },
      { ...LEVEL_OUT, label: 'Number out: just as it came in' },
    ],
  },
  spectrum: { in: [SOUND_IN], out: [{ ...SOUND_OUT, label: 'Sound out: just as it came in' }] },
  volume: {
    in: [SOUND_IN, { ...number('level', 'Volume in: a number that moves it'), short: 'Volume', single: true }],
    out: [{ ...SOUND_OUT, label: 'Sound out: for a recording, say' }],
  },
  // A Semantic card (ai.js) gives out its answer. A trigger, Pd's bang, carries nothing: it sets off what it's plugged into.
  // Text into its prompt inlet stands in for the typed prompt. It never sets the card off: only the text and trigger inlets do.
  ai: {
    in: [
      { ...TEXT_IN, label: 'Text in: what it works on' },
      { name: 'prompt', type: 'text', label: 'Prompt in: used in place of the typed one', short: 'Prompt' },
      { name: 'run', type: 'trigger', label: 'Trigger in: runs this card', short: 'Run' },
      { name: 'image', type: 'image', label: 'Picture in: from a Picture, Style, File or Capture card', single: true },
      STYLE_IN,
      KEY,
      { name: 'tools', type: 'tool', label: 'Tools in: cards it may use', short: 'Tools' },
    ],
    out: [
      { ...TEXT_OUT, label: 'Answer out' },
      { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
    ],
  },
  // A Picture card (ai.js) has a picture made from the text that comes in and its own words, starting from another picture if one is plugged in.
  paint: {
    in: [
      { ...TEXT_IN, label: 'Text in: what to show' },
      { name: 'run', type: 'trigger', label: 'Trigger in: makes one', short: 'Make' },
      { name: 'image', type: 'image', label: 'Picture in: one to change, or several to join' },
      STYLE_IN,
      KEY,
    ],
    out: [
      { ...IMAGE_OUT, label: 'Picture out' },
      { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
    ],
  },
  // Ask me first: a chain that reaches it waits for a yes, and then what came in goes on.
  ask: {
    in: [TEXT_IN, { name: 'run', type: 'trigger', label: 'Trigger in' }],
    out: [{ ...TEXT_OUT, label: 'Goes on when you say yes', short: 'If yes' }],
  },
  // Send webhook: what came in goes to an address outside Hetu, and on to the next cards once it was taken there (src/cards/sends.js).
  send: {
    in: [
      { ...TEXT_IN, label: 'Text in: what to send' },
      { name: 'run', type: 'trigger', label: 'Trigger in: sends it', short: 'Send' },
    ],
    out: [
      { ...TEXT_OUT, label: 'What was sent, once it was taken', short: 'Sent' },
      { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
    ],
  },
  // A Job card: Claude Code works on another card, a run for each trigger (src/agents/job-cards.js). It takes in no text, so nobody else's words tell it what to do.
  job: {
    in: [{ name: 'run', type: 'trigger', label: 'Trigger in: begins a run', short: 'Run' }],
    out: [
      { ...TEXT_OUT, label: 'What it said when a run was done', short: 'Done' },
      { name: 'failed', type: 'text', label: 'If a run fails: what went wrong', short: 'Failed' },
    ],
  },
  // A Source card is fed by something outside Hetu (src/cards/sources.js), which it asks again each time it's triggered. It hands on only what's new.
  source: {
    in: [{ name: 'run', type: 'trigger', label: 'Check in: looks for news, from a Timer, say', short: 'Check' }],
    out: [
      { ...TEXT_OUT, label: 'Data out: all of it as it is now, for a custom card', short: 'Data' },
      { name: 'news', type: 'text', label: 'News out: only what changed, in words', short: 'News' },
      { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
    ],
  },
  // A chain folded into one card: it runs the cards of another board, from that board's In card to its Out card.
  chain: {
    in: [TEXT_IN, { name: 'run', type: 'trigger', label: 'Trigger in: runs the chain', short: 'Run' }],
    out: [
      { ...TEXT_OUT, label: 'What reached its Out card', short: 'Out' },
      { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
    ],
  },
  enter: { in: [], out: [{ ...TEXT_OUT, label: 'What comes into the chain', short: 'Text' }, TRIGGER_OUT] },
  leave: { in: [{ ...TEXT_IN, label: 'What the chain gives out', short: 'Text' }], out: [] },
  // A loop: it runs the cards between its Round outlet and its Result inlet again and again. The last four inlets take what
  // a round gives back, so the cords into them may close a circle (isBack).
  loop: {
    in: [
      { ...TEXT_IN, label: 'Text in: what every round works from', short: 'Text' },
      { name: 'run', type: 'trigger', label: 'Trigger in: asks to start', short: 'Run' },
      { name: 'back', type: 'text', label: 'Result in: from the last card of the round', short: 'Result' },
      { name: 'prompt', type: 'text', label: 'Better prompt in: for the next round', short: 'Prompt' },
      { name: 'enough', type: 'text', label: 'Enough in: text here ends the loop', short: 'Enough' },
      { name: 'wait', type: 'text', label: 'Wait in: text here holds the next round', short: 'Wait' },
    ],
    out: [
      { name: 'round', type: 'text', label: 'Round out: the text, and the last result', short: 'Round' },
      { name: 'prompt', type: 'text', label: 'Prompt out: for this round', short: 'Prompt' },
      { name: 'done', type: 'text', label: 'Done out: the final result', short: 'Done' },
      { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
    ],
  },
  button: { in: [], out: [TRIGGER_OUT] },
  timer: { in: [], out: [TRIGGER_OUT] },
  // An Event trigger: something that happens in the app plugged into it. What it was goes out as text, which also sets off
  // the Semantic cards it reaches.
  arrival: {
    in: [{ name: 'events', type: 'event', label: 'Events in: from an app', single: true }],
    out: [{ ...TEXT_OUT, label: 'What happened out', short: 'News' }, TRIGGER_OUT],
  },
  // A webhook: something outside Hetu sent text to the card's own address.
  hook: { in: [], out: [{ ...TEXT_OUT, label: 'What was sent out', short: 'Text' }, TRIGGER_OUT] },
  // A chosen object appearing in the video (spot.js): what was seen, as text.
  spot: { in: [VIDEO_IN], out: [{ ...TEXT_OUT, label: 'What it saw out', short: 'Seen' }, TRIGGER_OUT] },
  // Speech in the sound, as text (listen.js).
  listen: {
    in: [{ name: 'sound', type: 'sound', label: 'Sound in: from a Mic', single: true }],
    out: [{ ...TEXT_OUT, label: 'What it heard out', short: 'Heard' }, TRIGGER_OUT],
  },
  // What the AIs used, against a limit (ai.js): how near it is, and what it says when it's reached.
  usage: {
    in: [],
    out: [
      number('level', 'Level out: 1 is the limit'),
      { ...TEXT_OUT, label: 'What it reached out', short: 'Text' },
      TRIGGER_OUT,
    ],
  },
  // What the AIs connected over the MCP do (ais.js). What goes out by the first three may first wait for a yes (src/agents/ai-outs.js).
  ais: {
    in: [],
    out: [
      { ...TEXT_OUT, label: 'Call out: which AI, which tool, and how it ended', short: 'Call' },
      { ...TRIGGER_OUT, label: 'Each call out: goes off when one is over', short: 'Each call' },
      { name: 'waits', type: 'trigger', label: 'Waits out: goes off when an AI waits for your yes', short: 'Waits' },
      number('busy', 'Busy out: 1 is ten calls a minute'),
    ],
  },
  // One part of a map (src/boards/map.js). Its cords only show what uses what: nothing runs through them, so they may go in a circle.
  part: {
    in: [{ name: 'used', type: 'link', label: 'Used by' }],
    out: [{ name: 'uses', type: 'link', label: 'Uses' }],
  },
  // A step of how agents work (agents/step-rules.js). Its cords only give the order: nothing runs through them, and a failed test leads back.
  step: {
    in: [{ name: 'from', type: 'link', label: 'From the step before' }],
    out: [
      { name: 'then', type: 'link', label: 'Next step', short: 'Next', single: true },
      { name: 'back', type: 'link', label: 'On failure: the step to return to', short: 'On failure', single: true },
    ],
  },
  // What a board's agent is told (agents/step-rules.js). Nothing runs through these cords either: they say which instructions a reader has.
  told: { in: [], out: [{ name: 'told', type: 'link', label: 'Told: plug into who it’s for', short: 'Told' }] },
  // A saved API key, and what may use it (key.js). The key itself is never on the board.
  key: {
    in: [],
    out: [{ name: KEY_OUT, type: 'key', label: 'Key out: plug into a card that may use it', short: 'Key' }],
  },
  file: { in: [], out: [] }, // by the kind of its file (file-ports.js)
  repo: { in: [{ ...KEY, label: 'Key in: Claude’s, for naming the parts' }], out: [] },
  // An art style, for every card that should follow it (style.js).
  style: {
    in: [{ ...TEXT_IN, label: 'Words in: offered on the card, and used when you say so', short: 'Words' }],
    out: [
      { name: 'style', type: 'style', label: 'Style out: for Picture and Semantic cards', short: 'Style' },
      { name: 'image', type: 'image', label: 'Pictures out: all it has, to work from', short: 'Pictures' },
      { ...TEXT_OUT, label: 'Its words out: for a note or any other card', short: 'Words' },
    ],
  },
  // What goes where in a picture (places.js). Its pictures go on by the same cord as its boxes, and only into a Picture card.
  places: {
    in: [{ name: 'image', type: 'image', label: 'Pictures in: one to draw on, and others to take things from' }],
    out: [
      { name: 'image', type: 'image', label: 'Pictures and boxes out: for a Picture card', short: 'Boxes' },
      { ...TEXT_OUT, label: 'In words out: for any other card', short: 'Words' },
    ],
  },
  // A clip made by Google (shot.js). Nothing on a board can start one, since each costs money: what comes in is offered on the card,
  // and their own press takes it. So it has no trigger, and isn't a step of a chain.
  shot: {
    in: [
      { ...TEXT_IN, label: 'Prompt in: offered on the card, and used when you say so', short: 'Prompt' },
      {
        name: 'image',
        type: 'image',
        label: 'Pictures in: offered on the card, and used when you say so',
        short: 'Pictures',
      },
      { ...KEY, label: 'Key in: Google’s, for making clips' },
    ],
    out: [],
  },
  // Rows kept on Hetu's server (records.js). What comes in changes them and stops there: what goes out is what it holds. So a
  // cord may lead back to it, from a list card that ticks off its rows, say.
  records: {
    in: [
      { name: 'changes', type: 'text', label: 'Changes in: rows to put or delete, from a custom card', short: 'Edits' },
    ],
    out: [
      { name: 'rows', type: 'text', label: 'Rows out: as data, for a custom card' },
      { name: 'table', type: 'text', label: 'Table out: to read, for a note or a Semantic card' },
    ],
  },
  // Things from an app: one, or a list of them (items.js). What goes out is as the app has it now.
  item: { in: [], out: [{ ...TEXT_OUT, label: 'Item out: its name, amount, box, tags and notes', short: 'Item' }] },
  // One's own boxes and items (inventory.js): which one is picked on one card, for the next to show. Its own types, so nothing else can listen.
  inventory: { in: [], out: [] }, // by its part: INVENTORY_PORTS
  tasks: { in: [], out: [] }, // the to-do app's tasks (tasks.js)
  thoughts: { in: [], out: [] }, // the garden's thoughts (garden.js), and one of them
  thought: { in: [], out: [] },
  entry: { in: [], out: [] }, // one thing and what mentions it (words.js)
  invites: { in: [], out: [] }, // who invited whom (invites.js): no socket, so that no card or AI gets their addresses from it
  system: { in: [], out: [] }, // Hetu itself (system.js): no socket, so that nothing it says goes anywhere, but for its Mappings
  // A page for guests (flyer.js). What comes in shows on the card, and reaches the page only when its owner presses.
  flyer: {
    in: [
      { ...TEXT_IN, label: 'Words in: in place of the typed ones', short: 'Words' },
      {
        name: 'guests',
        type: 'text',
        label: 'Guests in: the rows of a Records card, one for each',
        short: 'Guests',
        single: true,
      },
      { name: 'image', type: 'image', label: 'Picture in: from a Picture card', single: true },
    ],
    out: [
      { name: 'links', type: 'text', label: 'Links out: every guest with their own address, as rows', short: 'Links' },
    ],
  },
  ...APPS,
  items: {
    in: [],
    out: [{ ...TEXT_OUT, label: 'List out: every item in it, for a note or a Semantic card', short: 'List' }],
  },
  invento: { in: [], out: [EVENTS_OUT] },
  garden: { in: [], out: [EVENTS_OUT] },
  todo: { in: [], out: [EVENTS_OUT] },
  notes: { in: [], out: [EVENTS_OUT] },
  feedback: { in: [], out: [EVENTS_OUT] },
};
/** The cards a chain runs, one after another. Each gives out only its own result, not what came in. */
export { asksOne, waysOf } from './switch-rules.js';
export { stepOf, stepsIn };
export const STEPS = new Set(['ai', 'paint', 'ask', 'route', 'chain', 'leave', 'send', 'job', 'source', 'api', 'loop']);
/** How many cards of one board run side by side. */
export const AT_ONCE = 3;
/** Cards that start chains. */
export const STARTERS = ['button', 'timer', 'arrival', 'spot', 'listen', 'hook'];
/** The most rounds of a loop. */
export const MAX_ROUNDS = 200;
export const roundsOf = (pane) => pane?.rounds || 10;
/** An If or a Switch (switch-rules.js): one that asks an AI takes a key too. */
const routePorts = (pane) => ({ in: asksOne(pane) ? [...PORTS.ask.in, KEY] : PORTS.ask.in, out: switchOut(pane) });
/** A Semantic or a Picture card has an inlet for each placeholder in its prompt (blanks.js), after its own, and a Semantic card an outlet for each block of its answer that's plugged in. */
const promptPorts = (pane) => ({
  in: [...PORTS[pane.app].in, ...blankInlets(pane.blanks, ' in the prompt')],
  out: pane.app === 'ai' && pane.blocks ? [...PORTS.ai.out, ...pane.blocks.map(blockPort)] : PORTS[pane.app].out,
});
const BLANKED = new Set(['ai', 'paint', 'api']);
/** Whether text coming in here sets off the step it reaches: into its text inlet or a placeholder, but not in place of its prompt. */
const starts = (cord, pane) => cord.in === 'text' || (BLANKED.has(pane?.app) && BLANK_PORT.test(cord.in));
const NONE = { in: [], out: [] };
/** What can happen in each app: the type of a new record in Hetu's graph, and what to call it. The first is the usual one. */
export const EVENTS = {
  invento: { item: 'New item', box: 'New box' },
  garden: { thought: 'New thought' },
  todo: { task: 'New task', list: 'New list' },
  notes: { note: 'New note' },
  feedback: { ticket: 'New ticket' }, // kept on the desk's own server (src/cards/feedback.js), not in the graph
};
/** What a Usage card can read, the limit it starts with, and the least it may be. All but waiting are of the last 24 hours. */
export const METERS = {
  cost: { label: 'Cost', limit: 1, least: 0.01 },
  tokens: { label: 'Tokens', limit: 100_000, least: 1 },
  runs: { label: 'AI runs', limit: 50, least: 1 },
  failed: { label: 'Failures', limit: 3, least: 1 },
  waiting: { label: 'Runs waiting', limit: 5, least: 1 },
};
/** What a Usage card is set to, in one line: a reading of anything else isn't for it. */
export const watches = (p) => `${p.what} ${p.limit} ${p.of || 'board'}`;
/** What an Event trigger waits for: { app, type }, or null with no app plugged in. */
export function eventFor(layout, id) {
  const from = sources(layout, id, 'events')[0],
    app = from?.empty ? null : from?.app,
    chosen = layout.panes.find((p) => p.id === id)?.watch;
  if (!app || !Object.hasOwn(EVENTS, app)) return null;
  return { app, type: Object.hasOwn(EVENTS[app], chosen ?? '') ? chosen : Object.keys(EVENTS[app])[0] };
}
export const MAX_TEXT = 200_000; // the longest text a cord carries, the same as the longest note

/** What a socket is for: one line of plain text. A custom card's comes from its maker, so nothing in it hides or turns the text around it. */
export const MAX_FOR = 100;
const plainLine = (v, most) =>
  String(v ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .replace(/[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu, '')
    .trim()
    .slice(0, most)
    .trim();
// A custom card (app 'made', made.js) says itself what it takes in and gives out: its ports are in its pane.
export const MADE_TYPES = 'text number trigger video midi image touch light power sound file'.split(' '),
  MAX_PORTS = 5;
const PORT_NAME = /^[a-z][a-z0-9_]{0,19}$/;
/** One side of a custom card's ports, made safe. Answers { ports }, or { problem } naming what's wrong. read: readSchema (custom/schema.js), where the ports are an
 *  artifact's: only that keeps the schemas of its texts. A board doesn't, since they can be long and are the code's to say. */
const ONE = ['video', 'number', 'light', 'power']; // an inlet of these holds one cord, whatever its card
export function madePorts(list, side, read = null) {
  if (list === undefined || list === null) return { ports: [] };
  if (!Array.isArray(list) || list.length > MAX_PORTS)
    return { problem: `${side === 'in' ? 'inlets' : 'outlets'} is a list of at most ${MAX_PORTS}.` };
  const ports = [];
  for (const p of list) {
    const name = String(p?.name ?? ''),
      type = String(p?.type ?? '');
    if (!PORT_NAME.test(name))
      return {
        problem: `"${name.slice(0, 40)}" can’t be a port’s name: use a lowercase letter, then up to 19 lowercase letters, digits or _.`,
      };
    if (ports.some((x) => x.name === name)) return { problem: `Two ports are called "${name}".` };
    if (!MADE_TYPES.includes(type)) return { problem: `The port "${name}" needs a type: ${MADE_TYPES.join(', ')}.` };
    if ((type === 'video') !== (name === 'video'))
      return { problem: 'A video port is always called "video", and there’s at most one on each side.' };
    if (type === 'sound' && name !== 'sound')
      return { problem: 'A sound port is always called "sound", and there’s at most one on each side.' };
    if (type === 'midi' && side === 'out') return { problem: 'A midi port only takes in, from a MIDI card.' };
    if (type === 'file' && side === 'out')
      return {
        problem: 'A file port only takes in, from File cards. To give out what’s in a file, use text or video.',
      };
    if (type === 'image' && side === 'out')
      return { problem: 'An image port only takes in, from Picture cards. To give out a picture, use a video port.' };
    if (type === 'power' && name !== (side === 'in' ? POWER_IN : POWER_OUT))
      return {
        problem: `A power inlet is always called "${POWER_IN}", and a power outlet "${POWER_OUT}", one of each at most.`,
      };
    const label = (typeof p.label === 'string' && lineOf(p.label)) || name;
    const about = typeof p.about === 'string' ? plainLine(p.about, MAX_FOR) : '',
      forms = portForms(p.forms, type), // how it gives or takes what it does (forms.js)
      kind = type === 'text' ? kindOfForms(forms) || portKind(p.kind) : ''; // what its text is (text-kinds.js)
    const takes = saidTakes(p.takes, side, type), // one cord or several (takes.js)
      opens = portOpens(p.opens, type, side); // the files a card opens by itself (port-opens.js)
    const odd =
      read && (formsTrouble(p.forms, type) || takesTrouble(p.takes, side, type) || opensTrouble(p.opens, type, side)); // a board that was sent just goes without
    if (odd) return { problem: `The port "${name}": ${odd}` };
    const ends = type === 'number' ? statedEnds(p) : null; // how far its numbers go, when it isn't from 0 to 1
    if (read && !ends && (p.from !== undefined || p.to !== undefined))
      return {
        problem: `The port "${name}": from and to are for a number port, both of them numbers from -${FARTHEST} to ${FARTHEST}, from below to.`,
      };
    const stated = read && type === 'text' && p.schema !== undefined ? read(p.schema) : null;
    if (stated?.problem) return { problem: `The schema of the port "${name}": ${stated.problem}` };
    ports.push({
      name,
      type,
      label,
      ...(about ? { about } : {}),
      ...(kind ? { kind } : {}),
      ...(forms.length ? { forms } : {}),
      ...(takes ? { takes } : {}),
      ...(opens.length ? { opens } : {}),
      ...(ends || {}),
      ...(stated ? { schema: stated.schema } : {}),
      ...(takes === 'one' || (side === 'in' && ONE.includes(type)) ? { single: true } : {}),
    });
  }
  return { ports };
}

// A Pd card's ports come from its patch (pd-patch.js) and are kept in its pane too.
export const MAX_SOCKETS = 8; // on a side, besides sound and MIDI
/** One side of a Pd card's ports, made safe (layout.js). */
export function pdPorts(list, side) {
  const types = side === 'in' ? ['number', 'trigger', 'sound', 'midi'] : ['number', 'trigger', 'sound'],
    out = [];
  for (const p of Array.isArray(list) ? list : []) {
    const name = String(p?.name ?? ''),
      type = String(p?.type ?? '');
    if (
      out.length >= MAX_SOCKETS + 2 ||
      !/^(in|out|move)\d{1,2}$|^sound$|^midi$/.test(name) ||
      !types.includes(type) ||
      (['sound', 'midi'].includes(type) ? name !== type : ['sound', 'midi'].includes(name)) ||
      out.some((x) => x.name === name)
    )
      continue;
    out.push({
      name,
      type,
      label: String(p.label || name).slice(0, 40),
      ...(side === 'in' && ['number', 'sound'].includes(type) ? { single: true } : {}),
    });
  }
  return out;
}

// A control in a card, a slider or a pad, that a cord may go into: it has a socket on the card's left side (sides.js). One with
// a cord in it is an inlet like any other, kept in the pane (controls), so a card's inlets stay few however many controls it
// has. Its name has a dash, which no port of a custom card can have.
export const CONTROL = /^at-[a-z0-9_]{1,19}$/,
  MAX_CONTROLS = 64;
export const controlAt = (name) => CONTROL.test(name);
const knob = (name, label) => ({ name: `at-${name}`, type: 'number', label });
/** The controls of the built-in cards. A custom card says its own (made-frame.js). Those that have an inlet on top aren't among them. */
export const CONTROLS = {
  camera: [knob('zoom', 'Zoom'), knob('light', 'Brightness'), knob('contrast', 'Contrast'), knob('colour', 'Colour')],
  osc: [knob('bend', 'Bend')],
  env: [knob('attack', 'Attack'), knob('decay', 'Decay'), knob('sustain', 'Sustain'), knob('release', 'Release')],
  tone: [knob('peak', 'Peak'), knob('sweep', 'Sweep')],
  pads: Array.from({ length: 16 }, (_, i) => ({ name: `at-${i + 1}`, type: 'trigger', label: `Pad ${i + 1}` })), // a trigger plays that pad
};
/** One line of plain text, since a custom card's code writes these: no line breaks, and nothing that hides or turns the text around it. */
export const lineOf = (v) => plainLine(v, 40);
/** What a control can be that a cord goes into. A list takes steps down a text cord (stepsIn), and only a custom card has one that does. */
const TURNS = ['number', 'trigger', 'list'];
/** A list of controls made safe: from a board that was sent, or from a custom card's code. app: whose they are. texts:
 *  with a custom card's text fields, which a folder's front can show (front.js) but no cord goes into. */
export function safeControls(list, app = 'made', texts = false) {
  const out = [],
    own = Object.hasOwn(CONTROLS, app) ? CONTROLS[app] : null;
  if (app !== 'made' && !own) return out;
  for (const c of Array.isArray(list) ? list.slice(0, MAX_CONTROLS) : []) {
    const name = String(c?.name ?? ''),
      known = own?.find((x) => x.name === name);
    if (
      !CONTROL.test(name) ||
      out.some((x) => x.name === name) ||
      (own ? !known : ![...TURNS, ...(texts ? ['text'] : [])].includes(c.type))
    )
      continue;
    out.push({ name, type: known?.type || c.type, label: lineOf(c.label) || known?.label || name.slice(3) });
  }
  return out;
}
/** A list of displays made safe, from a custom card's code: what it says it draws or shows, by name and label. No cord goes into one. */
export const MAX_DISPLAYS = 12;
export function safeDisplays(list) {
  const out = [];
  for (const d of Array.isArray(list) ? list.slice(0, MAX_DISPLAYS) : []) {
    const name = String(d?.name ?? '');
    if (!/^[a-z0-9_]{1,19}$/.test(name) || out.some((x) => x.name === name)) continue;
    out.push({ name, label: lineOf(d.label) || name });
  }
  return out;
}
const controlPort = (c) => ({
  ...c,
  side: true,
  ...(c.type === 'number' ? { single: true } : c.type === 'list' ? { type: 'text', list: true } : {}),
});
/** The board with this control of a card among its inlets, to see whether a cord may go into it. */
export const withControl = (layout, id, control) => ({
  ...layout,
  panes: layout.panes.map((p) =>
    p.id === id && !p.controls?.some((c) => c.name === control.name)
      ? { ...p, controls: [...(p.controls || []), control] }
      : p,
  ),
});
/** Put away the controls no cord goes into any more. */
export function dropControls(layout) {
  for (const p of layout.panes)
    if (p.controls) {
      const left = p.controls.filter((c) => layout.cables.some((x) => x.to === p.id && x.in === c.name));
      if (!left.length) delete p.controls;
      else if (left.length < p.controls.length) p.controls = left;
    }
}

// An empty place (empty.js): what goes there isn't chosen yet, but its cords can be plugged in already.
const PLACE = { note: PORTS.note, app: { in: [], out: [EVENTS_OUT] } };

/** What a card takes in and gives out. side: true on the socket of a control, on its left side, and of a part of an answer, on its right. */
export function portsOf(pane) {
  const own = withFile(pane, ownPorts(pane));
  return pane?.controls?.length ? { ...own, in: [...own.in, ...pane.controls.map(controlPort)] } : own;
}
/** The one System card that gives something out: names of their custom cards and of the kinds in their sockets, nothing about Hetu or its people. */
const MAPPINGS = { in: [], out: [{ ...TEXT_OUT, label: 'List out: what your cards turn into what', short: 'List' }] };
const READER = { in: [{ name: 'words', type: 'link', label: 'Instructions in', short: 'Instructions' }], out: [] };
function ownPorts(pane) {
  if (pane?.empty) return pane.app === 'note' ? PLACE.note : PLACE.app;
  if (pane?.app === 'away') return ownPorts({ ...pane, app: pane.was }); // one that doesn't run in a board card yet (nest.js)
  if (pane?.app === 'pd') return pane.ports || NONE; // read from its patch (pd-patch.js)
  if (pane?.app === 'made')
    return pane.api
      ? { in: [...(pane.ports?.in || []), { ...KEY, single: false }], out: pane.ports?.out || [] }
      : pane.ports || NONE; // api: it asks a service (layout.js)
  if (pane?.app === 'system' && pane.shows === 'mappings') return MAPPINGS;
  if (pane?.app === 'file') return filePorts(pane);
  if (pane?.app === 'told' && pane.told !== 'words') return ['board', 'door'].includes(pane.told) ? READER : NONE;
  if (pane?.app === 'inventory')
    return Object.hasOwn(INVENTORY_PORTS, pane.part ?? '') ? INVENTORY_PORTS[pane.part] : NONE;
  if (pane?.app === 'route') return routePorts(pane);
  if ((['ai', 'paint'].includes(pane?.app) && pane.blanks?.length) || (pane?.app === 'ai' && pane.blocks?.length))
    return promptPorts(pane);
  if (pane?.app === 'api') return apiPorts(pane);
  return !pane || (pane.app === 'note' && !pane.piece) || !Object.hasOwn(PORTS, pane.app) ? NONE : PORTS[pane.app];
}
/** The ports a card hears from, and those it can send to. Power goes both ways, so its ports are among both. Sound goes past the code, so it's in neither. */
export const hears = (ports) =>
  [...ports.in, ...ports.out.filter((p) => p.type === 'power')].filter((p) => p.type !== 'sound');
export const says = (ports) =>
  [...ports.out, ...ports.in.filter((p) => p.type === 'power')].filter((p) => p.type !== 'sound');
/** What's wrong with a custom card that has a power port and another port that hetu.send or hetu.on would take for it, or ''. */
export const clash = ({ in: ins, out: outs }) => {
  const two = (a, b, name) => a.some((p) => p.name === name && p.type === 'power') && b.some((p) => p.name === name);
  return two(ins, outs, POWER_IN)
    ? `With a power inlet, no outlet can be called "${POWER_IN}".`
    : two(outs, ins, POWER_OUT)
      ? `With a power outlet, no inlet can be called "${POWER_OUT}".`
      : '';
};
/** Told by the card at either end that's among these: the other may be on a board that's joined to this one (nest.js). By none, it counts as power. */
function isPower(layout, c) {
  if (c.back || c.out !== POWER_OUT || c.in !== POWER_IN) return false;
  const type = (id, side) => {
    const p = layout.panes.find((x) => x.id === id);
    return p && (portsOf(p)[side].find((x) => x.name === (side === 'out' ? c.out : c.in))?.type || 'none');
  };
  return (type(c.from, 'out') ?? type(c.to, 'in') ?? 'power') === 'power';
}
/** The board's cords, and each power cord once more the other way around, since that one carries both ways. For whatever asks what can get
 *  from one card to another. The one back has no outlet or inlet of its own. */
export function carried(layout) {
  const back = layout.cables.some((c) => c.out === POWER_OUT)
    ? layout.cables
        .filter((c) => isPower(layout, c))
        .map((c) => ({ from: c.to, out: '', to: c.from, in: '', back: true }))
    : [];
  return back.length ? [...layout.cables, ...back] : layout.cables;
}
/** Every type a port can have. Each has a mark (icons.js). */
export const portTypes = () => [
  ...new Set([
    ...MADE_TYPES,
    ...[...Object.values(PORTS), ...Object.values(INVENTORY_PORTS)]
      .flatMap((p) => [...p.in, ...p.out])
      .map((x) => x.type),
  ]),
];
/** The types that stream, always moving. The others carry one thing at a time: a text, a picture, a trigger. */
const LIVE = new Set(['video', 'sound', 'number', 'midi', 'touch', 'light']);
export const isLive = (port) => LIVE.has(port?.type);
/** How thick a cord is, by how much its kind of thing holds: video the most, a mere signal the least. Not by what goes through just then, nor by how crowded it is. */
const WIDE = { video: 4, sound: 3.5, number: 3, midi: 3, touch: 3, light: 3, text: 2, image: 2 },
  SIGNAL = 1.25;
export const wideOf = (port) => WIDE[port?.type] || SIGNAL;
/** The name of a pane's port in a word: 'Video in' is Video, 'Slider in: a number that moves it' is Slider. A custom card's
 *  labels are its maker's, so they stay whole: 'Fade in' and 'Fade out' are two different ports. */
export const shortOf = (port, pane) =>
  port.side
    ? port.short || port.label
    : ['made', 'pd'].includes(pane?.app) && !port.short && !['sound', 'midi'].includes(port.name)
      ? port.label
      : port.short || port.label.split(':')[0].replace(/ (in|out)$/, '') || port.label;
/** A card's sockets with what each is for, before it's added: every word its maker wrote on them. */
export const portsSaid = (list) =>
  list.map((p) => `${p.label} (${p.type}${p.kind ? `: ${p.kind}` : ''})${p.about ? `: ${p.about}` : ''}`).join('; ');
/** The most characters of the word in a socket. */
export const MAX_WORD = 14;
/** The word in a socket. A custom card's label may be a sentence, as they were before a port had its about: then it's what comes before the first
 *  comma or colon, if that's short, or else the port's own name. */
export function wordOf(port, pane) {
  const short = shortOf(port, pane),
    fits = (w) => w && [...w].length <= MAX_WORD;
  if (fits(short)) return short;
  const head = short.split(/[:,(]/)[0].trim(),
    name = port.name.replace(/[-_]+/g, ' ').trim();
  if (fits(head)) return head;
  const own = port.name === 'midi' ? 'MIDI' : `${name[0].toUpperCase()}${name.slice(1)}`;
  return fits(own)
    ? own
    : `${[...(pane?.app === 'made' ? own : short)]
        .slice(0, MAX_WORD - 1)
        .join('')
        .trim()}…`;
}
/** What a socket is for, in a line: what its card says, or the rest of its label. Empty when the word says it all. */
export function useOf(port, pane) {
  if (port.about) return port.about;
  const word = wordOf(port, pane),
    [head, ...rest] = port.label.split(': '),
    text =
      rest.length && (pane?.app !== 'made' || head === word)
        ? rest.join(': ')
        : pane?.app === 'made'
          ? port.label
          : port.label.replace(/ (in|out)$/, '');
  return word.toLowerCase() === text.toLowerCase() ? '' : `${text[0].toUpperCase()}${text.slice(1)}`;
}
export {
  MAX_JOIN,
  MAX_AS,
  NOTES,
  boxedShape,
  boxesInto,
  cordNotes,
  isPlaces,
  picturesInto,
  picturesThrough,
  sameNotes,
} from './joined.js';
export const sameCord = (a, b) => a.from === b.from && a.out === b.out && a.to === b.to && a.in === b.in;

/** The cords along which data goes on through the card it enters: all but those into a Records card, which keeps it, and those of tools, which carry nothing by themselves. */
export const passing = (layout) => {
  const keep = new Set(layout.panes.filter((p) => p.app === 'records').map((p) => p.id));
  return layout.cables.filter((c) => !keep.has(c.to) && !isToolCord(layout, c));
};
/** Whether a cord brings a round's result back to its loop. Only such a cord may close a circle. */
const BACK = new Set(['back', 'prompt', 'enough', 'wait']);
export const isBack = (layout, c) => BACK.has(c.in) && layout.panes.some((p) => p.id === c.to && p.app === 'loop');
/** The cords along which a chain goes on, without those, so what's left never runs in a circle. */
export const onward = (layout) => passing(layout).filter((c) => !isBack(layout, c));

/** Whether data leaving this pane reaches that one, along any cords. */
export function reaches(cables, from, to) {
  const seen = new Set(),
    next = [from];
  while (next.length) {
    const id = next.pop();
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const c of cables) if (c.from === id) next.push(c.to);
  }
  return false;
}

// Touch and light (signals.js) may go round in a circle: a hand on a light bar goes to a card that answers it with light on that
// same bar. The two may hang on one power supply as well, so power (power.js) may be part of such a circle.
// A touch cord may also close a circle of any other cords: someone moved in a drawing of a room is noticed by the card that room
// came from. So every circle has a touch cord in it, or is of light alone, and what goes round there never reaches a card that costs
// money, keeps things or acts outside Hetu (wild).
const ROUND = new Set(['touch', 'light']);
const mayRound = (layout, c) => !!c.back || isPower(layout, c) || isFast(layout, c);
const isFast = (layout, c) => fromSite(layout, c) || (!c.back && ROUND.has(typeFrom(layout, c)));
const isTouch = (layout, c) => fromSite(layout, c) || (!c.back && typeFrom(layout, c) === 'touch');
const typeFrom = (layout, c) =>
  portsOf(layout.panes.find((p) => p.id === c.from)).out.find((x) => x.name === c.out)?.type;
/** Whether what goes along this cord would come back round to where it started, and so never settle. Only a Loop card may take it back, and touch, and light among itself. */
export function circles(layout, cord) {
  // Two cards that feed each other would each go on counting the other's watts.
  if (
    isPower(layout, cord) &&
    reaches(
      layout.cables.filter((c) => isPower(layout, c)),
      cord.to,
      cord.from,
    )
  )
    return true;
  return (
    comesBack(layout, cord) ||
    (isPower(layout, cord) && comesBack(layout, { from: cord.to, to: cord.from, back: true }))
  );
}
/** The board's cords without those that close a circle, the first ones kept: for cords that were plugged in before a card's sockets changed. */
export const withoutCircles = (layout) =>
  layout.cables.reduce(
    (kept, c) => (!isToolCord(layout, c) && circles({ ...layout, cables: kept }, c) ? kept : [...kept, c]),
    [],
  );
function comesBack(layout, cord) {
  if (cord.from === cord.to) return true;
  if (layout.panes.find((p) => p.id === cord.to)?.app === 'records' || isBack(layout, cord) || isTouch(layout, cord))
    return false;
  const cords = [...onward(layout), ...carried(layout).filter((c) => c.back)].filter(
    (c) => c.back || !isTouch(layout, c),
  );
  if (!reaches(cords, cord.to, cord.from)) return false;
  if (!mayRound(layout, cord)) return true;
  // Every way back without a touch cord has to be of light alone: one with another cord on it would take that one round too.
  return cords.some((c) => !mayRound(layout, c) && reaches(cords, cord.to, c.from) && reaches(cords, c.to, cord.from));
}
/** Cards that something may reach many times a second for as long as the board is open: they cost nothing, keep nothing and reach nothing outside.
 *  A real light (home-light.js) does reach out, but only the owner's press starts it, and nothing comes back from it. */
const CALM = new Set([
  'filter',
  'range',
  'osc',
  'env',
  'tone',
  'scope',
  'spectrum',
  'volume',
  'pd',
  'homelight',
  'site',
]);
const isCalm = (p) => !!p && (CALM.has(p.app) || (p.app === 'made' && !p.api));
/** The touch and light cords in a circle that leads on to a card that isn't calm, however far. Nothing goes along them. Nor along a cord from a Website card
 *  that does, in a circle or not: what's behind it runs for strangers too. asks(pane): whether a custom card asks another site, which counts there as well. */
export function wild(layout, asks = () => false) {
  const found = [],
    fast = layout.cables.filter((c) => isFast(layout, c)),
    all = carried(layout),
    ways = all.filter((c) => !isToolCord(layout, c)); // a circle through a Records card or back into a loop goes on just the same
  if (!fast.length) return found;
  const cards = new Map(layout.panes.map((p) => [p.id, p])),
    known = new Map();
  const leaves = (id, open = false) => {
    const key = `${open} ${id}`;
    if (known.has(key)) return known.get(key);
    const seen = new Set(),
      next = [id];
    let out = false;
    while (next.length && !out) {
      const at = next.pop();
      if (seen.has(at)) continue;
      seen.add(at);
      if (isCalm(cards.get(at)) && !(open && asks(cards.get(at))))
        for (const c of all) {
          if (c.from === at) next.push(c.to);
        }
      else out = true;
    }
    known.set(key, out);
    return out;
  };
  for (const c of fast)
    if (fromSite(layout, c) ? leaves(c.to, true) : reaches(ways, c.to, c.from) && leaves(c.from)) found.push(c);
  return found;
}
export const startsByStats = (layout) => statsThatStart(layout, { carried, portsOf, setOff }); // these carry nothing
/** Why this cord can't be plugged in, or '' when it can. asks: as for wild. */
export function refusal(layout, cord, asks) {
  const pane = (id) => layout.panes.find((p) => p.id === id);
  // A tool leaves its card by the round point on its edge (tool.js), which is no outlet.
  if (isToolCord(layout, cord)) {
    if (cord.from === cord.to || !toolOf(layout, cord.from)) return 'That card can’t be used as a tool.';
    if (layout.cables.some((c) => sameCord(c, cord))) return 'It has that card already.';
    return leadsTo(layout, cord.from, cord.to)
      ? 'That would go round in a circle: this card leads back to the one that would use it.'
      : '';
  }
  if (isSocket(layout, cord.to, cord.in)) return 'Tools are cards: drag from the round point on a card’s right edge.';
  // What may use a key is kept for the board the cord is on (src/cards/keycards.js), so it can't go into a card on another one.
  if (cord.in === KEY_IN && (cord.from.includes('.') || cord.to.includes('.')))
    return 'That card is on a board of its own. Plug the key in there.';
  // Which of a card's controls have a cord is kept with the card, on its own board.
  if (
    CONTROL.test(cord.in) &&
    cord.from.split('.').slice(0, -1).join('.') !== cord.to.split('.').slice(0, -1).join('.')
  )
    return 'That card is on a board of its own. Go into it to plug something into its controls.';
  // A custom card may have an outlet of its own called "agent".
  const out = portsOf(pane(cord.from)).out.find((p) => p.name === cord.out);
  if (!out && cord.out === 'agent') return 'That point goes into a Semantic card’s Tools inlet.';
  const inn = portsOf(pane(cord.to)).in.find((p) => p.name === cord.in);
  if (!joins(pane(cord.from), pane(cord.to)))
    return 'A Desk event goes into a Desk action, and those two into nothing else.';
  if ([pane(cord.from), pane(cord.to)].some(isDeskCard) && (cord.from.includes('.') || cord.to.includes('.')))
    return 'That card is on a board of its own. Plug it in there.';
  if (!out || !inn) return 'There’s nothing to plug that into.';
  if (fromSite(layout, cord) && pane(cord.to).app !== 'made')
    return 'What visitors do goes into custom cards only: those run on the page too.';
  if (inn.list && (out.type !== 'text' || pane(cord.from).app !== 'made'))
    return 'A list goes on by steps, and only a custom card made for that gives those, such as Step.';
  if (out.type !== inn.type) return `That inlet takes ${inn.type}, not ${out.type}.`;
  if (inn.type === 'image' && isPlaces(pane(cord.to)) && givesSeveral(pane(cord.from)))
    return 'Boxes take one picture by each cord. Plug a Style card’s pictures straight into the Picture card.';
  if (inn.type === 'image' && isPlaces(pane(cord.from)) && pane(cord.to).app !== 'paint')
    return 'Boxes go into a Picture card. For other cards, plug in their words.';
  if (inn.type === 'image' && isPlaces(pane(cord.from)) && boxesInto(layout, cord.to))
    return layout.cables.some((c) => sameCord(c, cord))
      ? 'Those two are already connected.'
      : 'A Picture card takes the boxes of one card.';
  if (inn.type === 'image' && pane(cord.to).app === 'made' && pane(cord.from).app !== 'paint')
    return pane(cord.from).app === 'file'
      ? 'A custom card takes pictures from Picture cards only. Use this card’s Video or File socket.'
      : 'A custom card takes pictures from Picture cards only.';
  if (inn.type === 'image' && pane(cord.to).app === 'flyer' && givesSeveral(pane(cord.from)))
    return 'An Invite page takes its picture from a Picture card.';
  if (layout.cables.some((c) => sameCord(c, cord))) return 'Those two are already connected.';
  if (inn.type === 'image') {
    const after = { ...layout, cables: [...layout.cables, cord] },
      ends = isPlaces(pane(cord.to))
        ? [cord.to, ...layout.cables.filter((c) => c.from === cord.to && c.in === 'image').map((c) => c.to)]
        : ['paint', 'shot'].includes(pane(cord.to).app)
          ? [cord.to]
          : [];
    if (ends.some((id) => picturesThrough(after, id).length > MAX_JOIN))
      return pane(cord.to).app === 'shot'
        ? `A Video card takes ${MAX_JOIN} pictures at most.`
        : `A Picture card joins ${MAX_JOIN} pictures at most.`;
  }
  if (out.type !== 'link' && circles(layout, cord))
    return out.type === 'power' ||
      !circles({ ...layout, cables: layout.cables.filter((c) => !isPower(layout, c)) }, cord)
      ? 'Power goes both ways along its cord, so that would make a loop.'
      : 'That would make a loop. To repeat some cards, put a Loop card in.';
  const next = { ...layout, cables: plugged(layout, cord) };
  if (startsByStats(next).length > startsByStats(layout).length)
    return 'Stats change when strangers open the page, so they can’t set off a chain.';
  const were = wild(layout, asks),
    are = wild(next, asks);
  if (are.length > were.length)
    return are.some((c) => fromSite(next, c) && !were.includes(c))
      ? 'What visitors do can’t reach a card that costs money, keeps things, or asks another site.'
      : 'Touch and light go round in a circle there, so they can’t also reach a card that costs money, keeps things or sends them out.';
  return '';
}

/** The cords once this one is plugged in. */
export function plugged(layout, cord) {
  const inn = portsOf(layout.panes.find((p) => p.id === cord.to)).in.find((p) => p.name === cord.in);
  return [...layout.cables.filter((c) => !(inn?.single && c.to === cord.to && c.in === cord.in)), cord];
}

/** With this card in the middle of a cord, the two cords that take its place, or null when it can't take in what the cord carries and give the same on. */
export function between(layout, cord, pane) {
  const at = (id) => layout.panes.find((p) => p.id === id),
    from = at(cord.from),
    type = portsOf(from).out.find((x) => x.name === cord.out)?.type;
  // Text from anything but a custom card does nothing in a Records card, which takes only changes to its rows.
  if (!type || isToolCord(layout, cord) || (pane.app === 'records' && from.app !== 'made')) return null;
  const best = pane.app === 'loop' ? 'done' : pane.app === 'records' && at(cord.to)?.app !== 'made' ? 'table' : null;
  // A socket named like the one at that end of the cord comes first, then one named like the other end, then the first that fits.
  const [into, out] = ['in', 'out'].map((side) => {
    const all = portsOf(pane)[side].filter((x) => x.type === type && (pane.app === 'made' || x.name !== 'failed'));
    const names = side === 'in' ? [cord.out, cord.in] : [best, cord.in, cord.out];
    return names.map((n) => all.find((x) => x.name === n)).find(Boolean) || all[0];
  });
  if (!into || !out) return null;
  const hidden = cord.wireless ? { wireless: true } : {},
    two = [
      { from: cord.from, out: cord.out, to: pane.id, in: into.name, ...hidden },
      { from: pane.id, out: out.name, to: cord.to, in: cord.in, ...cordNotes(cord) },
    ];
  const next = {
    ...layout,
    panes: [...layout.panes.filter((p) => p.id !== pane.id), pane],
    cables: layout.cables.filter((c) => !sameCord(c, cord)),
  };
  if (refusal(next, two[0])) return null;
  next.cables.push(two[0]);
  return refusal(next, two[1]) ? null : two;
}

/** The panes plugged into this one, in the order their data arrives: left to right on the board, then top to bottom.
 *  into: only those plugged into the inlet of that name. Without it, what a round brings back to a loop is left out. */
export function sources(layout, id, into = null) {
  const from = new Set(
    layout.cables
      .filter((c) => c.to === id && (into ? c.in === into : !isBack(layout, c) && !isToolCord(layout, c)))
      .map((c) => c.from),
  );
  return layout.panes.filter((p) => from.has(p.id)).sort((a, b) => a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : 1));
}

/** Every pane whose data ends up in this one, near or far. A Records card gives what it holds, so what's before it doesn't count. */
export function upstream(layout, id) {
  const seen = new Set(),
    next = [id];
  while (next.length)
    for (const p of sources(layout, next.pop()))
      if (p.id !== id && !seen.has(p.id)) {
        seen.add(p.id);
        if (p.app !== 'records') next.push(p.id);
      }
  return layout.panes.filter((p) => seen.has(p.id));
}

/** Whether a note already has this text, as a part of its own. */
export const hasPart = (body, text) => `\n\n${plain(body)}\n\n`.includes(`\n\n${plain(text)}\n\n`);
/** A note's text with this one under it, a blank line between them. */
export const withPart = (body, text) => [plain(body), plain(text)].filter(Boolean).join('\n\n');
const plain = (s) =>
  String(s)
    .replace(/\r\n?/g, '\n')
    .replace(/^(?:[ \t]*\n)+|\s+$/g, '');

/**
 * What arrives at text inlets. ownText(pane, outlet) is a card's own text, undefined while it isn't loaded yet, or null
 * when it can't be read. A note gives out its own text followed by what came in (once, if they saved that in it), so cords can be chained; any other card
 * gives out only its own, since what came in is what it worked from.
 * Answers into(pane id, inlet) → [{ id, text }], one entry for each cord, left to right on the board.
 */
export function texts(layout, ownText) {
  const given = new Map(),
    arriving = new Map(),
    panes = new Map(layout.panes.map((p) => [p.id, p]));
  const into = (id, inlet = 'text') => {
    const key = `${id} ${inlet}`;
    if (!arriving.has(key)) {
      arriving.set(key, []);
      const order = sources(layout, id, inlet);
      const cords = layout.cables
        .filter((c) => c.to === id && c.in === inlet && panes.has(c.from))
        .sort((a, b) => order.indexOf(panes.get(a.from)) - order.indexOf(panes.get(b.from)));
      arriving.set(
        key,
        cords.map((c) => ({ id: c.from, text: out(panes.get(c.from), c.out) })),
      );
    }
    return arriving.get(key);
  };
  const out = (p, outlet) => {
    const key = `${p.id} ${outlet}`;
    if (given.has(key)) return given.get(key);
    given.set(key, ''); // a loop can't be drawn, but one in a stored board must still end
    const own = ownText(p, outlet),
      parts = [
        own,
        ...(p.app === 'note' ? into(p.id) : []).map((x) => x.text).filter((t) => !(own && t && hasPart(own, t))),
      ].filter((t) => typeof t === 'string' && t.trim());
    const text = parts.length
      ? parts
          .map((t) => t.trim())
          .join('\n\n')
          .slice(0, MAX_TEXT)
      : own;
    given.set(key, text);
    return text;
  };
  return into;
}
/** The same for every pane with a cord into its inlet called text: Map(pane id → [{ id, text }]). */
export function flow(layout, ownText) {
  const into = texts(layout, ownText),
    ids = new Set(layout.cables.filter((c) => c.in === 'text').map((c) => c.to));
  return new Map(
    layout.panes
      .filter((p) => ids.has(p.id))
      .map((p) => [p.id, into(p.id)])
      .filter(([, parts]) => parts.length),
  );
}

// ---------- chains ----------
/** The steps next in line after this pane: those its text reaches, straight or through notes that pass it on.
 *  Not through a custom card: that one works on the text first, and says when it's done by a trigger. Nor through a Records card.
 *  outlet: only by this one of its outlets, or by these. */
export function nextInLine(layout, id, outlet = null) {
  const found = new Set(),
    seen = new Set([id]),
    next = [id];
  const by = outlet && [outlet].flat(),
    drew = layout.panes.find((p) => p.id === id)?.app === 'paint'; // the picture it made sets off what looks at it, as an answer does
  while (next.length) {
    const at = next.pop();
    for (const c of layout.cables) {
      const p =
        c.from === at &&
        (at !== id || !by || by.includes(c.out)) &&
        !seen.has(c.to) &&
        layout.panes.find((x) => x.id === c.to);
      if (!p) continue;
      // Picture boxes pass a picture on, and their own words only say where things go: those set nothing off.
      const passes = isPlaces(layout.panes.find((x) => x.id === at));
      if (c.in === 'image' ? !(passes || (at === id && drew)) : passes || !starts(c, p)) continue;
      seen.add(p.id);
      if (STEPS.has(p.app)) found.add(p.id);
      else if (p.app !== 'made') next.push(p.id);
    }
  }
  return [...found];
}
/** The steps of one round: those a loop's Round outlet sets off, and all that follow from them. */
export function roundOf(layout, id) {
  const found = new Set(),
    next = [id];
  while (next.length) {
    const at = next.pop();
    for (const x of nextInLine(layout, at, at === id ? 'round' : null))
      if (x !== id && !found.has(x)) {
        found.add(x);
        next.push(x);
      }
  }
  return found;
}
/** The steps a button, a timer or something new sets off: by a trigger cord, or by the text it gives out.
 *  outlet: a custom card's trigger outlet, which sets off only what it's plugged into. */
export function setOff(layout, id, outlet = null) {
  const steps = new Set(layout.panes.filter((p) => STEPS.has(p.app)).map((p) => p.id));
  const triggers = layout.cables.filter((c) => c.from === id && (!outlet || c.out === outlet));
  // A Capture card it freezes sets off the cards its picture goes to.
  const frozen = new Set(triggers.filter((c) => c.in === 'freeze').map((c) => c.to));
  const byTrigger = [
    ...triggers.filter((c) => c.in === 'run'),
    ...layout.panes.flatMap((p) =>
      picturesThrough(layout, p.id)
        .filter((c) => frozen.has(c.from))
        .map(() => ({ to: p.id })),
    ),
  ]
    .map((c) => c.to)
    .filter((x) => steps.has(x));
  return [...new Set([...byTrigger, ...(outlet ? [] : nextInLine(layout, id))])];
}
/** Of the cards waiting to run, those that can start: no card that feeds them is waiting or running. So a card fed by
 *  two others runs once, after both. */
export function ready(layout, waiting, running) {
  const busy = new Set([...waiting, ...running]);
  return [...waiting].filter((id) => !running.has(id) && !upstream(layout, id).some((p) => busy.has(p.id)));
}

/**
 * Fold the chain a card is part of into one card. Its steps go to a board of their own, between an In and an Out card, and
 * a chain card takes their place, with the cords that led in and out. A note goes along when it only serves those steps;
 * whatever starts the chain stays. newId(): an id for a pane. Answers { ids, inner, outer, card }: both boards' panes and
 * cables, and the new card, whose board is left to fill in; or { problem }.
 */
export function foldChain(layout, id, newId) {
  const at = new Map(layout.panes.map((p) => [p.id, p])),
    foldable = (x) => STEPS.has(at.get(x)?.app) && at.get(x).app !== 'leave';
  const ids = new Set(foldable(id) ? [id] : []),
    steps = layout.panes.map((p) => p.id).filter(foldable);
  const after = new Map(
    steps.map((x) => [
      x,
      layout.cables
        .filter((c) => c.from === x && c.in === 'run')
        .map((c) => c.to)
        .concat(nextInLine(layout, x))
        .filter(foldable),
    ]),
  );
  const grow = (more) => {
    for (let n = -1; n !== ids.size;) {
      n = ids.size;
      more();
    }
  };
  grow(() => {
    for (const x of steps) {
      if (ids.has(x)) for (const y of after.get(x)) ids.add(y);
      else if (after.get(x).some((y) => ids.has(y))) ids.add(x);
    }
  });
  if (!ids.size) return { problem: 'That card isn’t part of a chain.' };
  if ([...ids].some((x) => at.get(x).app === 'loop'))
    return { problem: 'A chain with a Loop in it stays on its board, where you can see it go round.' };
  if ([...ids].some((x) => toolsOf(layout, x).length))
    return { problem: 'A card that uses others as tools has to stay on the board with them.' };
  if ([...ids].some((x) => at.get(x).app === 'paint'))
    return { problem: 'A chain that makes pictures has to stay on its board: a folded one gives out only text.' };
  if (layout.cables.some((c) => c.in === KEY_IN && ids.has(c.to)))
    return { problem: 'One of its cards uses a key that’s plugged in, and that cord can’t go along. Unplug it first.' };
  if (layout.cables.some((c) => c.in === 'image' && ids.has(c.to)))
    return { problem: 'A card that looks at pictures has to stay on the board where they’re taken.' };
  const cords = (x, end) => layout.cables.filter((c) => c[end] === x);
  grow(() => {
    for (const p of layout.panes)
      if (
        p.app === 'note' &&
        !ids.has(p.id) &&
        cords(p.id, 'from').length &&
        cords(p.id, 'from').every((c) => ids.has(c.to)) &&
        cords(p.id, 'to').every((c) => ids.has(c.from))
      )
        ids.add(p.id);
  });
  // A Chain card has one way in for text, so a prompt, or part of one, from outside would be mixed up with the text to work on.
  if (
    layout.cables.some(
      (c) =>
        (c.in === 'prompt' || (BLANKED.has(at.get(c.to)?.app) && BLANK_PORT.test(c.in))) &&
        ids.has(c.to) &&
        !ids.has(c.from),
    )
  )
    return { problem: 'It can’t be folded: one of its prompts comes from a card outside the chain, whole or in part.' };

  // A Chain card has one way out, so what leaves by different outlets has to be going to the same places.
  const ends = new Map();
  for (const c of layout.cables)
    if (ids.has(c.from) && !ids.has(c.to) && c.out !== 'failed') {
      const k = `${c.from} ${c.out}`;
      ends.set(k, [...(ends.get(k) || []), `${c.to} ${c.in}`].sort());
    }
  if (new Set([...ends.values()].map(String)).size > 1)
    return {
      problem:
        'It can’t be folded: its cards send different things to different places, and a folded chain has one way out.',
    };
  const mine = layout.panes.filter((p) => ids.has(p.id)),
    left = Math.min(...mine.map((p) => p.x)),
    top = Math.min(...mine.map((p) => p.y)),
    right = Math.max(...mine.map((p) => p.x + p.w));
  const enter = { id: newId(), app: 'enter', x: left - 312, y: top, w: 264, h: 264 },
    leave = { id: newId(), app: 'leave', x: right + 48, y: top, w: 264, h: 192 };
  const card = { id: newId(), app: 'chain', x: left, y: top, w: 360, h: 288 };
  const inner = [],
    outer = [],
    add = (list, from, out, to, into, was = null) => {
      const c = { from, out, to, in: into, ...(was?.wireless ? { wireless: true } : {}) };
      if (!list.some((x) => sameCord(x, c))) list.push(c);
    };
  for (const c of layout.cables) {
    const from = ids.has(c.from),
      to = ids.has(c.to);
    if (from && to) inner.push(c);
    else if (!from && !to) outer.push(c);
    else if (to) {
      const run = c.in === 'run';
      add(outer, c.from, c.out, card.id, run ? 'run' : 'text', c);
      add(inner, enter.id, run ? 'trigger' : 'text', c.to, c.in);
    } else if (c.out === 'failed') add(outer, card.id, 'failed', c.to, c.in, c);
    else {
      add(inner, c.from, c.out, leave.id, 'text');
      add(outer, card.id, 'text', c.to, c.in, c);
    }
  }
  for (const p of mine) {
    if (!STEPS.has(p.app)) continue;
    // The first steps start with the chain, and the last ones' answers are what it gives.
    if (
      !inner.some(
        (c) =>
          c.to === p.id &&
          c.in !== 'prompt' &&
          (c.from === enter.id || STEPS.has(at.get(c.from)?.app) || cords(c.from, 'to').length),
      )
    )
      add(inner, enter.id, 'trigger', p.id, 'run');
    if (!ends.size && p.app !== 'route' && !inner.some((c) => c.from === p.id && c.out === 'text'))
      add(inner, p.id, 'text', leave.id, 'text');
  }
  if (outer.some((c) => c.from === card.id && reaches(passing({ panes: layout.panes, cables: outer }), c.to, card.id)))
    return { problem: 'It can’t be folded: something outside the chain sits between two of its cards.' };
  return {
    ids,
    card,
    inner: { panes: [enter, ...mine, leave], cables: inner },
    outer: { panes: [...layout.panes.filter((p) => !ids.has(p.id)), card], cables: outer },
  };
}
