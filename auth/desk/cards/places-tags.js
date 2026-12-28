// Where the names of the boxes go on a Picture boxes card (places.js), so that none lies on another, or on what another box is about: above its box,
// or else in it, under it, or at its right end. Everything is in pixels of the picture.
const over = (a, b) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** boxes: [{ x, y, w, h, tag: { w, h } }], size: { w, h } of the picture. Gives [{ x, y }] for the tags. The first one gets the best place. */
export function tagPlaces(boxes, size, first = -1) {
  const taken = [],
    places = [];
  const order = boxes.map((_, i) => i).sort((a, b) => (b === first) - (a === first) || a - b);
  for (const i of order) {
    const { x, y, w, h, tag } = boxes[i],
      right = x + w - tag.w,
      little = w < tag.w || h < 2.5 * tag.h; // its name would hide it
    const ways = [
      [x, y - tag.h],
      [x, y],
      [x, y + h],
      [right, y - tag.h],
      [x, y + h - tag.h],
      [right, y + h],
    ]
      .filter(([, top]) => top >= -tag.h / 2 && top + tag.h <= size.h + tag.h / 2)
      .map(([left, top]) => ({ x: Math.max(0, Math.min(left, size.w - tag.w)), y: top, w: tag.w, h: tag.h }));
    let best = null,
      least = Infinity;
    for (const way of ways) {
      // A name on another name can't be read. One on another box can, but it looks like that box's own.
      const hidden =
        8 * taken.reduce((sum, t) => sum + over(way, t), 0) +
        boxes.reduce((sum, b, j) => sum + (j === i && !little ? 0 : over(way, b)), 0);
      if (hidden < least) [best, least] = [way, hidden];
    }
    best ||= { x: Math.max(0, x), y: Math.max(0, y), w: tag.w, h: tag.h };
    taken.push(best);
    places[i] = { x: best.x, y: best.y };
  }
  return places;
}
