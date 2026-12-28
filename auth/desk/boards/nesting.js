// Boards as cards, in layers: going into one, the way back, and copying a board. The rules are in nest.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { layersOf } from './folder.js';
import { icon } from '../shared/icons.js';
import { MAX_BOARDS } from './layout.js';
import { copied, pointTo, usesOf, isBoardCard, isUnder, ownId, wayOf, stepsOf } from './nest.js';

export function makeNesting(desk) {
  const {
    boardOf,
    PHONE,
    fill,
    el,
    iconButton,
    newId,
    S,
    dirty,
    board,
    here,
    laidOut,
    cacheSave,
    soil,
    gather,
    relay,
    refresh,
    flushSoon,
    ui,
    renderTabs,
    switchBoard,
    togglePanel,
    endUndo,
    noteStep,
    showSteps,
    placed,
    flash,
    paneEls,
    held,
    showFixed,
    titleOf,
    showTitle,
    showDress,
    place,
    lift,
    liftOne,
    showEmpty,
    paneById,
    titleFor,
    video,
    made,
    keepLive,
    cordSteady,
    drawCords,
    flowSoon,
    settleAll,
    clearSelected,
    applyCamera,
    unfocus,
    arrange,
    closeDeckView,
    wholeView,
  } = desk;
  // ---------- boards as cards, in layers (the rules are in nest.js) ----------
  /** The other boards that have this one as a card, in words, or ''. */
  const usedOn = (id) => {
    const names = usesOf(S.boards, id).map((b) => b.name);
    return names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
  };
  /** A board's name, icon or colour changed: say so on its cards. */
  function showCards(b) {
    for (const p of board().layout.panes)
      if (isBoardCard(p) && p.board === b.id) {
        showTitle(p.id, titleOf(p));
        showDress(p);
      }
    showTrail();
    flowSoon();
  }
  /** Go into a board card, or back out of one. The page stays the same one: what's outside is only out of sight, so all that
   *  runs goes on, and what's plugged into the card keeps coming in. way: a board card's id, or '' for the open board itself. */
  function goIn(way) {
    const s = board(),
      was = s.inside;
    if (way === was) return;
    // The code editor stands beside a card here. It stays, and so do they, when they go back to code that isn't saved.
    if (document.body.classList.contains('editing')) {
      desk.repoCode?.panel?.close();
      return made.shut().then((done) => {
        if (done !== false) {
          document.body.classList.remove('editing');
          goIn(way);
        }
      });
    }
    if (S.focused) unfocus();
    closeDeckView();
    togglePanel(false);
    endUndo();
    clearSelected();
    desk.endTrace();
    ui.tidied.hidden = true;
    s.views.set(was, PHONE.matches ? ui.deck.scrollTop : { ...s.layout.camera });
    gather(s, false);
    relay(s, way);
    if (dirty.size) flushSoon();
    showInside(was);
  }
  /** Show the cards of the board they're in now, and put the others out of sight. */
  function showInside(was) {
    const s = desk.stage,
      seenAt = s.views.get(s.inside),
      box = PHONE.matches ? ui.deck : ui.world;
    if (was && !isUnder(`${was}.`, s.inside)) s.views.delete(was);
    keepLive();
    for (const p of s.layout.panes) {
      const node = paneEls.get(p.id);
      if (node) {
        node.classList.remove('settling');
        place(node, p);
      }
    }
    if (PHONE.matches) {
      arrange();
      ui.deck.scrollTop = Number(seenAt) || 0;
    } else {
      for (const p of layersOf(s.layout)) liftOne(p);
      s.layout.camera = seenAt?.scale
        ? { ...seenAt }
        : s.inside && laidOut().length
          ? wholeView()
          : { ...s.parts.get(s.inside).was.camera };
      applyCamera();
      cordSteady.forget();
      desk.cordsMoving = false;
      drawCords();
    }
    if (!desk.STILL.matches) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: desk.FADE });
    showTrail();
    showEmpty();
    video.refresh();
    flowSoon();
    showSteps();
    showFixed();
    placed();
  }
  /** Where they are: each board on the way in, to go back to. */
  function showTrail() {
    const { inside } = board(),
      all = ['', ...stepsOf(inside)],
      name = (x) => (x ? titleFor(x) : board().name);
    document.body.classList.toggle('within', !!inside);
    ui.trail.hidden = !inside;
    if (!inside) return ui.trail.replaceChildren();
    fill(
      ui.trail,
      all
        .map((x, i) =>
          i === all.length - 1
            ? el('b', { 'aria-current': 'location', title: name(x) }, name(x))
            : [
                el('button', { type: 'button', title: `Back to ${name(x)}`, onclick: () => goIn(x) }, name(x)),
                icon('unfold'),
              ],
        )
        .flat(),
      iconButton('open', 'Open this board by itself', () => switchBoard(here().id)),
    );
  }
  const tooMany = () =>
    S.boards.length >= MAX_BOARDS &&
    (flash(`It needs a board of its own, and ${MAX_BOARDS} boards is the most.`), true);
  /** Change the board that's laid out now, as it's saved, beside a new board that goes first. */
  function withNew(inner, change) {
    const b = here(),
      l = structuredClone(b.layout);
    change(l);
    b.layout = l;
    S.boards.push(inner);
    dirty.delete(b.id);
    soil(inner.id);
    soil(b.id);
    noteStep(); // in this order, so no card points at a board that isn't there
    refresh();
    cacheSave();
    flushSoon();
  }
  const nextPosition = () => Math.max(0, ...S.boards.map((x) => x.position)) + 1;
  /** Make this card a separate copy: its board stays as it is, for the other places it's used in. */
  async function copyBoard(id) {
    if (held(id)) return;
    const from = boardOf(paneById(id));
    if (!from || tooMany()) return;
    gather(board(), false);
    const { ids, layout } = copied(from.layout, () => newId('p')),
      inner = {
        id: newId('b'),
        name: `${from.name.slice(0, 55)} copy`,
        position: nextPosition(),
        version: 0,
        ...(from.ai ? { ai: structuredClone(from.ai) } : {}),
        layout: { ...layout, inside: true },
      };
    // Patches are kept by their card's id (pd.js): the copies need theirs before they're drawn.
    const kept = await Promise.all(
      from.layout.panes
        .filter((x) => x.app === 'pd')
        .map(async (x) => {
          const at = '/desk/api/patches/',
            had = await fetch(at + x.id).catch(() => null);
          if (had?.status === 404) return true;
          return (
            !!had?.ok &&
            !!(
              await fetch(at + ids.get(x.id), {
                method: 'PUT',
                headers: { 'content-type': 'application/gzip' },
                body: await new Response(
                  new Blob([await had.text()]).stream().pipeThrough(new CompressionStream('gzip')),
                ).blob(),
              }).catch(() => null)
            )?.ok
          );
        }),
    );
    if (kept.includes(false)) return flash('The copy couldn’t be made just now. Try again in a moment.');
    const p = paneById(id);
    if (!p || p.board !== from.id || wayOf(id) !== board().inside) return; // it changed meanwhile
    withNew(inner, (l) => {
      pointTo(l, ownId(id), inner.id, ids);
      l.panes.find((x) => x.id === ownId(id)).title = inner.name;
    });
    showCards(inner);
    settleAll();
    lift(p);
    drawCords();
    renderTabs();
    const without = [
      ['records', 'rows'],
      ['ai', 'prompts'],
    ]
      .filter(([app]) => layout.panes.some((x) => x.app === app))
      .map(([, word]) => word)
      .join(' or ');
    if (without) flash(`${inner.name} is made, without the ${without} in its cards.`);
  }

  return { usedOn, showCards, goIn, showInside, showTrail, copyBoard };
}
