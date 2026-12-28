// Boards kept on a computer, and the copy of Hetu there. The server's side is in src/boards/kept.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { foldChain } from '../cords/patch.js';
import { tidy } from './folder.js';
import { api, OPEN } from '../shared/api.js';
import { SYSTEM, inPlace } from '../cards/system-rules.js';
import { fleeting } from './fleeting.js';
import { blankLayout } from './blank.js';
import { MAX_BOARDS } from './layout.js';
import { COPY_SAID, isCopy, onlyHere } from './home-words.js';
import { makeKeepSwitch } from './keep-switch.js';
import { makeCameBack } from './came-back.js';
import { modes } from '../settings/modes.js';

export function makeKeeping(desk) {
  const {
    PHONE,
    fill,
    el,
    iconButton,
    newId,
    S,
    dirty,
    board,
    endBehind,
    cacheSave,
    touch,
    flush,
    lookForChanges,
    deleted,
    setOffline,
    ui,
    render,
    styleBoard,
    hasTab,
    groupsNow,
    renderTabs,
    groupBoard,
    settings,
    endUndo,
    flash,
    heldBoard,
    didIt,
    showCards,
    goIn,
    showTrail,
    recenter,
    unfocus,
    held,
    usedOn,
  } = desk;
  // ---------- boards kept on a computer (src/boards/kept.js), and the copy of Hetu there that opens them without internet (home/) ----------
  const cameBack = makeCameBack(desk, (at) => when(at));
  /** In that copy: how old the open board is, and whether it was changed here. A press says more. */
  function showHome() {
    const c = S.home?.boards[S.current];
    ui.home.hidden = !S.home;
    cameBack.show();
    if (!S.home) return;
    const text = !c ? 'Only on this computer' : c.changed ? 'Changed on this computer' : `Copy from ${when(c.at)}`;
    if (ui.home.textContent !== text) ui.home.textContent = text;
  }
  const when = (at) => {
    const d = new Date(at),
      today = new Date().toDateString() === d.toDateString();
    return d.toLocaleString([], {
      ...(today ? {} : { month: 'short', day: 'numeric' }),
      hour: 'numeric',
      minute: '2-digit',
    });
  };
  function aboutCopy() {
    if (!ui.confirm.hidden) return closeConfirm();
    const b = board(),
      c = S.home.boards[b.id],
      r = ui.home.getBoundingClientRect(),
      said = el('p', { class: 'bad', role: 'alert', hidden: true });
    fill(
      ui.confirm,
      el(
        'p',
        {},
        !c
          ? onlyHere(S.home)
          : c.changed
            ? [
                'Your changes to ',
                el('b', {}, b.name),
                c.left
                  ? ' are only on this computer. The board isn’t kept here any more: this copy stays for your changes.'
                  : c.out
                    ? ' were left out on Hetu. They stay here until you drop them.'
                    : ' wait on Hetu for your yes, once there’s internet. Until then newer copies from Hetu wait here.',
              ]
            : [
                'This is Hetu’s copy of ',
                el('b', {}, b.name),
                ` from ${when(c.at)}. ${COPY_SAID} Timers and other starters are off here until you turn them on.`,
              ],
      ),
      ...S.home.trouble.map((t) => el('p', {}, t)),
      said,
      el(
        'div',
        { class: 'confirm-actions' },
        el('button', { type: 'button', class: 'quiet', onclick: closeConfirm }, 'Close'),
        c?.changed && !c.left
          ? el(
              'button',
              {
                type: 'button',
                class: 'danger',
                onclick: async (e) => {
                  const go = e.currentTarget;
                  go.disabled = true;
                  go.setAttribute('aria-busy', 'true');
                  clearTimeout(desk.saveTimer);
                  dirty.clear();
                  const a = await api('/desk/api/home/again', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ board: b.id }),
                  }).catch(() => null);
                  if (a?.ok) return location.reload();
                  go.disabled = false;
                  go.removeAttribute('aria-busy');
                  said.textContent =
                    (await a?.json().catch(() => null))?.error || 'That didn’t work. Try again in a moment.';
                  said.hidden = false;
                },
              },
              'Drop my changes',
            )
          : null,
      ),
    );
    ui.confirm.setAttribute('aria-label', c ? 'About this copy' : 'About this board');
    Object.assign(ui.confirm.style, {
      left: `${Math.max(8, Math.min(r.right - 288, window.innerWidth - 296))}px`,
      top: `${r.bottom + 8}px`,
    });
    ui.confirm.hidden = false;
    ui.confirm.querySelector('.quiet').focus();
  }
  const keepItems = makeKeepSwitch(desk, { S, api, flash, flush, dirty });
  /** Whether a board can be deleted, or closed: Hetu keeps the System board and the one beside the docs, and one of the person's own stays. */
  const canGo = (id) =>
    !isCopy(S.home) && id !== SYSTEM && id !== styleBoard()?.id && S.boards.filter((b) => b.id !== SYSTEM).length > 1;
  /** A small card under the board's tab: delete it, or keep it. Nothing moves in the bar while it's open. */
  function confirmDelete(id) {
    if (heldBoard(id)) return;
    if (S.ours?.[id]) return deleteBoard(id); // it's kept, so there's nothing to ask
    const b = S.boards.find((x) => x.id === id);
    const group = ui.tabs.querySelector('.tab-group') || ui.tabs.querySelector('[aria-current="page"]'); // in a folded group, what stands for it
    if (!b || !group) return;
    const r = group.getBoundingClientRect();
    fill(
      ui.confirm,
      el('p', {}, 'Delete ', el('b', {}, b.name), '? Its layout goes with it. The apps keep their data.'),
      usedOn(b.id) ? el('p', {}, `It’s a card on ${usedOn(b.id)}. That card stays, with nothing in it.`) : null,
      el(
        'div',
        { class: 'confirm-actions' },
        el('button', { type: 'button', class: 'quiet', onclick: closeConfirm }, 'Keep'),
        el('button', { type: 'button', class: 'danger', onclick: () => deleteBoard(id) }, 'Delete board'),
      ),
    );
    Object.assign(ui.confirm.style, {
      left: `${Math.max(8, Math.min(r.left, window.innerWidth - 300))}px`,
      top: `${Math.min(r.bottom + 8, window.innerHeight - 200)}px`,
    });
    ui.confirm.setAttribute('aria-label', 'Delete this board?');
    ui.confirm.hidden = false;
    ui.confirm.querySelector('.quiet').focus();
  }
  function closeConfirm() {
    if (ui.confirm) ui.confirm.hidden = true;
  }
  function switchBoard(id) {
    if (S.focused) unfocus();
    if (id === S.current) return goIn('');
    desk.wished?.close({ refocus: false });
    S.current = id;
    cacheSave();
    render();
    if (S.unseen?.delete(id) && !PHONE.matches) recenter();
    desk.tool?.refresh();
    desk.judge?.refresh();
    desk.agentSteps?.here?.moved();
    didIt('open');
  }
  /** Go to a board that was just made on the server, showing all of it. */
  /** fresh: the server just changed it. */
  async function openMade(id, fresh = false) {
    if (S.focused) unfocus();
    if (fresh || !S.boards.some((b) => b.id === id)) await lookForChanges();
    if (!S.boards.some((b) => b.id === id))
      return flash('That board can’t be opened just now. It may have been deleted.');
    switchBoard(id);
    if (!PHONE.matches) recenter();
  }
  /** group: the id of a group for it to be in. */
  function newBoard(group = '') {
    if (S.focused) unfocus();
    const position = Math.max(0, ...S.boards.map((b) => b.position)) + 1;
    const b = { id: newId('b'), name: `Board ${S.boards.length + 1}`, position, version: 0, layout: blankLayout() };
    S.boards.push(b);
    S.current = b.id;
    if (modes.on('play')) modes.open(b.id); // an empty board is there to be filled
    touch(b);
    render();
    if (group) {
      groupBoard(b.id, group);
      desk.tabs.fold(group, false);
    }
    renameBoard(b.id);
  }
  /** Move the chain a card is part of to a board of its own, and put one card in its place that runs it. */
  function fold(id) {
    if (held(id)) return;
    if (isCopy(S.home)) return flash('A chain is folded on Hetu itself, because it gets a board of its own.');
    if (S.boards.length >= MAX_BOARDS)
      return flash(`A folded chain gets a board of its own, and ${MAX_BOARDS} boards is the most.`);
    const b = board(),
      f = foldChain(b.layout, id, () => newId('p'));
    if (f.problem) return flash(f.problem);
    const position = Math.max(0, ...S.boards.map((x) => x.position)) + 1,
      first = f.inner.panes.find((p) => p.app === 'ai' && p.title);
    const names = new Set(S.boards.map((x) => x.name)),
      base = `Chain: ${first?.title || 'new'}`.slice(0, 50);
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    const inner = {
      id: newId('b'),
      name,
      position,
      version: 0,
      ...(b.ai ? { ai: structuredClone(b.ai) } : {}),
      layout: { ...blankLayout(), panes: f.inner.panes, deck: f.inner.panes.map((p) => p.id), cables: f.inner.cables },
    };
    const xs = f.inner.panes.map((p) => p.x),
      ys = f.inner.panes.map((p) => p.y),
      scale = 0.8;
    inner.layout.camera = { x: 48 - Math.min(...xs) * scale, y: 96 - Math.min(...ys) * scale, scale };
    S.boards.push(inner);
    Object.assign(b.layout, {
      panes: f.outer.panes,
      cables: f.outer.cables,
      deck: [...b.layout.deck.filter((x) => !f.ids.has(x)), f.card.id],
    });
    Object.assign(f.card, { board: inner.id, title: name });
    for (const p of f.inner.panes) delete p.folder; // a folder stays on this board
    tidy(b.layout);
    // The chain's own board is saved first, so the card never points at nothing.
    dirty.delete(b.id);
    touch(inner);
    touch(b);
    render();
  }
  function renameBoard(id) {
    if (heldBoard(id)) return;
    const b = S.boards.find((x) => x.id === id);
    const tab =
      id === board().id
        ? id === SYSTEM && !PHONE.matches
          ? ui.system
          : ui.tabs.querySelector('[aria-current="page"]')
        : ui.trail.querySelector('b');
    if (!b || !tab) return;
    const input = el('input', { class: 'tab-input', value: b.name, 'aria-label': 'Board name', maxlength: '60' });
    let over = false;
    const done = (keep) => {
      if (over) return;
      over = true;
      if (keep && input.value.trim()) {
        b.name = input.value.trim();
        touch(b);
        showCards(b);
      }
      renderTabs();
      showTrail();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => done(true));
    tab.replaceWith(input);
    input.select();
  }
  async function deleteBoard(id) {
    const b = S.boards.find((x) => x.id === id);
    if (!b || !canGo(id)) return;
    closeConfirm();
    const ours = !!S.ours?.[id];
    if (ours) {
      clearTimeout(desk.saveTimer);
      await flush().catch(() => {});
      if (dirty.has(id)) return flash('Couldn’t close the board just now. Try again when you’re online.');
    } // it's kept as it is here
    const r = await api(`/desk/api/boards/${encodeURIComponent(b.id)}`, { method: 'DELETE' }).catch(() => null);
    if (!r || (!r.ok && r.status !== 404)) {
      renderTabs();
      const note = ui.bar.querySelector('.offline-note');
      note.textContent =
        (r?.status === 400 && (await r.json().catch(() => null))?.error) ||
        'Couldn’t delete the board just now. Try again when you’re online.';
      document.body.classList.add('offline');
      setTimeout(() => {
        note.textContent = 'Offline. Changes save when you’re back.';
        setOffline(S.offline);
      }, 5000);
      return;
    }
    const said = await r.json().catch(() => null),
      closed = !!said?.closed;
    dirty.delete(b.id);
    deleted.add(b.id);
    endBehind([b.id]);
    if (said?.ours) S.ours = said.ours;
    if (!closed && groupsNow().some((g) => g.boards.includes(b.id))) groupBoard(b.id, '', '');
    const i = S.boards.indexOf(b);
    S.boards.splice(i, 1);
    if (S.current === b.id)
      S.current = (S.boards.slice(0, i).findLast(hasTab) || S.boards.find(hasTab) || S.boards[0]).id;
    cacheSave();
    render();
    if (closed) {
      desk.tabs.shut();
      (said.first ? tellOurs : saidClosed)(b, said.closed);
    }
  }
  /** Put one of the boards that come with Hetu (src/boards/ours.js) on the desk and go to it: as it was left, or new. fresh: a new one in place of theirs. Answers what went wrong, or ''. */
  async function openOurs(key, { fresh = false } = {}) {
    if (S.offline) return 'You seem to be offline.';
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {});
    const r = await api(`/desk/api/ours/${key}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fresh }),
      }).catch(() => null),
      j = await r?.json().catch(() => null);
    if (!r?.ok || !j?.board) return j?.error || 'That didn’t work. Try again in a moment.';
    if (S.focused) unfocus();
    if (j.gone) {
      dirty.delete(j.gone);
      deleted.add(j.gone);
      endBehind([j.gone]);
      S.boards = S.boards.filter((b) => b.id !== j.gone);
    }
    S.made = j.made || S.made;
    S.ours = j.ours;
    deleted.delete(j.board.id);
    if (!S.boards.some((b) => b.id === j.board.id)) {
      S.boards.push({ ...j.board, base: structuredClone(j.board.layout) });
      S.boards.sort(inPlace);
      desk.steps.know(j.board);
    }
    ui.ourTip?.remove();
    S.current = j.board.id;
    cacheSave();
    render();
    if (j.fresh && !PHONE.matches) recenter();
    return '';
  }
  const OURS_AT = OPEN ? 'the Hetu menu' : 'Settings'; // where a closed one waits: signed out there are no Settings
  const OURS_PAGE = 'Hetu’s boards';
  /** The first time someone closes one: where it is now. It stays until it's pressed away, beside the button that leads to Settings. */
  function tellOurs(b) {
    const gone = () => {
      ui.ourTip?.remove();
      ui.ourTip = null;
    };
    gone();
    endUndo();
    const go = el(
      'button',
      {
        type: 'button',
        class: 'go',
        onclick: () => {
          gone();
          if (OPEN) ui.menuButton.click();
          else settings({ at: OURS_PAGE });
        },
      },
      'Show me',
    );
    ui.ourTip = el(
      'div',
      {
        class: 'confirm our-tip',
        role: 'dialog',
        'aria-label': 'Where the board is now',
        onkeydown: (e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            gone();
          }
        },
      },
      el('p', {}, el('b', {}, b.name), ' is closed, not deleted.'),
      el(
        'p',
        {},
        `Get it back any time in ${OURS_AT}`,
        ...(OPEN ? [] : [', under ', el('b', {}, OURS_PAGE)]),
        '. It comes back as you left it.',
      ),
      el(
        'div',
        { class: 'confirm-actions' },
        el(
          'button',
          {
            type: 'button',
            class: 'quiet',
            onclick: () => {
              gone();
              ui.menuButton.focus();
            },
          },
          'Got it',
        ),
        go,
      ),
    );
    const at = ui.menuButton.getBoundingClientRect();
    Object.assign(ui.ourTip.style, { left: `${Math.max(8, at.left)}px`, top: `${at.bottom + 8}px` });
    document.body.append(ui.ourTip);
    go.focus({ preventScroll: true });
  }
  /** …and the times after that. */
  function saidClosed(b, key) {
    if (PHONE.matches) return flash(`${b.name} is closed. It’s in ${OURS_AT}${OPEN ? '' : `, under ${OURS_PAGE}`}.`);
    endUndo();
    fill(
      ui.undo,
      el('span', { role: 'status' }, `Closed “${b.name}”. It’s in ${OURS_AT}.`),
      iconButton('undo', 'Bring it back', async () => {
        ui.undo.hidden = true;
        const no = await openOurs(key);
        if (no) flash(no);
      }),
    );
    ui.undo.hidden = false;
    fleeting(ui.undo, 8000, () => {
      if (!desk.undoIds.length) ui.undo.hidden = true;
    });
  }

  return {
    showHome,
    when,
    aboutCopy,
    keepItems,
    canGo,
    confirmDelete,
    closeConfirm,
    switchBoard,
    openMade,
    newBoard,
    fold,
    renameBoard,
    openOurs,
  };
}
