// Where to look when what X-ray points at is out of view: a small button at the edge of the board, on the side it's on. The view moves only when it's pressed.

const EDGE = 16, // how far from the edge its middle can come, besides half its size
  TOP = 64; // the board's own buttons are above that

/** Where the button's middle goes, and which way its arrow turns, for a box on the screen: { x, y, turn } in a room of w by h, or null when enough of it shows. size: the button's [w, h]. */
export function wayTo(box, { w, h }, [bw, bh]) {
  const seenX = Math.min(box.x + box.w, w) - Math.max(box.x, 0),
    seenY = Math.min(box.y + box.h, h) - Math.max(box.y, TOP);
  if (seenX >= Math.min(24, box.w) && seenY >= Math.min(24, box.h)) return null;
  const x = box.x + box.w / 2,
    y = box.y + box.h / 2,
    hold = (n, least, most) => Math.max(least, Math.min(most, n)),
    at = { x: hold(x, EDGE + bw / 2, w - EDGE - bw / 2), y: hold(y, TOP + bh / 2, h - EDGE - bh / 2) };
  return { ...at, turn: Math.round((Math.atan2(y - at.y, x - at.x) * 180) / Math.PI) };
}

/** Draw it, or take it away. on: { box: on the board, name, go } or null. */
export function drawWay({ el, icon }, stage, on, { x, y, scale } = {}) {
  let way = stage.querySelector(':scope > .xray-way');
  const room = { w: stage.clientWidth, h: stage.clientHeight },
    b = on && { x: on.box.x * scale + x, y: on.box.y * scale + y, w: on.box.w * scale, h: on.box.h * scale };
  if (!b || !wayTo(b, room, [0, 0])) return void way?.remove();
  if (!way) {
    // A press on it leaves the keyboard where it is: on a name, that's what it points at.
    way = el(
      'button',
      { type: 'button', class: 'xray-way', onclick: () => way.go(), onmousedown: (e) => e.preventDefault() },
      icon('next'),
      el('span', {}),
    );
    stage.append(way);
  }
  way.go = on.go;
  // A control's own word comes from its card, so the card is named with it: "Allow in Dial" is no button of Hetu's.
  const name = on.of ? `${on.name} in ${on.of}` : on.name;
  if (way.lastChild.textContent !== name) {
    way.lastChild.textContent = name;
    way.title = `${name} is out of view. Press to go there`;
  }
  const at = wayTo(b, room, [way.offsetWidth, way.offsetHeight]);
  way.style.left = `${at.x}px`;
  way.style.top = `${at.y}px`;
  way.firstChild.style.rotate = `${at.turn}deg`;
}
