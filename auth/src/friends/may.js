// What somebody who works together on a board (together.js) gets of it, and what they may do there: all of it is in this file, and what isn't named here doesn't go and can't be done.
// To let them do more, add it here. doing.js holds each step to it, and test/friends/together.test.js what goes out.

/** What each kind of card takes along to their page: these fields, for every kind, and those it has besides. */
export const EVERY = ['x', 'y', 'w', 'h', 'collapsed', 'colour', 'icon'],
  SHOWS = {
    note: [],
    made: ['sockets'],
    slider: ['value', 'low', 'high', 'dial'],
    button: [],
    // Shown by what they came to, which goes beside the board (results.js). What they're set to stays.
    ai: [],
    paint: [],
    shot: [],
    api: [],
    file: ['file'],
    // Run in their own browser, by the same settings. How loud a Volume card is, each sets for themselves.
    range: ['low', 'high', 'flip'],
    wave: ['value', 'shape', 'flip'],
    scope: ['span'],
    spectrum: [],
    filter: ['filter'],
    osc: ['shape', 'octave', 'knobs'],
    env: ['knobs'],
    tone: ['mode', 'knobs'],
    piano: ['octave'],
    pads: [],
    volume: [],
  };
/** Of a socket. What its maker wrote about it stays. */
export const SOCKET = ['name', 'type', 'label', 'single', 'side', 'from', 'to', 'kind', 'forms'];
/** What a cord between two cards they see may carry. */
export const CORDS = new Set(['text', 'number', 'trigger', 'video', 'touch', 'light', 'sound', 'midi']);

/** What they may change on any card they see. Its owner's card stays: only what they added themselves can be closed by them. No card gets its name from them: agents read
 *  names on the board, and a stranger's words would look like the owner's there. */
export const PLACE = ['x', 'y', 'w', 'h', 'collapsed'],
  /** What only changes how a card lies there and looks. Any other field can change what it gives on, so it counts only where all it leads to is harmless. */
  LOOKS = new Set(['x', 'y', 'w', 'h', 'collapsed', 'colour', 'icon', 'label', 'unit', 'upright', 'look']),
  /** How a card of this kind stands and looks, on any they see. */
  STANDS = { slider: ['upright', 'look'] },
  /** What a card is set to, where all it leads to is harmless (setting.js makes each safe). */
  SETS = {
    slider: ['value'],
    range: ['low', 'high', 'flip'],
    wave: ['value', 'shape', 'flip'],
    scope: ['span'],
    osc: ['shape', 'octave', 'knobs'],
    env: ['knobs'],
    tone: ['mode', 'knobs'],
    piano: ['octave'],
  },
  /** On a card they added themselves. */
  OWN = {
    note: ['colour', 'icon'],
    slider: ['colour', 'icon', 'low', 'high', 'label', 'unit', 'step'], // its words are marked as theirs (desk/cards/dial-rules.js)
    button: ['colour', 'icon'],
  },
  /** What they may add. */
  ADDS = new Set(['note', 'slider', 'button']);
/** Kinds of card that cost nothing, send nothing, keep nothing of others and reach nothing outside: a value or a cord of a friend's may lead to these only, however far.
 *  A kind that isn't named counts as a risk. (A custom card also has to ask no site and use no key: doing.js.) */
export const HARMLESS = new Set([
  'made',
  'slider',
  'button',
  'note',
  'range',
  'wave',
  'filter',
  'scope',
  'spectrum',
  'osc',
  'env',
  'tone',
  'piano',
  'pads',
  'volume',
]);

export const LIMITS = {
  steps: 60, // in one go
  often: 240, // goes a minute, for one person
  adds: 20, // cards one person may add during one show
  /** On a board that stays shared (stays.js): */
  addsDay: 40, // cards one person may add in a day
  addsOpen: 200, // cards of theirs, all together, that are there at once
};

/** The same for their page (desk/friends/steps.js), so that it sends only what can pass. */
export const CAN = { every: EVERY, shows: SHOWS, place: PLACE, stands: STANDS, sets: SETS, own: OWN, adds: [...ADDS] };
