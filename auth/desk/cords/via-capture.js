// Live video into a card that looks at one picture at a time: a Capture card goes in between.
import { MAX_JOIN, picturesInto, portsOf } from './patch.js';
import { freeSpot } from '../boards/space.js';
import { coverOf, roomsOf } from '../boards/folder.js';

export function makeViaCapture(desk, plug) {
  const {
    VIDEO_W,
    VIDEO_H,
    board,
    cardId,
    touch,
    showNew,
    flash,
    cordsNow,
    showOnce,
    held,
    showEmpty,
    paneById,
    cordInto,
    video,
    drawCords,
    flowSoon,
    sfx,
  } = desk;
  // Live video can't go into a Semantic card, which looks at one picture at a time: a Capture card goes in between.
  const VIA = '+capture';
  const viaCapture = (id, side, name, p) =>
    side === 'out' &&
    ['ai', 'paint'].includes(p.app) &&
    p.id !== id &&
    portsOf(paneById(id)).out.some((o) => o.name === name && o.type === 'video') &&
    (p.app === 'paint' ? picturesInto(board().layout, p.id).length < MAX_JOIN : !cordInto(p.id, 'image'));
  const isFile = (id) => paneById(id)?.app === 'file'; // it has an outlet for a still picture too
  /** Plug live video in by way of a new Capture card. */
  function throughCapture(id, name, to) {
    if (held(to)) return;
    if (isFile(id)) return plug({ from: id, out: 'image', to, in: 'image' });
    const b = board(),
      from = paneById(id),
      into = paneById(to),
      a = coverOf(b.layout, from) || from,
      z = coverOf(b.layout, into) || into,
      w = VIDEO_W,
      h = VIDEO_H;
    const was = cordsNow(),
      spot = freeSpot(roomsOf(b.layout), (a.x + a.w + z.x) / 2, (a.y + z.y) / 2 + h / 2, w, h),
      c = { id: cardId(), app: 'capture', ...spot, w, h };
    b.layout.panes.push(c);
    b.layout.deck.push(c.id);
    b.layout.cables = [
      ...b.layout.cables,
      { from: id, out: name, to: c.id, in: 'video' },
      { from: c.id, out: 'image', to, in: 'image' },
    ];
    showOnce(was);
    touch(b);
    showNew(c);
    showEmpty();
    drawCords();
    flowSoon();
    video.refresh();
    sfx('plug', 'video');
    flash(
      into.app === 'paint'
        ? 'A Picture card works from still pictures, so a Capture card is in between now.'
        : 'A Semantic card looks at one picture at a time, so a Capture card is in between now.',
    );
  }
  return { VIA, viaCapture, isFile, throughCapture };
}
