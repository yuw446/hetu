// Copies of cards: Duplicate, which puts them beside the first ones, and copy and paste, which puts them wherever they are, on any of their boards.
// The rules are in copy.js, and src/boards/copies.js copies what's kept beside the board.
//
// What's copied is only which cards: they're read when they're pasted, so a later change comes along. It's kept until the page loads again. Their names
// go on the computer's clipboard, which tells at the paste whether something else was copied since.
//
// The desk hands over what it needs, by the names it has there (passing.js). What's made later there is read as desk.name.
import { api } from '../shared/api.js';
import { linking } from './linking.js';
import { isFolder, parentOf, roomsOf, OUT } from './folder.js';
import { mostOf } from './grow-rules.js';
import { grows } from './growing.js';
import { going } from './move.js';
import { ownId, placedIn } from './nest.js';
import { GRID, snap } from './space.js';
import { short } from './undo.js';

const same = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

export function makeCopying(desk) {
  const {
    PHONE,
    S,
    dirty,
    board,
    its,
    here,
    laidOut,
    touch,
    flush,
    showNew,
    bringIn,
    offerUndo,
    endUndo,
    nameStep,
    roomFor,
    flash,
    landing,
    showEmpty,
    keepLive,
    drawCords,
    flowSoon,
    settleAll,
    showSelected,
    endTrace,
    sfx,
    openPart,
    held,
    titleOf,
    paneById,
    toBoard,
  } = desk;
  const copyItem = (p, ids) => ({
    fix: true,
    label:
      ids.length > 1 ? `Duplicate these ${ids.length}` : isFolder(p) && !p.board ? 'Duplicate the stack' : 'Duplicate',
    icon: 'copy',
    key: `${desk.KEY}D`,
    disabled: S.offline,
    onSelect: () => duplicate(ids),
  });
  const real = (ids) => ids.filter((id) => paneById(id) && id !== OUT);
  let copying = false;

  /** New cards like these, beside them. Answers the ids of the new ones, or undefined when none were made. */
  async function duplicate(ids) {
    ids = real(ids);
    if (!ids.length || copying || held(ids[0])) return;
    const way = board().inside,
      chosen = ids.some((id) => desk.selected.has(id)),
      what = { board: here().id, cards: ids.map(ownId), name: ids.length === 1 ? titleOf(paneById(ids[0])) : '' };
    return bring(what, {
      did: 'duplicated',
      chosen, // the copies are chosen when the first ones were, to be moved together or duplicated again
      still: () => ids.some(paneById),
      spot(tops, size, from) {
        // In the same open stack, when they're all in one. Beside the first ones where there's room, or else as near as can be.
        const l = board().layout,
          full = (id) => (way ? `${way}.${id}` : id),
          parents = new Set(ids.map((id) => parentOf(l, paneById(id))?.id || null)),
          into = (parents.size === 1 && [...parents][0]) || null,
          was = roomFor(tops.map((p) => paneById(full(from[ownId(p.id)]))).filter(Boolean));
        return { into, x: was.x + was.w + 2 * GRID + size.w / 2, y: was.y + was.h / 2 };
      },
    });
  }

  /**
   * New cards like some ({ board, cards, name }) on the open board, with the cords between them. They're off, and nothing they were allowed comes along.
   * spot(tops, size, from): the middle of where they go, or null for the middle of the view.
   */
  async function bring(what, { did, chosen, spot, still = () => true }) {
    const no = did === 'pasted' ? 'nothing was pasted' : 'nothing was duplicated';
    if (S.offline) return flash(`You’re offline, so ${no}.`);
    const open = S.current,
      way = board().inside,
      to = here().id,
      source = its(what.board),
      n = source ? going(source.layout, what.cards).size : 0;
    if (!n) return flash(`${what.cards.length > 1 ? 'Those cards were' : 'That card was'} closed since, so ${no}.`);
    if (!(await grows(n)) || copying) return;
    copying = true;
    const notes = [],
      undo = () => {
        for (const id of notes) openPart('notes/notes.js', (m) => m.binNote(id));
      };
    try {
      clearTimeout(desk.saveTimer);
      await flush().catch(() => {}); // the server copies what's saved
      if (dirty.has(what.board) || dirty.has(to))
        return flash('This board isn’t saved yet. Try again when you’re back online.');
      const r = await api('/desk/api/copy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ board: what.board, cards: what.cards, to, ...(what.linked ? { linked: true } : {}) }),
      })
        .then(async (r) => ({ ...(await r.json().catch(() => ({}))), ok: r.ok }))
        .catch(() => ({}));
      if (!r.ok) return flash(r.error || 'The copy couldn’t be made just now. Try again in a moment.');
      desk.sensitive.hear(r.sensitive); // a copy of a sensitive card is one too
      for (const p of r.panes)
        if (p.app === 'note' && p.piece) {
          const n = await openPart('notes/notes.js', (m) => m.copyNote(p.piece));
          if (!n?.id) {
            undo();
            return flash(n?.error || 'The note couldn’t be copied just now.');
          }
          notes.push(n.id);
          p.piece = n.id;
          p.title = n.title;
        }
      const b = board();
      // They went somewhere else meanwhile, or put more on the board.
      if (
        S.current !== open ||
        b.inside !== way ||
        !still() ||
        laidOut().length + r.panes.length > mostOf(here().layout)
      ) {
        undo();
        return flash(`The board changed meanwhile, so ${no}.`);
      }
      const { panes, cables } = way ? placedIn(r, way) : r,
        tops = panes.filter((p) => !p.folder || !panes.some((x) => x.id === p.folder)),
        size = roomFor(tops),
        { into = null, ...middle } = spot(tops, size, r.from) || {},
        side = into ? b.layout.panes.filter((p) => p.folder === into) : laidOut().filter((p) => !p.folder);
      const free = roomsOf({ panes: side, cables: b.layout.cables }),
        at = landing(size.w, size.h, 'x' in middle ? { ...middle, free } : null);
      for (const p of panes) {
        p.x = snap(p.x + at.x - size.x);
        p.y = snap(p.y + at.y - size.y);
      }
      if (into) for (const p of tops) p.folder = into;
      const one = what.cards.length === 1 && what.name,
        count = Math.min(what.cards.length, tops.length), // some may be gone since they were copied
        cards = `${count} card${count === 1 ? '' : 's'}`;
      endUndo();
      endTrace();
      nameStep({ says: `${did} ${one ? `“${short(one)}”` : cards}` });
      b.layout.panes.push(...panes);
      b.layout.deck.push(...panes.map((p) => p.id));
      b.layout.cables.push(...cables);
      touch(b);
      sfx('make');
      for (const p of panes) showNew(p);
      settleAll();
      showEmpty();
      keepLive();
      drawCords();
      desk.video.refresh();
      flowSoon();
      desk.key.show();
      if (S.ai) {
        clearTimeout(desk.saveTimer);
        await flush().catch(() => {});
        desk.ai.refresh();
      }
      if (PHONE.matches) {
        desk.paneEls.get(tops[0].id)?.scrollIntoView({ block: 'center' });
        return tops.map((p) => p.id);
      }
      bringIn(roomFor(tops));
      if (chosen) {
        desk.selected.clear();
        for (const p of tops) desk.selected.add(p.id);
        showSelected();
      }
      offerUndo(panes, '', { pieces: notes, says: `${one ? short(one) : cards} ${did}` });
      return tops.map((p) => p.id);
    } finally {
      copying = false;
    }
  }

  // ---------- copy and paste ----------
  let copied = null, // { board, cards, name, text: what's on the computer's clipboard for it, or null when that couldn't be written }
    waiting = null; // a paste that was asked for by a key: { timer, at }
  const called = (what) => (what.name ? `“${short(what.name)}”` : `${what.cards.length} cards`);
  function copy(ids, byKey, linked = false) {
    ids = real(ids);
    if (!ids.length) return;
    const text = ids.map((id) => titleOf(paneById(id))).join('\n'),
      now = { board: here().id, cards: ids.map(ownId), name: ids.length === 1 ? text : '', text: null, linked };
    copied = now;
    navigator.clipboard?.writeText(text).then(
      () => {
        now.text = text;
      },
      () => {}, // then a paste goes by what's kept here
    );
    flash(
      byKey
        ? `${called(now)} copied`
        : linked
          ? `${called(now)} copied as linked. Paste it from the menu of any board’s empty space.`
          : `${called(now)} copied. Paste ${now.cards.length > 1 ? 'them' : 'it'} from the menu of any board’s empty space.`,
    );
  }
  async function paste(at) {
    if (!copied || copying || held()) return;
    await bring(copied, { did: 'pasted', chosen: true, spot: () => at });
  }
  /** In the menu of a card, or of several. */
  const clipItem = (ids) => ({
    label: ids.length > 1 ? `Copy these ${ids.length}, to paste anywhere` : 'Copy, to paste anywhere',
    icon: 'copy',
    key: `${desk.KEY}C`,
    onSelect: () => copy(ids),
  });
  /** In the menu of a board's empty space, for where it was pressed. */
  function pasteItem() {
    if (!copied) return null;
    const at = PHONE.matches ? null : toBoard(desk.pressedAt);
    return {
      fix: true,
      label: `Paste ${called(copied)}${copied.linked ? ' as a linked copy' : ''}`,
      icon: 'paste',
      key: `${desk.KEY}V`,
      disabled: S.offline,
      onSelect: () => paste(at),
    };
  }
  /** Ctrl or ⌘ with C or V on the board. ids: the cards it's about. at: where the mouse is on the board, or null. Answers whether it was for the cards. */
  function cardKeys(e, ids, at) {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.isComposing) return false;
    const key = e.key.toLowerCase();
    if (key === 'c') {
      if (!ids.length || String(getSelection())) return false; // words that are chosen are what's copied
      e.preventDefault();
      if (!e.repeat) copy(ids, true);
      return true;
    }
    if (key !== 'v' || !copied) return false;
    if (e.repeat) return true;
    // The browser says next what's on the clipboard. One that doesn't, since nothing here takes text, gets the cards.
    clearTimeout(waiting?.timer);
    waiting = { at, timer: setTimeout(() => pasteNow(), 150) };
    return true;
  }
  function pasteNow(text = null) {
    const { at, timer } = waiting;
    clearTimeout(timer);
    waiting = null;
    if (text === null || copied?.text == null || same(text, copied.text)) paste(at);
  }
  // Words chosen earlier are let go of by a press on a card's bar or on the board, which the browser leaves to the page here. Or the next copy would be of them.
  // Not by one in a chat or whatever else lies beside a card: Safari's engine would let go of what's chosen in its field too.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.button && e.target.closest?.('.stage') && !e.target.closest('.pane-body, .leaf'))
        getSelection().removeAllRanges();
    },
    true,
  );
  document.addEventListener('paste', (e) => {
    if (!waiting) return;
    e.preventDefault();
    pasteNow(e.clipboardData?.getData('text/plain') ?? '');
  });

  /** In a stack's menu: a copy that follows it (linking.js). */
  linking.start(desk);
  linking.copy = (id) => copy([id], false, true);

  return { copyItem, duplicate, clipItem, pasteItem, cardKeys };
}
