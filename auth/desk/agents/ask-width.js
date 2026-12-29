// The line between a Semantic card's prompt and its answer, which makes the prompt's column wider or narrower: by hand, or with the arrow keys. Pressed twice,
// or with Enter, both have half again. It's kept on the board with the card (column in boards/layout.js: how much of the two the prompt has, in percent), so it
// grows along with the card and is the same on every device. A narrow card shows one of the two at a time and has no line (ai.css).
import { sizeGrip } from '../shared/leaf.js';
import { columnOf, HALF } from '../boards/column-rules.js';

const LEAST = 220; // of each of the two, as in ai.css

/** page: the prompt's column. set(share): keep it with the card. fit(): lay the prompt's blocks over it again. Answers { root, refresh(pane) }. */
export function askWidth({ el }, { page, set, fit }) {
  let share = HALF,
    pulled = false;
  const both = () => page.offsetWidth + (page.parentNode.lastElementChild?.offsetWidth || 0);
  function give(next) {
    share = next;
    page.classList.toggle('sized', share !== HALF);
    if (share === HALF) page.style.removeProperty('--column');
    else page.style.setProperty('--column', String(share / 100));
  }
  const grip = sizeGrip({
    el,
    what: 'the prompt',
    class: 'edge-grip',
    edge: true,
    now: () => [page.offsetWidth, 0],
    reach: () => [page.offsetWidth / page.getBoundingClientRect().width || 1, 0],
    show: (size) => {
      pulled = true;
      const room = both(),
        least = Math.min(LEAST, room / 2);
      give(size ? columnOf((Math.max(least, Math.min(size[0], room - least)) / room) * 100) : HALF);
      fit();
    },
    kept: { get: () => null, put: () => set(share === HALF ? undefined : share) },
    done: () => {
      pulled = false;
    },
  });
  grip.addEventListener('keydown', (e) => e.stopPropagation()); // on the board the arrows move the card
  return {
    root: el('div', { class: 'ask-edge' }, grip),
    /** As the board has it, unless it's being pulled just now. */
    refresh(pane) {
      const next = columnOf(pane?.column);
      if (!pulled && next !== share) give(next);
    },
  };
}
