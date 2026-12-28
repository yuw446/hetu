// Where the bars at the bottom of a board stand, and how the zoom bar folds away. ui: the desk's elements, PHONE: whether it's a phone's width.

/** The bars that tell of something: the board was tidied, its cords were changed elsewhere (cords/lately.js), its code has moved on (repo-news.js), cards have an update (custom/updating.js). */
export const tellingBars = (el) => ({
  tidied: el('div', { class: 'picked', hidden: true, role: 'toolbar', 'aria-label': 'The board was tidied' }),
  rewired: el('div', {
    class: 'picked rewired',
    hidden: true,
    role: 'region',
    'aria-label': 'Cords that were changed',
  }),
  news: el('div', {
    class: 'picked news-bar',
    hidden: true,
    role: 'region',
    'aria-label': 'The code this board shows',
  }),
  updates: el('div', {
    class: 'picked news-bar updates-bar',
    hidden: true,
    role: 'region',
    'aria-label': 'Cards with an update',
  }),
});

export function makeBars(desk) {
  const { PHONE, S, ui } = desk;
  /** The zoom bar shows only the percentage until it's wanted. A mouse or trackpad opens it by pointing at it. A finger has no way to
    point, so a tap opens it, without pressing what was under it, and it folds after a few quiet seconds or at a touch elsewhere. */
  function foldsAway(bar) {
    const QUIET = 4000;
    let timer = 0,
      opened = false; // opened: this press is the one that opened it
    // The keyboard's focus holds it open too, and comes back to it when a window it opened closes.
    const fold = () => {
      clearTimeout(timer);
      bar.classList.remove('open');
      if (bar.contains(document.activeElement)) document.activeElement.blur();
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(fold, QUIET);
    };
    bar.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') {
        clearTimeout(timer);
        bar.classList.add('open');
      }
    });
    bar.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') fold();
    });
    addEventListener(
      'pointerdown',
      (e) => {
        opened = false;
        if (e.pointerType === 'mouse') return;
        if (!bar.contains(e.target)) return fold();
        clearTimeout(timer);
        // A button that shows while it's folded does its own work at once.
        if (!bar.classList.contains('open') && !e.target.closest('.icon')) {
          opened = true;
          bar.classList.add('open');
        }
      },
      true,
    );
    for (const type of ['pointerup', 'pointercancel'])
      addEventListener(
        type,
        (e) => {
          if (e.pointerType !== 'mouse' && bar.classList.contains('open')) soon();
        },
        true,
      );
    bar.addEventListener(
      'click',
      (e) => {
        if (opened && e.detail) {
          e.preventDefault();
          e.stopPropagation();
        }
        opened = false;
      },
      true,
    );
  }

  /**
   * The bars at the bottom (Start for new cards, chosen cards, a cord, what was undone, …) stand on the row of the zoom buttons and the +: in the middle of the board, or
   * as near it as the two leave room (--stand-at). The zoom buttons count as open, so a bar never moves when they open. One that doesn't fit stands above.
   */
  function standBars() {
    const bars = [ui.starts, ui.undo, ui.picked, ui.traced, ui.tidied, ui.rewired, ui.news, ui.updates],
      GAP = 12;
    const stand = () => {
      const r = ui.stage.getBoundingClientRect(),
        edge = parseFloat(getComputedStyle(ui.add).right) || 0,
        size = ui.zoom.querySelector('.zoom-steps .icon').offsetWidth;
      const zoom = [...ui.zoom.querySelectorAll(':scope > .icon')].reduce(
        (sum, b) => sum + size - b.offsetWidth,
        ui.zoom.offsetWidth,
      );
      for (const bar of bars) {
        if (PHONE.matches || !r.width) {
          bar.style.removeProperty('--stand-at');
          bar.classList.remove('above');
          continue;
        }
        const w = bar.offsetWidth;
        if (!w) continue;
        const from = r.left + edge + zoom + GAP + w / 2,
          to = r.right - edge - ui.add.offsetWidth - GAP - w / 2,
          mid = r.left + r.width / 2,
          fits = from <= to;
        bar.classList.toggle('above', !fits);
        bar.style.setProperty('--stand-at', `${Math.round(fits ? Math.min(to, Math.max(from, mid)) : mid)}px`);
      }
    };
    const seen = new ResizeObserver(stand);
    for (const node of [ui.stage, ...bars]) seen.observe(node);
  }

  /** With the boards down the side, who's here and what's wrong stand over the board's top right. The bar of a card that fills the window ends before them. */
  function keepClear() {
    const over = [ui.who, ui.fixes, ui.home, ui.bar.querySelector('.offline-note')];
    const look = () => {
      const bar = S.focused && !PHONE.matches ? ui.stage.querySelector('.pane.focused > .pane-bar') : null;
      // From the right: who's here, what friends are shown, what's wrong.
      const live = ui.bar.querySelector('.show-pill:not(.fading)');
      let taken = 0;
      for (const n of [ui.who, live, ui.fixes]) {
        n?.classList.toggle('over-card', !!bar);
        n?.style.setProperty('--who', `${taken}px`);
        if (n?.offsetWidth) taken += n.offsetWidth + 8;
      }
      ui.fixes.style.setProperty('--live', live ? `${live.offsetWidth + 8}px` : '0px');
      for (const was of ui.stage.querySelectorAll('.pane-bar[data-clear]'))
        if (was !== bar) {
          was.style.paddingRight = '';
          delete was.dataset.clear;
        }
      if (!bar) return;
      // Not where the card is on the screen now: it may still be growing.
      const s = ui.stage.getBoundingClientRect(),
        right = s.right - 8,
        top = s.top + 8,
        there = [...over, ...(live ? [live] : [])]
          .map((n) => n.getBoundingClientRect())
          .filter((r) => r.width && r.bottom > top && r.top < top + bar.offsetHeight);
      const room = there.length ? Math.ceil(right - Math.min(...there.map((r) => r.left))) + 8 : 0;
      bar.dataset.clear = '';
      bar.style.paddingRight = room > 0 ? `${room}px` : '';
    };
    const seen = new ResizeObserver(look);
    for (const node of [ui.stage, ...over]) seen.observe(node);
    return look;
  }

  return { keepClear, foldsAway, standBars };
}
