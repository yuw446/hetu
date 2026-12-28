// The view of a board: its camera and scale, the cards as shapes from far away (far.js), and all boards beside each other (beside.js).
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { cameraTransform, lineAt, hairAt, zoomAt, fit, READS, MIN_SCALE } from './camera.js';
import { instead } from '../cards/happen-rules.js';
import { makeHairs } from './hairs.js';
import { GRID, roomOf } from './space.js';
import { isFolder, insideOf, frontOf, frameOf, roomsOf } from './folder.js';
import { isBoardCard } from './nest.js';

export function makeDistance(desk) {
  const {
    PHONE,
    S,
    board,
    touch,
    ui,
    toBoard,
    placed,
    heroRoom,
    paneEls,
    titleOf,
    barOnly,
    briefOnly,
    lift,
    paneById,
    hooksOff,
    didIt,
    made,
    seen,
    openFolder,
    goIn,
    focusPane,
  } = desk;
  // ---------- camera ----------
  const hairNow = () => (!PHONE.matches && ui.world?.style.getPropertyValue('--hair')) || '1px'; // how wide a thin line in a card is
  const hairs = makeHairs({
    world: () => ui.world,
    panes: () => paneEls,
    drawn: (id) => paneById(id)?.app === 'made' && made.dress(id),
  });
  function applyCamera() {
    // In Hetu Room (client-room) the board holds still, so that each card's part of the page stays where the room looks for it.
    if (window.hetuRoom) board().layout.camera = window.hetuRoom.still(board().layout);
    const cam = board().layout.camera;
    ui.world.style.transform = cameraTransform(cam);
    const line = String(lineAt(cam.scale));
    if (ui.world.dataset.line !== line) ui.world.dataset.line = line; // only at a step: it styles every card
    hairs.set(`${hairAt(cam.scale, devicePixelRatio)}px`);
    let dots = GRID * cam.scale;
    while (dots < 9) dots *= 2; // far away, only every second dot, or fourth
    // (Set on the stage itself: as variables they'd be worked out anew for all that's on every card, on every frame.)
    ui.stage.style.backgroundSize = `${dots}px ${dots}px`;
    ui.stage.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    // Anything that shows a place on the open board leads back to it; only drawing the same again doesn't.
    if (desk.beside?.on()) {
      if (desk.heldAt === placeNow()) desk.beside.fresh();
      else desk.beside.leave();
    }
    showScale();
    desk.far.see(cam, !ui.stage.classList.contains('gliding'));
    if (desk.xrays()) desk.xrayNumbers();
  }
  function showScale() {
    const all = !!desk.beside?.on();
    if (all) desk.heldAt = placeNow();
    const says = all ? 'Boards' : `${Math.round(board().layout.camera.scale * 100)}%`;
    // Not at every frame of a pan, and within the text that's there: a new piece of text makes the page look at the styles of every card again.
    if (ui.zoomText.textContent !== says) {
      if (ui.zoomText.firstChild?.nodeType === 3) ui.zoomText.firstChild.data = says;
      else ui.zoomText.textContent = says;
    }
    const does = all ? `Back to ${board().name}` : 'Back to 100%';
    if (ui.zoomText.title !== does) ui.zoomText.title = does;
  }
  // ---------- further out still, all the boards beside each other (beside.js) ----------
  const placeNow = () => {
    const { x, y, scale } = board().layout.camera;
    return [S.current, board().inside, x, y, scale].join();
  };
  /** Zoom to this camera, of the open board or of all the boards. Answers whether that led from the one to the other. */
  function zoomTo(cam) {
    if (desk.beside?.on()) return desk.beside.see(cam);
    const was = board().layout.camera.scale;
    if (was !== cam.scale && !desk.hand?.doubted()) didIt('zoom', { from: was, to: cam.scale });
    const out = cam.scale <= board().layout.camera.scale && !board().inside && desk.beside?.past(cam.scale);
    board().layout.camera = cam;
    cameraMoved();
    if (out) desk.beside.enter();
    return !!out;
  }
  const zoomCamera = () => (desk.beside?.on() ? desk.beside.camera() : board().layout.camera);
  /** To put something on the open board, they have to be on it. */
  function ontoBoard() {
    if (!desk.beside?.on()) return;
    desk.beside.leave();
    board().layout.camera = wholeView();
    cameraMoved();
  }
  // ---------- far away, the cards are shapes (far.js) ----------
  const CODE_SHAPE = '.code'; // the code editor's card, which isn't one of the board's
  /** What a card says by its look, for its shape to say too. A folded folder says it for the cards in it. */
  function saysOf(p) {
    const node = paneEls.get(p.id),
      all = !node
        ? []
        : isFolder(p)
          ? [
              node,
              ...insideOf(seen(), p.id)
                .map((c) => paneEls.get(c.id))
                .filter(Boolean),
            ]
          : [node];
    if (all.some((n) => n.querySelector('.trouble:not([hidden])'))) return 'trouble';
    if (all.some((n) => n.matches('.asking, :has(.made-asks:not(:empty, [hidden]))'))) return 'asking'; // or a custom card waits for their yes
    for (const s of ['awaits', 'recording']) if (all.some((n) => n.classList.contains(s))) return s;
    if (all.some((n) => n.querySelector(':scope > .agent-ring:not(.leaving)'))) return 'agent';
    return node?.querySelector(':scope > .glow:not(.leaving)')?.dataset.is || null; // at work, not only on, or waiting: a folded folder glows for the cards in it
  }
  /** The cards in a folded folder that ask something or have an error, and aren't among those it shows. */
  function needIn(p) {
    const l = seen(),
      it = l.panes.find((x) => x.id === p?.id);
    if (!it || it.open) return [];
    // One without its buttons, or in a piece too small to read a question in, counts as not shown.
    const shown = barOnly(it)
      ? []
      : frontOf(l, it)
          .filter((x) => !x.control && !x.show && (PHONE.matches || (x.w >= 240 && x.h >= 160)))
          .map((x) => x.card);
    return insideOf(l, it.id).filter(
      (c) =>
        !isFolder(c) &&
        !shown.includes(c.id) &&
        (['trouble', 'asking'].includes(saysOf(c)) ||
          paneEls.get(c.id)?.querySelector('.card-said.bad:not(:empty, [hidden])')),
    );
  }
  /** A folded folder's bar says when a card that it doesn't show needs them, so a front can't keep that from them. */
  function showNeeds() {
    if (document.hidden || !board()) return;
    for (const p of board().layout.panes) {
      const b = paneEls.get(p.id)?.querySelector('.pane-bar > .needs'),
        stack = isFolder(p);
      if (!b) continue;
      // A card with only its essentials doesn't show a question whole, so it has the mark too.
      const n = stack
          ? needIn(p).length
          : briefOnly(p) && (saysOf(p) === 'asking' || paneEls.get(p.id).querySelector('.made-held'))
            ? 1
            : 0,
        says = !n ? '' : stack ? `${n} need${n === 1 ? 's' : ''} you` : 'Needs you';
      if (b.textContent !== says) {
        b.textContent = says;
        b.hidden = !n;
        b.title = !n
          ? ''
          : stack
            ? 'A card in it asks something or has an error. Go to it'
            : 'It asks something. Open it';
      }
    }
  }
  /** Fly to a shape. A group too wide to show with its cards drawn as shapes is shown round where it was pressed. */
  function flyTo(ids, at = null) {
    const r = ui.stage.getBoundingClientRect(),
      l = board().layout,
      b = desk.codeCard?.box(),
      boxes = ids
        .map((id) =>
          id === CODE_SHAPE ? b : paneById(id)?.open ? frameOf(l, id) : paneById(id) && roomOf(paneById(id)),
        )
        .filter(Boolean);
    if (!boxes.length) return;
    if (ids.length === 1 && paneById(ids[0])) lift(paneById(ids[0]));
    const all = fit(boxes, r.width, r.height),
      least = 0.21;
    if (all.scale >= least || !at) return desk.glide(new Map(), () => all);
    const w = toBoard(at);
    desk.glide(new Map(), () => ({ scale: least, x: r.width / 2 - w.x * least, y: r.height / 2 - w.y * least }));
  }
  /** Go near enough to see the cards, round this place on the page. */
  function comeNear(x, y) {
    const r = ui.stage.getBoundingClientRect(),
      w = toBoard({ x, y }),
      scale = 0.7;
    desk.glide(new Map(), () => ({ scale, x: r.width / 2 - w.x * scale, y: r.height / 2 - w.y * scale }));
  }
  /** What can be done with a shape. What's in the card's own menu needs the card in view. */
  function farMenu({ ids, group, title }) {
    const p = !group && paneById(ids[0]),
      go = { label: group ? 'Go to these cards' : 'Go to this card', icon: 'aim', onSelect: () => flyTo(ids) };
    if (!p) return { title: title || 'Code', items: [go] };
    return {
      title: titleOf(p),
      items: [
        go,
        isBoardCard(p)
          ? { label: 'Go to the cards in it', icon: 'enter', onSelect: () => goIn(p.id) }
          : isFolder(p)
            ? {
                label: p.open ? 'Stack them again' : 'Open the stack',
                icon: p.open ? 'stack' : 'stackopen',
                onSelect: () => openFolder(p.id, !p.open),
              }
            : null,
        p.open || isFolder(p) ? null : { label: 'Fill the window', icon: 'expand', onSelect: () => focusPane(p.id) },
      ],
    };
  }
  let camTimer = 0;
  function cameraMoved() {
    applyCamera();
    placed();
    clearTimeout(camTimer);
    camTimer = setTimeout(() => touch(), 400);
  }
  function zoomCentre(f) {
    if (S.focused) return;
    const r = ui.stage.getBoundingClientRect();
    zoomTo(zoomAt(zoomCamera(), f, r.width / 2, r.height / 2));
  }
  /** Two clicks of the middle button. A Desk event may stand for something else then, which needs a hand that this page saw itself. */
  function twice(at, { trusted }) {
    if (hooksOff() || !instead(board().layout)) resetZoom(at);
    if (trusted) didIt('middle');
  }
  /** Back to 100%, about this point, or from all the boards back to the open one, as a press on the percentage does. */
  function resetZoom(at) {
    if (!desk.zooms()) return;
    if (desk.beside?.on()) return desk.beside.fly(S.current);
    const cam = board().layout.camera;
    if (cam.scale !== 1) desk.glide(new Map(), () => zoomAt(cam, 1 / cam.scale, at.x, at.y));
  }
  function setScale(s) {
    zoomCentre(s / board().layout.camera.scale);
  }
  /** least: how small the whole board may get. */
  const wholeView = (least = READS) => {
    const r = ui.stage.getBoundingClientRect();
    return fit(
      [...heroRoom(), ...roomsOf(board().layout), desk.codeCard?.box()].filter(Boolean),
      r.width,
      r.height,
      desk.hero ? GRID : undefined,
      least,
    );
  };
  function recenter() {
    if (S.focused) return;
    if (desk.beside?.on()) return desk.beside.whole();
    board().layout.camera = wholeView(desk.hero ? READS : MIN_SCALE);
    cameraMoved();
  }

  return {
    hairNow,
    applyCamera,
    showScale,
    zoomTo,
    zoomCamera,
    ontoBoard,
    CODE_SHAPE,
    saysOf,
    needIn,
    showNeeds,
    flyTo,
    comeNear,
    farMenu,
    cameraMoved,
    zoomCentre,
    twice,
    setScale,
    wholeView,
    recenter,
  };
}
