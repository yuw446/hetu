// Where the panel of a wish stands: under its tag, or where it was pressed. A press beside it closes it, and so does Escape (wishes.js, ../friends/visitor-wishes.js).
import { goWith } from '../cards/dress.js';
import { startIn } from '../shared/typing.js';

const ROOM = 400; // what a panel with a few comments takes, more or less

/** at: a tag, or a point on the screen. close(options): what closes it. back: what had the keyboard before. first: what has it as the panel opens, its field if it isn't said.
 *  Answers what to call once it's closed, with whether the keyboard goes back. */
export function popUp(panel, at, close, back, first = null) {
  document.body.append(panel);
  const box = () => (at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, top: at.y, bottom: at.y }),
    below = (r) => r.bottom + 8 + (at.matches?.('.place') ? 24 : 0), // under its stem
    room = innerHeight - 8 - below(box()),
    under = room >= Math.min(ROOM, panel.offsetHeight + 160) || room > box().top; // it stays on that side while comments come
  // It takes the room there and no more, so that its tag shows: what's in it scrolls.
  if (at.matches) panel.style.maxHeight = `${Math.max(240, Math.min(480, under ? room : box().top - 16))}px`;
  const place = () => {
    const { offsetWidth: width, offsetHeight: height } = panel,
      r = box();
    panel.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, r.left))}px`;
    panel.style.top = `${Math.max(8, Math.min(innerHeight - height - 8, under ? below(r) : r.top - height - 8))}px`;
  };
  if (at.getBoundingClientRect) goWith(panel, at, place);
  else place();
  const grows = new ResizeObserver(place);
  grows.observe(panel);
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
  startIn(first || panel.querySelector('textarea') || panel.querySelector('.wish-row > button'), panel);
  return (refocus) => {
    grows.disconnect();
    removeEventListener('pointerdown', press, true);
    if (refocus && back?.isConnected) back.focus({ preventScroll: true });
  };
}
