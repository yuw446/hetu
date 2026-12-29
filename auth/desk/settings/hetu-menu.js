// The Hetu menu and the windows it opens: closed cards, versions, boards from a file, feedback, API keys and Settings.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { firstLook } from '../boards/camera.js';
import { sameCord, setOff, eventFor } from '../cords/patch.js';
import { roomOf } from '../boards/space.js';
import { isFolder, roomsOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { rowsIn } from '../shared/by-keys.js';
import { api, OPEN } from '../shared/api.js';
import { accessTab } from '../custom/access-tab.js';
import { makeLinks } from '../custom/access-links.js';
import { makeBoardRules } from '../custom/access-board.js';
import { openName } from '../agents/uses.js';
import { inPlace } from '../cards/system-rules.js';
import { typeIcon, colourCss } from '../cards/dress.js';
import { MOST, quickOn } from '../boards/ring.js';
import { TOP } from '../boards/grow-rules.js';
import { peekRow } from '../boards/bar-peek.js';
import { grows } from '../boards/growing.js';
import { blankLayout } from '../boards/blank.js';
import { MAX_BOARDS } from '../boards/layout.js';
import { isBoardCard } from '../boards/nest.js';
import { FACES, USERS, USERS_ABOUT } from '../agents/user-levels.js';
import { givenLines } from '../boards/given-lines.js';
import { fleeting } from '../boards/fleeting.js';
import { openMenu } from '../shared/menu.js';
import { difference, takeBack, short } from '../boards/undo.js';
import { differenceOf } from '../boards/closed-step.js';
import { modes } from './modes.js';
import { modePick } from './mode-pick.js';
import { vouchAsks, wearVouch } from './vouch-dot.js';
import { profilePick } from './profile-pick.js';
import { safe } from './safe.js';
import { makeMenuSays } from './menu-says.js';
import { apartRow } from '../custom/apart.js';
import { get } from '../shared/parts.js';
import * as newer from '../custom/newer.js';
import { makeGoesOut } from './goes-out.js';

export function makeHetuMenu(desk) {
  const {
    VIDEO_W,
    VIDEO_H,
    accentFor,
    takesItem,
    iconOf,
    accentOf,
    badge,
    labelFor,
    PHONE,
    fill,
    el,
    iconButton,
    trouble,
    cardKind,
    newId,
    S,
    dirty,
    board,
    its,
    here,
    cacheSave,
    touch,
    gather,
    flush,
    ui,
    render,
    styleBoard,
    openStyle,
    setTabs,
    tabFolds,
    closeConfirm,
    switchBoard,
    openOurs,
    setMarks,
    setStrong,
    setCalm,
    setLoad,
    setDraws,
    setLook,
    setScheme,
    setStable,
    setEdge,
    setSee,
    setQuick,
    setQuickMenu,
    setDevMode,
    setMode,
    inMode,
    quickKinds,
    offerUndo,
    endUndo,
    noteStep,
    noWayBack,
    takeStep,
    showStep,
    flash,
    addPane,
    missing,
    redraw,
    keysChanged,
    keepLive,
    cameraMoved,
    recenter,
    unfocus,
    calm,
    stable,
    edgeOn,
    pickKinds,
    mayPlug,
    inView,
    openPart,
    isFixed,
    fixed,
    held,
    paneById,
    connectAi,
    mayDev,
  } = desk;
  const { sayShared, sayOffline } = makeMenuSays({ el, fill, ui, S, closeConfirm });
  // ---------- menu ----------
  const inWork = () => S.profile === 'work'; // it has boards and settings so far (IN_WORK in src/people/profiles.js)
  const sharedWithMe = () =>
    openPart('friends/with-me.js', (m) => m.openWithMe({ el, fill, iconButton }, { list: () => S.shared || [] }));
  /** byKeys: opened by Enter or Space, so its first row gets the keys. */
  function toggleMenu(open = ui.menu.hidden, byKeys = false) {
    if (!open && ui.menu.contains(document.activeElement)) ui.menuButton.focus(); // before it's hidden, or the keys would have no place
    ui.menu.hidden = !open;
    ui.menuButton.setAttribute('aria-expanded', String(open));
    if (open) {
      renderMenu();
      desk.togglePanel(false);
      if (byKeys) rowsIn(ui.menu)[0]?.focus();
    }
  }
  /** The open board's older versions (history.js). */
  async function openVersions(restore) {
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {});
    const b = here();
    openPart('boards/history.js', (m) =>
      m.openHistory({
        el,
        fill,
        icon,
        iconButton,
        openMenu,
        board: b,
        restore,
        saved: async () => {
          await flush();
          return !dirty.has(b.id);
        },
        nameOf: desk.titleOf,
        badgeOf: (p) => el('span', { class: 'badge', style: { color: accentOf(p) } }, icon(iconOf(p))),
        wentBack: (now) => {
          dirty.delete(b.id);
          Object.assign(b, { ai: undefined }, now, { base: structuredClone(now.layout) });
          desk.steps.forget(b.id);
          desk.steps.know(b);
          cacheSave();
          render();
        },
      }),
    );
  }
  /** "This board" (board-cards.js). tab: 'users', what each user may do there (board-users.js; at: the AI to open), 'access', what each card asks for and what was allowed (access.js), or 'closed', the cards that were closed on it, to bring back
   *  (closed.js). at: the card to open in Access. */
  let cardsOpen = null,
    opensAccess = null; // the window, while it's there; the board that was just installed, whose cards may ask at once
  async function openCards(tab, restore, at = '') {
    if (cardsOpen || OPEN) return;
    const b = here(),
      badgeOf = (p) => el('span', { class: 'badge', style: { color: accentOf(p) } }, icon(iconOf(p))),
      kindOf = (p) => (p.app === 'made' ? 'Custom card' : isBoardCard(p) ? 'Board' : labelFor(p.app)),
      use = { el, fill, icon, iconButton, badgeOf, kindOf, board: b };
    openPart('boards/board-cards.js', async (m) => {
      const [{ accessPart }, { closedCards }, { usersPart }, about] = await Promise.all([
        get('custom/access.js'),
        get('boards/closed.js'),
        get('agents/board-users.js'),
        desk.made.come(),
      ]);
      if (cardsOpen || here().id !== b.id) return;
      const access = accessTab(accessPart, {
        ...{ use, at, made: about, links, asks: waiting },
        panes: () => board().layout.panes,
        boards: () => S.boards,
        nameOf: (id) => {
          const p = paneById(id);
          return openName(S.boards, id) || (p ? desk.nameOn(p) : 'A card');
        },
      });
      const users = {
        id: 'users',
        name: USERS,
        about: USERS_ABOUT,
        make: (frame) =>
          usersPart(frame, { ...use, user: tab === 'users' ? at : '', face: (kind) => FACES[kind] || FACES.other }),
      };
      const closed = {
        id: 'closed',
        name: 'Closed',
        about:
          'Cards you close wait here, only for this board, until you bring them back or delete them. A board keeps the last 100 you closed, and the last 100 that Claude closed.',
        make: (frame) =>
          closedCards(frame, {
            ...use,
            nameOf: desk.titleOf,
            saved: async () => {
              clearTimeout(desk.saveTimer);
              await flush().catch(() => {});
            },
            nameById: (id) => {
              const p = its(b.id)?.layout.panes.find((x) => x.id === id);
              return p ? desk.titleOf(p) : 'a card that’s gone';
            },
            map: (p) => {
              const l = its(b.id).layout;
              return { rooms: roomsOf(l), spot: roomOf({ ...p, collapsed: false }) };
            },
            plan: (rows) => {
              const { no, r } = comeBack(b.id, rows),
                cords = differenceOf(rows).pulled;
              return { no, cords: cords.map((c) => ({ ...c, ok: r.doc.layout.cables.some((x) => sameCord(x, c)) })) };
            },
            back: (rows) => bringBack(b.id, rows),
            mayForget: async (rows) => !rows.some((x) => desk.sensitive.is(x.pane.id)) || desk.sensitive.unlock(b.id),
          }),
      };
      cardsOpen = m.openBoardCards({
        el,
        fill,
        iconButton,
        board: b,
        restore,
        tab,
        tabs: S.home ? [access] : [...(S.ais ? [users] : []), access, closed],
      });
      cardsOpen.dialog.addEventListener('close', () => {
        cardsOpen = null;
      });
    });
  }
  const openClosed = (restore) => openCards('closed', restore),
    openAccess = (restore, at) => openCards('access', restore, at);
  const links = makeLinks({
    panes: () => board().layout.panes,
    state: (id) => (desk.ai.here ? desk.ai.state(id) : undefined),
    fresh: () => desk.ai.refresh(),
    show: (id) => desk.showCard(id),
    changed: () => showAsked(),
    rules: makeBoardRules({
      here: () => here().id,
      boards: () => S.boards,
      changed: () => Promise.all([desk.made.sitesChanged?.(), desk.ai.refresh()]),
    }),
  });
  addEventListener('hetu:cards', links.look);
  const waiting = () => (desk.made.here?.count() || 0) + links.count();
  /** What waits for a yes, or what was allowed, has changed (made.js, access-links.js). Only a board they just installed opens Access by itself, and only once. */
  function showAsked() {
    const n = waiting();
    ui.access.classList.toggle('some', n > 0);
    fill(
      ui.access,
      icon('shield'),
      n ? el('span', { class: 'count', 'aria-hidden': 'true' }, n > 9 ? '9+' : String(n)) : null,
    );
    const says = n ? `Access: ${n} card${n === 1 ? ' waits' : 's wait'} for your yes` : 'Access';
    ui.access.title = says;
    ui.access.setAttribute('aria-label', says);
    cardsOpen?.changed();
    if (n && opensAccess === here().id && !document.querySelector('dialog[open]')) {
      opensAccess = null;
      openAccess(ui.access);
    }
  }
  /** A board as it would be with these on it: { d, r, no }, no being why they can't come. */
  function comeBack(id, rows) {
    const d = differenceOf(rows),
      r = takeBack(d, its(id), { room: TOP, back: (p) => noWayBack(p, id, {}), may: mayPlug }),
      all = rows.filter((x) => noWayBack(x.pane, id, {}) === 'gone').length;
    return {
      d,
      r,
      no:
        r.blocked === 'moved'
          ? 'It’s on another board now.'
          : r.blocked
            ? desk.NOT[r.blocked]
            : all && all >= rows.filter((x) => !isFolder(x.pane) || isBoardCard(x.pane)).length
              ? rows.some((x) => x.pane.app === 'made')
                ? 'Its code was deleted, so it can’t come back.'
                : 'The board it shows can’t be on this one any more.'
              : '',
    };
  }
  /** Put closed cards back where they were, as one step. Answers what went wrong, or ''. */
  async function bringBack(id, rows) {
    if (!its(id) || here().id !== id || S.focused || desk.stepping || desk.beside?.on())
      return 'The board changed meanwhile. Close this and try again.';
    if (isFixed(id))
      return desk.xrays.hold(id)
        ? 'X-ray only looks. Turn it off first.'
        : 'Play mode keeps this board as it is. Turn it off first.';
    if (
      rows.some(
        (x) =>
          desk.sensitive.is(x.pane.id) ||
          x.cords.some((c) => [c.from, c.to].some((e) => e.split('.').some(desk.sensitive.is))),
      ) &&
      !(await desk.sensitive.unlock(id))
    )
      return 'It’s a sensitive card, so it needs the check first.';
    if (!(await grows(comeBack(id, rows).d.added.length))) return 'This board is full, so nothing came back.';
    if (!its(id) || here().id !== id || desk.stepping) return 'The board changed meanwhile. Close this and try again.';
    if (desk.stage) gather(desk.stage, false);
    noteStep();
    desk.stepping = true;
    try {
      const { d, r, no } = comeBack(id, rows);
      if (no) return no;
      const b = its(id),
        now = difference({ name: b.name, layout: b.layout }, r.doc);
      if (!now) return 'It’s on the board already.';
      const parts = [{ id, d: now }],
        tops = rows.filter((x) => !rows.some((y) => y.pane.id === x.pane.folder));
      await showStep(
        {
          parts: [{ id, d }],
          back: true,
          says: `brought back ${tops.length === 1 ? `“${short(desk.titleOf(tops[0].pane))}”` : `${tops.length} cards`}`,
        },
        [{ b, r }],
        parts,
        false,
        [],
      );
      return '';
    } finally {
      desk.stepping = false;
    }
  }
  /** Say that they're back, with the way to close them again. */
  function saidBack(s, off) {
    const text = `${s.says[0].toUpperCase()}${s.says.slice(1)}${off ? '. It’s off' : ''}`;
    if (PHONE.matches) return flash(text);
    endUndo();
    fill(
      ui.undo,
      el('span', { role: 'status' }, text),
      iconButton('undo', 'Undo (Ctrl or ⌘ and Z)', () => takeStep(false)),
    );
    ui.undo.hidden = false;
    fleeting(ui.undo, 5000, () => {
      if (!desk.undoIds.length) ui.undo.hidden = true;
    });
  }
  /** Hetu's own menu, for what isn't about one board. The open board's is boardSettings, under the gear. */
  function renderMenu() {
    const online = !OPEN && !S.home,
      line = () => el('hr', {});
    const item = (name, sign, go, { popup = true, off = S.offline } = {}) =>
      el(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          'aria-haspopup': popup ? 'dialog' : null,
          disabled: off || null,
          onclick: () => {
            toggleMenu(false);
            go();
          },
        },
        icon(sign),
        el('span', {}, name),
      );
    fill(
      ui.menu,
      el('p', { class: 'menu-name' }, 'Hetu ', el('span', { lang: 'zh' }, '河图')),
      OPEN
        ? el('p', {}, 'Your cards and notes are kept in this browser only. Save a copy to a file to keep them safe.')
        : S.home
          ? el('p', { class: 'menu-who' }, 'Hetu on ', el('b', {}, S.home.computer), S.home.how || ', without internet')
          : el('p', { class: 'menu-who' }, 'Signed in as ', el('b', {}, S.person || S.email)),
      online ? profilePick({ el, icon, fill }, { S, flash, shut: () => toggleMenu(false) }) : null,
      modes.any()
        ? modePick(
            { el, icon },
            {
              pick: (mode) => {
                toggleMenu(false);
                setMode(mode);
              },
              more: () => {
                toggleMenu(false);
                settings({ at: 'Modes' });
              },
            },
          )
        : null,
      vouchAsks(S) ? item('Someone would vouch for you…', 'persons', () => settings({ at: 'Vouching' })) : null,
      online ? item('Settings…', 'gear', () => settings()) : null,
      online && S.keys ? item('API keys…', 'key', () => apiKeys()) : null,
      S.connectors.length ? item('Connect your AI…', 'spark', () => connectAi(ui.menuButton), { off: false }) : null,
      online && !(S.kept && !S.visit)
        ? el(
            'a',
            { href: '/account', role: 'menuitem' },
            icon('person'),
            el('span', {}, 'Your apps, people and Claude connections'),
          )
        : null,
      // So have the tokens and the trusted agents once they took them out of the bar or folded its foot.
      // On a phone the last two aren't in the bar, where the board's name needs the room, and the AIs' icons may not fit. Their list has the switch that pauses each.
      PHONE.matches && ui.who.querySelector('.agent, .more:not([hidden])')
        ? item('Connected AIs…', 'wireless', () => desk.ais.toggle(true), { off: false })
        : null,
      (PHONE.matches || !ui.spent.checkVisibility()) && ui.spent.hasAttribute('data-has')
        ? item('Tokens used…', 'tokens', () => desk.usage.toggle(true), { off: false })
        : null,
      (PHONE.matches || !ui.trusted.checkVisibility()) && S.trusts.length
        ? item('Agents you trust…', 'shield', () => desk.trust.toggle(true), { off: false })
        : null,
      online && !inWork() ? item('Install a board from a file…', 'download', () => installBoard()) : null,
      online && S.shared?.length ? item('Shared with me…', 'persons', sharedWithMe) : null,
      online && S.keepers?.length ? item('Open without internet…', 'laptop', sayOffline, { off: false }) : null,
      online && S.packages ? item('Packages of cards…', 'puzzle', managePackages) : null,
      ...(online
        ? [
            line(),
            item('Show the guide', 'question', showGuide, { popup: false }),
            hasDocs() ? item([...DOCS_NAME(), ' for making cards…'], 'book', openTheDocs) : null,
            inWork() ? null : item('Send feedback…', 'speech', () => sendFeedback()),
            line(),
            el(
              'form',
              { method: 'post', action: '/logout' },
              el('button', { type: 'submit', role: 'menuitem' }, icon('leave'), el('span', {}, 'Sign out')),
            ),
          ]
        : []),
      ...(OPEN
        ? [
            item('API keys…', 'key', () => apiKeys(), { off: false }),
            item(
              'Save a copy to a file',
              'download',
              async () => {
                await flush();
                (await get('boards/local.js')).saveToFile();
              },
              { popup: false, off: false },
            ),
            item('Open a board from a file…', 'folderopen', openCopy, { popup: false, off: false }),
            ...givenLines(S, { item, openOurs, flash }),
            line(),
            el('a', { href: '/login', role: 'menuitem' }, icon('enter'), el('span', {}, 'Sign in with Google')),
          ]
        : []),
    );
  }

  /** How a card of a board file looks: as given on it, or else its artifact, or else its type. */
  const dressFor = (c, code) => {
    const app = c.kind === 'source' ? c.app : c.kind,
      colour = c.colour || code?.colour;
    return { icon: c.icon || code?.icon || typeIcon(app), accent: colour ? colourCss(colour) : accentFor(app) };
  };
  const { exportBoard, stackAsCode } = makeGoesOut(desk, { dressFor });
  /** Put a board from someone's file on the desk, beside the ones already here. sent: the id of one that's here already, which an AI sent or which came from the shelf (from), instead of a file. */
  async function installBoard(sent = '', from = null) {
    if (S.boards.length >= MAX_BOARDS) return flash(`${MAX_BOARDS} boards is the most. Delete one first.`);
    await desk.made.come(); // it knows whether this browser seals a card
    const no = await openPart('boards/boardfile.js', (m) =>
      m.openInstall({
        el,
        fill,
        iconButton,
        label: labelFor,
        dress: dressFor,
        settings: apiKeys,
        notes: S.notes,
        restore: ui.menuButton,
        sent,
        from,
        sealed: desk.made.sealed(),
        added: async (r, notes) => {
          desk.sensitive.hear(r.sensitive); // one that's private in the file is private here too
          for (const b of r.boards)
            if (!S.boards.some((x) => x.id === b.id)) S.boards.push({ ...b, base: structuredClone(b.layout) });
          for (const b of S.boards) desk.steps.know(b);
          S.boards.sort(inPlace);
          S.current = opensAccess = r.board;
          S.made = r.made || S.made;
          for (const id of notes) {
            const b = S.boards.find((x) => x.layout.panes.some((p) => p.id === id)),
              p = b.layout.panes.find((x) => x.id === id),
              note = await openPart('notes/notes.js', (m) => m.makeNote());
            if (!note?.id) {
              if (note) flash(note.error);
              break;
            }
            b.layout = { ...b.layout };
            delete p.empty;
            delete p.hint;
            p.piece = note.id;
            touch(b);
          }
          cacheSave();
          render();
          if (S.focused) return;
          if (desk.beside?.on()) return desk.beside.whole();
          const at = ui.stage.getBoundingClientRect();
          board().layout.camera = firstLook(roomsOf(board().layout), at.width, at.height);
          cameraMoved();
        },
      }),
    );
    if (no) flash(no);
  }
  /** Packages of new types of card (packages.js). */
  async function managePackages() {
    const no = await openPart('cards/packages.js', (m) =>
      m.openPackages({
        el,
        fill,
        iconButton,
        restore: ui.menuButton,
        changed: (r) => {
          S.packages = r.packages;
          S.made = r.made;
          cacheSave();
          for (const p of board().layout.panes)
            if (p.app === 'made') {
              redraw(p);
              desk.showDress(p);
            }
          keepLive();
        },
      }),
    );
    if (no) flash(no);
  }
  /** A new card of a type from a package. One that takes an item asks for it at once. */
  function placeType(t, m, at) {
    const p = addPane('made', { made: m.id, title: m.name, ports: m.ports }, { at, w: t.size[0], h: t.size[1] });
    if (takesItem(p)) chooseItem(p.id);
    return p;
  }
  const chooseItem = (id) => (held(id) ? null : desk.things.open(id, { accent: accentOf(paneById(id)) }));
  /** Add the boards and notes from a saved file, beside the ones already here. */
  async function openCopy() {
    const r = await (await get('boards/local.js')).openFile();
    if (!r) return;
    if (r.shared) return sayShared();
    if (r.error) return flash(r.error);
    const state = await (await api('/desk/api/state')).json();
    for (const b of state.boards)
      if (!S.boards.some((x) => x.id === b.id)) S.boards.push({ ...b, base: structuredClone(b.layout) });
    for (const b of S.boards) desk.steps.know(b);
    S.current = r.open;
    cacheSave();
    render();
  }

  /** Open the board with the guide, or have a new one made (src/boards/welcome.js). */
  async function showGuide() {
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {}); // the server has to know the boards made just now
    const r = await api('/desk/api/welcome', { method: 'POST' }).catch(() => null),
      j = await r?.json().catch(() => null);
    if (!r?.ok || !j?.board) return flash(j?.error || 'That didn’t work. Try again in a moment.');
    const fresh = !S.boards.some((b) => b.id === j.board.id);
    if (fresh) {
      S.boards.push({ ...j.board, base: structuredClone(j.board.layout) });
      desk.steps.know(j.board);
    }
    unfocus();
    S.current = j.board.id;
    cacheSave();
    render();
    if (!PHONE.matches && fresh) recenter();
    const node = desk.paneEls.get(board().layout.panes.find((p) => p.app === 'guide')?.id);
    if (PHONE.matches) node?.scrollIntoView({ block: 'start' });
  }
  /** What the Guide card needs of the desk: this person's apps, and a board of their own to go on to. */
  function guideNeeds() {
    const own = S.boards.find((b) => !b.layout.panes.some((p) => p.app === 'guide'));
    return {
      phone: PHONE.matches,
      ai: S.ai
        ? {
            ready: () => (desk.ai.here ? desk.ai.ready() : null),
            add: () =>
              apiKeys('anthropic', { asked: { card: board().layout.panes.find((p) => p.app === 'guide')?.id } }),
            told: (fn) => {
              desk.guideKnows = fn;
            },
          }
        : null,
      computers: S.owner && S.keys && !S.home ? () => settings({ at: 'Computers' }) : null,
      agents:
        S.owner && S.ais && !S.home && S.connectors.some((c) => c.name === 'hetu')
          ? () => connectAi(ui.menuButton)
          : null,
      apps: S.apps
        .filter((a) => !a.staging)
        .map((a) => ({
          label: labelFor(a.name),
          icon: typeIcon(a.name),
          add: () => {
            const p = addPane(a.name);
            if (p && !PHONE.matches && !inView(p)) recenter();
          },
        })),
      next: own
        ? {
            name: own.name,
            open: () => {
              S.current = own.id;
              cacheSave();
              render();
            },
          }
        : null,
    };
  }

  /** The Send feedback popup. */
  function sendFeedback(restore = ui.menuButton, more = {}) {
    return openPart('settings/feedback.js', (m) => m.openFeedback({ el, fill, iconButton, icon, restore, ...more }));
  }
  /** Two ways into it from a right-click menu, about a card, or about the board without one. A report brings the last error there. */
  function feedbackItems(p = null) {
    if (OPEN || S.home) return [];
    const where = p ? cardKind(p) : 'the board',
      open = (more) => sendFeedback(document.activeElement, more);
    return [
      'sep',
      {
        label: 'Feedback…',
        icon: 'chat',
        disabled: S.offline,
        onSelect: () => open({ kind: 'idea', noted: `This is about ${where}.` }),
      },
      {
        label: 'Report…',
        icon: 'flag',
        disabled: S.offline,
        onSelect: () => open({ kind: 'bug', noted: trouble.recent(p?.id || '', where) || `This is about ${where}.` }),
      },
    ];
  }

  /** Whether some board has a chain that new feedback sets off, turned on. */
  const sortsFeedback = () =>
    S.boards.some((b) =>
      b.layout.panes.some(
        (p) =>
          p.app === 'arrival' && p.on && eventFor(b.layout, p.id)?.type === 'ticket' && setOff(b.layout, p.id).length,
      ),
    );
  /** Make the board that sorts feedback, turned on: new tickets set off Claude, and what it makes of each waits at Ask me first. */
  async function sortFeedback() {
    if (sortsFeedback()) return;
    if (S.boards.length >= MAX_BOARDS)
      return flash(`Sorting gets a board of its own, and ${MAX_BOARDS} boards is the most.`);
    const [list, comes, sort, ask] = ['feedback', 'arrival', 'ai', 'ask'].map((app) => ({ id: newId('p'), app }));
    const { SORT_ASK } = (await get('settings/feedback.js').catch(missing)) || {};
    if (!SORT_ASK) return;
    const r = await fetch(`/desk/api/ai/cards/${sort.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ask: SORT_ASK }),
    }).catch(() => null);
    if (!r?.ok) return flash('That didn’t work. Try again in a moment.');
    // Side by side: a ticket waiting for their yes doesn't hold up the next.
    Object.assign(list, { x: 0, y: 0, w: 480, h: 432 });
    Object.assign(comes, { x: 0, y: 480, w: 480, h: 240, on: true, busy: 'beside' });
    Object.assign(sort, { x: 552, y: 0, w: 480, h: 288, title: 'Sort new feedback', folded: true });
    Object.assign(ask, { x: 552, y: 336, w: 480, h: 384 });
    const panes = [list, comes, sort, ask],
      position = Math.max(0, ...S.boards.map((x) => x.position)) + 1;
    const b = {
      id: newId('b'),
      name: 'Feedback',
      position,
      version: 0,
      layout: {
        ...blankLayout(),
        camera: { x: 48, y: 96, scale: 0.8 },
        panes,
        deck: panes.map((p) => p.id),
        cables: [
          { from: list.id, out: 'events', to: comes.id, in: 'events' },
          { from: comes.id, out: 'text', to: sort.id, in: 'text' },
          { from: sort.id, out: 'text', to: ask.id, in: 'text' },
        ],
      },
    };
    unfocus(); // on the board they're leaving
    S.boards.push(b);
    S.current = b.id;
    touch(b);
    render();
  }

  function pasteArtifact(at = null) {
    if (held()) return;
    return openPart('notes/paste.js', (m) =>
      m.openPaste({ el, iconButton, restore: ui.add, paste: desk.made.paste, added: (m) => placeMade(m, at) }),
    );
  }
  /** A card of an artifact that was just brought in. */
  function placeMade(m, at = null) {
    if (!S.made.some((x) => x.id === m.id)) S.made.unshift(m);
    return addPane(
      'made',
      { made: m.id, title: m.name, ports: m.ports, ...(m.api ? { api: true } : {}) },
      { at, w: VIDEO_W * 2, h: VIDEO_H * 2 },
    );
  }
  /** Safe mode (safe.js): the lock in the top bar. Turning it on or off, or stopping what runs, loads the page again. home: without "?safe" in its address. */
  async function againSafely({ home = false } = {}) {
    await Promise.race([
      Promise.allSettled([flush(), desk.made.here?.flush()]),
      new Promise((go) => setTimeout(go, 3000)),
    ]);
    if (home) location.replace('/');
    else location.reload();
  }
  /** A card from the docs, on the board. Answers what went wrong, or ''. */
  async function addExample(page, n) {
    if (fixed()) return 'This board is in play mode. Turn that off to add a card.';
    if (!(await grows())) return 'This board is full, so nothing was added.';
    await desk.made.come();
    const r = await desk.made.example(page, n);
    if (!r.ok) return r.error || 'That didn’t work. Try again in a moment.';
    if (!S.made.some((x) => x.id === r.made.id)) S.made.unshift(r.made);
    offerUndo(
      [
        addPane(
          'made',
          { made: r.made.id, title: r.made.name, ports: r.made.ports, fits: 0, ...(r.made.api ? { api: true } : {}) },
          { w: r.width, h: r.height },
        ),
      ],
      r.made.name,
    );
    return '';
  }
  /** The docs for whoever makes cards (docs.js), from the bar and from the Hetu menu. Only the owner makes cards. */
  const hasDocs = () => !OPEN && !S.home && S.keys && S.owner;
  const DOCS_NAME = () => [el('span', { lang: 'zh' }, '洛书'), ' Docs'];
  const openTheDocs = (restore = ui.menuButton) =>
    openPart('settings/docs.js', (m) =>
      m.openDocs(desk.helpers, {
        add: addExample,
        restore,
        board: S.ours && !S.offline && !(styleBoard() && styleBoard().id === S.current) ? openStyle : null,
      }),
    );
  newer.begin(desk);
  /** The Settings window. cards: begin with choosing the quick menu's cards. */
  /** users: an AI, to open the window of the board that’s open at Users, with that AI, instead (chats.js). */
  function settings({ cards = false, at = '', linked = false, users = '', restore = ui.menuButton } = {}) {
    if (users) return openCards('users', restore, users);
    const all = desk.kinds();
    return openPart('settings/settings.js', (m) =>
      m.openSettings({
        el,
        fill,
        iconButton,
        badge,
        cards,
        at,
        linked,
        quick: {
          all,
          now: quickKinds(all).map((k) => k.key),
          usual: pickKinds(desk.USUAL, all).map((k) => k.key),
          most: MOST,
          save: setQuick,
          on: quickOn(S.settings),
          turn: setQuickMenu,
        },
        owner: S.owner,
        marks: modes.on('marks', S.settings.marks !== false),
        setMarks,
        strong: !!S.settings.strongBorders,
        setStrong,
        edge: edgeOn(),
        setEdge: S.ais ? setEdge : null,
        see: S.settings.seeView !== false,
        setSee: S.owner && !OPEN && !S.home ? setSee : null,
        newer: S.owner && !OPEN && !S.home ? newer.row : null,
        stable: stable(),
        setStable,
        calm: calm(),
        setCalm,
        load: modes.on('boardLoad', S.settings.boardLoad),
        setLoad: OPEN ? null : setLoad,
        apart: OPEN || S.home ? null : apartRow(inMode, S.owner),
        scheme: S.settings.scheme || '',
        setScheme,
        look: !OPEN && S.settings.look ? () => setLook(null) : null,
        charts: OPEN || S.home ? null : { list: () => S.draws || [], stop: (as) => setDraws(null, as) },
        change: modes.any() ? inMode : null,
        side: !S.settings.tabs?.top,
        setSide: (on) => setTabs({ top: !on }),
        peek: OPEN || PHONE.matches ? null : peekRow(tabFolds),
        wheel: PHONE.matches ? null : desk.wheel,
        links: S.notes ? desk.linksOut() : null,
        sounds: desk.sounds,
        mods: desk.mods,
        passkeys: S.passkeys,
        restore,
        safe: {
          on: safe.on(),
          address: `${location.host}/?safe`,
          set: async (on) => {
            safe.set(on);
            await againSafely({ home: !on });
            return true;
          },
        },
        dev: mayDev() ? { on: modes.on('dev', S.settings.dev), set: setDevMode, staging: S.owner } : null,
        sites:
          S.keys && S.makes && !OPEN && !S.home
            ? {
                cardAt: cardNamed,
                changed: () => desk.made.sitesChanged(),
                go: async (b, card) => (await switchBoard(b), desk.showCard(card)),
              }
            : null,
        caller: S.owner && S.keys && !OPEN && !S.home,
        work: inWork() && S.chats,
        workComputers: S.workComputers,
        performance: S.owner && !OPEN && !S.home,
        ours: S.ours && !OPEN && !S.home && !inWork() ? { open: openOurs, go: switchBoard, colour: colourCss } : null,
        storage: !OPEN && !S.home && !inWork(),
        terms: S.terms,
        vouch: S.vouch
          ? { ...S.vouch, told: (asks) => ((S.vouch.asks = asks), wearVouch({ S, mark: ui.menuButton })) }
          : null,
        files: desk.filesFor(),
        agents:
          hasDocs() && !inWork() ? { board: desk.agentSteps, flash, docs: openTheDocs, inWork: S.workAis || 0 } : null,
        runs: S.ai && !OPEN && !S.home && !S.offline ? desk.chooseAiEverywhere : null,
        apps: S.linked ? (from, open = '') => linkedApps({ over: true, restore: from, at: open }) : null,
        keys: S.keys
          ? (from, { id = '', service = '' } = {}) => apiKeys(service, { id, over: true, restore: from })
          : null,
      }),
    );
  }
  /** A card on any board, by name, or null. */
  const cardNamed = (card) => {
    for (const b of S.boards) {
      const p = b.layout.panes.find((x) => x.id === card);
      if (p) return { title: desk.titleOf(p), board: b.name };
    }
    return null;
  };
  /** The API keys window. service: open it ready to add that service's key. asked: a card asks for one, { card, … } (keys.js): only for a press on it. id: open it on that key. over: it lies on Settings. */
  function apiKeys(service = '', { id = '', over = false, restore = ui.menuButton, asked = null } = {}) {
    if (asked) {
      // Back on the card afterwards. Not on one of its buttons: an Enter still held down would press Run or Allow.
      const from = document.activeElement,
        card = desk.paneEls.get(asked.card);
      if (card) card.tabIndex = -1;
      restore = from && from !== document.body ? from : card || restore;
      const { saved } = asked,
        p = asked.card && paneById(asked.card);
      asked = {
        service,
        ...asked,
        title: asked.title || (p ? desk.titleOf(p) : 'A card'),
        saved: async (r) => {
          card?.focus({ preventScroll: true });
          flash(r.text);
          if (S.ai) await desk.ai.refresh();
          saved?.(r);
        },
      };
    }
    return openPart('settings/keys.js', (m) =>
      m.openKeys({
        el,
        fill,
        iconButton,
        service,
        id,
        asked,
        over,
        restore,
        owner: S.makes,
        google: S.owner,
        cardAt: cardNamed,
        changed: keysChanged,
        place:
          OPEN || S.home
            ? null
            : (k) => {
                document.querySelector('.settings-win')?.close();
                desk.newKey(null, k);
              },
      }),
    );
  }
  const linkedApps = (o = {}) =>
    openPart('settings/linked.js', (m) => m.openLinked({ el, fill, iconButton, restore: ui.menuButton, ...o }));

  return {
    linkedApps,
    toggleMenu,
    openVersions,
    openClosed,
    openAccess,
    showAsked,
    saidBack,
    exportBoard,
    stackAsCode,
    installBoard,
    placeType,
    chooseItem,
    guideNeeds,
    sendFeedback,
    feedbackItems,
    sortsFeedback,
    sortFeedback,
    pasteArtifact,
    placeMade,
    againSafely,
    addExample,
    hasDocs,
    DOCS_NAME,
    openTheDocs,
    settings,
    apiKeys,
  };
}
