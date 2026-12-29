import { AI } from '../../desk/cards/kinds.js';
// Why a card can't be shown to friends, from what a website says of it.
/** Why a card stays out, as one word for the window to count by (desk/friends/presets.js). app: its kind. why: the sentence. */
export const outOf = (app, why) =>
  /another site or uses a key/.test(why)
    ? 'site'
    : /sensitive|Private data/.test(why)
      ? 'private'
      : /^This kind of/.test(why)
        ? AI.has(app)
          ? 'ai'
          : 'kind'
        : 'other';
/** The rules are a website's, and so are their words. */
export const inWords = (why) =>
  why
    .replace('This kind of card can’t go on a website yet.', 'This kind of card can’t be shown live yet.')
    .replace(/so it can’t go on the website/, 'so it can’t be shown')
    .replace(/which can’t run on a website yet/, 'which can’t be shown live yet');
