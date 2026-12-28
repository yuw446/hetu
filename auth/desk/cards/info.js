// The info icon (guide/guide.md): a tap opens what it says, and another tap, a tap elsewhere or Escape puts it away.
// Pointing at it does too, in card.css. The desk loads this, and src/custom/made.js puts it into the cards written for Hetu.
addEventListener(
  'click',
  (e) => {
    const at = e.target.closest?.('.card-info > button');
    if (at) at.setAttribute('aria-expanded', String(at.getAttribute('aria-expanded') !== 'true'));
    for (const b of document.querySelectorAll('.card-info > [aria-expanded="true"]'))
      if (b !== at) b.setAttribute('aria-expanded', 'false');
  },
  true,
);
addEventListener(
  'keydown',
  (e) => {
    const open = e.key === 'Escape' && document.querySelectorAll('.card-info > [aria-expanded="true"]');
    if (!open?.length) return;
    e.stopPropagation();
    e.preventDefault(); // Escape closes this, not the card or popup around it
    for (const b of open) b.setAttribute('aria-expanded', 'false');
  },
  true,
);

// A bar too narrow for its figure and its buttons folds the buttons behind one "…" button (card.css). A press brings them out
// where the figure was; another, a press elsewhere or Escape puts them back. The main button always stays out. Once folded, it
// stays so until the card's width changes, so buttons don't come and go with each new text.
(() => {
  const BUTTONS = ':scope > :is(.icon:not(.card-go, .ai-mind, .bar-more), .card-info)',
    OUT = '.bar-more[aria-expanded="true"]';
  const widths = new WeakMap(),
    waiting = new Set();
  const spread = (more, out) => {
    more.setAttribute('aria-expanded', String(out));
    more.classList.toggle('held', out);
    more.parentNode.classList.toggle('bar-out', out); // card.css: a :has() for it would cost the whole board
  };
  const moreOf = (bar) => bar.querySelector(':scope > .bar-more');
  function moreIn(bar) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'icon bar-more';
    more.dataset.icon = 'more';
    more.title = 'More buttons';
    more.setAttribute('aria-label', 'More buttons');
    more.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" data-drawn><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';
    more.addEventListener('click', () => spread(more, more.getAttribute('aria-expanded') !== 'true'));
    bar.append(more);
    return more;
  }
  function fold(bar, on) {
    if (on || moreOf(bar)) spread(moreOf(bar) || moreIn(bar), false);
    bar.classList.toggle('folds', on);
  }
  function fit(bar) {
    const width = bar.clientWidth,
      main = bar.querySelector(':scope > .card-figure > b');
    if (!width || !main) return;
    if (widths.get(bar) !== width) {
      widths.set(bar, width);
      if (bar.classList.contains('folds')) fold(bar, false);
    }
    if (bar.classList.contains('folds') || main.scrollWidth <= main.clientWidth) return;
    if ([...bar.querySelectorAll(BUTTONS)].filter((b) => b.getClientRects().length).length > 1) fold(bar, true);
  }
  // A frame later, so that folding never changes a size while sizes are being told.
  const sizes = new ResizeObserver((all) => {
    if (!waiting.size)
      requestAnimationFrame(() => {
        const bars = [...waiting];
        waiting.clear();
        bars.forEach(fit);
      });
    for (const { target } of all) {
      const bar = target.closest('.card-bar');
      if (bar) waiting.add(bar);
    }
  });
  const watch = (node) => {
    for (const b of node.querySelectorAll('.card-bar > .card-figure > b')) {
      sizes.observe(b);
      sizes.observe(b.closest('.card-bar'));
    }
  };
  new MutationObserver((all) => {
    for (const { addedNodes } of all)
      for (const n of addedNodes) if (n.nodeType === 1 && n.isConnected) watch(n.closest('.card-bar') || n);
  }).observe(document, { subtree: true, childList: true });
  const back = (e) => {
    for (const more of document.querySelectorAll(OUT))
      if (!e.target.closest?.('.card-more') && !more.parentNode.contains(e.target)) spread(more, false);
  };
  addEventListener('pointerdown', back, true);
  addEventListener('blur', (e) => {
    if (e.target === window) for (const more of document.querySelectorAll(OUT)) spread(more, false);
  });
  addEventListener(
    'keydown',
    (e) => {
      const more =
        e.key === 'Escape' && (e.target.closest?.('.card-bar')?.querySelector(OUT) || document.querySelector(OUT));
      if (!more) return;
      e.stopPropagation();
      e.preventDefault();
      spread(more, false);
      more.focus();
    },
    true,
  );
})();
