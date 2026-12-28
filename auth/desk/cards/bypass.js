// Passing a card by, so that what comes in goes straight on.
//
// The desk hands over what it needs, by the names it has there.
import { throughOf, unitOf, whyNotBy } from '../boards/layers.js';

export function makeBypass(desk) {
  const { iconButton, board, paneById, withChosen, sfx, touch, drawCords, video, flowSoon } = desk;
  // ---------- layers: a card or a stack that's passed by (the rules are in layers.js) ----------
  /** Whether a card can be passed by where it is: something goes in, and the same thing goes on out of it. */
  const isLayer = (l, id) => {
    const own = unitOf(l, id),
      at = (c, end, x) => c[end] === x.id && !own.has(c[end === 'to' ? 'from' : 'to']);
    return (
      throughOf(l, id).some(
        (t) =>
          l.cables.some((c) => at(c, 'to', t.from) && c.in === t.from.name) &&
          l.cables.some((c) => at(c, 'from', t.to) && c.out === t.to.name),
      ) && !whyNotBy(l, id)
    );
  };
  const pastSays = (p) => (p.off ? 'Put it back in' : 'Pass it by');
  const pastButton = (p) =>
    iconButton('past', pastSays(p), () => passBy(p.id, withChosen(p.id)), {
      'data-act': 'past',
      'aria-pressed': String(!!p.off),
      hidden: !p.off && !isLayer(board().layout, p.id),
    });
  const pastItem = (p) =>
    p.off || isLayer(board().layout, p.id) ? { label: pastSays(p), icon: 'past', onSelect: () => passBy(p.id) } : null;
  /** Let what comes in go straight on, or put the card back in its place. Its cords stay as they are. ids: more cards that go the way this one does, as far as they can be passed by. */
  function passBy(id, ids = [id]) {
    const p = paneById(id);
    if (!p) return;
    const off = !p.off;
    for (const q of ids.map(paneById))
      if (q && !!q.off !== off && (!off || q === p || isLayer(board().layout, q.id))) {
        if (off) q.off = true;
        else delete q.off;
      }
    sfx(p.off ? 'unplug' : 'plug');
    touch();
    drawCords();
    video.refresh();
    flowSoon();
  }
  return { isLayer, pastSays, pastButton, pastItem, passBy };
}
