// The walkthrough (xray-tour.js) in a strip under the board, or under its map, beside X-ray's panel. The board's room ends where the strip begins, so
// whatever brings a card into view has only the room above it. On a phone the panel is at the bottom already, and the walkthrough stays in it.
const HIGH = '--tour-high';

/** Put it there until it's taken off the page. Answers true. */
export function layBelow(root) {
  const look = document.body.style,
    give = () => {
      if (root.isConnected) return look.setProperty(HIGH, `${root.offsetHeight}px`);
      look.removeProperty(HIGH);
      sized.disconnect();
    },
    sized = new ResizeObserver(give);
  root.classList.add('below');
  root.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation()); // the board's keys would move it, or add a card
  document.body.append(root);
  give();
  sized.observe(root);
  return true;
}
