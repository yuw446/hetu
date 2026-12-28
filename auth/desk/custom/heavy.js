// Whether a custom card's code draws with the graphics card, by the words in it. Getting ready for that can hold up the whole browser for seconds.
const HEAVY = /\bwebgl2?\b|\bwebgpu\b|\bTHREE\b/;
export const heavy = (code) => HEAVY.test(code);

// For a heavy card that another computer draws (drawn-choice.js, and src/cards/drawn.js on the server).
/** Cards that hold what's the owner's own, or people's words, and an In card, which can get either from another board. What they reach stays here. */
export const OWN = new Set([
  'records',
  'item',
  'items',
  'inventory',
  'file',
  'source',
  'hook',
  'flyer',
  'browser', // what was taken from a page there
  'feedback',
  'ais',
  'enter',
  'gmail',
  'apppage', // a page of an app, such as Notion
  'api', // what a service answered, maybe to the owner's key
  'repo',
]);
