// Changes made on a computer without internet (src/boards/back.js): the button in the bar that says that some wait. The window is came-back-window.js.
//
// It's there on every board, since the changes can be to a board nobody has open, and it stays until each set was brought in or left out.
import { icon } from '../shared/icons.js';

/** desk: what keeping.js was handed, and when(at), a time in words. */
export function makeCameBack(desk, when) {
  const { el, S, ui, openPart, flush } = desk;
  let button = null;
  const waits = () => (S.home || !S.owner ? [] : S.back || []);
  /** Those to the open board first. */
  const next = () => waits().find((w) => w.board === S.current) || waits()[0];
  function show() {
    const n = waits().length;
    if (!button) {
      if (!n) return;
      button = el('button', {
        class: 'home-note came-back',
        type: 'button',
        'aria-haspopup': 'dialog',
        onclick: () => open(),
      });
      ui.home.after(button);
    }
    button.hidden = !n;
    const names = [...new Set(waits().map((w) => w.name))],
      from = ` from ${names.length === 1 ? names[0] : `${names.length} computers`}`;
    if (!n || button.title === `Changes${from}`) return;
    button.title = `Changes${from}`;
    button.replaceChildren('Changes', el('span', {}, from)); // the narrow bar of a phone has room for the first word
  }
  function open(w = next()) {
    if (!w) return;
    openPart('boards/came-back-window.js', (m) =>
      m.openCameBack({
        el,
        fill: desk.fill,
        icon,
        iconButton: desk.iconButton,
        nameOf: desk.nameOf,
        badgeOf: desk.badgeOf,
        when,
        set: w,
        // What's on the page is saved first, and the page is opened anew once the window is closed: cards that are open have the old words still.
        changed: { before: () => flush().catch(() => {}), after: () => location.reload() },
        /** It's dealt with: the button goes, or tells of the next. */
        done: () => {
          S.back = waits().filter((x) => x !== w && !(x.board === w.board && x.computer === w.computer));
          show();
        },
        more: () => (next() ? () => open() : null),
      }),
    );
  }
  return { show };
}
