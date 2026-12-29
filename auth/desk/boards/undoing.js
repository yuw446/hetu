// Undo and redo on the desk: keeping the steps, taking one, and showing what it changed. The rules are in undo.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { portsOf, refusal } from '../cords/patch.js';
import { GRID, roomOf } from './space.js';
import { isFolder, coverOf, frameOf, OUT } from './folder.js';
import { OPEN } from '../shared/api.js';
import { mostOf } from './grow-rules.js';
import { goesRound, isBoardCard, isUnder, ownId } from './nest.js';
import { fleeting } from './fleeting.js';
import { asksFor, difference, inWords, makeSteps, takeBack, short } from './undo.js';
import { wordsOf } from './written.js';
import { onlyUse, setsWords } from './fixed.js';
import { makePasting } from './pasting.js';
import { makeCardSteps } from './card-steps.js';

export function makeUndoing(desk) {
  const {
    showTheme,
    PHONE,
    fill,
    el,
    iconButton,
    S,
    dirty,
    board,
    its,
    cacheSave,
    soil,
    gather,
    refresh,
    flushSoon,
    flush,
    ui,
    renderTabs,
    tabStep,
    takeTabStep,
    saidBack,
    endUndo,
    flash,
    redraw,
    heldBoard,
    keyOff,
    keepLive,
    flowSoon,
    showCards,
    clearSelected,
    flyTo,
    openPart,
    isFixed,
    homeOf,
    paneById,
    boardWith,
  } = desk;
  // ---------- undo and redo (undo.js has the rules) ----------
  const nameStep = (what) => {
    desk.stepIs = what;
  };
  const soiled = new Set(); // the boards that may have changed since steps were last looked for
  /** Where the steps wait while the page loads again: in this tab only. */
  function keepSteps() {
    const at = `${OPEN ? 'hetu-open' : S.home ? 'hetu-home' : 'hetu-desk'}:steps:${S.email}`;
    desk.steps = makeSteps({
      hides: (id) => !!desk.sensitive?.is(id),
      keep: {
        get: () => sessionStorage.getItem(at),
        set: (text) => {
          try {
            sessionStorage.setItem(at, text);
          } catch {}
        },
      },
    });
    // What a custom card just saved belongs to the press before this one, also when this one is on the desk.
    const { pressed } = desk.steps;
    desk.steps.pressed = () => {
      cardSteps.settle();
      pressed();
    };
    for (const b of S.boards) desk.steps.know(b);
  }
  /** The boards whose cards are laid out now. */
  const boardsHere = () => {
    const s = board();
    return new Set(
      s ? [...s.parts].filter(([way]) => way === s.inside || isUnder(way, s.inside)).map(([, p]) => p.board) : [],
    );
  };
  const cardOn = (parts) => (id) => {
    const own = ownId(id);
    for (const { d } of parts) for (const p of [...d.added, ...d.gone]) if (p.id === own) return desk.titleOf(p);
    const p = boardWith(own)?.layout.panes.find((x) => x.id === own);
    return p ? desk.titleOf(p) : 'a card';
  };
  /** Something changed: if it was them, it's a step. */
  function noteStep() {
    if (!desk.steps) return;
    const all = [...soiled].map(its).filter(Boolean);
    soiled.clear();
    if (desk.others) for (const b of all) desk.steps.know(b);
    else if (desk.steps.note(all, (parts) => inWords(parts[0].d, cardOn(parts)), desk.stepIs || {})) desk.stepIs = null;
    showSteps();
  }
  /**
   * They changed what's in a card, which the board holds nothing of: it's a step too. was, now: what the card held, field by field, of which only
   * what differs is kept; with whole, they're kept as they are. says: 'wrote in', and the card's name comes after it. about: more to keep with it.
   */
  function wrote(
    id,
    kind,
    was,
    now,
    says,
    { typing = false, held = false, whole = false, keep: own = null, about = {} } = {},
  ) {
    if (!desk.steps || !paneById(id)) return;
    noteStep();
    if (!typing) desk.typedIn = null; // what was typed for it is in, so the field has nothing of its own to take back
    const keep =
      own ||
      (whole
        ? undefined
        : (a, b) => {
            const words = wordsOf(a, b);
            return words && { words };
          });
    if (
      desk.steps.wrote(
        { ...about, board: homeOf(id), card: ownId(id), kind },
        was,
        now,
        `${says} “${short(desk.titleOf(paneById(id)))}”`,
        { typing, held, keep },
      )
    )
      showSteps();
  }
  /** The card's own button took it back. */
  const unwrote = (n) => {
    desk.steps?.drop(n);
    showSteps();
  };
  /** Who puts it back, by the kind of a step's words: rewrite(card, words, by). It answers { now: what does it again }, { changed: true } when somebody changed it since, or { error }. */
  const REWRITES = {
    ask: () => desk.ai.come(),
    shot: () => desk.shot.come(),
    style: () => desk.style.come(),
    rows: () => desk.records.come(),
    tasks: () => desk.tasks.come(),
    garden: () => desk.garden.come(),
    paste: () => pasting,
    saved: () => cardSteps,
    note: async () => {
      const m = await desk.notes.come();
      return { rewrite: (id, words) => m.rewriteNote(words) };
    },
  };
  /** The card on the page that a step's words are in. */
  const cardOf = (words) =>
    words && board().layout.panes.find((p) => ownId(p.id) === words.card && homeOf(p.id) === words.board);
  /** Where they last typed since the field got the focus or a step was taken: its own undo has something to take back there. */
  function ownUndo(field, again) {
    const id = field.closest('.pane')?.dataset.id;
    return desk.typedIn === field || !id || cardOf(desk.steps?.top(boardsHere(), again)?.words)?.id !== id;
  }
  /** A change that an agent or a tour makes on this page. */
  function notHers(change) {
    noteStep();
    desk.others = true;
    try {
      change();
    } finally {
      desk.others = false;
    }
  }
  function showSteps() {
    if (!desk.steps || !ui.back) return;
    cardSteps.show();
    const all = boardsHere();
    for (const [b, again, name] of [
      [ui.back, false, 'Undo'],
      [ui.again, true, 'Redo'],
    ]) {
      const s = tabStep(again) || desk.steps.top(all, again),
        says = s ? `${name}: ${s.says}` : `Nothing to ${name.toLowerCase()}`;
      b.disabled = !s;
      b.setAttribute('aria-label', says);
      b.title = s ? `${says} (Ctrl or ⌘${again ? ', Shift' : ''} and Z)` : says;
    }
  }
  /** The same two on the phone, in the board's menu and its settings: it has no zoom buttons to stand beside. */
  const stepItems = () =>
    !desk.steps
      ? []
      : [
          [false, 'Undo'],
          [true, 'Redo'],
        ].map(([again, name]) => {
          const s = tabStep(again) || desk.steps.top(boardsHere(), again);
          return s ? { label: `${name}: ${s.says}`, icon: name.toLowerCase(), onSelect: () => takeStep(again) } : null;
        });
  /** Whether typing goes here, where undo is the field's own. A slider or a tick has none. */
  const typesIn = (node) =>
    !!node?.closest?.(
      'input:not([type="range"], [type="checkbox"], [type="radio"], [type="color"], [type="button"]), textarea, [contenteditable]:not([contenteditable="false"])',
    );
  /** Whether the newest step made just these cards. */
  const isNewest = (panes) => {
    const d = panes.length ? desk.steps.top(boardsHere())?.parts.flatMap((p) => p.d.added.map((x) => x.id)) : null;
    return !!d && d.length >= panes.length && panes.every((p) => d.includes(ownId(p.id)));
  };
  const NOT = {
    worked: 'Those cards were changed on their other board since, so they stay there.',
    far: 'The other board isn’t here any more.',
    moved: 'Those cards are on another board now, so this can’t be taken back here.',
    room: 'The board is full, so they don’t all fit any more. Add a card, and it asks to make room.',
  };
  /** Why a card that was closed can't come back. */
  function noWayBack(p, id, step) {
    // On the board that this same step takes it off, it's on its way.
    if (
      S.boards.some(
        (b) =>
          b.id !== id &&
          b.layout.panes.some((x) => x.id === p.id) &&
          !(step.far && step.parts.some((s) => s.id === b.id && s.d.added.some((x) => x.id === p.id))),
      )
    )
      return 'moved';
    if (p.app === 'made' && !S.made.some((m) => m.id === p.made)) return 'gone';
    return isBoardCard(p) && (!its(p.board) || goesRound(S.boards, id, p.board)) ? 'gone' : '';
  }
  /** Whether a cord that was pulled can be plugged in again: into a single inlet only while that's free. */
  const mayPlug = (l, c) =>
    !refusal(l, c) &&
    !desk.outOfReach(l, c) &&
    !(
      portsOf(l.panes.find((p) => p.id === c.to)).in.find((x) => x.name === c.in)?.single &&
      l.cables.some((x) => x.to === c.to && x.in === c.in)
    );
  const MOST_WAIT = 3, // so that ⌘Z held down doesn't go on long after it's let go
    pressed = []; // Undo and Redo pressed while a card's words were on their way to the server: they come after
  let writing = false;
  /** Take back the last thing they did here, or do it again. pieces: notes made with the cards that go, still empty, which go too. of: only what's about this card (card-undo.js). */
  async function takeStep(again, pieces = [], card = false, of = '') {
    const away = () => S.focused && S.focused.id !== of,
      next = () => (of ? cardSteps.top(of, again) : desk.steps.top(boardsHere(), again));
    cardSteps.settle();
    if (desk.stepping) return void (writing && pressed.length < MOST_WAIT && pressed.push([again, pieces, card, of]));
    if (away() || desk.beside?.on() || document.body.classList.contains('dragging')) return;
    noteStep();
    const tab = !card && !desk.tabs.carrying() && tabStep(again);
    if (tab) return takeTabStep(tab, again);
    desk.stepping = true;
    try {
      for (;;) {
        if (desk.stage && !S.focused) gather(desk.stage, false); // one that fills the window isn't where it stands
        noteStep();
        const s = next();
        if (!s) return;
        if (s.far && s.parts.some((x) => !its(x.id))) {
          desk.steps.took(s, null);
          showSteps();
          return flash(NOT.far);
        }
        for (const { id, d } of s.parts)
          if ([...asksFor(d)].some((x) => desk.sensitive.is(x)) && !(await desk.sensitive.unlock(id))) return;
        if (s.words && desk.sensitive.is(s.words.card) && !(await desk.sensitive.unlock(s.words.board))) return;
        if (next() !== s || away()) return;
        const shut =
          s.parts.find((x) => isFixed(x.id) && !onlyUse(x.d))?.id ||
          (s.words && isFixed(s.words.board) && setsWords(s.words) && s.words.board);
        if (shut) return void heldBoard(shut);
        // What was written goes first: a placeholder's inlet has to be there before its cord is.
        const before = new Map(
            s.parts.map(({ id }) => [id, structuredClone({ name: its(id).name, layout: its(id).layout })]),
          ),
          card = cardOf(s.words);
        let words = null,
          less = 0;
        if (s.words) {
          writing = true;
          const r = card
            ? await (await REWRITES[s.words.kind]()).rewrite(card.id, s.words, (change) => notHers(change))
            : { changed: true };
          writing = false;
          if (r.error || r.changed) pressed.length = 0; // they hear of it first
          desk.typedIn = null;
          if (r.error) return flash(`Not ${again ? 'redone' : 'undone'}: ${s.says}. ${r.error}`);
          if (r.changed) {
            desk.steps.took(s, null);
            showSteps();
            return flash(
              `Not ${again ? 'redone' : 'undone'}: ${s.says}. It was changed since, by a card, an agent or on another device.`,
            );
          }
          words = r.now;
          less = r.kept || 0;
          if (next() !== s) return showSteps(); // they did something else meanwhile
          if (desk.stage && !S.focused) gather(desk.stage, false); // one that fills the window isn't where it stands
        }
        const got = s.parts.map(({ id, d }) => ({
          b: its(id),
          r: takeBack(d, its(id), { room: mostOf(its(id).layout), back: (p) => noWayBack(p, id, s), may: mayPlug }),
        }));
        if (s.far) {
          // A card is on one board or the other. The one that gets them is saved first, so they're never on none.
          const on = got.flatMap((x) => x.r.doc.layout.panes.map((p) => p.id));
          if (new Set(on).size < on.length && !got.some((x) => x.r.blocked)) got[0].r.blocked = 'worked';
          got.sort(
            (x, y) =>
              s.parts.find((p) => p.id === y.b.id).d.gone.length - s.parts.find((p) => p.id === x.b.id).d.gone.length,
          );
        }
        const no = got.find((x) => x.r.blocked),
          kept = got.reduce((n, x) => n + x.r.kept, less),
          parts = got.flatMap(({ b, r }) => {
            const d = no ? null : difference(before.get(b.id), r.doc);
            return d ? [{ id: b.id, d }] : [];
          });
        if (words && !parts.length) {
          desk.steps.took(s, { ...s, words, parts: [] });
          if (kept) flash('Some of it was changed since, so that part stays as it is.');
          else saidStep(`${again ? 'Redone' : 'Undone'}: ${s.says}`, again);
          if (!PHONE.matches && !S.focused && !partInView(cardOf(words)))
            flyTo([coverOf(board().layout, card)?.id || card.id]);
          return showSteps();
        }
        if (!parts.length) {
          desk.steps.took(s, null);
          showSteps();
          if (!no && !kept) continue; // it's like that already, so on to the one before
          return flash(
            no
              ? NOT[no.r.blocked]
              : `Not ${again ? 'redone' : 'undone'}: ${s.says}. That was changed since, by an agent or on another device.`,
          );
        }
        await showStep(words ? { ...s, words, from: s } : s, got, parts, again, pieces);
        if (kept) flash('Some of it was changed since, so that part stays as it is.');
        return;
      }
    } catch (e) {
      pressed.length = 0;
      throw e;
    } finally {
      desk.stepping = writing = false;
      const then = pressed.shift();
      if (then) takeStep(...then);
    }
  }
  /** Put a step on the board, and say so. */
  async function showStep(s, got, parts, again, pieces) {
    endUndo();
    clearSelected();
    desk.endTrace();
    ui.tidied.hidden = true;
    const cam = { ...board().layout.camera },
      l = board().layout,
      goes = new Set(parts.flatMap((p) => p.d.gone.map((x) => `${p.id} ${x.id}`))),
      out = l.panes.filter((p) => p.id !== OUT && goes.has(`${homeOf(p.id)} ${ownId(p.id)}`));
    for (const p of out) {
      if (p.app === 'browser') desk.page.remove(p.id);
      if (p.app === 'file' && desk.filed.here) desk.filed.gone(p.id);
    }
    keyOff(
      l.cables.filter((c) =>
        parts.some((p) =>
          p.d.pulled.some((x) => ownId(c.from) === x.from && ownId(c.to) === x.to && c.out === x.out && c.in === x.in),
        ),
      ),
    );
    if (s.far) for (const { b } of got) dirty.delete(b.id); // in this order
    for (const { b, r } of got) {
      const { camera } = b.layout;
      b.layout = { ...r.doc.layout, camera };
      b.name = r.doc.name;
      soil(b.id);
      desk.steps.know(b);
    }
    soiled.clear();
    const { cam: at, from = s, ...rest } = s;
    if (s.back)
      desk.steps.did({ parts, says: s.says }); // it's no step taken back, but a new one (bringBack)
    else desk.steps.took(from, { ...rest, parts, ...(at ? { cam } : {}), ...(pieces.length ? { notes: pieces } : {}) });
    // What a card had beside the board (its prompt, rows, patch) comes from the server, which gives it once the board has the card again.
    const back = parts.some((p) => p.d.added.length);
    cacheSave();
    if (back) {
      clearTimeout(desk.saveTimer);
      await Promise.race([flush().catch(() => {}), new Promise((go) => setTimeout(go, 2500))]);
    }
    if (again && s.notes) await openPart('notes/notes.js', (m) => Promise.all(s.notes.map(m.unbinNote)));
    for (const id of pieces) openPart('notes/notes.js', (m) => m.binNote(id));
    refresh('mine');
    const mine = (p) => parts.some((x) => x.id === homeOf(p.id)) && p.id !== OUT,
      own = (p, set) => got.some(({ b, r }) => b.id === homeOf(p.id) && r[set].has(ownId(p.id)));
    for (const p of [...board().layout.panes])
      if (mine(p) && own(p, 'redraw') && !isFolder(p) && desk.paneEls.has(p.id)) redraw(p);
    desk.drawCords();
    desk.video.refresh();
    flowSoon();
    keepLive();
    desk.key.show();
    if (S.ai && back) desk.ai.refresh();
    if (parts.some((p) => p.d.name || p.d.look.length || [...p.d.added, ...p.d.gone].some(isBoardCard))) {
      renderTabs();
      showTheme();
      for (const { id } of parts) showCards(its(id));
    }
    if (dirty.size) flushSoon();
    if (s.tidy && !again) desk.keepBefore(s.tidy, null);
    // Show it, when it's out of sight.
    const ids = board()
      .layout.panes.filter((p) => mine(p) && own(p, 'ids'))
      .map((p) => coverOf(board().layout, p)?.id || p.id)
      .filter((id, i, all) => all.indexOf(id) === i);
    if (!PHONE.matches) {
      if (at) desk.glide(new Map(), () => at);
      else if (ids.length && !ids.some((id) => partInView(paneById(id)))) flyTo(ids);
    } else if (ids.length)
      desk.paneEls.get(ids[0])?.scrollIntoView({ block: 'center', behavior: desk.STILL.matches ? 'auto' : 'smooth' });
    const off =
      !again &&
      parts.some((p) => p.d.added.some((x) => s.parts.some((y) => y.d.gone.some((g) => g.id === x.id && g.was))));
    if (s.back) saidBack(s, off);
    else saidStep(`${again ? 'Redone' : 'Undone'}: ${s.says}${off ? '. It’s off' : ''}`, again);
    showSteps();
  }
  const partInView = (p) => {
    const l = board().layout,
      { x, y, w, h } = p.open ? frameOf(l, p.id) : roomOf(p),
      cam = l.camera,
      r = ui.stage.getBoundingClientRect(),
      a = x * cam.scale + cam.x,
      b = y * cam.scale + cam.y;
    return a < r.width - GRID && b < r.height - GRID && a + w * cam.scale > GRID && b + h * cam.scale > GRID;
  };
  /** Say what was taken back, with the way to change their mind. */
  function saidStep(text, again, back = () => takeStep(!again)) {
    if (PHONE.matches) return flash(text);
    endUndo();
    fill(
      ui.undo,
      el('span', { role: 'status' }, text),
      again
        ? iconButton('undo', 'Undo it again', back)
        : iconButton('redo', 'Do it again (Ctrl or ⌘, Shift and Z)', back),
    );
    ui.undo.hidden = false;
    fleeting(ui.undo, 5000, () => {
      if (!desk.undoIds.length) ui.undo.hidden = true;
    }); // a card made meanwhile has its own there now
  }

  const pasting = makePasting(desk, { nameStep, noteStep, wrote, takeStep }),
    cardSteps = makeCardSteps(desk, { wrote, takeStep, boardsHere, showSteps, saidStep });

  return {
    settingsItems: pasting.settingsItems,
    cardSteps,
    nameStep,
    soiled,
    keepSteps,
    boardsHere,
    noteStep,
    wrote,
    unwrote,
    ownUndo,
    notHers,
    showSteps,
    stepItems,
    typesIn,
    isNewest,
    NOT,
    noWayBack,
    mayPlug,
    takeStep,
    showStep,
    saidStep,
  };
}
