// A card that fills the window, without loading it again, and the glow of a card at work.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { coverOf } from './folder.js';
import { icon } from '../shared/icons.js';
import { api } from '../shared/api.js';
import { get } from '../shared/parts.js';

export function makeFocusing(desk) {
  const {
    PHONE,
    S,
    dirty,
    board,
    touch,
    flushSoon,
    ui,
    placed,
    showSteps,
    flash,
    paneEls,
    helpers,
    raise,
    paneById,
    ais,
    made,
    seen,
    clearSelected,
    endTrace,
    applyCamera,
    settle,
    CODE,
    openDeckView,
  } = desk;
  // ---------- focus: a pane fills the window, without reloading it ----------
  function focusPane(id) {
    if (PHONE.matches) return openDeckView(id);
    const b = board(),
      p = b.layout.panes.find((x) => x.id === id),
      node = paneEls.get(id);
    if (!p || !node || p.open) return;
    clearSelected();
    endTrace();
    S.focused = { id, board: b.id, cam: { ...b.layout.camera }, rect: { x: p.x, y: p.y, w: p.w, h: p.h } };
    raise(id);
    ui.stage.classList.add('focusing');
    node.classList.add('focused');
    node.querySelector('[data-act="focus"]')?.replaceChildren(icon('shrink'));
    fillWithFocused();
    placed();
    showSteps();
    if (p.app === 'made') made.dress(id); // two fingers there are the card's now
  }
  function fillWithFocused() {
    const b = board(),
      f = S.focused,
      p = b.layout.panes.find((x) => x.id === f?.id),
      node = paneEls.get(f?.id);
    if (f?.id === CODE) {
      b.layout.camera = { x: 0, y: 0, scale: 1 };
      applyCamera();
      desk.codeCard.fill(true);
      return desk.clearCorner();
    }
    if (!p || !node) return;
    const r = ui.stage.getBoundingClientRect();
    b.layout.camera = { x: 0, y: 0, scale: 1 };
    applyCamera();
    Object.assign(p, { x: 8, y: 8, w: r.width - 16, h: r.height - 16 });
    settle(node, p);
    desk.clearCorner();
  }
  function unfocus() {
    const f = S.focused;
    if (!f) return;
    if (f.board !== board().id) {
      S.focused = null;
      ui.stage.classList.remove('focusing');
      return desk.clearCorner();
    } // it was on another board
    const b = board(),
      p = b.layout.panes.find((x) => x.id === f.id),
      node = paneEls.get(f.id);
    S.focused = null;
    placed();
    showSteps();
    b.layout.camera = f.cam;
    applyCamera();
    ui.stage.classList.remove('focusing');
    if (f.id === CODE) desk.codeCard.fill(false);
    if (p && node) {
      Object.assign(p, f.rect);
      node.classList.remove('focused');
      settle(node, p);
      node.querySelector('[data-act="focus"]')?.replaceChildren(icon('expand'));
    }
    desk.clearCorner();
    if (p?.app === 'made') made.dress(p.id);
    if (f.late) touch();
    else if (dirty.size) flushSoon();
  }

  /** The cards an agent says it's working on (working.js), as the server has them now, or without them the same again. */
  let working = null,
    atWork = [];
  function showWorking(now = atWork) {
    const news = atWork !== now;
    atWork = now;
    if (news && ais.here) ais.marked();
    if (working) working.show(now);
    else if (now.length)
      get('agents/working.js').then(
        ({ makeWorking }) => {
          working ||= makeWorking(
            { ...helpers, icon },
            {
              node: (id) => {
                const p = paneById(id);
                return p ? paneEls.get(coverOf(seen(), p)?.id || id) : null;
              },
              clear: async (card) => {
                const r = await api('/desk/api/working', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ card }),
                }).catch(() => null);
                if (!r?.ok) {
                  flash('That didn’t work. Try again in a moment.');
                  return null;
                }
                atWork = (await r.json()).working;
                if (ais.here) ais.marked();
                return atWork;
              },
              face: (conn) => ais.face(conn),
            },
          );
          working.show(atWork);
        },
        (e) => console.error(e),
      );
  }
  return { focusPane, fillWithFocused, unfocus, showWorking, workingNow: () => atWork };
}
