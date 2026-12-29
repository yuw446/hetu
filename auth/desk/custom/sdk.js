// Which calls of window.hetu a card can count on. The page of every custom card has this (made-frame.js), so nothing here needs another file.
//
// A stable call (STEADY) never goes away and never comes to mean something else: a better one gets a new name. An experimental one (TRIAL) works, and may still change.
// The number goes up only when a call becomes stable. test/custom/sdk.test.js keeps what each number promised, and docs/sdk.md tells card makers.

export const SDK = 1;
export const STEADY = [
  // cords and saving
  ...['on', 'send', 'ends', 'ready', 'save', 'changed'],
  // the card's face
  ...['control', 'display', 'slider', 'chart', 'notes', 'icon', 'name', 'size', 'draw', 'tell', 'seen', 'whenSeen'],
  'effects',
  // what Hetu does for it
  ...['fetch', 'waiting', 'item', 'photo'],
];
export const TRIAL = [
  ...[
    'sound',
    'convert',
    'room',
    'store',
    'picture',
    'keep',
    'drop',
    'file',
    'tick',
    'show',
    'space',
    'gumball',
    'axes',
  ],
  ...['mod', 'look', 'sheet', 'spots', 'live', 'follow', 'code'],
];
