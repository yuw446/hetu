// Where the panel of a wish stands: under its tag, or where it was pressed. A press beside it closes it, and so does Escape (wishes.js, ../friends/visitor-wishes.js).
import { goWith } from '../cards/dress.js';
import { startIn } from '../shared/typing.js';

/** at: a tag, or a point on the screen. close(options): what closes it. back: what had the keyboard before. Answers what to call once it's closed, with whether the keyboard goes back. */
export function popUp(panel, at, close, back) {
  document.body.append(panel);
  const place = (r) => {
    const { width, height } = panel.getBoundingClientRect(),
      below = r.bottom + 8;
    panel.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, r.left))}px`;
    panel.style.top = `${Math.max(8, below + height <= innerHeight - 8 ? below : r.top - height - 8)}px`;
  };
  if (at.getBoundingClientRect) goWith(panel, at, place);
  else place({ left: at.x, top: at.y, bottom: at.y });
  const press = (e) => {
    if (!panel.contains(e.target)) close({ refocus: false });
  };
  addEventListener('pointerdown', press, true);
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  startIn(panel.querySelector('textarea') || panel.querySelector('.wish-row > button'), panel);
  return (refocus) => {
    removeEventListener('pointerdown', press, true);
    if (refocus && back?.isConnected) back.focus({ preventScroll: true });
  };
}
