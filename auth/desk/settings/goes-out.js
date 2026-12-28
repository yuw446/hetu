import { ownId } from '../boards/nest.js';
import { toWork } from '../boards/to-work.js';
import { OPEN } from '../shared/api.js';

/** The windows that show what goes out of Hetu: a board as a file, a copy to Work, a stack as code. dressFor: how a card of a file looks (hetu-menu.js). */
export function makeGoesOut(desk, { dressFor }) {
  const { S, ui, el, fill, iconButton, labelFor, flash, flush, dirty, here, openPart } = desk;
  /** Give the open board to someone with a Hetu of their own, as a file (boardfile.js). */
  const exportBoard = (restore = ui.menuButton) => showOut('boards/boardfile.js', 'openExport', { restore });
  /** Copy it to Work, or only these cards of it (to-work.js). */
  toWork.can = () => S.profile === 'personal' && S.worked && !OPEN && !S.home;
  toWork.open = (cards = null, restore = ui.menuButton) =>
    showOut('boards/work-copy.js', 'openWorkCopy', { cards: cards?.map(ownId) ?? null, restore });
  /** Open the window that shows what goes out with the open board. */
  async function showOut(part, opens, more) {
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {});
    if (more.cards !== undefined && dirty.has(here().id))
      return flash('This board isn’t saved yet. Try again when you’re back online.');
    const no = await openPart(part, (m) =>
      m[opens]({ el, fill, iconButton, label: labelFor, dress: dressFor, board: here(), ...more }),
    );
    if (no) flash(no);
  }
  /** A stack as a folder of code (as-code.js). */
  async function stackAsCode(p) {
    clearTimeout(desk.saveTimer);
    await Promise.all([flush(), desk.made.keepTexts()]).catch(() => {}); // the folder takes the cards' last texts along
    const restore = document.querySelector(`.pane[data-id="${CSS.escape(p.id)}"]`);
    const no = await openPart('boards/as-code.js', (m) =>
      m.openAsCode({ el, fill, iconButton, board: here(), stack: p, restore }),
    );
    if (no) flash(no);
  }
  return { exportBoard, stackAsCode };
}
