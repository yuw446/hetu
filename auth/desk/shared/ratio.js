// Resizing in proportion: with Shift held, what's pulled by its corner keeps its shape. For cards (boards/gestures.js), the code
// editor and developer tools (custom/codecard.js), and windows, chats and how-tos (leaf.js).

/**
 * The size nearest to the one the hand asks for that has the shape of the one it began with. from, to, least: [width, height].
 * It stops growing smaller as soon as either side is at its least, and is never smaller than that.
 */
export function inShape(from, to, least = [1, 1]) {
  const [w, h] = from,
    times = (to[0] * w + to[1] * h) / (w * w + h * h),
    t = Math.max(times, least[0] / w, least[1] / h);
  return [w * t, h * t];
}

/** The size a card is let go at: its width on the grid (snap), and its height what its shape makes of that, in whole units. */
export function landInShape(from, to, least, snap) {
  const w = snap(to[0]);
  return inShape(from, [w, (w * from[1]) / from[0]], least).map(Math.round);
}

/** Tells when Shift goes down or up, for a hand that holds still meanwhile. Answers what stops it. */
export function onShift(tell) {
  const hear = (e) => {
    if (e.key === 'Shift' && !e.repeat) tell(e.type === 'keydown');
  };
  for (const type of ['keydown', 'keyup']) addEventListener(type, hear, true);
  return () => {
    for (const type of ['keydown', 'keyup']) removeEventListener(type, hear, true);
  };
}
