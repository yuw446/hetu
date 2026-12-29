// The + in a chat's field: a menu of what else a message can bring. Pasting, dropping, @ and ⌘K go on without it.
import { MAC } from './talk-links.js';

/**
 * area: the field. menu(at, items, more): opens a menu at a button. file(), link(), picture(): what each does; the button
 * waits while one that takes a moment is at work. No picture: the chat isn't a card's. No file: it's in Work, which takes none and has only this board's cards. Answers the button.
 */
export function makeTalkAdd({ iconButton }, { area, menu, file, link, picture }) {
  let shut = 0, // when the menu last closed
    again = false; // this press is what closed it, so it doesn't open it anew
  const wait = async () => {
    button.disabled = true;
    await picture();
    button.disabled = false;
  };
  const items = [
    ...(file ? [{ label: 'Picture or file', icon: 'clip', onSelect: file }] : []),
    { label: 'Link', icon: 'link', key: MAC ? '⌘K' : 'Ctrl+K', onSelect: link },
    ...(picture ? [{ label: 'Picture of this card, to mark up', icon: 'photo', onSelect: wait }] : []),
    'sep',
    { label: file ? 'Type @ for a card or board' : 'Type @ for a card', hint: true },
  ];
  const button = iconButton(
    'plus',
    'Add to the message',
    (e) => {
      if (again && e.detail) return;
      const typing = document.activeElement === area;
      button.setAttribute('aria-expanded', 'true');
      menu(button, items, {
        title: 'Add to the message',
        over: area, // above the field, so what's written stays in sight
        quiet: typing, // the field keeps its chosen words, and a phone its keyboard
        restore: typing ? area : button,
        closed: () => {
          shut = performance.now();
          button.setAttribute('aria-expanded', 'false');
        },
      });
    },
    { class: 'icon talk-add', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
  );
  button.addEventListener('pointerdown', (e) => {
    again = shut >= e.timeStamp;
  });
  button.addEventListener('mousedown', (e) => e.preventDefault());
  return button;
}
