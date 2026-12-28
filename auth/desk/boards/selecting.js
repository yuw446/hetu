// Choosing cards: one, several, or all in a box drawn across them.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { screenToWorld } from './camera.js';
import { roomOf } from './space.js';
import { coverOf, frameOf, OUT } from './folder.js';
import { icon } from '../shared/icons.js';
import { fadeAway } from '../shared/fading.js';

export function makeSelecting(desk) {
  const {
    fill,
    el,
    iconButton,
    S,
    board,
    ui,
    keepCards,
    duplicate,
    paneEls,
    selected,
    edgeCards,
    paneById,
    foldCards,
  } = desk;
  // ---------- choosing cards: a press on the bar of one without cords, Shift and a press on several, or Shift and a drag across them. By finger, from a card's menu ----------
  function clearSelected() {
    if (selected.size) {
      selected.clear();
      showSelected();
    }
  }
  function showSelected() {
    for (const id of selected) if (!paneById(id)) selected.delete(id);
    for (const [id, node] of paneEls) {
      node.classList.toggle('chosen', selected.has(id));
      // Its ✕ closes them all, so it says so.
      const x = node.querySelector(':scope > .pane-bar [data-act="close"]'),
        many = selected.size > 1 && selected.has(id);
      if (!x || (!many && !x.dataset.one)) continue;
      x.dataset.one ||= x.title;
      x.title = many ? `Close these ${selected.size}` : x.dataset.one;
      x.setAttribute('aria-label', x.title);
      if (!many) delete x.dataset.one;
    }
    desk.far?.choose(selected);
    ui.picked.hidden = !selected.size;
    if (selected.size) {
      desk.endTrace();
      ui.tidied.hidden = true;
    } else desk.choosing = false;
    if (selected.size)
      fill(
        ui.picked,
        el(
          'span',
          { role: 'status' },
          `${selected.size} card${selected.size === 1 ? '' : 's'}`,
          desk.choosing ? el('span', { class: 'picked-hint' }, 'Tap title bars') : null,
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'picked-fold',
            title: 'Put them in a stack (Ctrl or ⌘ and G)',
            onclick: () => foldCards([...selected]),
          },
          icon('stack'),
          'Stack',
        ),
        selected.size > 1 || desk.choosing
          ? el(
              'button',
              {
                type: 'button',
                class: 'picked-fold second',
                title: 'Tidy only these cards',
                'aria-haspopup': 'dialog',
                disabled: selected.size < 2 || null,
                onclick: () => desk.askTidy(new Set(selected)),
              },
              icon('tidy'),
              'Tidy up…',
            )
          : null,
        iconButton('copy', 'Duplicate (Ctrl or ⌘ and D)', () => duplicate([...selected]), {
          disabled: S.offline || null,
        }),
        iconButton('border', 'Border…', (e) => edgeCards([...selected], e.currentTarget), {
          'aria-haspopup': 'dialog',
        }),
        S.library
          ? iconButton('book', 'Save to library…', () => keepCards([...selected]), {
              'aria-haspopup': 'dialog',
              disabled: S.offline || null,
            })
          : null,
        iconButton('close', 'Choose none', clearSelected),
      );
  }
  /** Shift or ⌘ and a press on a shape far away: its card, or a group's cards, along with the others, or no longer when all of them were chosen. */
  function chooseShape(shape) {
    const ids = shape.ids.filter(paneById);
    if (!ids.length) return;
    const all = ids.every((id) => selected.has(id));
    if (desk.traced?.id && !selected.size && !ids.includes(desk.traced.id)) selected.add(desk.traced.id); // the one they pressed before counts too
    for (const id of ids)
      if (all) selected.delete(id);
      else selected.add(id);
    showSelected();
  }
  /** The chosen card that a press on this shape far away holds, to move all the chosen ones by it, or null. Among groups that's
   *  anywhere on the group within the chosen cards' bounds, since each is small there. */
  function heldFar(e, shape) {
    const mine = (shape?.all || []).filter((id) => selected.has(id)).map(paneById);
    if (!mine.length) return null;
    if (shape.ids.every((id) => selected.has(id))) return paneById(shape.ids[0]);
    const { layout } = board(),
      r = ui.stage.getBoundingClientRect(),
      at = screenToWorld(e.clientX - r.left, e.clientY - r.top, layout.camera),
      near = 8 / layout.camera.scale,
      boxes = mine.map((p) => (p.open ? frameOf(layout, p.id) : roomOf(p)));
    const within =
      at.x >= Math.min(...boxes.map((b) => b.x)) - near &&
      at.x <= Math.max(...boxes.map((b) => b.x + b.w)) + near &&
      at.y >= Math.min(...boxes.map((b) => b.y)) - near &&
      at.y <= Math.max(...boxes.map((b) => b.y + b.h)) + near;
    return within ? mine[0] : null;
  }
  /** shape: the one it begins on, far away. With Shift no card is moved, so the box can begin on one, and a press without a drag chooses it. */
  function selectBox(e, shape = null) {
    const r = ui.stage.getBoundingClientRect(),
      l = board().layout,
      a = screenToWorld(e.clientX - r.left, e.clientY - r.top, l.camera),
      had = new Set(selected);
    const box = el('div', { class: 'select-box', 'aria-hidden': 'true' });
    ui.stage.append(box); // not in the world, which can't be seen from far away
    desk.drag(
      e,
      (dx, dy) => {
        const b = screenToWorld(e.clientX + dx - r.left, e.clientY + dy - r.top, l.camera),
          x = Math.min(a.x, b.x),
          y = Math.min(a.y, b.y),
          w = Math.abs(a.x - b.x),
          h = Math.abs(a.y - b.y);
        const { x: cx, y: cy, scale } = l.camera;
        Object.assign(box.style, {
          left: `${x * scale + cx}px`,
          top: `${y * scale + cy}px`,
          width: `${w * scale}px`,
          height: `${h * scale}px`,
        });
        selected.clear();
        for (const id of had) selected.add(id);
        for (const p of l.panes) {
          if (p.id === OUT || coverOf(l, p) || p.open) continue;
          const q = roomOf(p);
          if (q.x < x + w && q.x + q.w > x && q.y < y + h && q.y + q.h > y) selected.add(p.id);
        }
        showSelected();
      },
      (dx, dy, cancelled) => {
        fadeAway(box);
        if (!shape || cancelled || Math.hypot(dx, dy) >= (e.pointerType === 'mouse' ? 3 : 10)) return;
        selected.clear();
        for (const id of had) selected.add(id);
        chooseShape(shape);
      },
    );
  }
  return { clearSelected, showSelected, selectBox, chooseShape, heldFar };
}
