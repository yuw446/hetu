// The steps that need a fresh check (check.js), and how long one counts for each.

/** The steps that ask. The desk has the words for each (desk/settings/check.js), so an answer from elsewhere can't put its own in the dialog. */
export const STEPS = [
  'key',
  'open-key',
  'trust',
  'auto',
  'versions',
  'gate',
  'harmless',
  'users',
  'reads',
  'address',
  'api',
  'hook',
  'judge',
  'sites',
  'ai',
  'computer',
  'clips',
  'runs',
  'job',
  'routine',
  'notice',
  'add',
  'remove',
  'connect',
  'invite',
  'gmail',
  'google',
  'files',
  'takes',
  'lend',
  'publish',
  'show',
  'unlock',
  'loosen',
  'app',
  'link-app',
  'let-app',
  'let-app-change',
  'skip-app',
  'visit',
  'unkeep',
  'yolo',
  'ask',
  'wait',
];
/** One check may count for these together, for the minutes they chose. A step that isn't here, nor in STAY, needs one of its own each time: those let someone
 *  or something in, can't be called back, or cost money. 'wait' is that choice itself. */
export const MAY_WAIT = new Set(['key', 'open-key', 'address', 'hook', 'sites', 'ai', 'gmail', 'job', 'files']);
export const STAY = new Set(['unlock', 'judge', 'notice']);
/** How many minutes a check may count for other steps: 0 is asking every time, which is so until they choose. */
export const WAITS = [0, 5, 10];
