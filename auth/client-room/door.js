/* global hetu */
// What stands in front of the room while no board is open: signing in, waiting for the browser, or Hetu that can't be reached.
const $ = (id) => document.getElementById(id),
  button = (words, does, first = false) =>
    Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: words,
      className: first ? 'first' : '',
      onclick: () => hetu.door(does),
    });
const SAYS = {
  out: ['Hetu in a room', 'You sign in with your normal browser, and come back here.', [['Sign in', 'in']]],
  waiting: [
    'Go on in your browser',
    'Hetu asks there if this app may open your desk. If you didn’t get a page, press Cancel and try again.',
    [['Cancel', 'cancel']],
  ],
  opening: ['Opening your board', '', []],
  lost: [
    'Your board didn’t open',
    '',
    [
      ['Try again', 'again'],
      ['Open Hetu in the browser', 'browser'],
    ],
  ],
};
hetu.onDoor(({ at, says = '' }) => {
  const door = $('door'),
    it = SAYS[at],
    was = door.dataset.at;
  door.hidden = !it;
  door.dataset.at = at;
  if (!it || (was === at && !says)) return;
  $('door-title').textContent = it[0];
  $('door-text').textContent = at === 'lost' ? says : it[1];
  $('door-note').textContent = at === 'lost' ? '' : says;
  $('door-acts').replaceChildren(...it[2].map(([words, does], i) => button(words, does, !i)));
  $('door-acts').firstChild?.focus();
});
