// The ring round a card that X-ray points at, and how its marks go. The ring is a thing of its own in the card, and not the card's outline with an
// animation: that took the place of the one with which a card comes onto the board (.pane in board.css), so each time the ring left a card, the card
// came again.

const GOES = 300, // ms, as it comes in xray-guide.css
  STILL = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/** It fades out where it is, from as far as it had come, and is gone. Whoever looks for what's there passes over .leaving. */
export function leave(node) {
  if (!node || node.classList.contains('leaving')) return;
  const from = getComputedStyle(node).opacity;
  node.classList.add('leaving');
  if (STILL?.matches) return node.remove();
  node.animate({ opacity: [from, 0] }, { duration: GOES, easing: 'ease-in-out' });
  setTimeout(() => node.remove(), GOES);
}

/** Give a card the ring that its classes ask for: xray-now, what's pointed at just now, before xray-on, what they ask about. */
export function ringOn(node, el) {
  const kind = ['xray-now', 'xray-on'].find((k) => node.classList.contains(k)) || '',
    had = node.querySelector(':scope > .xray-at:not(.leaving)');
  if ((had?.dataset.is || '') === kind) return;
  leave(had);
  if (kind) node.append(el('i', { class: 'xray-at', 'data-is': kind, 'aria-hidden': 'true' }));
}

/** The number in a card's bar, or none for ''. */
export function numberOn(node, text, el) {
  const bar = node.querySelector(':scope > .pane-bar'),
    all = [...(bar?.querySelectorAll(':scope > .xray-n') || [])],
    had = all.find((x) => !x.classList.contains('leaving'));
  if (!text) return leave(had);
  if (had) return void (had.textContent !== text && (had.textContent = text));
  for (const x of all) x.remove(); // one that was on its way out: two would push the name aside
  bar?.querySelector('.title')?.before(el('b', { class: 'xray-n' }, text));
}

/** Change what's in the layer over the board (change), and let what's no longer in it fade out from where they were. */
export function marksLeave(layer, change) {
  const had = [...layer.children];
  change();
  const keys = new Set([...layer.children].map((x) => x.dataset.key)),
    gone = had.filter((x) => !keys.has(x.dataset.key));
  if (!gone.length) return;
  const last = layer.cloneNode(false);
  last.classList.remove('has-now');
  last.append(...gone);
  layer.before(last);
  leave(last);
}
