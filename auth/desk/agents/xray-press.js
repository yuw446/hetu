// What a press on the board does while X-ray points (xraying.js).
/** While it's on, a press on a card points at it: the card itself, and a page in it, never hears of the press. What asks for a yes still takes one. */
export function wirePress({ ui, slideBy, paneById, desk }, { holds, moving, point: aim }) {
  // Where something waits for a yes, its buttons and fields keep working. A press on its words points at the card as anywhere else.
  const answers = (e) =>
    e.target
      .closest?.('[data-asks]')
      ?.contains(e.target.closest('button, a, input, select, textarea, label, summary, [role="button"]'));
  const early = (e) => holds() && moving() && answers(e);
  const cardAt = (e) => (holds() && !answers(e) ? e.target.closest?.('.pane') : null),
    stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    point = (node, e) => {
      const part = e?.target.closest?.('.site-card [data-part]')?.dataset.part; // of a website's page (xray-page.js)
      if (node.dataset.id && paneById(node.dataset.id)) aim(node.dataset.id, part);
    };
  for (const box of [ui.stage, ui.deck]) {
    box.addEventListener(
      'pointerdown',
      (e) => {
        if (early(e)) return stop(e);
        const node = cardAt(e);
        if (!node) {
          if (
            holds() &&
            !answers(e) &&
            e.target.closest('.world') &&
            e.target.closest('button, a, input, select, textarea')
          )
            stop(e);
          return;
        }
        if (box === ui.deck) return e.stopPropagation(); // a finger there may be scrolling
        if (e.button) return e.button === 2 ? stop(e) : undefined;
        if (!e.isPrimary || desk.pinch.on()) return;
        e.stopPropagation();
        slideBy(e, () => point(node, e));
      },
      true,
    );
    box.addEventListener(
      'click',
      (e) => {
        if (early(e)) return stop(e);
        const node = cardAt(e);
        if (!node && !(holds() && !answers(e) && e.target.closest('.world button, .world a'))) return;
        stop(e);
        if (node && box === ui.deck) point(node, e);
      },
      true,
    );
    for (const type of ['dblclick', 'contextmenu'])
      box.addEventListener(
        type,
        (e) => {
          if (holds()) stop(e);
        },
        true,
      );
    box.addEventListener(
      'keydown',
      (e) => {
        const node = cardAt(e);
        if (!node || ['Tab', 'Escape', 'Shift'].includes(e.key)) return;
        stop(e);
        if (e.key === 'Enter' || e.key === ' ') point(node);
      },
      true,
    );
    for (const type of ['beforeinput', 'paste', 'cut', 'drop', 'dragstart'])
      box.addEventListener(
        type,
        (e) => {
          if (cardAt(e)) stop(e);
        },
        true,
      );
    box.addEventListener(
      'focusin',
      (e) => {
        if (holds() && e.target.tagName === 'IFRAME') e.target.blur();
      },
      true,
    );
  }
}
