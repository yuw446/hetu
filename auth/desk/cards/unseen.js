// "Run out of view": a custom card goes on drawing while it's scrolled away, collapsed or in a closed stack, or rests there, as cards do (custom/made.js).
const NAME = 'Run out of view';

/** changed(): what's to do after a card was turned on or off. */
export function makeUnseen({ iconButton, paneById, withChosen, changed }) {
  /** ids: more cards that go the way this one does. */
  function turn(id, ids = [id]) {
    const on = !paneById(id)?.keeps;
    for (const p of ids.map(paneById))
      if (p?.app === 'made') {
        if (on) p.keeps = true;
        else delete p.keeps;
      }
    changed();
  }
  /** On the card's bar while it's on: a press turns it off. */
  const keepsButton = (p) =>
    p.app === 'made'
      ? iconButton('keeps', NAME, () => turn(p.id, withChosen(p.id)), {
          'data-act': 'keeps',
          'aria-pressed': String(!!p.keeps),
          hidden: !p.keeps,
        })
      : null;
  /** The switch in the card's menu. */
  const keepsItem = (p) =>
    p.app === 'made'
      ? {
          label: NAME,
          icon: 'keeps',
          stays: true,
          get checked() {
            return !!paneById(p.id)?.keeps;
          },
          onSelect: () => turn(p.id),
        }
      : null;
  return { keepsButton, keepsItem };
}
