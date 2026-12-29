// What a card shows fades over when another text takes its place (guide/guide.md). It works by itself: this watches the parts
// that are only looked at, and when all that was in one is replaced, a copy of the old fades out over the new, which fades
// in. The card's own code draws at once and never waits. The desk loads this, and src/custom/made.js puts it into the cards written
// for Hetu. Left alone: figures, fields, pictures that move, a text that only grew, and what changes again and again.
// And what's being written in: the editor would take the copy for something typed, and keep it in the note.
(() => {
  const SHOWN = '.card-look, .card-off, .notes',
    LIVE = '.card-big, .card-figure, .card-said, .card-code, [data-gone], .writer-text, [contenteditable="true"]',
    FIELDS = 'input, textarea, select, canvas, video, iframe, [contenteditable]';
  const OFTEN = 1500,
    TYPED = 400; // ms: what changes more often than this, or this soon after a key, doesn't fade
  const less = matchMedia('(prefers-reduced-motion: reduce)'),
    last = new WeakMap(),
    scrolled = new WeakMap();
  let key = -TYPED;
  const pace = () => {
    const s = getComputedStyle(document.documentElement).getPropertyValue('--fade').trim();
    return parseFloat(s) * (s.endsWith('ms') ? 1 : 1000) || 0;
  };
  const textOf = (nodes) => nodes.map((n) => n.textContent).join('');
  const still = (nodes) => nodes.every((n) => n.nodeType !== 1 || !(n.matches(FIELDS) || n.querySelector(FIELDS)));

  /** What differs between the old nodes and the new. Pieces that stayed the same are hidden in the copy and don't fade. */
  function differ(was, now, into) {
    if (was.length !== now.length) return false;
    const found = [];
    for (let i = 0; i < was.length; i++) {
      const a = was[i],
        b = now[i];
      if (a.isEqualNode(b)) {
        found.push([a, null]);
        continue;
      }
      if (a.nodeType !== 1 || b.nodeType !== 1) return false;
      if (
        a.tagName !== b.tagName ||
        a.className !== b.className ||
        !differ([...a.childNodes], [...b.childNodes], found)
      )
        found.push([a, b]);
    }
    into.push(...found);
    return true;
  }
  const comeIn = (els, ms, gone) => {
    for (const e of els) {
      const a = e.animate([{ opacity: 0 }, {}], { duration: ms, delay: ms / 2, fill: 'backwards', easing: 'ease' });
      if (gone) a.currentTime = gone;
    }
  };

  function change(box, removed) {
    const now = [...box.childNodes],
      at = performance.now(),
      had = last.get(box),
      was = textOf(removed),
      is = textOf(now);
    if (was === is || !box.isConnected || !still(removed) || !still(now)) return;
    const ms = less.matches ? 0 : pace(),
      whole = now.every((n) => n.nodeType === 1);
    // A fade that's under way goes on with what's there now, so a "Loading…" that's gone at once doesn't cut it short.
    if (had && ms && at - had.start < ms * 1.5) {
      last.set(box, { ...had, at });
      return comeIn(whole ? now : [box], ms, at - had.start);
    }
    if (was && is.startsWith(was)) return; // it only grew
    const often = had && at - had.at < OFTEN,
      again = often && had.often; // one change soon after another still fades, a third doesn't
    const fades = ms && !document.hidden && at - key >= TYPED && !again && box.offsetParent;
    last.set(box, { at, often, start: fades ? at : -Infinity });
    if (!fades) return;
    const ghost = box.cloneNode(false),
      old = removed.map((n) => n.cloneNode(true)),
      pairs = [];
    ghost.append(...old);
    const same = whole && differ(old, now, pairs);
    if (same)
      for (const [a, b] of pairs)
        if (!b) {
          if (a.nodeType === 1) a.style.visibility = 'hidden';
          else a.data = a.data.replace(/\S/g, '\u2002');
        }
    for (const e of [ghost, ...ghost.querySelectorAll('*')])
      for (const k of ['id', 'role', 'name', 'aria-live']) e.removeAttribute(k);
    ghost.dataset.gone = '';
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'absolute',
      left: `${box.offsetLeft}px`,
      top: `${box.offsetTop}px`,
      width: `${box.offsetWidth}px`,
      height: `${box.offsetHeight}px`,
      boxSizing: 'border-box',
      margin: 0,
      background: 'none',
      borderColor: 'transparent',
      pointerEvents: 'none',
    });
    box.after(ghost);
    ghost.scrollTop = scrolled.get(box) || 0;
    ghost
      .animate([{}, { opacity: 0 }], { duration: ms * 0.75, fill: 'forwards', easing: 'ease' })
      .finished.catch(() => {})
      .then(() => ghost.remove());
    comeIn(same ? pairs.flatMap(([, b]) => b || []) : whole ? now : [box], ms);
  }

  new MutationObserver((all) => {
    const boxes = new Map();
    for (const { target, addedNodes, removedNodes } of all) {
      if (!addedNodes.length && !removedNodes.length) continue;
      if (target.nodeType !== 1 || !target.closest(SHOWN) || target.closest(LIVE)) continue;
      const b = boxes.get(target) || boxes.set(target, { added: new Set(), removed: [] }).get(target);
      for (const n of removedNodes) if (!b.added.delete(n) && !n.hasAttribute?.('data-gone')) b.removed.push(n);
      for (const n of addedNodes) b.added.add(n);
    }
    for (const [box, { added, removed }] of boxes)
      if (removed.length && box.childNodes.length && [...box.childNodes].every((n) => added.has(n)))
        change(box, removed);
  }).observe(document, { subtree: true, childList: true });
  addEventListener(
    'scroll',
    (e) => {
      if (e.target.nodeType === 1 && e.target.closest(SHOWN)) scrolled.set(e.target, e.target.scrollTop);
    },
    { capture: true, passive: true },
  );
  for (const k of ['keydown', 'input'])
    addEventListener(
      k,
      () => {
        key = performance.now();
      },
      true,
    );
})();
