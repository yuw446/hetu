// A board that's full asks whether to make room for more cards (grow-rules.js has the numbers). Whatever puts cards on a board asks grows()
// first, and goes on when it answers true. An agent can't: its question comes in its row among the AIs (src/agents/access.js).
import { OPEN } from '../shared/api.js';
import { TOP, USUAL, mostOf, roomFor } from './grow-rules.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

let desk = null,
  asked = null; // the question that's open
/** What it's given: S, el, here (the board they're in), board (the open one, with its parts), soil, cacheSave, flushSoon, flash. */
export const startGrowing = (given) => {
  desk = given;
};

/** How many more cards a board could take, if they say yes to all it asks. */
export const roomLeft = (b = desk.here()) => (OPEN ? USUAL : TOP) - b.layout.panes.length;
const count = (n) => `${n} ${n === 1 ? 'card' : 'cards'}`;

/** Make the room. It's saved with the board. */
function grow(b, most) {
  b.layout.most = most;
  for (const part of desk.board()?.parts.values() || []) if (part.board === b.id) part.was.most = most;
  desk.soil(b.id);
  desk.cacheSave();
  desk.flushSoon();
}

function ask(b, n, to) {
  asked?.close();
  const { el } = desk,
    before = document.activeElement,
    has = b.layout.panes.length,
    now = mostOf(b.layout),
    left = Math.max(0, now - has);
  return new Promise((done) => {
    let yes = false;
    const no = el('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Not now');
    const dialog = el(
      'dialog',
      { class: 'connect prefs sure grow', 'aria-labelledby': 'grow-title', 'aria-describedby': 'grow-text' },
      el(
        'div',
        { class: 'connect-body' },
        el('header', {}, el('h2', { id: 'grow-title' }, left ? 'This needs more room' : 'This board is full')),
        el(
          'p',
          { id: 'grow-text' },
          '“',
          el('b', {}, b.name),
          left
            ? `” has room for ${count(left)} more, and this is ${count(n)}. Let it hold\u00a0${to}?`
            : `” holds ${now} cards. Let it hold\u00a0${to}?`,
        ),
        el('p', { class: 'quiet' }, 'Bigger boards open and move more slowly, most of all with many linked AI cards.'),
        el(
          'div',
          { class: 'sure-go' },
          no,
          el(
            'button',
            {
              type: 'button',
              class: 'card-go',
              onclick: () => {
                yes = true;
                dialog.close();
              },
            },
            `Hold ${to} cards`,
          ),
        ),
      ),
    );
    dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
    dialog.addEventListener('close', () => {
      fadeAway(dialog);
      if (asked === dialog) asked = null;
      if (before?.isConnected) before.focus({ preventScroll: true });
      done(yes);
    });
    asked = dialog;
    document.body.append(dialog);
    showWindow(dialog);
    no.focus();
  });
}

/** Whether n more cards may go on a board: at once when there's room, or once they have said yes to more. b: a board of theirs, or the one they're in. */
export async function grows(n = 1, b = null) {
  const on = b || desk.here(),
    needs = on.layout.panes.length + n;
  if (needs <= mostOf(on.layout)) return true;
  if (needs > (OPEN ? USUAL : TOP)) {
    desk.flash(`A board holds ${OPEN ? USUAL : TOP} cards at most, and “${on.name}” has ${on.layout.panes.length}.`);
    return false;
  }
  const to = roomFor(needs);
  if (!(await ask(on, n, to))) return false;
  const still = b ? desk.S.boards.find((x) => x.id === b.id) : desk.here();
  if (still?.id !== on.id) return false; // they're on another board by now
  if (mostOf(still.layout) < to) grow(still, to);
  return true;
}
/** Whether there's room now, for a step that can't wait: when there isn't, it asks, and does again() after a yes. */
export function fits(n, again) {
  const b = desk.here();
  if (b.layout.panes.length + n <= mostOf(b.layout)) return true;
  void grows(n).then((ok) => ok && again());
  return false;
}
