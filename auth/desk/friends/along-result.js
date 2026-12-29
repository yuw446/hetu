// What an answer, a picture, a clip or a file takes along to friends, under its row in "Share live…" (along.js). What was asked, of whom and with which key never goes (src/friends/results.js).
import { fold } from '../settings/site-rows.js';

/** What friends see, what stays here, and what else does. */
const IS = {
  ai: ['its last answer', 'What you asked stays with you.', 'So does which AI answered.'],
  api: ['its last answer', 'What it asks and your key stay with you.', 'So does the address it asks.'],
  paint: ['its picture', 'What you asked for stays with you.', 'So does which AI made it.'],
  shot: ['its clip', 'What you asked for stays with you.', 'So does what it cost.'],
  file: ['its file', 'The file’s name stays with you.', 'So does where and when a picture, video or sound was made.'],
};
/** A few words beside its name. */
export const resultSays = (c) =>
  c.empty ? 'Nothing on it yet, only to look at' : `Live, ${IS[c.is][0]}, only to look at`;

/** include: the tick for what hidden cards lead to it, or null. stays: on a board that stays shared. */
export const resultAlong = ({ el, info }, c, { include, stays }) => [
  include,
  c.words
    ? fold(
        { el },
        `words ${c.id}`,
        'What they read',
        el('pre', { tabindex: '0', 'aria-label': `What friends read of ${c.name}` }, c.words),
      )
    : null,
  el(
    'div',
    { class: 'show-more up' },
    el('small', {}, IS[c.is][1]),
    info(
      `show-result-${c.id}`,
      'About what stays with you',
      `${IS[c.is][2]} A new ${IS[c.is][0].split(' ').at(-1)} shows ${stays ? 'once you press Update' : 'as soon as it’s there'}.`,
    ),
  ),
];
