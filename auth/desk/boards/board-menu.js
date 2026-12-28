// What a board's menus have in them: the right-click menu on its tab and on its empty space, and the gear's. How a menu looks and works is in menu.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { boardTalkItem } from '../agents/board-talk.js';
import { friends } from '../friends/friends.js';
import { OPEN } from '../shared/api.js';
import { group } from './fixed.js';
import { toWork } from './to-work.js';
import { isCopy } from './home-words.js';

/** items: lines made in addresses.js. */
export function makeBoardMenu(desk, items) {
  const {
    PLAIN_BOARD,
    chooseAi,
    dressBoard,
    PHONE,
    S,
    board,
    its,
    behind,
    goOnItem,
    endBehind,
    here,
    laidOut,
    groupItems,
    keepItems,
    canGo,
    switchBoard,
    newBoard,
    renameBoard,
    exportBoard,
    openSite,
    feedbackItems,
    togglePanel,
    boardsHere,
    stepItems,
    pasteItem,
    lockItems,
    asFixed,
    setScale,
    recenter,
    beforeTidy,
    askTidy,
    putBack,
    wishItem,
    xrayItem,
    wrongItem,
    ui,
    loadPart,
    missing,
    openVersions,
    ofRepo,
    seeRepo,
    settings,
    visits,
  } = desk;
  const { accessItem, boardLinkItem, canName, closedItem, goItem, newTabItem } = items;
  // What both menus have. from: what gets the focus back, for the gear's. first(): goes to the board, when another one is open.
  const renameItem = (b, first = () => {}) =>
    canName(b)
      ? {
          fix: true,
          label: 'Rename…',
          icon: 'pencil',
          onSelect: () => {
            first();
            renameBoard(b.id);
          },
        }
      : null;
  const setItems = (b, layout, { groups, from }) => [
    {
      fix: true,
      label: 'Icon and colour…',
      icon: layout.icon || PLAIN_BOARD.icon,
      onSelect: () => dressBoard(b.id, from),
    },
    OPEN || S.home
      ? null
      : { fix: true, label: 'Who runs its AI…', icon: 'tune', disabled: S.offline, onSelect: () => chooseAi(b) },
    goOnItem(b),
    ...groups,
    ...keepItems(b),
  ];
  /** tab: with the way to a new tab of the browser, which a board's own tab has on its first level. */
  const shareGroup = (b, { tab, from, first = () => {} }) =>
    group('Share', 'share', [
      boardLinkItem(b),
      tab ? newTabItem(b) : null,
      from ? friends.item() : null,
      OPEN || !S.settings.canDev
        ? null
        : {
            label: 'Export…',
            icon: 'download',
            disabled: S.offline,
            onSelect: () => {
              first();
              exportBoard(from);
            },
          },
      toWork.item(() => {
        first();
        toWork.open(null, from);
      }, S.offline),
      S.site && !OPEN && !S.home
        ? {
            label: 'Put on a website…',
            icon: 'globe',
            disabled: S.offline,
            onSelect: () => {
              first();
              openSite('', from, true);
            },
          }
        : null,
    ]);

  /** The menu of a board's tab, and of its empty space (at). Both have the same groups in the same order, and a new entry goes in one of them. */
  function boardMenu(b, { here: at = false } = {}) {
    const open = b.id === here().id,
      goes = canGo(b.id) && !(at && board().inside),
      first = () => {
        if (!open) switchBoard(b.id);
      };
    const rename = renameItem(b, first),
      groups = groupItems(b);
    return asFixed(
      [
        !open ? { label: 'Open', icon: 'board', onSelect: () => switchBoard(b.id) } : null,
        at ? null : newTabItem(b),
        behind.has(b.id) ? { label: 'Stop it now', icon: 'stop', onSelect: () => endBehind([b.id]) } : null,
        at ? { fix: true, label: 'Open an app…', icon: 'plus', onSelect: () => togglePanel(true) } : null,
        at ? pasteItem() : null,
        at && !PHONE.matches ? wishItem('Wish for a card here…', () => ({})) : null,
        at && !PHONE.matches && laidOut().length > 1
          ? { fix: true, label: 'Tidy up…', icon: 'tidy', onSelect: () => askTidy() }
          : null,
        ...(at && PHONE.matches ? stepItems() : []), // elsewhere their buttons are always in view
        at && !PHONE.matches && beforeTidy() && !desk.steps.top(boardsHere())?.tidy
          ? { fix: true, label: 'Put back how it was before tidying', icon: 'undo', onSelect: putBack }
          : null,
        'sep',
        open ? boardTalkItem(b.id) || xrayItem(b.id) : null,
        ...lockItems(b.id),
        'sep',
        ...(at ? [] : [rename, ...groups]), // a tab is the board's name and its place
        at && !PHONE.matches && laidOut().length
          ? group('View', 'eye', [
              { label: 'Show everything', icon: 'fit', onSelect: recenter },
              {
                label: 'Back to 100%',
                icon: 'minus',
                disabled: board().layout.camera.scale === 1,
                onSelect: () => setScale(1),
              },
            ])
          : null,
        group('Settings', 'gear', [at ? rename : null, ...setItems(b, its(b.id).layout, { groups: at ? groups : [] })]),
        shareGroup(b, { tab: at, first }),
        group('More', 'more', [
          at ? accessItem() : null,
          at ? wrongItem.all() : null,
          at ? closedItem() : null,
          !at && !S.offline && groups.length && S.boards.length > 1
            ? { label: 'Choose several…', icon: 'check', onSelect: () => desk.tabs.pick(b.id) }
            : null,
          isCopy(S.home) ? null : { label: 'New board', icon: 'plus', onSelect: () => newBoard() },
          ...feedbackItems(),
        ]),
        'sep',
        goes ? goItem(b, first) : null,
      ],
      b.id,
      false,
    );
  }
  /** What there is to set on the open board: the menu of the gear at the board's top left. What's set is on its first level, and the rest is in the groups that boardMenu has. */
  function boardSettings(b) {
    const from = ui.setUp;
    return asFixed(
      [
        ...(PHONE.matches ? [...stepItems(), 'sep', ...visits.items()] : []),
        'sep',
        boardTalkItem(b.id) || xrayItem(b.id),
        ...lockItems(b.id),
        'sep',
        renameItem(b),
        ...setItems(b, b.layout, { groups: groupItems(b), from }),
        'sep',
        shareGroup(b, { tab: true, from }),
        group('More', 'more', [
          accessItem(from),
          wrongItem.all(from),
          closedItem(from),
          OPEN
            ? null
            : {
                label: 'Board version history…',
                icon: 'history',
                disabled: S.offline,
                onSelect: () => openVersions(from),
              },
          ofRepo(b)
            ? { label: 'Look for new code…', icon: 'code', disabled: S.offline, onSelect: () => seeRepo(true) }
            : null,
          OPEN
            ? null
            : {
                label: 'Performance',
                icon: 'pulse',
                onSelect: () => loadPart().then(() => desk.boardLoad.open(from), missing),
              },
          'sep',
          OPEN || S.home
            ? null
            : {
                label: 'Settings for all boards…',
                icon: 'gear',
                disabled: S.offline,
                onSelect: () => settings({ at: 'Board', restore: from }),
              },
        ]),
        'sep',
        canGo(b.id) && !board().inside ? goItem(b) : null,
      ],
      b.id,
      false,
    );
  }
  return { boardMenu, boardSettings };
}
