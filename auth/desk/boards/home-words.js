// What the desk on a person's own computer (../home) says of the boards there. They're one of two kinds: copies of an account's boards, or, with home.mine,
// boards that are only on that computer. home: what the server there said of itself (S.home), null on Hetu itself.
export const COPY_SAID = 'What you change here waits on Hetu for your yes, once there’s internet.';
/** Whether the boards belong to a Hetu that isn't here, so none can be made or deleted. */
export const isCopy = (home) => !!home && !home.mine;
/** Of a board that isn't a copy. */
export const onlyHere = (home) =>
  home.mine ? 'This board is only on this computer, and nowhere else. If you delete it, it’s gone.' : COPY_SAID;
/** Cards that show what only a Hetu with an account has. */
const FROM_HETU = [
  'file',
  'feedback',
  'repo',
  'browser',
  'site',
  'key',
  'ais',
  'item',
  'items',
  'tasks',
  'inventory',
  'thoughts',
  'thought',
  'invites',
  'system',
  'entry',
  'flyer',
  'gmail',
  'apppage',
  'routine',
  'shot',
  'style',
  'source',
  'api',
];
/** Whether a card can't work on a person's own computer. Notes do where the boards are only there. */
export const needsHetu = (home, app) => (!home.mine && ['notes', 'note'].includes(app)) || FROM_HETU.includes(app);
/** What such a card says instead. name: the card's name for people. */
export const cantHere = (home, app, name) =>
  home.mine
    ? `${name} can’t work here. It needs a Hetu with an account.`
    : `${name} ${app === 'notes' ? 'need' : 'needs'} the internet. It’s on this board in Hetu.`;
