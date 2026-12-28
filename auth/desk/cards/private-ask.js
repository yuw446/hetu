// Before a card is marked as private, when that does more than close the card: which others it closes, and where what's in it is out already.
// Nothing is marked until the button here is pressed. The server says what's in it (src/boards/marking.js).
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const list = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** reach: { closes: [{ name, board }], sites: [address], computers: [name] }. many: how many are marked. here: the open board's name. Answers whether to go on. */
export function askPrivate({ el, iconButton }, { reach, many, here }) {
  const { closes, sites, computers } = reach,
    it = many === 1 ? 'it' : 'them',
    n = closes.length;
  return new Promise((done) => {
    const before = document.activeElement;
    let yes = false;
    const go = el(
      'button',
      {
        type: 'button',
        class: 'card-go',
        onclick: () => {
          yes = true;
          dialog.close();
        },
      },
      'Make private',
    );
    const dialog = el(
      'dialog',
      {
        class: 'connect prefs sure',
        role: 'alertdialog',
        'aria-labelledby': 'private-title',
        'aria-describedby': 'private-text',
      },
      el(
        'div',
        { class: 'connect-body' },
        el(
          'header',
          {},
          el(
            'h2',
            { id: 'private-title' },
            many === 1 ? 'Make this card private?' : `Make these ${many} cards private?`,
          ),
          iconButton('close', 'Go back', () => dialog.close()),
        ),
        el(
          'div',
          { id: 'private-text' },
          el('p', {}, `AIs can’t read or change ${it} then.`),
          n
            ? el(
                'p',
                {},
                `What’s in ${it} also reaches ${n === 1 ? 'this card' : `these ${n} cards`}, so AIs can’t read what ${n === 1 ? 'it holds' : 'they hold'} either, and Work chat stops there:`,
              )
            : null,
          n
            ? el(
                'ul',
                { class: 'private-list', tabindex: n > 6 ? 0 : null },
                closes.map((c) => el('li', {}, c.name, c.board === here ? null : el('small', {}, ` on ${c.board}`))),
              )
            : null,
          sites.length
            ? el('p', {}, `Already online: ${list(sites)}. Anyone can still see that page until you take it offline.`)
            : null,
          computers.length
            ? el('p', {}, `A copy of the board is kept on ${list(computers)}, and it stays there.`)
            : null,
          el(
            'p',
            { class: 'quiet' },
            'An AI that read it before may still know what it said, and one that you plug it into still gets its words.',
          ),
        ),
        el(
          'div',
          { class: 'sure-go' },
          el('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Go back'),
          go,
        ),
      ),
    );
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    dialog.addEventListener('close', () => {
      fadeAway(dialog);
      if (before?.isConnected) before.focus({ preventScroll: true });
      done(yes);
    });
    document.body.append(dialog);
    showWindow(dialog);
    go.focus();
  });
}
