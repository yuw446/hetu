// The library: keeping cards to use again, and putting kept ones on a board. The rules are in library.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { snap } from '../boards/space.js';
import { insideOf, isFolder, roomsOf } from '../boards/folder.js';
import { homeOnly } from './system-rules.js';
import { grows } from '../boards/growing.js';
import { placedIn, isBoardCard, ownId } from '../boards/nest.js';
import { toWork } from '../boards/to-work.js';

export function makeShelving(desk) {
  const {
    BUILTIN,
    PHONE,
    el,
    iconButton,
    S,
    dirty,
    board,
    here,
    cacheSave,
    touch,
    settled,
    showNew,
    ui,
    endUndo,
    flash,
    landing,
    keepLive,
    flowSoon,
    openPart,
    held,
    paneById,
  } = desk;
  // ---------- the library: cards kept to use again (library.js, src/cards/library.js) ----------
  /** The box around these cards as they stand on the board. */
  function roomFor(panes) {
    const all = roomsOf({ panes, cables: board().layout.cables }),
      x = Math.min(...all.map((r) => r.x)),
      y = Math.min(...all.map((r) => r.y));
    return { x, y, w: Math.max(...all.map((r) => r.x + r.w)) - x, h: Math.max(...all.map((r) => r.y + r.h)) - y };
  }
  /** Whether saving a card keeps anything of it: what's in a note or an app isn't on the board. */
  const canKeep = (p) =>
    !p.empty &&
    !homeOnly(p) &&
    !(p.app === 'sample' && (p.piece || p.opened)) &&
    !isBoardCard(p) &&
    (isFolder(p) ||
      (BUILTIN.has(p.app) &&
        !['note', 'notes', 'file', 'feedback', 'part', 'step', 'told', 'guide', 'terms'].includes(p.app)));
  function keepItem(p, ids) {
    if (!S.library || !canKeep(p)) return null;
    return {
      label: ids.length > 1 ? `Save these ${ids.length} to library…` : 'Save to library…',
      icon: 'book',
      disabled: S.offline,
      onSelect: () => keepCards(ids),
    };
  }
  /** The lines that put cards somewhere else as well: the library, and Work (boards/to-work.js). */
  const keepLines = (p, ids) => [keepItem(p, ids), toWork.item(() => toWork.open(ids), S.offline)];
  /** Save cards of the open board to the library, or over what they were made from. */
  async function keepCards(ids) {
    clearTimeout(desk.saveTimer);
    await settled();
    const b = here(),
      lead = paneById(ids[0]),
      all = ids.flatMap((id) => [paneById(id), ...insideOf(board().layout, id)]).filter(Boolean),
      customs = all.filter((p) => p.app === 'made').map((p) => p.id);
    if (customs.length) await (await desk.made.come()).kept(customs).catch(() => {}); // the server goes by what's saved
    if (dirty.has(b.id)) return flash('This board isn’t saved yet. Try again when you’re back online.');
    const keeps = await openPart('cards/library-keeps.js', (k) => k);
    return openPart('cards/library.js', async (m) => {
      const what = { board: b.id, cards: ids.map(ownId) },
        r = await m.call('/look', 'POST', what);
      if (!r.ok) return flash(r.error);
      const ask = keeps?.askKeeps({
        el,
        rows: r.rows || [],
        several: ids.length > 1 || isFolder(lead),
        titleOf: (id) => desk.titleOf(all.find((p) => ownId(p.id) === id) || lead),
        labelOf: (id, name) => {
          const p = all.find((x) => ownId(x.id) === id);
          return (p && desk.made.controls(p.id))?.find((c) => c.name.replace(/^at-/, '') === name)?.label;
        },
      });
      const save = (more) => async (name) => {
        const r = await m.call('', 'POST', { ...what, ...more, name, ...(ask ? { keep: ask.keep() } : {}) });
        if (r.ok) {
          S.library = r.library;
          cacheSave();
          flash(`“${name}” is in your library. Find it under +.`);
        }
        return r;
      };
      m.openName({
        el,
        iconButton,
        title: 'Save to library',
        name: r.item?.name || (ids.length > 1 ? '' : desk.titleOf(lead).slice(0, 60)),
        restore: ui.add,
        asks: ask?.node,
        ways: r.item
          ? [
              ['Update it', save({ item: r.item.id })],
              ['Save as another', save({})],
            ]
          : [['Save', save({})]],
      });
    });
  }
  /** Put cards from the library on the open board, as new ones. Answers with them, the ones that stand on the board first. */
  async function placeSaved(item, at) {
    if (held()) return null;
    const open = S.current,
      way = board().inside;
    if (!(await grows(item.count))) return null;
    const r = await openPart('cards/library.js', (m) => m.call(`/${item.id}/add`, 'POST'));
    if (!r) return null;
    if (!r.ok) {
      if (r.gone) {
        S.library = S.library.filter((k) => k.id !== item.id);
        cacheSave();
      }
      flash(r.error);
      return null;
    }
    desk.sensitive.hear(r.sensitive); // a card that was sensitive when it was saved is one here too
    if (!(await grows(r.panes.length))) return null;
    const b = board(),
      { panes, cables } = b.inside ? placedIn(r, b.inside) : r;
    S.made = r.made;
    // A chain can't run the board it's on, nor one that's gone: that card asks for another.
    for (const p of panes)
      if (p.app === 'chain' && (p.board === here().id || !S.boards.some((x) => x.id === p.board))) {
        delete p.board;
        delete p.title;
      }
    const all = roomsOf({ panes, cables }),
      left = Math.min(...all.map((q) => q.x)),
      top = Math.min(...all.map((q) => q.y));
    const spot = landing(
      Math.max(...all.map((q) => q.x + q.w)) - left,
      Math.max(...all.map((q) => q.y + q.h)) - top,
      S.current === open && b.inside === way ? at : null,
    );
    for (const p of panes) {
      p.x = snap(p.x + spot.x - left);
      p.y = snap(p.y + spot.y - top);
    }
    endUndo();
    desk.endTrace();
    b.layout.panes.push(...panes);
    b.layout.deck.push(...panes.map((p) => p.id));
    b.layout.cables.push(...cables);
    if (at && all.length === 1) desk.makeWay(panes.find((p) => !p.folder).id);
    touch(b);
    for (const p of panes) showNew(p);
    desk.settleAll();
    desk.showEmpty();
    keepLive();
    desk.drawCords();
    desk.video.refresh();
    flowSoon();
    // Their prompts are on the server, which gives them to a card once its board is saved.
    if (S.ai) {
      clearTimeout(desk.saveTimer);
      await settled();
      desk.ai.refresh();
    }
    const tops = panes.filter((p) => !p.folder);
    if (PHONE.matches) desk.paneEls.get(tops[0].id)?.scrollIntoView({ block: 'center' });
    return [...tops, ...panes.filter((p) => p.folder)];
  }

  return { roomFor, keepLines, keepCards, placeSaved };
}
