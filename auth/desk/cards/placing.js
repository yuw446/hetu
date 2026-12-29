// Putting new cards on a board: their size, where they land, and a word about it.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { screenToWorld, READS } from '../boards/camera.js';
import { portsOf, isLive } from '../cords/patch.js';
import { portSlots } from '../cords/route.js';
import { GRID, PHONE_VIEW, snap, freeSpot, nearSpot, byNearest } from '../boards/space.js';
import { isFolder, widthFor, cordsAt, roomsOf } from '../boards/folder.js';
import { filterOf } from '../video/filters.js';
import { OPEN } from '../shared/api.js';
import { say } from '../shared/speak.js';
import { fits, grows } from '../boards/growing.js';

export function makePlacing(desk) {
  const {
    PANE_W,
    PANE_H,
    MIN_W,
    NOTE_W,
    NOTE_H,
    VIDEO_W,
    VIDEO_H,
    MIDI_W,
    MIDI_H,
    NUMBER_W,
    NUMBER_H,
    ACCENTS,
    AI,
    PHONE,
    S,
    board,
    cardId,
    touch,
    showNew,
    setOffline,
    ui,
    endUndo,
    keepLive,
    flowSoon,
    cameraMoved,
    recenter,
    sfx,
    openPart,
    held,
  } = desk;
  // ---------- notes on the board ----------
  const freshCards = new Set(); // cards just made: they open in their editor, not their formatted view
  async function newNote(at = null) {
    if (held() || !(await grows())) return null;
    const r = await openPart('notes/notes.js', (m) => m.makeNote());
    if (!r) return;
    if (!r.id) {
      flash(r.error);
      return;
    }
    freshCards.add(r.id);
    return pinNote(r.id, at);
  }
  function pinNote(id, at = null) {
    if (held()) return null;
    return addPane('note', { piece: id }, { at, w: NOTE_W, h: NOTE_H });
  }
  /** A short message in the bar, for a step that didn't work. */
  function flash(text) {
    const note = ui.bar.querySelector('.offline-note');
    note.textContent = text;
    say(text);
    desk.flashing = true;
    document.body.classList.add('offline');
    clearTimeout(desk.flashTimer);
    desk.flashTimer = setTimeout(() => {
      desk.flashing = false;
      note.textContent = 'Offline. Changes save when you’re back.';
      setOffline(S.offline);
    }, 5000);
  }

  /** A card is never narrower than its row of ports, which are 48 apart. */
  const narrowest = (p) => {
    if (isFolder(p)) return Math.max(MIN_W, widthFor(board().layout, p.id));
    const l = board().layout,
      all = portsOf(p),
      ports = { in: all.in.filter((x) => !x.side), out: all.out.filter((x) => !x.side) };
    return Math.max(
      MIN_W,
      ...['in', 'out'].map(
        (s) =>
          portSlots(
            ports[s].map((x) => cordsAt(l, p.id, s, x.name)),
            ports[s].map(isLive),
          ).width,
      ),
    );
  };
  /** The open board's cards, one for each number of the River Chart (hero.js). at: where they let go of it, or null. */
  function startCard(app, at) {
    if (held()) return;
    if (app === 'screen' && !navigator.mediaDevices?.getDisplayMedia)
      return flash('This browser can’t share its screen.');
    if (app === 'note') return newNote(at);
    addPane(app, app === 'filter' ? { filter: filterOf(null) } : {}, { at, ...cardSize(app) });
  }
  const SYNTH_SIZE = {
    piano: [480, 216],
    osc: [336, 264],
    env: [336, 264],
    tone: [336, 288],
    scope: [336, 240],
    spectrum: [384, 288],
    volume: [288, 168],
    pads: [336, 360],
    sample: [336, 336],
  };
  const cardSize = (app) =>
    SYNTH_SIZE[app]
      ? { w: SYNTH_SIZE[app][0], h: SYNTH_SIZE[app][1] }
      : app === 'note'
        ? { w: NOTE_W, h: NOTE_H }
        : ACCENTS[app] === ACCENTS.camera
          ? { w: VIDEO_W, h: VIDEO_H }
          : app === 'midi'
            ? { w: MIDI_W, h: MIDI_H }
            : app === 'range'
              ? { w: 336, h: 264 }
              : app === 'site'
                ? { w: 480, h: 360 }
                : app === 'homelight'
                  ? { w: 480, h: 216 }
                  : app === 'happen'
                    ? { w: 312, h: 264 }
                    : app === 'act'
                      ? { w: 312, h: 240 }
                      : { w: NUMBER_W, h: app === 'mic' || app === 'wave' ? NUMBER_H + 2 * GRID : NUMBER_H };
  /** The River Chart in the middle of the open board, as a pane that other cards keep clear of. */
  const heroRoom = () =>
    !desk.hero || board().inside
      ? []
      : PHONE.matches
        ? [{ x: -200, y: -312, w: 400, h: 624 }]
        : [
            {
              x: -desk.hero.offsetWidth / 2,
              y: -desk.hero.offsetHeight / 2,
              w: desk.hero.offsetWidth,
              h: desk.hero.offsetHeight,
            },
          ];
  const inView = (p) => {
    const cam = board().layout.camera,
      r = ui.stage.getBoundingClientRect(),
      x = p.x * cam.scale + cam.x,
      y = p.y * cam.scale + cam.y;
    return x >= 0 && y >= 0 && x + p.w * cam.scale <= r.width && y + p.h * cam.scale <= r.height;
  };

  /** Where something new of this size goes: at a spot they chose, or in a free place. at.free: the room that's taken, for the free place nearest that spot. */
  function landing(w, h, at) {
    const b = board();
    const r = PHONE.matches ? PHONE_VIEW : ui.stage.getBoundingClientRect();
    // At a spot they chose (a double-click), or the free spot nearest the middle of the view. On a phone nobody sees that view, so there it's beside the card nearest to it.
    const m = screenToWorld(r.width / 2, r.height / 2, b.layout.camera),
      c = at || (PHONE.matches ? byNearest(roomsOf(b.layout), m.x, m.y) : m);
    // …and moved in from the window's edge, so the whole card shows where there's room for it.
    const a0 = screenToWorld(0, 0, b.layout.camera),
      a1 = screenToWorld(r.width, r.height, b.layout.camera);
    const within = (v, size, from, to) =>
      to - from < size + 2 * GRID
        ? v
        : Math.max(Math.ceil(from / GRID) * GRID, Math.min(Math.floor((to - size) / GRID) * GRID, snap(v)));
    if (desk.tooTight(at, h)) return { x: at.under.x, y: at.under.y };
    if (at?.free) return nearSpot([...heroRoom(), ...at.free], at.x, at.y, w, h);
    return at
      ? { x: snap(within(at.x - w / 2, w, a0.x, a1.x)), y: snap(within(at.y - 24, h, a0.y, a1.y)) }
      : freeSpot([...heroRoom(), ...roomsOf(b.layout)], c.x, c.y, w, h);
  }
  /** Add a card. On a full board it asks first, answers null, and adds it after a yes: whoever needs the card itself asks grows() before. */
  function addPane(app, extra = {}, { at = null, w = PANE_W, h = PANE_H } = {}) {
    if (!fits(1, () => addPane(app, extra, { at, w, h }))) return null;
    const b = board(),
      spot = landing(w, h, at);
    const p = { id: cardId(), app, ...extra, x: spot.x, y: spot.y, w, h };
    endUndo(); // that was about the one before
    desk.endTrace(); // so the new one isn't faded
    b.layout.panes.push(p);
    b.layout.deck.push(p.id);
    if (at && !at.free) desk.makeWay(p.id);
    touch(b);
    sfx('make');
    showNew(p);
    desk.showEmpty();
    keepLive();
    if (PHONE.matches) desk.phoneList.goTo(p.id);
    else if (OPEN && !inView(p)) recenter();
    flowSoon();
    if (AI.has(app)) desk.ai.refresh();
    return p;
  }
  /** A whole synth, a sampler or an inventory, wired up (STARTER and SAMPLER in synth-rules.js, INVENTORY in inventory-rules.js), in a free place or round a spot. */
  async function addSet(which, name, at = null, file = 'sound/synth-rules.js') {
    if (held()) return null;
    const m = await openPart(file, (x) => x);
    if (!m) return;
    const { panes, cables } = m[which];
    if (!(await grows(panes.length)) || held()) return;
    const b = board();
    const w = Math.max(...panes.map((p) => p.x + p.w)),
      h = Math.max(...panes.map((p) => p.y + p.h)),
      ids = new Map(panes.map((p) => [p.id, cardId()]));
    const r = ui.stage.getBoundingClientRect();
    // Its cards side by side are one big card as far as room goes, wherever they double-clicked: they'd lie on others there.
    const spot = at ? freeSpot([...heroRoom(), ...roomsOf(b.layout)], at.x, at.y, w, h) : landing(w, h, null);
    endUndo();
    desk.endTrace();
    const mine = panes.map((p) => ({ ...structuredClone(p), id: ids.get(p.id), x: spot.x + p.x, y: spot.y + p.y }));
    for (const p of mine) {
      b.layout.panes.push(p);
      b.layout.deck.push(p.id);
    }
    for (const x of cables) b.layout.cables.push({ ...x, from: ids.get(x.from), to: ids.get(x.to) });
    touch(b);
    for (const p of mine) showNew(p);
    desk.showEmpty();
    keepLive();
    desk.drawCords();
    flowSoon();
    if (PHONE.matches) desk.paneEls.get(mine[0].id).scrollIntoView({ block: 'center' });
    else {
      const s = Math.max(READS, Math.min(1, (r.width - 96) / w, (r.height - 120) / h));
      Object.assign(b.layout.camera, {
        scale: s,
        x: r.width / 2 - (spot.x + w / 2) * s,
        y: r.height / 2 - (spot.y + h / 2) * s,
      });
      cameraMoved();
    }
  }
  return {
    freshCards,
    newNote,
    pinNote,
    flash,
    narrowest,
    startCard,
    SYNTH_SIZE,
    cardSize,
    heroRoom,
    inView,
    landing,
    addPane,
    addSet,
  };
}
