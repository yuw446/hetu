/* global CARDS, stage, led, view:writable, show:writable, camera, wheels, pinches */
/* eslint no-unused-vars: "off", no-global-assign: "off" -- the player and follow.js use what's set here */
/* global pinched:writable, fit:writable */
/* Moving around on a friend's page, with the desk's own camera, wheel and pinch (desk/boards/camera.js, wheel.js and pinch.js, put in by ../routes/friends.js), so that it feels as on its
   owner's desk. The website's player under it (../site/board.js) has simpler ones of its own, which hear nothing here.
   While a friend follows, the view glides to the cards their owner has in sight. A friend who moves it themselves stays where they went, until they press "Back to …". */
const moves = (() => {
  const GLIDE = 420, // ms from one view to the next
    SLACK = 6, // pixels a press may slip before it moves the board
    EDGE = 48,
    FOOT = 56, // the buttons at the bottom
    calm = matchMedia('(prefers-reduced-motion: reduce)'),
    draw = show,
    cam = () => ({ x: view.x, y: view.y, scale: view.k });
  let gliding = 0,
    drawing = 0,
    hand = null, // the press that moves the board: { id, x, y, from, moves }
    onCard = null, // the player's own press on a card's name
    strayed = () => {},
    drawn = () => {};

  // Several moves between two pictures are drawn as one.
  show = () => {
    drawing ||= requestAnimationFrame(() => {
      drawing = 0;
      draw();
      drawn();
    });
  };
  const look = ({ x, y, scale }) => {
    view = { x, y, k: scale };
    show();
  };
  function halt() {
    cancelAnimationFrame(gliding);
    gliding = 0;
  }
  /** The friend moves the board: what was gliding stops there. */
  function theirs(to) {
    halt();
    look(to);
    strayed();
  }
  /** Go from here to there, the middle of the page all along the way at an even pace of zooming. */
  function glide(to, atOnce = false) {
    halt();
    const from = cam();
    if (['x', 'y', 'scale'].every((k) => Math.abs(from[k] - to[k]) < 0.001)) return;
    if (atOnce || calm.matches || document.hidden) return look(to);
    const w = stage.clientWidth / 2,
      h = stage.clientHeight / 2,
      a = camera.screenToWorld(w, h, from),
      b = camera.screenToWorld(w, h, to),
      grows = to.scale / from.scale,
      start = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / GLIDE)),
        part = 1 - (1 - t) ** 3,
        scale = from.scale * grows ** part,
        // Zooming about one place is steady only if the way there goes by the zoom, not by the time.
        way = Math.abs(grows - 1) < 0.001 ? part : (1 - grows ** -part) / (1 - 1 / grows);
      gliding = t < 1 ? requestAnimationFrame(step) : 0;
      look({
        scale,
        x: w - (a.x + (b.x - a.x) * way) * scale,
        y: h - (a.y + (b.y - a.y) * way) * scale,
      });
    };
    gliding = requestAnimationFrame(step);
  }
  /** The view with all these cards in it, never larger than they are on the desk. */
  function around(cards) {
    const edge = stage.clientWidth < 720 ? 12 : EDGE;
    return camera.fit(cards, stage.clientWidth, stage.clientHeight - FOOT, edge);
  }
  const shown = () => CARDS.filter((c) => !c.pane.hidden);
  const at = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** A press that isn't on something of a card's. While a friend follows, the cards are only to look at, so it can begin on them too, but for a note's words and what's written there (write.js), and a card that's being chosen (point.js). */
  const free = (e) =>
    e.button === 1 ||
    (!e.button &&
      !e.target.closest(document.body.classList.contains('led') ? '.paper, .mine, .foot, .cover' : 'section'));

  // ---------- the wheel ----------
  const wheel = wheels.makeWheel({
    stage,
    can: () => true,
    zoom: (by, x, y) => theirs(camera.zoomAt(cam(), by, x, y)),
    move: (dx, dy) => theirs({ ...cam(), x: view.x + dx, y: view.y + dy }),
  });
  stage.addEventListener(
    'wheel',
    (e) => {
      e.stopImmediatePropagation();
      const point = at(e);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        wheel.stop();
        theirs(camera.zoomAt(cam(), Math.exp(-e.deltaY * 0.01), point.x, point.y));
      } else if (wheel.turn(e, point, (way) => wheels.scrollsIn(e.target, stage, way))) e.preventDefault();
    },
    { capture: true, passive: false },
  );

  // ---------- one finger, the mouse, or the middle button ----------
  function letGo() {
    if (hand?.moves) document.body.classList.remove('dragging');
    hand = null;
    // The player's own drag of a card ends as if the finger had been taken away.
    onCard?.node.dispatchEvent(new PointerEvent('pointercancel', { pointerId: onCard.id }));
    onCard = null;
    return true;
  }
  stage.addEventListener(
    'pointerdown',
    (e) => {
      wheel.stop();
      const name = e.target.closest('h2');
      if (!free(e)) {
        if (name) onCard = { node: name, id: e.pointerId };
        return;
      }
      e.stopImmediatePropagation();
      if (e.button === 1) e.preventDefault();
      if (hand || pinch.on()) return;
      halt();
      hand = { id: e.pointerId, ...at(e), from: cam(), moves: false };
      stage.setPointerCapture(e.pointerId);
    },
    true,
  );
  // The middle button does nothing else here: no scrolling by itself, no link.
  for (const type of ['mousedown', 'auxclick'])
    stage.addEventListener(type, (e) => e.button === 1 && e.preventDefault(), true);
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== hand?.id) return;
      const { x, y } = at(e),
        [dx, dy] = [x - hand.x, y - hand.y];
      if (!hand.moves && Math.hypot(dx, dy) < SLACK) return;
      if (!hand.moves) document.body.classList.add('dragging'); // shields the cards' frames
      hand.moves = true;
      theirs({ ...hand.from, x: hand.from.x + dx, y: hand.from.y + dy });
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel'])
    addEventListener(
      type,
      (e) => {
        if (e.pointerId === hand?.id) letGo();
        if (e.pointerId === onCard?.id) onCard = null; // the player hears it itself
      },
      true,
    );

  // ---------- two fingers ----------
  const pinch = pinches.wirePinch({
    stage,
    can: () => true,
    camera: cam,
    see: (to) => void theirs(to),
    letGo,
    turned: (e, point) => wheel.turn(e, point),
  });
  pinched = (c, m) => pinch.fromCard(c.frame, m);

  // ---------- the buttons and the keyboard ----------
  const middle = (by) => camera.zoomAt(cam(), by, stage.clientWidth / 2, stage.clientHeight / 2);
  const presses = (selector, go) =>
    document.addEventListener(
      'click',
      (e) => {
        const b = e.target.closest?.(selector);
        if (!b) return;
        e.stopPropagation();
        go(b);
        strayed();
      },
      true,
    );
  presses('.zoom [data-by]', (b) => glide(middle(Number(b.dataset.by))));
  presses('#all', () => glide(around(shown())));
  stage.addEventListener(
    'keydown',
    (e) => {
      if (e.target !== stage || e.ctrlKey || e.metaKey || e.altKey) return;
      const go = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key],
        by = { '+': 1.25, '=': 1.25, '-': 0.8 }[e.key];
      if (go) theirs({ ...cam(), x: view.x + go[0], y: view.y + go[1] });
      else if (by) glide(middle(by));
      else if (e.key === '0') glide(around(shown()));
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
      strayed();
    },
    true,
  );
  // In a copy a press on a card's name shows it as large as fits (the player's own), and a window of another width shows all of them. While following, follow.js says where to go.
  fit = (cards) => {
    if (!led) glide(around(cards));
  };

  return {
    /** Glide to these cards, or be there at once. It isn't the friend's own move. */
    to: (cards, atOnce = false) => glide(around(cards.length ? cards : shown()), atOnce),
    /** f(): the friend moved the board themselves. */
    set strayed(f) {
      strayed = f;
    },
    /** f(): the view was drawn somewhere else. */
    set drawn(f) {
      drawn = f;
    },
  };
})();
