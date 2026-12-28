// The boards' tabs: showing them, their groups and order, the side bar, and the System and style boards. The rules are in tabs.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { icon } from '../shared/icons.js';
import { api, OPEN } from '../shared/api.js';
import { SYSTEM } from '../cards/system-rules.js';
import { colourCss, openColours } from '../cards/dress.js';
import { asTabs, movedTo } from './carry.js';
import {
  canHold,
  canWrap,
  flat,
  groupOf,
  inGroups,
  orderAfter,
  regroup,
  takenOut,
  ungrouped,
  wrapped,
} from './tab-tree.js';
import { coloured, SLIDE } from './tabs.js';
import { usesOf } from './nest.js';
import { makeTabFolds } from './tab-folds.js';
import { makeShelf } from './shelf.js';
import { makeBarFew } from './bar-few.js';
import { makeBarPeek } from './bar-peek.js';
import { giveWidth, keptWidth, widthRule } from './bar-width.js';
import { get } from '../shared/parts.js';

export function makeTabbing(desk) {
  const {
    PLAIN_BOARD,
    PHONE,
    fill,
    el,
    iconButton,
    newId,
    S,
    board,
    its,
    countBehind,
    cacheSave,
    ui,
    flash,
    cameraMoved,
    fillWithFocused,
    sfx,
  } = desk;
  // ---------- boards (tabs) ----------
  /** How many chains wait for a yes, by board: on the tabs, and in the page's title. */
  function setAsking(now) {
    const count = (x) => Object.values(x).reduce((a, b) => a + b, 0);
    if (count(now) > count(desk.asking)) sfx('ask');
    if (JSON.stringify(now) === JSON.stringify(desk.asking) || ui.bar.querySelector('.tab-input')) return;
    desk.asking = now;
    const n = count(now);
    document.title = `${n ? `(${n}) ` : ''}Desk · Hetu`;
    renderTabs();
  }
  /** Which agent made a board, or ''. The name is the program's own word for itself, so it's said to be one. */
  const madeBy = (b) => {
    const by = S.makers[b.id];
    return by ? `Made by ${by.name ? `${by.name}, a connected agent` : 'a connected agent'}, ${desk.when(by.at)}` : '';
  };
  /** The System board stands apart from the person's own: over the docs, and on a phone at the end of the list. */
  const systemBoard = () => S.boards.find((b) => b.id === SYSTEM);
  function showSystem() {
    const b = systemBoard(),
      on = b?.id === S.current,
      n = b && desk.asking[b.id];
    ui.bar.querySelector(':scope > .tab-input')?.remove();
    if (!ui.system.isConnected) ui.docsRow.before(ui.system);
    showStyle();
    ui.system.hidden = !b;
    if (b) drawSystem(b, on, n);
    if (!barFew) startBar();
    barFew.draw();
  }
  let barFew = null,
    peek = null; // the narrow bar, open for now
  function startBar() {
    barFew = makeBarFew(desk, tabFolds);
    if (OPEN) return;
    peek = makeBarPeek(desk, {
      folds: tabFolds,
      show: () => (desk.STILL.matches ? showSide() : slide(!peek.on(), null, true)),
    });
    giveWidth(widthRule(), keptWidth());
    get('boards/bar-edge.js').then(
      (m) =>
        m.makeBarEdge(desk, {
          place: (first) => placeTabs({ stay: true, first }),
          focused: () => S.focused,
          fold: peek.drop,
        }),
      () => {}, // without it the bar has the width it has
    );
  }
  function drawSystem(b, on, n) {
    ui.system.title = b.name;
    ui.system.dataset.icon = b.layout.icon || PLAIN_BOARD.icon;
    ui.system.setAttribute('aria-label', b.name);
    ui.system.style.setProperty('--theme', b.layout.colour ? colourCss(b.layout.colour) : 'inherit');
    if (on) ui.system.setAttribute('aria-current', 'page');
    else ui.system.removeAttribute('aria-current');
    fill(
      ui.system,
      icon(b.layout.icon || PLAIN_BOARD.icon),
      el('span', { class: 'tab-name' }, b.name),
      n ? el('span', { class: 'waits', title: 'Chains waiting for your yes' }, String(n)) : null,
    );
  }
  /** The 洛书 board, for someone who has the docs: it goes with them (its button stands on their row) and has no tab, except in a phone's list. It can't be closed. */
  const styleBoard = () => (desk.hasDocs() ? S.boards.find((b) => S.ours?.[b.id] === 'luoshu') : null);
  function showStyle() {
    const b = styleBoard(),
      on = !!b && b.id === S.current;
    ui.style.hidden = !desk.hasDocs() || !S.ours;
    if (b) ui.docsRow.dataset.board = b.id;
    else delete ui.docsRow.dataset.board;
    if (on) ui.docs.setAttribute('aria-current', 'page');
    else ui.docs.removeAttribute('aria-current');
    ui.style.firstChild.toggleAttribute('disabled', on);
  }
  /** Go to it, or have it made. Answers what went wrong, or ''. */
  async function openStyle() {
    const b = styleBoard();
    if (b) {
      desk.switchBoard(b.id);
      return '';
    }
    const no = await desk.openOurs('luoshu');
    if (no) flash(no);
    return no;
  }
  /** Whether a board is among the person's own tabs. One made to be a card has none while it's one. */
  const hasTab = (b) =>
    b.id !== SYSTEM &&
    !(b.id === styleBoard()?.id && !PHONE.matches) &&
    (!b.layout.inside || b.id === S.current || !usesOf(S.boards, b.id).length);
  /** The groups, each with its boards in the order they show. */
  const groupsNow = () => {
    const { groups = [], order } = S.settings.tabs || {},
      at = (id) => {
        const i = S.boards.findIndex((b) => b.id === id);
        return i < 0 ? Infinity : i;
      };
    return coloured(
      order
        ? groups
        : groups.map((g) => ({ ...g, boards: [...g.boards].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))) })),
    );
  };
  const tabRows = () => inGroups(S.boards.filter(hasTab), groupsNow(), S.settings.tabs?.order);
  const markOfBoard = (b) =>
    el(
      'span',
      {
        class: `tab-mark${b.layout.icon || b.layout.colour ? '' : ' plain'}`,
        'aria-hidden': 'true',
        style: { '--theme': b.layout.colour ? colourCss(b.layout.colour) : PLAIN_BOARD.accent },
      },
      icon(b.layout.icon || PLAIN_BOARD.icon),
    );
  /** Down the side of a wide screen, unless this person chose the top. The open board, with a board or two and no account, has them along the top. */
  const tabsPlace = () => (PHONE.matches ? 'phone' : OPEN || S.settings.tabs?.top ? 'top' : 'side');
  function renderTabs() {
    desk.closeConfirm();
    desk.showHome();
    ui.docs.hidden = !desk.hasDocs();
    desk.unopened.open(S.current);
    desk.tabs.draw();
    countBehind();
  }
  /** Give the side bar its room, or take it back. */
  function showSide() {
    desk.sliding?.();
    if (PHONE.matches) ui.tabs.after(ui.fix, ui.access, ui.setUp);
    else if (ui.setUp.previousElementSibling !== ui.stage) ui.stage.after(ui.setUp, ui.fix, ui.access); // on a phone it's in the bar, where it covers no card
    const side = tabsPlace() === 'side',
      folded = side && desk.tabs.narrow();
    if (!folded) peek?.drop();
    const peeking = !!peek?.on(),
      narrow = folded && !peeking;
    document.body.classList.toggle('side', side);
    document.body.classList.toggle('narrow', narrow);
    document.body.classList.toggle('peeking', peeking);
    desk.readouts?.draw();
    ui.narrow.title = narrow ? 'Show the boards’ names' : peeking ? 'Keep the bar open' : 'Only the icons';
    if (!narrow) ui.narrow.lastChild.textContent = peeking ? 'Keep open' : 'Narrow bar';
    ui.narrow.setAttribute('aria-pressed', String(folded));
    ui.narrow.setAttribute('aria-label', 'Only the icons at the side');
  }
  /** The same after a change. stay: the cards stay where they are on the screen, while the bar takes room at the side or gives it back. first(): what changes it. */
  function placeTabs({ stay = false, first } = {}) {
    const was = ui.stage.getBoundingClientRect().left;
    first?.();
    showSide();
    renderTabs();
    if (PHONE.matches) return;
    if (S.focused) return fillWithFocused();
    const by = stay ? was - ui.stage.getBoundingClientRect().left : 0;
    if (by) {
      board().layout.camera.x += by;
      cameraMoved();
    }
  }
  /**
   * The side bar goes narrow or wide. Only the bar moves: the cards stay where they are on the screen, so the board changes its
   * size once, at the start when the bar goes narrow and at the end when it goes wide. That way there's board under the bar's
   * edge all along. `sliding` ends it at once, for whatever else happens meanwhile.
   */
  function slideSide() {
    desk.sliding?.();
    const peeking = !!peek?.on(),
      narrow = !peeking && !document.body.classList.contains('narrow'), // what shows, also when the window's size changed since
      was = ui.stage.getBoundingClientRect().left,
      b = board();
    desk.tabs.setNarrow(narrow);
    if (peeking || desk.STILL.matches || S.focused || tabsPlace() !== 'side') return placeTabs({ stay: true });
    slide(narrow, () => {
      const by = was - ui.stage.getBoundingClientRect().left;
      if (by && board() === b) {
        b.layout.camera.x += by;
        cameraMoved();
      }
    });
  }
  /** The bar's own way there. keepCards(): what the board does as it changes its size. over: it lies over the board, and does so until it's narrow. */
  function slide(narrow, keepCards, over = false) {
    const on = document.body.classList;
    showSide();
    if (over) on.add('peeking');
    on.remove('narrow');
    on.add(narrow ? 'folding' : 'unfolding');
    if (narrow) keepCards?.();
    const timer = setTimeout(() => desk.sliding?.(), SLIDE);
    desk.sliding = () => {
      desk.sliding = null;
      clearTimeout(timer);
      on.remove('folding', 'unfolding');
      on.toggle('narrow', narrow);
      if (narrow) on.remove('peeking');
      if (!narrow) keepCards?.();
    };
  }
  /** Save where the tabs are, or their groups. What was there comes back when it doesn't save. */
  let tabsSaved = Promise.resolve(true);
  function setTabs(change) {
    const was = S.settings.tabs,
      next = { top: false, groups: [], ...was, ...change };
    S.settings.tabs = next;
    placeTabs();
    desk.savingTabs++;
    return (tabsSaved = tabsSaved.then(async () => {
      const r = await api('/desk/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tabs: next }),
      }).catch(() => null);
      desk.savingTabs--;
      if (r?.ok) {
        cacheSave();
        return true;
      }
      if (S.settings.tabs === next) {
        S.settings.tabs = was;
        placeTabs();
      }
      return false;
    }));
  }
  const tabFolds = makeTabFolds({
    S,
    groups: groupsNow,
    cacheSave,
    saving: (by) => {
      desk.savingTabs += by;
    },
    after: () => tabsSaved,
  });
  const shelf = makeShelf(desk, { mark: markOfBoard, place: tabsPlace, styleBoard });
  // What was done to the tabs can be taken back like a change on a board: whichever is newer goes first (takeStep).
  const tabSteps = { done: [], undone: [] },
    asKept = (t) => JSON.stringify([t?.groups || [], t?.order || null]);
  async function keepTabs(next, says) {
    const was = S.settings.tabs;
    if (asKept(was) === asKept(next)) return;
    if (says) {
      tabSteps.done.push({ says, at: Date.now(), was: { groups: was?.groups || [], order: was?.order }, now: next });
      if (tabSteps.done.length > 50) tabSteps.done.shift();
      tabSteps.undone = [];
    }
    const saving = setTabs(next);
    desk.showSteps();
    if (!(await saving)) {
      tabSteps.done = tabSteps.done.filter((s) => s.now !== next);
      desk.showSteps();
      flash('The boards’ order and groups didn’t save. Try again when you’re online.');
    }
  }
  const setGroups = (groups, says = 'The groups were changed') =>
    keepTabs({ groups: coloured(groups), order: orderAfter(tabRows(), groups) }, says);
  const groupBoard = (ids, to, says) => setGroups(regroup(groupsNow(), ids, to), says);
  /** A board, several, or a group to another place among the tabs (carry.js). Answers whether that changes anything. */
  function moveTabs(held, to) {
    const was = tabRows(),
      rows = movedTo(was, held, to),
      said = (all) => JSON.stringify(all.map((r) => r.board?.id || [r.group.id, said(r.rows)]));
    if (said(was) === said(rows)) return false;
    const name = held.group
      ? `The group “${groupsNow().find((g) => g.id === held.group).name}”`
      : held.boards.length > 1
        ? `${held.boards.length} boards`
        : `“${its(held.boards[0]).name}”`;
    keepTabs(asTabs(rows, groupsNow(), new Set(S.boards.filter(hasTab).map((b) => b.id))), `${name} moved`);
    return true;
  }
  /** The newest step of the tabs, when it's newer than the board's. */
  function tabStep(again) {
    const s = tabSteps[again ? 'undone' : 'done'].at(-1),
      b = s && desk.steps?.top(desk.boardsHere(), again);
    return s && (!b || s.at > b.at) ? s : null;
  }
  function takeTabStep(s, again) {
    const from = tabSteps[again ? 'undone' : 'done'],
      to = tabSteps[again ? 'done' : 'undone'];
    from.splice(from.indexOf(s), 1);
    if (asKept(S.settings.tabs) !== asKept(again ? s.was : s.now)) {
      desk.showSteps();
      return flash(`Not ${again ? 'redone' : 'undone'}: ${s.says}. The tabs were changed since, on another device.`);
    }
    to.push({ ...s, at: Date.now() });
    keepTabs(again ? s.now : s.was);
    desk.showSteps();
    desk.saidStep(`${again ? 'Redone' : 'Undone'}: ${s.says}`, again);
  }
  function newGroup(ids) {
    const g = { id: newId('g'), name: 'New group', boards: [] };
    setGroups(wrapped(groupsNow(), g, ids));
    desk.tabs.fold(g.id, false);
    desk.tabs.renameGroup(g.id);
  }
  /** What boards, or a group, can be put in. ids: theirs. Doing it lets go of the chosen ones. */
  function groupChoices(ids) {
    const groups = groupsNow(),
      all = groups.find((g) => ids.every((id) => g.boards.includes(id))),
      some = ids.filter((id) => groupOf(groups, id));
    const go = (fn) => () => {
      desk.tabs.stopChoosing();
      fn();
    };
    /** Its name, after those of the groups it's in. */
    const path = (g) =>
      [groupOf(groups, g.id)]
        .flatMap((o) => (o ? [path(o)] : []))
        .concat(g.name)
        .join(' / ');
    const into = flat(tabRows()).flatMap(({ group: g }) =>
      g && canHold(groups, g.id, ids)
        ? {
            label: path(g),
            icon: g === all ? 'check' : null,
            checked: g === all,
            onSelect: go(() => {
              if (g !== all)
                groupBoard(
                  ids.filter((id) => !g.boards.includes(id)),
                  g.id,
                );
            }),
          }
        : [],
    );
    return [
      ...into,
      into.length ? 'sep' : null,
      { label: 'New group…', icon: 'plus', disabled: !canWrap(groups, ids), onSelect: go(() => newGroup(ids)) },
      some.length
        ? {
            label: `Take out of ${all ? all.name : 'their groups'}`,
            icon: 'eject',
            onSelect: go(() => setGroups(takenOut(groups, some))),
          }
        : null,
    ];
  }
  function groupItems(b) {
    if (OPEN || S.home || !hasTab(b)) return []; // a group is one of this person's settings, which the open board and the copy on a computer have none of
    return [{ label: 'Group', icon: 'folder', disabled: S.offline, items: () => groupChoices([b.id]) }, shelf.item(b)];
  }
  /** Choose a group's colour, beside it. It changes as you press. */
  function colourGroup(id) {
    const g = groupsNow().find((x) => x.id === id),
      head = () => ui.tabs.querySelector(`[data-group="${id}"]`);
    if (g && head())
      openColours({
        el,
        iconButton,
        title: g.name,
        beside: head(),
        now: g.colour,
        restore: head,
        set: (colour) => setGroups(groupsNow().map((x) => (x.id === id ? { ...x, colour } : x))),
      });
  }
  const groupMenu = (g) => [
    { label: 'Rename the group…', icon: 'pencil', disabled: S.offline, onSelect: () => desk.tabs.renameGroup(g.id) },
    { label: 'Colour…', icon: 'brush', disabled: S.offline, onSelect: () => colourGroup(g.id) },
    { label: 'New board in it', icon: 'plus', disabled: S.offline, onSelect: () => desk.newBoard(g.id) },
    { label: 'Group', icon: 'folder', disabled: S.offline, items: () => groupChoices([g.id]) },
    'sep',
    {
      label: 'Ungroup (the boards stay)',
      icon: 'eject',
      disabled: S.offline,
      onSelect: () => setGroups(ungrouped(groupsNow(), g.id)),
    },
  ];

  return {
    tabFolds,
    shelf,
    setAsking,
    madeBy,
    systemBoard,
    showSystem,
    styleBoard,
    openStyle,
    hasTab,
    groupsNow,
    tabRows,
    markOfBoard,
    tabsPlace,
    renderTabs,
    showSide,
    placeTabs,
    slideSide,
    setTabs,
    setGroups,
    groupBoard,
    moveTabs,
    tabStep,
    takeTabStep,
    newGroup,
    groupChoices,
    groupItems,
    groupMenu,
  };
}
