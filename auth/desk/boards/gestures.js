// Pointers, wheels and keys on the board: dragging, choosing, zooming, and what each key does.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { zoomAt } from './camera.js';
import { wirePinch } from './pinch.js';
import { magnified } from '../shared/page-size.js';
import { keepStill } from './still.js';
import { makeTwice, makeWheel, wireHand, scrollsIn } from './wheel.js';
import { makeHand } from '../shared/hand.js';
import { GRID, snap } from './space.js';
import { inShape, landInShape, onShift } from '../shared/ratio.js';
import { isFolder, coverOf, frameAt, raisedBy } from './folder.js';
import { OPEN } from '../shared/api.js';
import { adds } from './tabs.js';
import { isRingOpen, quickOn } from './ring.js';
import { isBoardCard, wayOf } from './nest.js';
import { onFoot } from '../cards/foot.js';
import { makeNudging } from './nudging.js';
import { slideTo, endSlides, SETTLE } from './slides.js';

export function makeGestures(desk) {
  const {
    MIN_H,
    showTheme,
    PHONE,
    S,
    board,
    touch,
    ui,
    closeConfirm,
    toggleMenu,
    calm,
    togglePanel,
    openQuick,
    mouseSpot,
    toBoard,
    openFinder,
    openBoardFinder,
    endUndo,
    undoCard,
    ownUndo,
    typesIn,
    isNewest,
    takeStep,
    duplicate,
    cardKeys,
    flash,
    narrowest,
    roomNow,
    makeWay,
    fitThese,
    closeCards,
    paneEls,
    selected,
    withChosen,
    fixed,
    held,
    noChoice,
    nameOnFor,
    shownIn,
    place,
    comeUp,
    risen,
    paneById,
    usage,
    ais,
    trust,
    dropFiles,
    hushSocket,
    notePort,
    nameSockets,
    keySockets,
    peek,
    socketsUnder,
    drawCordsNext,
    drawCordsSoon,
    followCords,
    cordAt,
    aimCord,
    showAtHand,
    unplug,
    pullCord,
    settleFrames,
    openStacks,
    foldCards,
    renameCard,
    goIn,
    clearSelected,
    showSelected,
    selectBox,
    chooseShape,
    heldFar,
    FADE,
    STILL,
    hasCords,
    tracedCord,
    pressCord,
    endTrace,
    boardKeys,
    toClose,
    pressBar,
    pressFoot,
    pressTrace,
    slideBy,
    moveCards,
    applyCamera,
    zoomTo,
    zoomCamera,
    flyTo,
    cameraMoved,
    zoomCentre,
    twice,
    recenter,
    unfocus,
    closeDeckView,
  } = desk;
  // ---------- gestures on the board ----------
  const holds = new Set(); // the drags under way
  const nudging = makeNudging(desk, holds);
  /** Among all the boards: a drag moves the view, and a press goes into a board. */
  function pressBoards(e) {
    const id = desk.beside.at(e.target),
      c0 = { ...desk.beside.camera() },
      pressed = performance.now(),
      finger = e.pointerType !== 'mouse';
    document.activeElement?.blur?.();
    ui.stage.classList.add('panning');
    drag(
      e,
      (dx, dy) => {
        if (desk.beside.on()) desk.beside.see({ ...c0, x: c0.x + dx, y: c0.y + dy });
      },
      (dx, dy, cancelled) => {
        ui.stage.classList.remove('panning');
        if (
          id &&
          !cancelled &&
          !e.ctrlKey &&
          Math.hypot(dx, dy) < (finger ? 10 : 3) &&
          !(finger && performance.now() - pressed > 450)
        )
          desk.beside.fly(id); // a finger that rests opens its menu
      },
      { stays: true },
    );
  }
  /** Two fingers are a pinch, so what the first had begun is put back. Not when it has carried something along already: then it goes on. */
  function letGo() {
    if ([...holds].some((h) => h.far)) return false;
    for (const h of holds) h.letGo();
    return true;
  }
  /** Whether two fingers zoom the board: not in the phone's column, while a card fills the window, or while the whole page is magnified. */
  const zooms = () => !S.focused && !PHONE.matches && !magnified();
  /** stays: when a second finger comes down, what this did isn't put back (panning). */
  /** shape: onMove is told too whether Shift is down, also when only that changes. */
  function drag(e, onMove, onEnd, { stays = false, shape = false } = {}) {
    if (e.button !== 1) e.preventDefault(); // the middle button's own ways are stopped by its mousedown (wheel.js), which this would hold back
    const sx = e.clientX,
      sy = e.clientY,
      id = e.pointerId;
    let last = [0, 0];
    const deaf = shape && onShift((on) => onMove(...last, on));
    document.body.classList.add('dragging'); // shields the frames, so they don't swallow the pointer
    const over = () => {
      holds.delete(hold);
      if (deaf) deaf();
      ui.stage.removeEventListener('pointermove', move);
      ui.stage.removeEventListener('pointerup', end);
      ui.stage.removeEventListener('pointercancel', end);
      document.body.classList.remove('dragging');
    };
    const hold = {
      far: false,
      type: e.pointerType,
      letGo: () => {
        over();
        if (!stays) onMove(0, 0);
        onEnd?.(0, 0, true);
      },
    };
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      if (e.button === 1 && !(ev.buttons & 4)) return end(ev); // let go where that wasn't heard
      const dx = ev.clientX - sx,
        dy = ev.clientY - sy;
      hold.far ||= !stays && Math.hypot(dx, dy) > GRID;
      last = [dx, dy];
      if (shape) onMove(dx, dy, ev.shiftKey);
      else onMove(dx, dy);
    };
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      over();
      onEnd?.(ev.clientX - sx, ev.clientY - sy, ev.type === 'pointercancel');
    };
    holds.add(hold);
    ui.stage.setPointerCapture(id);
    ui.stage.addEventListener('pointermove', move);
    ui.stage.addEventListener('pointerup', end);
    ui.stage.addEventListener('pointercancel', end);
  }
  /** Less Motion: show a card at its new size. It fades in there and is never stretched from one size to the other. Until it's in, it doesn't glide either. */
  const fading = new Set();
  function fadeIn(node) {
    node.classList.remove('settling');
    if (STILL.matches || fading.has(node)) return;
    fading.add(node);
    node
      .animate([{ opacity: 0 }, {}], { duration: FADE, easing: 'ease' })
      .finished.catch(() => {})
      .then(() => fading.delete(node));
  }
  /** Put a card where it belongs: it glides to another place, so it's seen where it went. To another size it's stretched, or fades in there with Less Motion. */
  function settle(node, p) {
    if (PHONE.matches) return place(node, p);
    const sized = !calm()
      ? []
      : [[node, p], ...shownIn(p)].map(([n]) => [n, parseFloat(n.style.width), parseFloat(n.style.height)]);
    // A collapsed card opens at its full size at once: growing into it would squash the app inside and make it lay itself out again.
    const opens = (n, q) =>
      n.classList.contains('collapsed') && (!['aside', true].includes(q.collapsed) || S.focused?.id === q.id);
    const stands = (n) => `${n.style.cssText} ${n.classList.contains('tucked')} ${n.classList.contains('viewed')}`,
      may = [[node, p], ...shownIn(p)]
        .filter((x) => !opens(...x) && !fading.has(x[0]))
        .map(([n]) => [n, stands(n), n.classList.contains('settling')]);
    if (!may.some(([n]) => n === node)) node.classList.remove('settling');
    for (const [n] of may) n.classList.add('settling'); // before they're placed, which can make the page work out its styles
    const slides = STILL.matches ? [] : [node, ...may.map(([n]) => n)].filter((n) => !fading.has(n));
    slideTo(slides, () => place(node, p), SETTLE);
    // Most stay where they are when a stack opens. Those don't glide, so that they aren't all restyled twice.
    const gliding = may.filter(([n, was]) => stands(n) !== was).map(([n]) => n);
    for (const [n, , had] of may) if (!had && !gliding.includes(n)) n.classList.remove('settling');
    if (!gliding.length && !sized.length) return;
    for (const [n, w, h] of sized)
      if (
        !n.classList.contains('tucked') &&
        Math.max(Math.abs(parseFloat(n.style.width) - w), Math.abs(parseFloat(n.style.height) - h)) > GRID
      )
        fadeIn(n); // less is a card let go of between two lines of the grid
    setTimeout(() => {
      for (const n of gliding) n.classList.remove('settling');
    }, 260);
    followCords();
  }
  function wireBoard() {
    keepStill({
      stage: ui.stage,
      can: zooms,
      zoom: (by, x, y) => zoomTo(zoomAt(zoomCamera(), by, x, y)),
      changed: showTheme,
      phone: PHONE,
    });
    // Heard before the rest: a press right after one on a custom card goes no further than pinch.js.
    desk.hand = makeHand(); // before the rest, too
    const middle = makeTwice(twice);
    let press = null;
    addEventListener(
      'pointerdown',
      (e) => {
        press = e.button === 1 && ui.stage.contains(e.target) ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
        if (!press || !zooms()) return;
        ui.stage.setPointerCapture(e.pointerId); // or a custom card, no longer shielded, would get the end of it
        const r = ui.stage.getBoundingClientRect();
        middle.down({ x: e.clientX - r.left, y: e.clientY - r.top }, e.isTrusted);
      },
      true,
    );
    addEventListener(
      'pointermove',
      (e) => {
        if (press?.id === e.pointerId) middle.moved(e.clientX - press.x, e.clientY - press.y);
      },
      true,
    );
    addEventListener(
      'pointerup',
      (e) => {
        if (press?.id === e.pointerId) {
          press = null;
          middle.up();
        }
      },
      true,
    );
    desk.pinch = wirePinch({
      stage: ui.stage,
      can: zooms,
      camera: zoomCamera,
      see: zoomTo,
      letGo,
      turned: (e, at) => desk.wheel.turn(e, at),
      middle,
    }); // first, so it hears a press before the board does
    const move = (dx, dy) => {
      const cam = zoomCamera(),
        to = { ...cam, x: cam.x + dx, y: cam.y + dy };
      if (desk.beside?.on()) desk.beside.see(to);
      else {
        board().layout.camera = to;
        cameraMoved();
      }
    };
    desk.wheel = makeWheel({
      stage: ui.stage,
      can: zooms,
      zoom: (by, x, y) => zoomTo(zoomAt(zoomCamera(), by, x, y)),
      move,
    });
    addEventListener('pointerdown', desk.wheel.stop, true);
    wireHand(
      ui.stage,
      () => !S.focused && !PHONE.matches,
      (e) => {
        if (holds.size || desk.pinch.on()) return;
        let x = 0,
          y = 0;
        ui.stage.classList.add('panning', 'hand');
        drag(
          e,
          (dx, dy) => {
            move(dx - x, dy - y);
            x = dx;
            y = dy;
          },
          () => ui.stage.classList.remove('panning', 'hand'),
          { stays: true },
        );
      },
    );
    // On the zoom bar too, about the nearest point of the board.
    ui.zoom.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey || e.metaKey || !zooms()) return;
        e.preventDefault();
        const r = ui.stage.getBoundingClientRect();
        desk.wheel.turn(e, { x: Math.max(0, e.clientX - r.left), y: Math.min(r.height, e.clientY - r.top) });
      },
      { passive: false },
    );
    const handFirst = () => {
      if (!ui.stage.classList.contains('gliding')) return;
      ui.stage.classList.remove('gliding');
      endSlides();
    };
    for (const type of ['pointerdown', 'wheel'])
      ui.stage.addEventListener(type, handFirst, { capture: true, passive: true });
    // The cords were drawn while the cards were still arriving, each on a layer of its own: once more when they stand still.
    ui.world.addEventListener('animationend', (e) => {
      if (e.animationName === 'arrive' && !PHONE.matches) drawCordsNext();
    });
    // A socket on a card's side glides to its place by itself, also when its control shows late: its cord goes the last bit with it.
    ui.world.addEventListener('transitionend', (e) => {
      if (e.propertyName === 'top' && e.target.matches('.side-sockets > *')) drawCordsNext();
    });
    // Before the card hears it: on a button too, which then does what it does. A socket is for its cord, and with Shift or ⌘ a bar is only chosen.
    ui.stage.addEventListener(
      'pointerdown',
      (e) => {
        const node =
          e.button === 0 && e.isPrimary && !e.target.closest('.port, .agent-point') && e.target.closest('.pane');
        if (node && !((e.shiftKey || adds(e)) && e.target.closest('.pane-bar, .leaf-bar'))) comeUp(node.dataset.id);
      },
      true,
    );
    // A page in a card keeps its presses to itself, but it gets the focus. From one such page to the next the window isn't told, so that's looked at. A custom card tells of a press itself.
    let inPage = null,
      looks = 0;
    const lookInPage = () => {
      const f = document.activeElement?.tagName === 'IFRAME' ? document.activeElement : null;
      if (f && f !== inPage) comeUp(raisedBy(f));
      inPage = f;
      if (!f) {
        clearInterval(looks);
        looks = 0;
      } else looks ||= setInterval(lookInPage, 250);
    };
    addEventListener('blur', () => setTimeout(lookInPage, 0));
    let tapped = null; // a finger's last tap on the empty board
    let gripped = null; // the corner pressed last, and when
    addEventListener(
      'pointerdown',
      () => {
        desk.endedTyping = false;
      },
      true,
    );
    ui.stage.addEventListener('pointerdown', (e) => {
      if (e.isPrimary) for (const h of holds) if (h.type === e.pointerType) h.letGo(); // its end was never heard
      if (S.focused || e.button !== 0 || holds.size || desk.pinch.on()) return; // one thing at a time, however many fingers
      if (desk.beside?.on()) return pressBoards(e);
      const cord = cordAt(e.target);
      if (
        desk.traced?.cord
          ? !cord
          : desk.traced && e.target.closest('.pane') && e.target.closest('.pane').dataset.id !== desk.traced.id
      )
        desk.traced.keyed = false; // they have moved on: Delete isn't meant for that cord or card any more
      const port = e.target.closest('.port, .agent-point');
      if (port && !desk.choosing && !(e.pointerType === 'touch' && (e.shiftKey || adds(e)))) return pullCord(e, port);
      if (!port && e.target.closest('button, a, input, select, textarea, summary')) return;
      const node = e.target.closest('.pane');
      const b = board(),
        cam = b.layout.camera,
        shape = desk.far.at(e.target);
      if (node) {
        const p = b.layout.panes.find((x) => x.id === node.dataset.id);
        if (!p) {
          desk.codeCard?.press(e);
          return desk.devCard?.press(e);
        }
        const onBar = port || e.target.closest('.pane-bar, .leaf-bar'); // a finger's sockets reach over the bar: while they're choosing, or holds Shift, they're part of it
        if (onBar && (e.shiftKey || adds(e)) && !fixed(p.id)) {
          e.preventDefault();
          boardKeys();
          if (desk.traced?.id && desk.traced.id !== p.id && !selected.size) selected.add(desk.traced.id); // the one they pressed before counts too
          if (!selected.delete(p.id)) selected.add(p.id);
          return showSelected();
        }
        if (!onBar && onFoot(e.target)) return waitFoot(e, p.id);
        if (!desk.choosing && !selected.has(p.id)) clearSelected();
        if (e.target.closest('.grip')) {
          if (held(p.id)) return;
          const w0 = p.w,
            h0 = p.h,
            was = roomNow(p.id),
            passing = desk.sounds?.over(w0, -h0, GRID), // pulled down, the card grows and the ticks go up
            least = [narrowest(p), MIN_H];
          let inIts = false, // shape: Shift is down
            pulled = false;
          return drag(
            e,
            (dx, dy, shift) => {
              inIts = !!shift;
              pulled = Math.hypot(dx, dy) >= 3;
              const to = [w0 + dx / cam.scale, h0 + dy / cam.scale];
              [p.w, p.h] = inIts ? inShape([w0, h0], to, least) : to.map((v, i) => Math.max(least[i], v));
              passing?.(p.w, -p.h);
              place(node, p);
              drawCordsSoon();
            },
            () => {
              if (!pulled) [p.w, p.h] = [w0, h0];
              else if (inIts) [p.w, p.h] = landInShape([w0, h0], [p.w, p.h], least, snap);
              else [p.w, p.h] = [p.w, p.h].map((v, i) => Math.max(least[i], snap(v)));
              settle(node, p);
              if (p.w !== w0 || p.h !== h0) delete p.fits;
              if (p.w !== w0 || p.h !== h0) makeWay(p.id, { was, did: 'resized' });
              settleFrames();
              touch(b);
              // Pressed twice without a pull: its comfortable size.
              const twice = p.w === w0 && p.h === h0 && gripped?.id === p.id && e.timeStamp - gripped.at < 400;
              gripped = twice || p.w !== w0 || p.h !== h0 ? null : { id: p.id, at: e.timeStamp };
              if (twice && p.app === 'made') fitThese([p.id]);
            },
            { shape: true },
          );
        }
        if (onBar && (e.shiftKey || adds(e))) noChoice(p.id);
        if (onBar) return fixed(p.id) ? slideBy(e, () => pressBar(p.id)) : moveCards(e, p, node);
        return;
      }
      // A press on the board leaves what had the keys (a button, a note, an app), so Enter and the other keys are the board's.
      boardKeys();
      if (e.shiftKey && !fixed()) return selectBox(e, shape);
      const lead = !fixed() && heldFar(e, shape); // a chosen card's shape, far away: all that are chosen move
      if (lead)
        return moveCards(e, lead, paneEls.get(lead.id), {
          slack: e.pointerType === 'mouse' ? 3 : 10,
          press: () => {
            if (desk.choosing || adds(e)) return chooseShape(shape);
            clearSelected();
            flyTo(shape.ids, { x: e.clientX, y: e.clientY });
          },
        });
      if (!desk.choosing && !adds(e)) clearSelected(); // choosing one by one, they may move the board on the way
      // Two quick taps in one place: the quick menu, under the finger that's still down. (Browsers differ in what they make of a double tap, so it's told here.)
      const finger = e.pointerType !== 'mouse',
        near = tapped && e.timeStamp - tapped.at < 350 && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 30;
      if (finger && near && menuByPress() && !cord && !shape && !e.target.closest('.hero')) {
        tapped = null;
        e.preventDefault();
        return openQuick(e.clientX, e.clientY, { finger: e.pointerId });
      }
      tapped = null;
      const c0 = { ...cam },
        pressed = performance.now();
      ui.stage.classList.add('panning');
      drag(
        e,
        (dx, dy) => {
          if (e.shiftKey && Math.hypot(dx, dy) >= 5) noChoice();
          cam.x = c0.x + dx;
          cam.y = c0.y + dy;
          applyCamera();
        },
        (dx, dy, cancelled) => {
          ui.stage.classList.remove('panning');
          cameraMoved();
          // A finger that rests on a cord opens its menu instead (menu.js).
          if (cord) {
            if (
              !cancelled &&
              !e.ctrlKey &&
              Math.hypot(dx, dy) < (finger ? 10 : 3) &&
              !(finger && performance.now() - pressed > 450)
            )
              pressCord(cord);
            return;
          }
          if (shape) {
            if (
              !cancelled &&
              !e.ctrlKey &&
              Math.hypot(dx, dy) < (finger ? 10 : 3) &&
              !(finger && performance.now() - pressed > 450)
            ) {
              if ((desk.choosing || adds(e)) && !fixed()) chooseShape(shape);
              else flyTo(shape.ids, { x: e.clientX, y: e.clientY });
            }
            return;
          } // a finger that rests opens its menu
          if (!cancelled && Math.hypot(dx, dy) < 3) endTrace();
          // On an open stack's own ground: it comes to the top with all its cards.
          if (
            !cancelled &&
            !e.ctrlKey &&
            Math.hypot(dx, dy) < (finger ? 10 : 3) &&
            !(finger && performance.now() - pressed > 450)
          )
            comeUp(frameAt(board().layout, toBoard({ x: e.clientX, y: e.clientY }))?.id);
          if (finger && !cancelled && Math.hypot(dx, dy) < 10)
            tapped = { x: e.clientX, y: e.clientY, at: performance.now() };
        },
        { stays: true },
      );
    });
    ui.stage.addEventListener('pointerdown', () => desk.sliding?.(), true); // before the board is dragged from where it is
    ui.stage.addEventListener(
      'wheel',
      (e) => {
        if (S.focused) return;
        if (desk.pinch.pad()) return e.preventDefault(); // Safari may tell of one pinch both ways
        const r = ui.stage.getBoundingClientRect(),
          at = { x: e.clientX - r.left, y: e.clientY - r.top };
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          return void zoomTo(zoomAt(zoomCamera(), Math.exp(-e.deltaY * 0.01), at.x, at.y));
        }
        // Over something in a card that scrolls, the wheel scrolls it. A number being typed would change by it, so that's done first.
        if (desk.wheel.turn(e, at, (way) => scrollsIn(e.target, ui.stage, way))) e.preventDefault();
        else if (e.target.matches('input[type="number"]')) e.target.blur();
      },
      { passive: false },
    );
    // Double-click an empty spot: the quick menu, right there. Where the press began
    // decides, since a drag on a pane's bar captures the pointer to the stage.
    let pressedOnThing = false,
      pressedOnBar = '',
      pressedOnName = false;
    ui.stage.addEventListener(
      'pointerdown',
      (e) => {
        pressedOnThing = !!e.target.closest('.pane, .cord, [data-far], .beside [data-board]');
        pressedOnBar =
          (!e.target.closest('button, input') && e.target.closest('.pane-bar')?.closest('.pane').dataset.id) || '';
        pressedOnName = !!pressedOnBar && !!e.target.closest('.title');
      },
      true,
    );
    // Pointing at the card a folder shows is pointing at the folder: its ports say their names.
    ui.stage.addEventListener('pointerover', (e) => {
      const v = e.target.closest?.('.viewed'),
        folder = v && coverOf(board().layout, paneById(v.dataset.id))?.id;
      for (const n of ui.world.querySelectorAll('.pointed')) if (n.dataset.id !== folder) n.classList.remove('pointed');
      if (folder) paneEls.get(folder)?.classList.add('pointed');
    });
    addEventListener(
      'click',
      (e) => {
        if (risen.holds(e.target)) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
    for (const type of ['pointerdown', 'keydown'])
      addEventListener(
        type,
        (e) => {
          if (type === 'pointerdown' || (!e.repeat && !typesIn(e.target))) desk.steps?.pressed();
        },
        true,
      );
    // The names of the sockets the pointer is at. A finger has no such place: there it's the socket it taps, until it taps elsewhere.
    for (const type of ['pointerover', 'pointermove'])
      ui.stage.addEventListener(type, (e) => {
        if (e.pointerType !== 'touch' && !e.buttons) nameSockets(...socketsUnder(e));
      });
    ui.stage.addEventListener('pointerover', hushSocket);
    ui.stage.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'touch') notePort(e.buttons ? null : e.target.closest?.('.port'));
    });
    ui.stage.addEventListener('focusin', (e) => {
      const port = e.target.closest?.('.port');
      if (!port?.matches(':focus-visible')) return keySockets();
      notePort(port, 0);
      keySockets(port);
    });
    ui.stage.addEventListener('focusout', () => {
      notePort();
      keySockets();
    });
    for (const type of ['pointerdown', 'wheel', 'keydown'])
      addEventListener(type, () => notePort(), { capture: true, passive: true });
    for (const type of ['pointerover', 'pointermove', 'pointerdown', 'contextmenu'])
      ui.stage.addEventListener(type, aimCord, true);
    ui.stage.addEventListener('pointerleave', () => {
      if (desk.atHand) {
        desk.atHand = null;
        showAtHand();
      }
    });
    ui.stage.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') {
        nameSockets();
        notePort();
      }
    });
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType !== 'touch') return;
        const port = e.target.closest?.('.port');
        nameSockets(port?.closest('.pane'), port?.dataset.side);
        peek(port && !fixed(port.closest('.pane')?.dataset.id) ? 'tap' : '');
      },
      true,
    );
    addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Shift' || e.metaKey || e.ctrlKey || e.altKey) return peek(); // part of a shortcut, or typing
        if (!e.repeat && !desk.peeked && !typesIn(e.target)) {
          clearTimeout(desk.peekSoon);
          desk.peekSoon = setTimeout(peek, 180, 'key');
        }
      },
      true,
    );
    addEventListener(
      'keyup',
      (e) => {
        if (e.key === 'Shift') peek();
      },
      true,
    );
    addEventListener('pointerdown', () => clearTimeout(desk.peekSoon), true);
    // Let go where the page can't hear it: in another window, or in a page inside a card.
    addEventListener('blur', () => peek());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) peek();
    });
    addEventListener(
      'pointermove',
      (e) => {
        if (desk.peeked === 'key' && !e.shiftKey) peek();
      },
      true,
    );
    for (const type of ['pointerdown', 'pointermove'])
      addEventListener(
        type,
        (e) => {
          desk.pointer = { x: e.clientX, y: e.clientY, type: e.pointerType };
        },
        true,
      );
    // Also from the new card's own fields, which keep their keys to themselves: nothing is typed in them yet, or it would be kept.
    document.addEventListener(
      'keydown',
      (e) => {
        const key = e.key.toLowerCase(),
          again = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey);
        if (
          !(e.metaKey || e.ctrlKey) ||
          e.altKey ||
          !(key === 'z' || again) ||
          e.isComposing ||
          document.querySelector('dialog[open]')
        )
          return;
        if (
          typesIn(e.target) &&
          ownUndo(e.target, again) &&
          (again || !desk.undoIds.some((id) => paneEls.get(id)?.contains(e.target)))
        )
          return; // the field's own
        e.preventDefault();
        e.stopPropagation();
        if (again) takeStep(true);
        else if (isNewest(desk.undoIds.map(paneById).filter(Boolean))) undoCard();
        else takeStep(false);
      },
      true,
    );
    document.addEventListener(
      'input',
      (e) => {
        desk.typedIn = typesIn(e.target) ? e.target : null;
      },
      true,
    );
    document.addEventListener(
      'focusin',
      (e) => {
        if (e.target !== desk.typedIn) desk.typedIn = null;
      },
      true,
    );
    // Typing in a new card, or working it, keeps it.
    for (const type of ['input', 'change'])
      document.addEventListener(
        type,
        (e) => {
          if (desk.undoIds.some((id) => paneEls.get(id)?.contains(e.target))) endUndo();
        },
        true,
      );
    // A file let go anywhere on the board gets a card, unless what's under it takes files itself, as a note does.
    const files = (e) =>
      S.notes && !OPEN && !S.home && !e.defaultPrevented && !!e.dataTransfer?.types.includes('Files');
    ui.stage.addEventListener('dragover', (e) => {
      if (files(e)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = S.offline ? 'none' : 'copy';
      }
    });
    ui.stage.addEventListener('drop', (e) => {
      if (!files(e) || !e.dataTransfer.files.length) return;
      e.preventDefault();
      dropFiles(
        e.dataTransfer.files,
        PHONE.matches ? null : toBoard({ x: e.clientX, y: e.clientY }),
        paneById(e.target.closest('.pane')?.dataset.id),
      );
    });
    // What a card that took a file had no room for (shared/take-drop.js).
    ui.stage.addEventListener('files-left', (e) => {
      const p = paneById(e.target.closest('.pane')?.dataset.id);
      if (p && S.notes && !OPEN && !S.home) dropFiles(e.detail, { x: p.x + p.w + 240, y: p.y + 168 }, null);
    });
    ui.stage.addEventListener('dblclick', (e) => {
      const bar = pressedOnBar && !S.focused && paneById(pressedOnBar);
      if (isBoardCard(bar)) return goIn(bar.id);
      if (isFolder(bar)) return openStacks(withChosen(bar.id), !bar.open);
      if (bar && pressedOnName && !fixed(bar.id)) return renameCard(bar.id);
      if (S.focused || pressedOnThing || e.target.closest('.pane, .cord, .hero')) return;
      if (desk.pointer.type === 'mouse' && menuByPress()) openQuick(e.clientX, e.clientY); // a finger's second tap opened it already
    });
  }
  /** Whether two presses on the empty board do something: they open the quick menu if that's on, and come near from far away. */
  const menuByPress = () => quickOn(S.settings) || desk.far.on();
  /** A press on a card's foot counts when it's let go in the same place, soon: a longer one opens the menu, and a pull chooses words. */
  function waitFoot(e, id) {
    const typing = !!typesIn(document.activeElement),
      at = performance.now(),
      far = e.pointerType === 'mouse' ? 3 : 10;
    const over = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointerup', over, true);
      removeEventListener('pointercancel', over, true);
      if (
        ev.type === 'pointerup' &&
        performance.now() - at < 400 &&
        Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < far
      )
        pressFoot(id, { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, typing });
    };
    addEventListener('pointerup', over, true);
    addEventListener('pointercancel', over, true);
  }
  function onKey(e) {
    if (
      desk.xrays.hold() &&
      !document.querySelector('dialog[open], .ctx:not(.fading)') &&
      !e.target.closest?.('input, textarea, select')
    ) {
      if (e.key === 'Escape') {
        if (!desk.xrayBack()) desk.xrays.rest();
        return;
      }
      if (!['0', '+', '=', '-'].includes(e.key)) return; // the other keys work the board
    }
    if (document.querySelector('dialog[open]')) return; // the board waits behind a popup, wherever focus is; Escape closes only the popup
    if (e.target.closest?.('input, textarea, select')) return;
    if (e.key === 'Escape' && !ui.safety.hidden) {
      desk.safety.toggle(false);
      return;
    }
    if (e.key === 'Escape' && !ui.trusts.hidden) {
      trust.toggle(false);
      return;
    }
    if (e.key === 'Escape' && !ui.spend.hidden) {
      usage.toggle(false);
      return;
    }
    if (e.key === 'Escape' && !ui.whoCard.hidden) {
      ais.close();
      return;
    }
    if (e.key === 'Escape' && !ui.aiList.hidden) {
      ais.toggle(false);
      return;
    }
    if (e.key === 'Escape' && !ui.confirm.hidden) {
      closeConfirm();
      return;
    }
    if (e.key === 'Escape') {
      const busy = selected.size || desk.traced;
      clearSelected();
      endTrace();
      if (S.focused) unfocus();
      else if (S.deckOpen) closeDeckView();
      else if (board().inside && ui.panel.hidden && ui.menu.hidden && !busy) goIn(wayOf(board().inside));
      togglePanel(false);
      toggleMenu(false);
      return;
    }
    if (!PHONE.matches && !S.focused && selected.size && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      foldCards([...selected]);
      return;
    }
    if (!PHONE.matches && !S.focused && !typesIn(e.target)) {
      const pointed = (ui.world.querySelector('.pane:hover') || e.target.closest?.('.pane'))?.dataset.id,
        ids = toClose(),
        spot = mouseSpot();
      if (cardKeys(e, ids.length ? ids : pointed ? [pointed] : [], spot && toBoard(spot))) return;
      if (nudging.key(e)) return;
    }
    if (
      !PHONE.matches &&
      !S.focused &&
      (e.metaKey || e.ctrlKey) &&
      !e.shiftKey &&
      !e.altKey &&
      e.key.toLowerCase() === 'd'
    ) {
      e.preventDefault(); // the browser's own is a bookmark
      const id = (ui.world.querySelector('.pane:hover') || e.target.closest?.('.pane'))?.dataset.id;
      if (e.repeat) return;
      if (selected.size) duplicate([...selected]);
      else if (id) duplicate([id]);
      else flash('Choose the cards to duplicate, or point at one');
      return;
    }
    if (
      !S.focused &&
      (e.metaKey || e.ctrlKey) &&
      !e.shiftKey &&
      !e.altKey &&
      !e.isComposing &&
      !typesIn(e.target) &&
      e.key.toLowerCase() === 'k'
    ) {
      e.preventDefault();
      if (!e.repeat) openBoardFinder();
      return;
    }
    if (PHONE.matches || S.focused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (
      desk.traced?.keyed &&
      tracedCord() &&
      e.target === document.body &&
      (e.key === 'Delete' || e.key === 'Backspace')
    ) {
      e.preventDefault();
      unplug(tracedCord());
      return;
    }
    // The same for cards. A button on a card's bar, or in the bar for the chosen ones, keeps the focus after a press and has no use for these keys itself.
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      !e.shiftKey &&
      !e.isComposing &&
      !e.defaultPrevented &&
      (e.target === document.body || e.target.closest?.('.pane-bar button, .picked button'))
    ) {
      const ids = toClose();
      if (e.repeat || fixed()) return; // held down, it closes no more than the first time
      e.preventDefault();
      if (ids.length && desk.endedTyping) {
        desk.endedTyping = false;
        return flash(
          ids.length > 1
            ? `Press Delete again to close these ${ids.length} cards`
            : `Press Delete again to close ${nameOnFor(ids[0])}`,
        );
      }
      if (ids.length) closeCards(ids, true);
      else if (!desk.traced?.cord && board().layout.panes.length)
        flash('Press a card’s title bar or foot first, then Delete closes it');
      return;
    }
    // Enter on the board itself. On a button, a card's text or in an app it keeps its own meaning, and so it does while a word is being chosen in Chinese or Japanese.
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.repeat &&
      !e.isComposing &&
      e.keyCode !== 229 &&
      !selected.size &&
      e.target === document.body &&
      !isRingOpen()
    ) {
      e.preventDefault();
      const here = mouseSpot();
      togglePanel(false);
      toggleMenu(false);
      return openFinder(here && toBoard(here), null);
    }
    if (e.key.toLowerCase() === 'a') {
      e.preventDefault();
      const here = mouseSpot(),
        r = ui.stage.getBoundingClientRect();
      openQuick(here ? desk.pointer.x : r.left + r.width / 2, here ? desk.pointer.y : r.top + r.height / 2, {
        byKey: true,
        free: !here,
      });
      return;
    }
    if (e.key.toLowerCase() === 'f') {
      const id = (ui.world.querySelector('.pane:hover') || e.target.closest?.('.pane'))?.dataset.id;
      if (id && fixed(id)) return;
      if (id && desk.traced?.id !== id && !hasCords(id)) flash('Nothing is plugged into this card');
      else if (id) pressTrace(id);
      else endTrace();
    }
    if (e.key === '0') recenter();
    if (e.key === '+' || e.key === '=') zoomCentre(1.2);
    if (e.key === '-') zoomCentre(1 / 1.2);
  }

  return { holds, zooms, drag, fadeIn, settle, wireBoard, onKey };
}
