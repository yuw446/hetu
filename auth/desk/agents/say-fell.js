// A run failed on a card that's out of sight: say so over the board, with the way there. The card itself keeps its problem.
import { fleeting } from '../boards/fleeting.js';

/** go(id): bring a card into sight. */
export function makeSayFell({ ui, paneEls, PHONE, S, paneById, titleFor, el, iconButton, go }) {
  let fellNote = null;
  return function sayFell(all) {
    const r = ui.stage.getBoundingClientRect(),
      seen = ({ id }) => {
        const n = paneEls.get(id),
          at = n?.getBoundingClientRect();
        return PHONE.matches
          ? (!!at && at.bottom > r.top && at.top < innerHeight && !S.deckOpen) || S.deckOpen === id
          : !!at &&
              at.width > 0 &&
              (!S.focused || S.focused.id === id) &&
              at.right > r.left + 40 &&
              at.left < r.right - 40 &&
              at.bottom > r.top + 40 &&
              at.top < r.bottom - 40;
      };
    const lost = all.filter((x) => paneById(x.id) && !seen(x));
    if (!lost.length) return;
    const [{ id, problem }] = lost,
      note = el(
        'div',
        { class: 'trouble fell card-fade', role: 'alert' },
        el(
          'p',
          {},
          el('b', {}, lost.length > 1 ? `${lost.length} cards didn’t finish.` : `${titleFor(id)} didn’t finish.`),
          lost.length > 1 ? null : ` ${problem.length > 140 ? `${problem.slice(0, 139)}…` : problem}`,
        ),
        el(
          'button',
          {
            type: 'button',
            onclick: () => {
              away();
              if (paneById(id)) go(id);
            },
          },
          'Show it',
        ),
        iconButton('close', 'Put this away', () => away()),
      );
    const away = () => {
      note.hidden = true;
      setTimeout(() => note.remove(), 300);
      if (fellNote === note) fellNote = null;
    };
    fellNote?.remove();
    fellNote = note;
    document.body.append(note);
    fleeting(note, 9000, away);
  };
}
