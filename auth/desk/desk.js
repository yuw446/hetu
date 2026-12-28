// The desk at hetu.home.test (stage 1 of the home.test desk concept): boards of app panes on wide screens, and on the phone the same cards in one
// column (stack.js). Plain modules, no build step, no dependencies. The board's navigation and motion come from mor (camera.js; settle, not celebrate).
// The layout is saved to the person's account through /desk/api, with a copy on this device so the desk opens offline and catches up when it's back.
import { makeReadouts } from './boards/readouts.js';
import { feedsOf } from './boards/readout-rules.js';
import { makePins } from './boards/pins.js';
import { makeGlance } from './cards/glance.js';
import { fill, makeEl } from './shared/el.js';
import { screenToWorld, fit, READS } from './boards/camera.js';
import { makeFar, NEAR } from './boards/far.js';
import { makeHush } from './boards/hush.js';
import { makeBeside } from './boards/beside.js';
import { magnified } from './shared/page-size.js';
import { keysWork, makeHoldKeys } from './boards/holdkeys.js';
import { portsOf, setOff } from './cords/patch.js';
import { flowing } from './boards/layers.js';
import { watchPile } from './shared/pile.js';
import { makeBypass } from './cards/bypass.js';
import { awake } from './cards/frozen-rules.js';
import { isFolder, parentOf, coverOf, roomsOf, OUT } from './boards/folder.js';
import { makeMixing } from './sound/mixing.js';
import { icon, setIcon, logo, moreFrom } from './shared/icons.js';
import { OPEN, WITH } from './shared/api.js';
import { partsAfter } from './boards/parts-after.js';
import { toolOf } from './agents/uses.js';
import { SYSTEM, homeOnly } from './cards/system-rules.js';
import { colourHex } from './cards/dress.js';
import { makeTabs } from './boards/tabs.js';
import { closeRing } from './boards/ring.js';
import { MAX_BOARDS } from './boards/layout.js';
import { keepLink, readLink, takeLink } from './shared/links.js';
import { compose, ownId, wayOf } from './boards/nest.js';
import './cards/info.js';
import './cards/fades.js';
import { fleeting } from './boards/fleeting.js';
import { makeTouring } from './agents/touring.js';
import { makeXraying } from './agents/xraying.js';
import { makeBars, tellingBars } from './boards/bars.js';
import { makeMovable } from './boards/movable.js';
import { makeTidying } from './boards/tidying.js';
import { openMenu } from './shared/menu.js';
import { soundRole } from './sound/synth-rules.js';
import { makeAddresses } from './boards/addresses.js';
import { makeMenus } from './boards/menus.js';
import { makeChats } from './agents/chats.js';
import { makeFreezing } from './cards/freezing.js';
import { makeUnseen } from './cards/unseen.js';
import { makeDrawnChoice } from './custom/drawn-choice.js';
import { makePassing } from './boards/passing.js';
import { makeAdding } from './cards/adding.js';
import { makeKeeping } from './boards/keeping.js';
import { makeGestures } from './boards/gestures.js';
import { makeTracing } from './cords/tracing.js';
import { makeSockets } from './cords/sockets.js';
import { makeDrawing } from './cords/drawing.js';
import { makeWiring } from './cords/wiring.js';
import { makeEnds } from './cords/number-ends.js';
import { makeFraming } from './cards/framing.js';
import { makeFitting } from './cards/fitting.js';
import { makeHetuMenu } from './settings/hetu-menu.js';
import { makeChoices } from './settings/choices.js';
import { makeFinding } from './cards/finding.js';
import { makeUndoing } from './boards/undoing.js';
import { makeAnswering } from './agents/answering.js';
import { makeOwnApps } from './cards/own-apps.js';
import { makeLinksOut } from './notes/links-out.js';
import { makeFolding } from './boards/folding.js';
import { makeWorkshop } from './custom/workshop.js';
import { friends } from './friends/friends.js';
import { makeBehind } from './boards/behind.js';
import { makeSyncing } from './boards/syncing.js';
import { makeTabbing } from './boards/tabbing.js';
import { makeRoutineRow } from './agents/routine-row.js';
import { makeUnopened } from './boards/unopened.js';
import { makeShelving } from './cards/shelving.js';
import { makePlacing } from './cards/placing.js';
import { makeFrames } from './cards/frames.js';
import { makePlaying } from './boards/playing.js';
import { makeGuarding } from './cards/guarding.js';
import { makeNesting } from './boards/nesting.js';
import { makeDistance } from './boards/distance.js';
import { makeMovingOn } from './repos/moving-on.js';
import { updates } from './custom/updating.js';
import { waiting } from './agents/all-waits.js';
import { makeFocusing } from './boards/focusing.js';
import {
  PANE_W,
  PANE_H,
  MIN_W,
  MIN_H,
  NOTE_W,
  NOTE_H,
  VIDEO_W,
  VIDEO_H,
  MIDI_W,
  MIDI_H,
  BROWSER_W,
  BROWSER_H,
  NUMBER_W,
  NUMBER_H,
  AI_W,
  AI_H,
  STARTER_W,
  STARTER_H,
  AIS_W,
  AIS_H,
  ACCENTS,
  LABELS,
  BUILTIN,
  OWNERS,
  AI,
  STAGING,
  accentFor,
  labelFor,
} from './cards/kinds.js';
import { makeColumn } from './boards/column.js';
import { makeServing } from './agents/serving.js';
import { makeSounding } from './sound/sounding.js';
import { makeWishing } from './agents/wishing.js';
import { makeRunning } from './boards/running.js';
import { makeSelecting } from './boards/selecting.js';
import { makeStacking } from './boards/stacking.js';
import { makeFlowing } from './cords/flowing.js';
import { makeDropping } from './cards/dropping.js';
import { makeActing } from './cards/acting.js';
import { makeLoading } from './boards/loading.js';
import { makeDressing } from './boards/dressing.js';
import { makeGoing } from './boards/going.js';
import { startGrowing } from './boards/growing.js';
import { makeFixed } from './boards/fixed.js';
import { makeTrouble } from './custom/trouble.js';
import { safe, keyboard, makeSafePanel } from './settings/safe.js';
import { makeSensitive } from './boards/sensitive.js';
import { makeScheme } from './settings/scheme.js';
import { chartLook, lookCss, namesFor, notesLook } from './custom/looks.js';
import { makeParts, get, Updated } from './shared/parts.js'; // everything else comes when it's needed

watchPile();
let crossing = null,
  caught = false;
const el = makeEl((n, act) => trouble.guard(n, act));
const {
  madeOf,
  typeOf,
  takesItem,
  boardOf,
  plainDress,
  iconOf,
  accentOf,
  boardColour,
  showTheme,
  crossFade,
  PLAIN_BOARD,
  chooseAi,
  chooseAiEverywhere,
  dressBoard,
} = makeDressing({
  el,
  board,
  missing,
  fill: (...a) => fill(...a),
  iconButton: (...a) => iconButton(...a),
  here: (...a) => here(...a),
  get crossing() {
    return crossing;
  },
  set crossing(v) {
    crossing = v;
  },
  get caught() {
    return caught;
  },
  set caught(v) {
    caught = v;
  },
  get DARK() {
    return DARK;
  },
  get S() {
    return S;
  },
  get stage() {
    return stage;
  },
  get touch() {
    return touch;
  },
  get settled() {
    return settled;
  },
  get absorb() {
    return absorb;
  },
  get ui() {
    return ui;
  },
  get renderTabs() {
    return renderTabs;
  },
  get switchBoard() {
    return switchBoard;
  },
  get apiKeys() {
    return apiKeys;
  },
  get lookNow() {
    return lookNow;
  },
  get flash() {
    return flash;
  },
  get heldBoard() {
    return heldBoard;
  },
  get titleOf() {
    return titleOf;
  },
  get ai() {
    return ai;
  },
  get made() {
    return made;
  },
  get showCards() {
    return showCards;
  },
  get STILL() {
    return STILL;
  },
  get unfocus() {
    return unfocus;
  },
});
const badge = (name) => el('span', { class: 'badge' }, icon(name));
/** "Theme" in Settings. The server writes the one they chose on the page (data-scheme), or none for the device's. DARK is whether Hetu is dark, by either. */
const SCHEME = makeScheme(window);
SCHEME.set(document.documentElement.dataset.scheme);
const DARK = SCHEME.matchMedia('(prefers-color-scheme: dark)');
// A phone, held either way. (Not a tablet on its side whose keyboard leaves the page low: it would be drawn anew under their typing.)
const PHONE = window.matchMedia(
  '(max-width: 720px), (pointer: coarse) and (max-height: 500px) and (max-width: 1000px)',
);

const NS = 'http://www.w3.org/2000/svg';
const iconButton = (name, label, onclick, extra = {}) =>
  el(
    'button',
    { class: 'icon', type: 'button', 'data-icon': name, 'aria-label': label, title: label, onclick, ...extra },
    icon(name),
  );
const trouble = makeTrouble({
  el,
  iconButton,
  report: OPEN ? null : (text, from) => sendFeedback(from, { noted: text }),
  kindOf: (node) => cardKind(paneById(node.dataset.id)),
});
/** What a report calls a card: its kind, never its title, which someone wrote. */
const cardKind = (p) => (p?.app === 'made' ? 'a custom card' : p ? `the ${labelFor(p.app)} card` : 'a card');
const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- state ----------
const S = {
  email: '',
  apps: [],
  boards: [],
  settings: { dev: false, canDev: false, marks: true, quick: null },
  notes: false,
  ai: false,
  made: [],
  keys: false,
  owner: false,
  ais: false,
  library: null,
  packages: null,
  shelf: '', // where packs come from (shelf/packs.js)
  trusts: [],
  connectors: [],
  makers: {},
  fresh: new Set(),
  current: '',
  focused: null,
  deckOpen: null,
  offline: false,
};
const dirty = new Set();
/** The open board as the page has it (nest.js): the cards of the boards on it are in its layout too. inside: the way to the board
 *  card they went into. S.boards keeps every board as it's saved; touch() brings what changes here there. */
let stage = null;
function board() {
  const b = S.boards.find((x) => x.id === S.current) || S.boards[0];
  if (b && stage?.id !== b.id && !leavingNow) {
    leavingNow = true; // the cards asked meanwhile are still those of the board they leave
    try {
      if (stage) stepAway(stage);
    } finally {
      leavingNow = false;
    }
    stage = fromBehind(b) || {
      id: b.id,
      views: new Map(),
      ...compose(S.boards, b.id),
      get name() {
        return its(this.id)?.name;
      },
      get version() {
        return its(this.id)?.version || 0;
      },
    };
    mark(stage);
  }
  return b && stage;
}
const its = (id) => S.boards.find((b) => b.id === id);

let moves = 0,
  leavingNow = false,
  returning = null; // moves: goes up when `behind` changes. returning: { els, ids }, the cards of the board they came back to, until it's drawn
const {
  behind,
  behindOf,
  meets,
  goOnItem,
  whatGoesOn,
  stepAway,
  lookAgainAt,
  lookAgainAll,
  cardEnded,
  hearBehind,
  signedOut,
  watchBehind,
  saved,
  fromBehind,
  hadBefore,
  allBack,
  endBehind,
  countBehind,
  runsButton,
  running: runningBoards,
} = makeBehind({
  el,
  clearSteps: () => steps?.clear(),
  takesItem,
  PLAIN_BOARD,
  S,
  its,
  relay: (...a) => relay(...a),
  flash: (...a) => flash(...a),
  keepLive,
  flowSoon: (...a) => flowSoon(...a),
  isSensitive: (...a) => isSensitive(...a),
  get moves() {
    return moves;
  },
  set moves(v) {
    moves = v;
  },
  get returning() {
    return returning;
  },
  set returning(v) {
    returning = v;
  },
  get ui() {
    return ui;
  },
  get tabs() {
    return tabs;
  },
  get switchBoard() {
    return switchBoard;
  },
  get paneEls() {
    return paneEls;
  },
  get sensitive() {
    return sensitive;
  },
  get giveEdge() {
    return giveEdge;
  },
  get place() {
    return place;
  },
  get made() {
    return made;
  },
  get pd() {
    return pd;
  },
  get synth() {
    return synth;
  },
  get menuIcon() {
    return menuIcon;
  },
});
const here = () => {
  const s = board();
  return its(s.parts.get(s.inside).board);
};
/** An id for a new card, on the board whose cards are laid out now. */
const cardId = () => {
  const id = newId('p'),
    way = board().inside;
  return way ? `${way}.${id}` : id;
};
/** The panes of the board whose cards are laid out now, without those deeper in. */
const laidOut = () => {
  const { layout, inside } = board();
  return layout.panes.filter((p) => p.id !== OUT && wayOf(p.id) === inside);
};
const appNamed = (name) => S.apps.find((a) => a.name === name);
/** The app a card shows. An empty place shows none, whatever was there before. */
const appOf = (p) => (p.empty ? undefined : appNamed(p.app));
const unopened = makeUnopened(S, {
  can: () => !ui.bar.querySelector('.tab-input') && ui.confirm.hidden,
  draw: () => renderTabs(),
  settled: () => showWrong(),
});
const { cacheSave, load } = makeLoading({
  S,
  unopened,
  dirty,
  keepPlaces,
  get atRest() {
    return atRest;
  },
  get flushSoon() {
    return flushSoon;
  },
  get showMarks() {
    return showMarks;
  },
  get showStrong() {
    return showStrong;
  },
  get showMotion() {
    return showMotion;
  },
  get showScheme() {
    return showScheme;
  },
  get showLook() {
    return showLook;
  },
  get keepSteps() {
    return keepSteps;
  },
});
let saveTimer = 0,
  unsent = false; // unsent: a save didn't get through, so the next look for changes that does sends it again
const {
  atRest,
  touch,
  soil,
  mark,
  gather,
  relay,
  refresh,
  flushSoon,
  flush,
  settled,
  readyToRun,
  yeses,
  absorb,
  showNew,
  lookForChanges,
  deleted,
  setOffline,
} = makeSyncing({
  unopened,
  waiting: updates.heard,
  hearPins: (...a) => shelf.heard(...a),
  showTheme,
  PHONE,
  S,
  dirty,
  board,
  its,
  behind,
  lookAgainAt,
  hearBehind,
  signedOut,
  watchBehind,
  saved,
  cacheSave,
  renderTabs: (...a) => renderTabs(...a),
  placeTabs: (...a) => placeTabs(...a),
  flash: (...a) => flash(...a),
  redraw: (...a) => redraw(...a),
  hearFixed: (...a) => hearFixed(...a),
  showHowto: (...a) => showHowto(...a),
  keepLive,
  flowSoon: (...a) => flowSoon(...a),
  showList: (...a) => showList(...a),
  showCards: (...a) => showCards(...a),
  showInside: (...a) => showInside(...a),
  showSelected: (...a) => showSelected(...a),
  fillWithFocused: (...a) => fillWithFocused(...a),
  unfocus: (...a) => unfocus(...a),
  showWorking: (...a) => showWorking(...a),
  hearWishes: (...a) => hearWishes(...a),
  arrange: (...a) => arrange(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  boardWith: (...a) => boardWith(...a),
  get stage() {
    return stage;
  },
  get saveTimer() {
    return saveTimer;
  },
  set saveTimer(v) {
    saveTimer = v;
  },
  get unsent() {
    return unsent;
  },
  set unsent(v) {
    unsent = v;
  },
  get ui() {
    return ui;
  },
  get readouts() {
    return readouts;
  },
  get pins() {
    return pins;
  },
  get savingTabs() {
    return savingTabs;
  },
  get showHome() {
    return showHome;
  },
  get showLook() {
    return showLook;
  },
  get showDraws() {
    return showDraws;
  },
  get steps() {
    return steps;
  },
  get soiled() {
    return soiled;
  },
  get noteStep() {
    return noteStep;
  },
  get flashing() {
    return flashing;
  },
  get paneEls() {
    return paneEls;
  },
  get zTop() {
    return zTop;
  },
  set zTop(v) {
    zTop = v;
  },
  get locks() {
    return locks;
  },
  get sensitive() {
    return sensitive;
  },
  get leaf() {
    return leaf;
  },
  get paneEl() {
    return paneEl;
  },
  get titleOf() {
    return titleOf;
  },
  get showTitle() {
    return showTitle;
  },
  get showDress() {
    return showDress;
  },
  get giveEdge() {
    return giveEdge;
  },
  get showEmpty() {
    return showEmpty;
  },
  get video() {
    return video;
  },
  get ai() {
    return ai;
  },
  get shot() {
    return shot;
  },
  get keysChanged() {
    return keysChanged;
  },
  get showTrusts() {
    return showTrusts;
  },
  get made() {
    return made;
  },
  get records() {
    return records;
  },
  get newPorts() {
    return newPorts;
  },
  get cordKey() {
    return cordKey;
  },
  get drawCords() {
    return drawCords;
  },
  get showOpen() {
    return showOpen;
  },
  get settleAll() {
    return settleAll;
  },
  get settle() {
    return settle;
  },
  get CODE() {
    return CODE;
  },
  get redrawTalks() {
    return redrawTalks;
  },
  get hearTalks() {
    return hearTalks;
  },
  get hearTest() {
    return hearTest;
  },
  get picking() {
    return picking;
  },
  get viewing() {
    return viewing;
  },
  get hearTour() {
    return hearTour;
  },
});
// ---------- page ----------
const askName = (o) => openPart('cards/library.js', (m) => m.openName({ el, iconButton, ...o }));
/** To a card pinned to the bar. The board takes no press for a moment then, so that the second half of a double press doesn't land on what it asks there. */
function goPinned(card) {
  const b = whoDesk.boardOf(card);
  tabs.shut();
  if (!b) return flash('That card was closed. Undo brings it back, for a day.');
  ui.stage.inert = true;
  clearTimeout(ui.rests);
  ui.rests = setTimeout(() => void (ui.stage.inert = false), 600); // from the last press
  whoDesk.go(b, card);
}
/** What's pinned to the bar has changed. */
function showPins() {
  readouts?.draw();
  if (trust.here) trust.again();
  if (usage.here) usage.again();
}
const ui = {};
let readouts = null,
  pins = null;
let hero = null; // the open board's River Chart, in the page from the start (src/system/open.js)
// Not on a board with custom cards: those came with Hetu, and theirs lie where the chart would be (boards/given.js).
const chartHere = () => (hero && !board()?.layout.panes.some((p) => p.app === 'made') ? hero : null);
function build() {
  waiting.start({ ui, el, fill, iconButton, openPart });
  ui.tabs = el('nav', { class: 'tabs', 'aria-label': 'Boards' });
  ui.menuButton = el(
    'button',
    {
      class: 'mark',
      type: 'button',
      'aria-label': 'Hetu menu',
      title: 'Hetu menu',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      onclick: () => toggleMenu(),
    },
    logo(),
    el('span', { class: 'bar-name' }, 'Hetu ', el('span', { lang: 'zh' }, '河图')),
    el('span', { class: 'mark-more', 'aria-hidden': 'true' }, icon('more')),
  );
  ui.narrow = el(
    'button',
    { class: 'tab bar-narrow', type: 'button', onclick: () => slideSide() },
    icon('sidebar'),
    el('span', { class: 'tab-name' }, 'Narrow bar'),
  );
  ui.docs = el(
    'button',
    {
      class: 'tab bar-docs',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      'aria-label': '洛书 Docs',
      title: 'Docs for making cards',
      onclick: () => openTheDocs(ui.docs.checkVisibility() ? ui.docs : ui.fewDocs),
    },
    icon('book'),
    el('span', { class: 'tab-name' }, ...DOCS_NAME()),
  );
  // The docs' row has the way to the 洛书 board at its end, where the bar is wide. Elsewhere the docs' window has it.
  ui.docsRow = el(
    'div',
    { class: 'foot-row' },
    ui.docs,
    (ui.style = el(
      'span',
      { class: 'foot-acts', hidden: true },
      iconButton('palette', 'Open the 洛书 board', () => openStyle()),
    )),
  );
  ui.system = el('button', {
    class: 'tab bar-docs bar-system',
    type: 'button',
    hidden: true,
    'data-board': SYSTEM,
    onclick: () => switchBoard(SYSTEM),
    ondblclick: () => renameBoard(SYSTEM),
  });
  ui.routineRow = OPEN
    ? null
    : makeRoutineRow({
        ...{ el, fill, icon, iconButton, S, ui, openPart, look: () => lookForChanges() },
        drawn: () => renderTabs(),
        computers: () => settings({ at: 'Computers' }),
        ...{ settings: (at) => settings({ at }), toCard: goPinned, app: (at) => linkedApps({ at }) },
      });
  ui.bar = el(
    'header',
    { class: 'bar' },
    el('div', { class: 'bar-top' }, ui.menuButton),
    ui.tabs,
    el('span', { class: 'offline-note', role: 'status' }, 'Offline. Changes save when you’re back.'),
    (ui.home = el('button', {
      class: 'home-note',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      onclick: () => aboutCopy(),
    })),
    OPEN ? null : ui.waits,
    (ui.outs = el('div', { class: 'outs', role: 'group', 'aria-label': 'Pinned', hidden: true })),
    (ui.safe = el('button', {
      class: 'trusted safe-on',
      'data-own-look': '',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      onclick: () => safety.toggle(),
    })),
    (ui.unlocked = el('button', {
      class: 'trusted unlocked',
      'data-own-look': '',
      type: 'button',
      hidden: true,
      onclick: () => sensitive.lock(board().id),
    })),
    (ui.trusted = el('button', {
      class: 'trusted',
      'data-own-look': '',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      onclick: () => trust.toggle(),
    })),
    (ui.held = el(
      'button',
      {
        class: 'halt-pill held',
        'data-own-look': '',
        type: 'button',
        hidden: true,
        title: 'You stopped everything that agents do. Nothing starts until you let it go on',
        'aria-label': 'All stopped. Let it go on',
        onclick: async () => {
          const no = await ais.halt(false);
          if (no) flash(no);
        },
      },
      icon('play'),
      el('span', {}, 'All stopped. Let it go on'),
    )),
    (ui.halt = el(
      'button',
      { class: 'halt-pill', 'data-own-look': '', type: 'button', hidden: true, onclick: () => stopRuns() },
      icon('stop'),
      el('span', {}, 'Stop all'),
      el('b', {}),
    )),
    (ui.fixes = el('button', {
      class: 'wrong-pill',
      'data-own-look': '',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      onclick: () => wrong.toggle(),
    })),
    (ui.who = el('div', { class: 'who', role: 'group', 'aria-label': 'Who’s here', hidden: true })),
    (ui.spent = el('button', {
      class: 'spent-total',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      onclick: () => usage.toggle(),
    })),
    runsButton(),
    ui.routineRow?.node,
    ui.system,
    ui.docsRow,
    ui.narrow,
    ...(OPEN && !WITH ? [el('a', { class: 'sign-in', href: '/login' }, 'Sign in')] : []),
  );
  tabs = makeTabs({
    el,
    fill,
    icon,
    iconButton,
    openMenu,
    nav: ui.tabs,
    foot: systemBoard,
    routines: ui.routineRow?.listed,
    allWaits: () => (OPEN ? null : ui),
    folds: tabFolds,
    shelf,
    drawn: () => {
      showSystem();
      if (S.ais) ais.again();
      beside?.fresh();
      readouts?.draw();
    },
    boards: () => S.boards.filter(hasTab),
    current: () => S.current,
    groups: groupsNow,
    waits: (id) => asking[id],
    runs: (id) => behind.has(id),
    fresh: (id) => S.fresh.has(id),
    by: (id) => madeBy({ id }),
    mark: markOfBoard,
    place: tabsPlace,
    open: switchBoard,
    rename: renameBoard,
    add: () => (S.home && !S.home.mine ? null : newBoard),
    remove: () => (canGo(S.current) ? confirmDelete : null),
    kept: (id) => !!S.ours?.[id],
    find: () => openBoardFinder(),
    move: () => (OPEN || S.home || S.offline ? null : groupBoard),
    order: () => S.settings.tabs?.order,
    put: moveTabs,
    menu: (node, x, y) => {
      const m = menuFor(node);
      if (m) openMenu(x, y, m.items, { icon: menuIcon, title: m.title, restore: node });
    },
    choices: (ids) => groupChoices(ids),
    newGroup: (ids) => newGroup(ids),
    nameGroup: (id, name) => setGroups(groupsNow().map((g) => (g.id === id ? { ...g, name } : g))),
  });
  readouts = OPEN
    ? null
    : makeReadouts(
        { el, fill, icon, iconButton, openMenu, menuIcon, flash },
        {
          box: ui.outs,
          place: tabsPlace,
          narrow: () => document.body.classList.contains('narrow'),
          list: () => ui.tabs.querySelector('.tab-list'),
          on: () => S.owner && !S.home,
          offline: () => S.offline,
          who: () => S.email,
          open: (p) => board().layout.panes.some((x) => x.id === p.card),
          textOf: (id, name) => (made.here ? made.textOf(id, name) : ''),
          codeOf: (id) => (made.here ? made.codeOf(id) : null),
          titleOf: (p) => S.boards.find((b) => b.id === p.board)?.name || 'its board',
          feeds: (p) => feedsOf(S.boards.find((b) => b.id === p.board)?.layout, p.card, titleOf),
          go: (p) => goPinned(p.card),
          shortcuts: () => (pins ? pins.rows() : []),
          ask: askName,
        },
      );
  pins = OPEN
    ? null
    : makePins(
        { el, fill, icon, iconButton, flash },
        {
          now: () => S.bar,
          heard: (bar) => {
            S.bar = bar;
            cacheSave();
            showPins();
          },
          offline: () => S.offline,
          whatOf: (p) =>
            homeOnly(p) ? 'trust' : p.app === 'usage' && whoDesk.boardOf(ownId(p.id)) === SYSTEM ? 'tokens' : '',
          any: (what) => (what === 'trust' ? S.trusts.length > 0 : ui.spent.hasAttribute('data-has')),
          away: (what) => what === 'tokens' && ui.spent.hidden,
          trusts: () => S.trusts.map((t) => t.id),
          idOf: (p) => ownId(p.id),
          titleOf,
          iconOf,
          boardName: whoDesk.board,
          go: goPinned,
          ask: askName,
        },
      );
  // Cords lie under the cards; the one being drawn lies over them.
  ui.cords = svgEl('svg', { class: 'cords', 'aria-hidden': 'true' });
  ui.drawing = svgEl('svg', { class: 'cords drawing', 'aria-hidden': 'true' });
  // (Not on the second press of a double-click on the cord, which lands on the button that just appeared.)
  ui.world = el('div', { class: 'world' }, ui.cords, ui.drawing);
  ui.empty = el('p', { class: 'empty' });
  ui.starts = el('div', { class: 'starts-bar', 'data-asks': '', role: 'status', hidden: true });
  new ResizeObserver(() => document.body.style.setProperty('--starts', `${ui.starts.offsetHeight}px`)).observe(
    ui.starts,
  ); // the other bars go above it
  ui.trail = el('nav', { class: 'trail', hidden: true, 'aria-label': 'The boards these cards are in' });
  ui.setUp = iconButton(
    'gear',
    'Board settings',
    () => {
      const r = ui.setUp.getBoundingClientRect(),
        b = here();
      openMenu(r.left, r.bottom + 4, () => boardSettings(b), {
        title: `Settings of ${b.name}`,
        icon: menuIcon,
        restore: ui.setUp,
      });
    },
    { class: 'icon board-set', 'aria-haspopup': 'menu' },
  );
  ui.fix = iconButton('boardunlock', 'Play mode', () => clamping.press(), {
    class: 'icon board-set board-lock',
    'aria-pressed': 'false',
  });
  ui.xray = iconButton('xray', 'X-ray', () => (xrays() ? endXray() : startXray()), {
    class: 'icon board-set board-xray',
    'aria-pressed': 'false',
    hidden: true,
  });
  ui.access = iconButton('shield', 'Access', () => openAccess(ui.access), {
    class: 'icon board-set board-access',
    'aria-haspopup': 'dialog',
    hidden: OPEN,
  });
  if (!OPEN) {
    ui.goBack = iconButton('back', 'Back', () => visits.go(-1), { disabled: true });
    ui.goOn = iconButton('into', 'Forward', () => visits.go(1), { disabled: true });
    ui.goes = el('div', { class: 'goes', role: 'group', 'aria-label': 'Where you have been' }, ui.goBack, ui.goOn);
    document.body.classList.add('can-go');
  }
  ui.stage = el('main', { class: 'stage', 'aria-label': 'Board' }, ui.world, ui.empty);
  const hush = makeHush(() => ui.world);
  far = makeFar(
    { el, fill, icon },
    {
      stage: ui.stage,
      layout: () => board().layout,
      closed: () => closed(),
      title: nameOn,
      icon: iconOf,
      accent: accentOf,
      edge: (p) => [p.edge, p.edgeColour],
      says: saysOf,
      moving: () => cordsMoving,
      leaving: () => leaving,
      takes: (p) => paneEls.get(p.id)?.classList.contains('taking'),
      lit: () => {
        const p = lit && traced && paneById(traced.id);
        return lit && { ...lit, id: p ? (coverOf(board().layout, p) || p).id : null };
      },
      go: flyTo,
      extra: () => {
        const { x, y, w, h } = codeCard?.box() || {};
        if (w === undefined) return [];
        return [{ id: CODE_SHAPE, title: 'Code', icon: 'code', accent: 'var(--theme)', box: { x, y, w, h } }];
      },
      changed: (level) => {
        hush(level !== NEAR);
        if (level === NEAR) {
          cordSteady.settle();
          drawCordsNext();
        }
      },
    },
  );
  beside = OPEN
    ? null
    : makeBeside(
        { el },
        {
          stage: ui.stage,
          items: () => [...tabRows(), ...(systemBoard() ? [{ board: systemBoard() }] : [])],
          current: () => S.current,
          layout: (id) => S.boards.find((b) => b.id === id).layout,
          camera: () => board().layout.camera,
          accent: accentOf,
          says: (b) =>
            asking[b.id]
              ? `${asking[b.id]} wait${asking[b.id] === 1 ? 's' : ''} for you`
              : S.fresh.has(b.id)
                ? 'new'
                : '',
          still: () => STILL.matches,
          open: (id, cam) => {
            S.boards.find((b) => b.id === id).layout.camera = { ...cam };
            if (id === S.current) board().layout.camera = { ...cam };
            else switchBoard(id);
            cameraMoved();
          },
          view: (id) => {
            const r = ui.stage.getBoundingClientRect(),
              l = S.boards.find((b) => b.id === id).layout;
            return l.camera?.scale >= READS ? { ...l.camera } : fit(roomsOf(l), r.width, r.height);
          },
          changed: () => showScale(),
        },
      );
  ui.deck = el('main', { class: 'deck', 'aria-label': 'Board' });
  ui.zoomText = el(
    'button',
    {
      class: 'zoom-text',
      type: 'button',
      title: 'Back to 100%',
      onclick: () => (beside?.on() ? beside.fly(S.current) : setScale(1)),
    },
    '100%',
  );
  ui.back = iconButton('undo', 'Undo', () => takeStep(false), { class: 'icon zoom-do', disabled: true });
  ui.again = iconButton('redo', 'Redo', () => takeStep(true), { class: 'icon zoom-do', disabled: true });
  ui.zoom = el(
    'div',
    { class: 'zoom', role: 'group', 'aria-label': 'Undo and zoom' },
    el('span', { class: 'zoom-steps' }, ui.back, ui.again),
    iconButton('minus', 'Zoom out', () => zoomCentre(1 / 1.2), { class: 'icon zoom-do' }),
    ui.zoomText,
    iconButton('plus', 'Zoom in', () => zoomCentre(1.2), { class: 'icon zoom-do' }),
    iconButton('fit', 'Show everything', recenter, { class: 'icon zoom-do' }),
    iconButton('tidy', 'Tidy up…', () => askTidy(), {
      class: 'icon zoom-do',
      'aria-haspopup': 'dialog',
      'data-act': 'tidy',
    }),
  );
  ui.add = el(
    'button',
    {
      class: 'add',
      type: 'button',
      'aria-label': 'Open an app on this board',
      'aria-expanded': 'false',
      onclick: () => togglePanel(),
    },
    icon('plus'),
  );
  ui.undo = el('div', { class: 'picked undo', hidden: true });
  ui.panel = el('div', { class: 'panel', hidden: true, role: 'dialog', 'aria-label': 'Open an app' });
  ui.menu = el('div', { class: 'menu', hidden: true, role: 'menu' });
  ui.spend = el('div', { class: 'spend', hidden: true, role: 'dialog', 'aria-label': 'Tokens used' });
  ui.aiList = el('div', { class: 'spend', hidden: true, role: 'dialog', 'aria-label': 'Connected AIs' });
  ui.whoCard = el('div', { class: 'spend who-card', hidden: true, role: 'dialog', 'aria-label': 'Who this is' });
  ui.wrong = el('div', { class: 'spend wrong', hidden: true, role: 'dialog', 'aria-label': 'To fix on this board' });
  ui.trusts = el('div', { class: 'spend trusts', hidden: true, role: 'dialog', 'aria-label': 'Agents you trust' });
  ui.safety = el('div', { class: 'spend safety', hidden: true, role: 'dialog', 'aria-label': 'Safe mode' });
  ui.confirm = el('div', { class: 'confirm', hidden: true, role: 'alertdialog', 'aria-label': 'Delete this board?' });
  ui.picked = el('div', { class: 'picked', hidden: true, role: 'toolbar', 'aria-label': 'Selected cards' });
  ui.traced = el('div', { class: 'picked', hidden: true, role: 'toolbar', 'aria-label': 'What’s being looked at' });
  Object.assign(ui, tellingBars(el));
  document.body.append(
    ui.undo,
    ui.picked,
    ui.traced,
    ui.tidied,
    ui.rewired,
    ui.news,
    ui.updates,
    ui.bar,
    ui.trail,
    ui.stage,
    ui.setUp,
    ui.fix,
    ui.xray,
    ui.access,
    ...(ui.goes ? [ui.goes] : []),
    ui.deck,
    ui.zoom,
    ui.starts,
    ui.add,
    ui.panel,
    ui.menu,
    ui.spend,
    ui.aiList,
    ui.whoCard,
    ui.wrong,
    ui.trusts,
    ui.safety,
    ui.confirm,
  );
  sensitive = makeSensitive(helpers, {
    button: () => ui.unlocked,
    board: () => board()?.id,
    changed: () => {
      showLocks();
      steps?.save();
      lookAgainAll();
    },
    say: flash,
  });
  guardLocked();
  clamping.guard();
  wireXray();
  safety = makeSafePanel(helpers, { button: () => ui.safe, panel: () => ui.safety, leave: againSafely });
  // First, so what's pressed carries its keys before anything else hears of it. Not in play mode, which is for using the cards, nor where Shift does nothing.
  holdKeys = makeHoldKeys({
    el,
    icon,
    iconButton,
    stage: ui.stage,
    folded: OPEN,
    typing: typesIn,
    can: () =>
      keysWork({ board: board(), away: PHONE.matches || S.focused || beside?.on() || ui.stage.hidden, locked: fixed }),
  });
  ui.zoom.after(holdKeys.root);
  wireBoard();
  foldsAway(ui.zoom);
  standBars();
  makeMovable(el, [ui.picked, ui.traced], [ui.stage, ui.deck]);
  clearCorner = keepClear();
  watchInside();
  setInterval(showNeeds, 1000);
  if (!OPEN) {
    wireTour();
    visits.wire();
  }
  if (!OPEN) {
    const g = makeGlance({ el, fill }, { bar: () => ui.bar });
    g.of(ui.spent, () => (usage.here ? usage.glance() : null));
    g.of(ui.trusted, () => (trust.here ? trust.glance() : null));
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', pointToStart, true);
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('dialog.sure')) return; // what asked for the check stays open under it
    if (!ui.panel.hidden && !ui.panel.contains(e.target) && !ui.add.contains(e.target)) togglePanel(false);
    if (!ui.menu.hidden && !ui.menu.contains(e.target) && !ui.menuButton.contains(e.target)) toggleMenu(false);
    if (!ui.spend.hidden && !ui.spend.contains(e.target) && !e.target.closest('.spent-total, .spent'))
      usage.toggle(false);
    if (!ui.aiList.hidden && !ui.aiList.contains(e.target) && !e.target.closest('.who')) ais.toggle(false);
    if (!ui.whoCard.hidden && !ui.whoCard.contains(e.target) && !e.target.closest('.who')) ais.close();
    if (!ui.wrong.hidden && !ui.wrong.contains(e.target) && !e.target.closest('.wrong-pill, .due-tag, .menu'))
      wrong.close();
    if (!ui.trusts.hidden && !ui.trusts.contains(e.target) && !ui.trusted.contains(e.target)) trust.toggle(false);
    if (!ui.safety.hidden && !ui.safety.contains(e.target) && !ui.safe.contains(e.target)) safety.toggle(false);
    if (!ui.confirm.hidden && !ui.confirm.contains(e.target) && !e.target.closest('.tab-delete, .home-note'))
      closeConfirm();
  });
  PHONE.addEventListener('change', () => {
    beside?.leave();
    render();
  });
  DARK.addEventListener('change', showTheme);
  window.addEventListener('resize', () => {
    if (S.focused) fillWithFocused();
    beside?.fresh();
  });
}

function render() {
  if (S.focused) unfocus();
  if (within && (within.board !== board().id || !paneById(within.id))) closeInside();
  relay(board());
  showTrail();
  selected.clear();
  showSelected();
  closeRing();
  endUndo();
  ui.tidied.hidden = true;
  if (traced && (PHONE.matches || !(tracedCord() || paneById(traced.id)))) endTrace();
  document.body.classList.toggle('phone', PHONE.matches);
  ui.stage.classList.toggle('with-chart', !!chartHere());
  if (hero) hero.hidden = !chartHere();
  showSide();
  renderTabs();
  friends.here();
  showTheme();
  showLoad();
  video.finish();
  keepLive();
  usage.show(null); // another board's
  sensitive.show();
  if (S.ai) ai.refresh();
  closeDeckView();
  if (PHONE.matches) renderDeck();
  else renderBoard();
  if (S.ais) {
    parts.also(ais);
    ais.again();
  }
  if (S.trusts.length) parts.also(trust);
  showWorking();
  seeRepo();
  updates.see();
  showSteps();
  showFixed();
  placed();
  if (S.ai) {
    parts.also(ai);
    parts.also(usage);
  } // what the board used, and the chains that wait for a yes
}

let asking = {};
let tabs,
  savingTabs = 0;
let sliding = null;
const {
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
} = makeTabbing({
  unopened,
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
  running: runningBoards,
  endBehind,
  cacheSave,
  ui,
  flash: (...a) => flash(...a),
  cameraMoved: (...a) => cameraMoved(...a),
  fillWithFocused: (...a) => fillWithFocused(...a),
  sfx: (...a) => sfx(...a),
  get readouts() {
    return readouts;
  },
  get asking() {
    return asking;
  },
  set asking(v) {
    asking = v;
  },
  get tabs() {
    return tabs;
  },
  get savingTabs() {
    return savingTabs;
  },
  set savingTabs(v) {
    savingTabs = v;
  },
  get sliding() {
    return sliding;
  },
  set sliding(v) {
    sliding = v;
  },
  get showHome() {
    return showHome;
  },
  get when() {
    return when;
  },
  get closeConfirm() {
    return closeConfirm;
  },
  get switchBoard() {
    return switchBoard;
  },
  get newBoard() {
    return newBoard;
  },
  get openOurs() {
    return openOurs;
  },
  get hasDocs() {
    return hasDocs;
  },
  get steps() {
    return steps;
  },
  get boardsHere() {
    return boardsHere;
  },
  get showSteps() {
    return showSteps;
  },
  get saidStep() {
    return saidStep;
  },
  get STILL() {
    return STILL;
  },
});
const {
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
} = makeKeeping({
  openPart: (...a) => openPart(...a),
  nameOf: (p) => titleOf(p),
  badgeOf: (p) => el('span', { class: 'badge', style: { color: accentOf(p) } }, icon(iconOf(p))),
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
  settings: (...a) => settings(...a),
  endUndo: (...a) => endUndo(...a),
  flash: (...a) => flash(...a),
  heldBoard: (...a) => heldBoard(...a),
  didIt: (...a) => didIt(...a),
  showCards: (...a) => showCards(...a),
  goIn: (...a) => goIn(...a),
  showTrail: (...a) => showTrail(...a),
  recenter: (...a) => recenter(...a),
  unfocus: (...a) => unfocus(...a),
  held: (...a) => held(...a),
  usedOn: (...a) => usedOn(...a),
  get saveTimer() {
    return saveTimer;
  },
  get tabs() {
    return tabs;
  },
  get undoIds() {
    return undoIds;
  },
  get steps() {
    return steps;
  },
  get wished() {
    return wished;
  },
  get tool() {
    return tool;
  },
  get agentSteps() {
    return agentSteps;
  },
  get judge() {
    return judge;
  },
});
let guideKnows = null; // told when the server has said whose keys are there (ai.js)
let safety = null;
const {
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
  linkedApps,
  apiKeys,
} = makeHetuMenu({
  ...{ filesFor: () => opening.forSettings(), chooseAiEverywhere, showCard: (...a) => showCard(...a) },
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
  goPinned,
  setMarks: (...a) => setMarks(...a),
  setStrong: (...a) => setStrong(...a),
  setCalm: (...a) => setCalm(...a),
  setLoad: (...a) => setLoad(...a),
  setDraws: (...a) => setDraws(...a),
  setLook: (...a) => setLook(...a),
  setScheme: (...a) => setScheme(...a),
  setStable: (...a) => setStable(...a),
  linksOut: () => linksOut,
  setEdge: (...a) => setEdge(...a),
  setSee: (...a) => setSee(...a),
  setQuick: (...a) => setQuick(...a),
  setQuickMenu: (...a) => setQuickMenu(...a),
  setDevMode: (...a) => setDevMode(...a),
  setMode: (...a) => setMode(...a),
  inMode: (...a) => inMode(...a),
  quickKinds: (...a) => quickKinds(...a),
  offerUndo: (...a) => offerUndo(...a),
  endUndo: (...a) => endUndo(...a),
  noteStep: (...a) => noteStep(...a),
  noWayBack: (...a) => noWayBack(...a),
  takeStep: (...a) => takeStep(...a),
  showStep: (...a) => showStep(...a),
  flash: (...a) => flash(...a),
  addPane: (...a) => addPane(...a),
  missing,
  redraw: (...a) => redraw(...a),
  keysChanged: (...a) => keysChanged(...a),
  keepLive,
  cameraMoved: (...a) => cameraMoved(...a),
  recenter: (...a) => recenter(...a),
  unfocus: (...a) => unfocus(...a),
  calm: (...a) => calm(...a),
  stable: (...a) => stable(...a),
  edgeOn: (...a) => edgeOn(...a),
  pickKinds: (...a) => pickKinds(...a),
  mayPlug: (...a) => mayPlug(...a),
  inView: (...a) => inView(...a),
  openPart: (...a) => openPart(...a),
  isFixed: (...a) => isFixed(...a),
  fixed: (...a) => fixed(...a),
  held: (...a) => held(...a),
  paneById: (...a) => paneById(...a),
  connectAi: (...a) => connectAi(...a),
  mayDev: (...a) => mayDev(...a),
  get stage() {
    return stage;
  },
  get saveTimer() {
    return saveTimer;
  },
  get agentSteps() {
    return agentSteps;
  },
  set guideKnows(v) {
    guideKnows = v;
  },
  get newKey() {
    return newKey;
  },
  get kinds() {
    return kinds;
  },
  get togglePanel() {
    return togglePanel;
  },
  get USUAL() {
    return USUAL;
  },
  get undoIds() {
    return undoIds;
  },
  get steps() {
    return steps;
  },
  get stepping() {
    return stepping;
  },
  set stepping(v) {
    stepping = v;
  },
  get NOT() {
    return NOT;
  },
  get paneEls() {
    return paneEls;
  },
  get helpers() {
    return helpers;
  },
  get sensitive() {
    return sensitive;
  },
  get titleOf() {
    return titleOf;
  },
  get nameOn() {
    return nameOn;
  },
  get showDress() {
    return showDress;
  },
  get ai() {
    return ai;
  },
  get usage() {
    return usage;
  },
  get ais() {
    return ais;
  },
  get trust() {
    return trust;
  },
  get made() {
    return made;
  },
  get things() {
    return things;
  },
  get beside() {
    return beside;
  },
  get wheel() {
    return wheel;
  },
  get xrays() {
    return xrays;
  },
  get sounds() {
    return sounds;
  },
  get mods() {
    return mods;
  },
});
let boardLoad = null,
  loadComes = null,
  loadSoon = 0;
let drawing = null;
let schemeHere = null; // a Desk action's, for this tab only
const {
  showMarks,
  setMarks,
  showStrong,
  setStrong,
  calm,
  showMotion,
  setCalm,
  loadPart,
  showLoad,
  setLoad,
  showScheme,
  lookNow,
  showLook,
  drawsNow,
  drawsOf,
  drawsHow,
  drawer,
  showDraws,
  setDraws,
  setLook,
  setScheme,
  stable,
  setStable,
  edgeOn,
  setEdge,
  setSee,
  setQuick,
  setQuickMenu,
  setDevMode,
  setMode,
  inMode,
  followDev,
} = makeChoices({
  showEmpty: (...a) => showEmpty(...a),
  iconOf,
  accentOf,
  crossFade,
  SCHEME,
  DARK,
  fill,
  el,
  S,
  board,
  here,
  appOf,
  cacheSave,
  flush,
  ui,
  settings,
  missing,
  showCard: (...a) => showCard(...a),
  closeUp: (...a) => closeUp(...a),
  paneById: (...a) => paneById(...a),
  titleFor: (...a) => titleFor(...a),
  mayDev: (...a) => mayDev(...a),
  get saveTimer() {
    return saveTimer;
  },
  get boardLoad() {
    return boardLoad;
  },
  set boardLoad(v) {
    boardLoad = v;
  },
  get loadComes() {
    return loadComes;
  },
  set loadComes(v) {
    loadComes = v;
  },
  get loadSoon() {
    return loadSoon;
  },
  set loadSoon(v) {
    loadSoon = v;
  },
  get drawing() {
    return drawing;
  },
  set drawing(v) {
    drawing = v;
  },
  get schemeHere() {
    return schemeHere;
  },
  set schemeHere(v) {
    schemeHere = v;
  },
  get helpers() {
    return helpers;
  },
  get showDress() {
    return showDress;
  },
  get showStarts() {
    return showStarts;
  },
  get happen() {
    return happen;
  },
  get ais() {
    return ais;
  },
  get made() {
    return made;
  },
  get drawCords() {
    return drawCords;
  },
  get drawCordsNext() {
    return drawCordsNext;
  },
  get mods() {
    return mods;
  },
});
const { newKey, kinds, togglePanel } = makeAdding({
  VIDEO_W,
  VIDEO_H,
  BROWSER_W,
  BROWSER_H,
  NUMBER_W,
  AI_W,
  AI_H,
  STARTER_W,
  STARTER_H,
  AIS_W,
  AIS_H,
  OWNERS,
  accentFor,
  typeOf,
  iconOf,
  accentOf,
  badge,
  labelFor,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  board,
  here,
  touch,
  ui,
  toggleMenu,
  openClosed,
  placeType,
  pasteArtifact,
  settings,
  create: (...a) => create(...a),
  openFinder: (...a) => openFinder(...a),
  placeSaved: (...a) => placeSaved(...a),
  newNote: (...a) => newNote(...a),
  pinNote: (...a) => pinNote(...a),
  addPane: (...a) => addPane(...a),
  addSet: (...a) => addSet(...a),
  missing,
  showTitle: (...a) => showTitle(...a),
  ontoBoard: (...a) => ontoBoard(...a),
  cardSize: (...a) => cardSize(...a),
  held: (...a) => held(...a),
  titleOf: (...a) => titleOf(...a),
  paneById: (...a) => paneById(...a),
  devOn: (...a) => devOn(...a),
  get placeItems() {
    return placeItems;
  },
  get savedMenu() {
    return savedMenu;
  },
  get helpers() {
    return helpers;
  },
  get key() {
    return key;
  },
  get FILE_W() {
    return FILE_W;
  },
  get FILE_H() {
    return FILE_H;
  },
  get GARDEN_W() {
    return GARDEN_W;
  },
  get GARDEN_H() {
    return GARDEN_H;
  },
});
let undoIds = [],
  undoCord = null,
  undoPieces = null,
  undoTimer = 0; // undoCord: the cord whose place that card took. undoPieces: the notes made with them, when that isn't every note they show
const {
  USUAL,
  pickKinds,
  quickKinds,
  openQuick,
  mouseSpot,
  toBoard,
  create,
  bringIn,
  openFinder,
  openBoardFinder,
  fitsIn,
  offerUndo,
  endUndo,
  undoCard,
} = makeFinding({
  accentFor,
  PLAIN_BOARD,
  badge,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  board,
  touch,
  ui,
  groupsNow,
  switchBoard,
  toggleMenu,
  pasteArtifact,
  kinds,
  togglePanel,
  takeStep: (...a) => takeStep(...a),
  roomFor: (...a) => roomFor(...a),
  flash: (...a) => flash(...a),
  flowSoon: (...a) => flowSoon(...a),
  shift: (...a) => shift(...a),
  ontoBoard: (...a) => ontoBoard(...a),
  comeNear: (...a) => comeNear(...a),
  cameraMoved: (...a) => cameraMoved(...a),
  isNewest: (...a) => isNewest(...a),
  inView: (...a) => inView(...a),
  openPart: (...a) => openPart(...a),
  held: (...a) => held(...a),
  paneById: (...a) => paneById(...a),
  cordInto: (...a) => cordInto(...a),
  get tabs() {
    return tabs;
  },
  get undoIds() {
    return undoIds;
  },
  set undoIds(v) {
    undoIds = v;
  },
  get undoCord() {
    return undoCord;
  },
  set undoCord(v) {
    undoCord = v;
  },
  get undoPieces() {
    return undoPieces;
  },
  set undoPieces(v) {
    undoPieces = v;
  },
  get undoTimer() {
    return undoTimer;
  },
  set undoTimer(v) {
    undoTimer = v;
  },
  get steps() {
    return steps;
  },
  get makeWay() {
    return makeWay;
  },
  get cordsNow() {
    return cordsNow;
  },
  get showOnce() {
    return showOnce;
  },
  get underFeeder() {
    return underFeeder;
  },
  get tooTight() {
    return tooTight;
  },
  get removePane() {
    return removePane;
  },
  get video() {
    return video;
  },
  get ai() {
    return ai;
  },
  get portPoint() {
    return portPoint;
  },
  get drawCords() {
    return drawCords;
  },
  get outOfReach() {
    return outOfReach;
  },
  get aisOut() {
    return aisOut;
  },
  get beside() {
    return beside;
  },
  get far() {
    return far;
  },
  get pointer() {
    return pointer;
  },
});
let steps = null,
  stepIs = null,
  others = false,
  stepping = false; // stepIs: what the next step is called, when what changed doesn't say it
let typedIn = null;
const {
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
  settingsItems,
  cardSteps,
} = makeUndoing({
  menuUnder,
  held: (...a) => held(...a),
  touch: (...a) => touch(...a),
  get made() {
    return made;
  },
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
  flash: (...a) => flash(...a),
  redraw: (...a) => redraw(...a),
  heldBoard: (...a) => heldBoard(...a),
  keyOff: (...a) => keyOff(...a),
  keepLive,
  flowSoon: (...a) => flowSoon(...a),
  showCards: (...a) => showCards(...a),
  clearSelected: (...a) => clearSelected(...a),
  flyTo: (...a) => flyTo(...a),
  openPart: (...a) => openPart(...a),
  isFixed: (...a) => isFixed(...a),
  homeOf: (...a) => homeOf(...a),
  paneById: (...a) => paneById(...a),
  boardWith: (...a) => boardWith(...a),
  get stage() {
    return stage;
  },
  get saveTimer() {
    return saveTimer;
  },
  get tabs() {
    return tabs;
  },
  get undoIds() {
    return undoIds;
  },
  get steps() {
    return steps;
  },
  set steps(v) {
    steps = v;
  },
  get stepIs() {
    return stepIs;
  },
  set stepIs(v) {
    stepIs = v;
  },
  get others() {
    return others;
  },
  set others(v) {
    others = v;
  },
  get stepping() {
    return stepping;
  },
  set stepping(v) {
    stepping = v;
  },
  get typedIn() {
    return typedIn;
  },
  set typedIn(v) {
    typedIn = v;
  },
  get paneEls() {
    return paneEls;
  },
  get sensitive() {
    return sensitive;
  },
  get titleOf() {
    return titleOf;
  },
  get notes() {
    return notes;
  },
  get video() {
    return video;
  },
  get ai() {
    return ai;
  },
  get key() {
    return key;
  },
  get style() {
    return style;
  },
  get shot() {
    return shot;
  },
  get page() {
    return page;
  },
  get filed() {
    return filed;
  },
  get records() {
    return records;
  },
  get inventory() {
    return ownApps.inventory;
  },
  get tasks() {
    return tasks;
  },
  get garden() {
    return garden;
  },
  get drawCords() {
    return drawCords;
  },
  get outOfReach() {
    return outOfReach;
  },
  get STILL() {
    return STILL;
  },
  get endTrace() {
    return endTrace;
  },
  get beside() {
    return beside;
  },
  get keepBefore() {
    return keepBefore;
  },
  get glide() {
    return glide;
  },
});
// ---------- back and forward (going.js, and places.js has the rules) ----------
/** The card on the board that a card is part of: itself, or the stack or board card it's in. */
const standsFor = (id) => coverOf(seen(), paneById(id))?.id || id;
const visits = makeGoing({
  board: () => board(),
  its,
  pane: (id) => paneById(id),
  standsFor,
  node: (id) => paneEls.get(id),
  size: () => ui.stage.getBoundingClientRect(),
  title: (p) => titleOf(p),
  icon: iconOf,
  plain: PLAIN_BOARD.icon,
  phone: () => PHONE.matches,
  still: () => STILL.matches,
  full: () => S.focused && { id: S.focused.id === CODE ? '' : S.focused.id, cam: S.focused.cam },
  deck: () => S.deckOpen,
  chosen: () => selected,
  traced: () => traced,
  around: () => beside?.on(),
  stepping: () => stepping,
  fixed: (id) => fixed(id),
  hasCords: (id) => hasCords(id),
  typesIn: (node) => typesIn(node),
  arrows: () => ui.goOn && [ui.goBack, ui.goOn],
  unfill: () => unfocus(),
  closeDeck: () => closeDeckView(),
  leaveAround: () => beside.leave(),
  open: (id) => switchBoard(id),
  goIn: (way) => goIn(way),
  letGo: () => {
    clearSelected();
    endTrace();
  },
  fly: (id) => flyTo([id]),
  look: (cam, atOnce) => {
    if (atOnce) {
      board().layout.camera = cam;
      cameraMoved();
    } else glide(new Map(), () => cam);
  },
  lift: (id) => {
    lift(paneById(id));
    picking?.use(id);
  },
  trace: (id) => trace(id),
  choose: (id) => {
    selected.add(id);
    showSelected();
  },
  fill: (id) => focusPane(id),
});
const { placed } = visits;
/** The places wait in this tab only, as the steps do. */
function keepPlaces() {
  if (OPEN) return;
  const at = `${S.home ? 'hetu-home' : 'hetu-desk'}:places:${S.email}`;
  visits.start({
    get: () => sessionStorage.getItem(at),
    set: (text) => {
      try {
        sessionStorage.setItem(at, text);
      } catch {}
    },
  });
}

const { roomFor, keepLines, keepCards, placeSaved } = makeShelving({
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
  flash: (...a) => flash(...a),
  landing: (...a) => landing(...a),
  keepLive,
  flowSoon: (...a) => flowSoon(...a),
  openPart: (...a) => openPart(...a),
  held: (...a) => held(...a),
  paneById: (...a) => paneById(...a),
  get made() {
    return made;
  },
  get saveTimer() {
    return saveTimer;
  },
  get makeWay() {
    return makeWay;
  },
  get paneEls() {
    return paneEls;
  },
  get titleOf() {
    return titleOf;
  },
  get showEmpty() {
    return showEmpty;
  },
  get video() {
    return video;
  },
  get ai() {
    return ai;
  },
  get drawCords() {
    return drawCords;
  },
  get settleAll() {
    return settleAll;
  },
  get endTrace() {
    return endTrace;
  },
  get sensitive() {
    return sensitive;
  },
});
const { copyItem, duplicate, pasteItem, cardKeys, boardItems, placeItems, savedMenu } = makePassing({
  PLAIN_BOARD,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  dirty,
  board,
  its,
  here,
  cardId,
  laidOut,
  cacheSave,
  touch,
  gather,
  refresh,
  flush,
  settled,
  showNew,
  ui,
  renderTabs,
  switchBoard,
  MAX_BOARDS,
  togglePanel,
  bringIn,
  offerUndo,
  endUndo,
  nameStep,
  soiled,
  noteStep,
  takeStep,
  roomFor,
  flash: (...a) => flash(...a),
  landing: (...a) => landing(...a),
  addPane: (...a) => addPane(...a),
  heldBoard: (...a) => heldBoard(...a),
  showEmpty: (...a) => showEmpty(...a),
  keepLive,
  drawCords: (...a) => drawCords(...a),
  flowSoon: (...a) => flowSoon(...a),
  settleAll: (...a) => settleAll(...a),
  showCards: (...a) => showCards(...a),
  clearSelected: (...a) => clearSelected(...a),
  showSelected: (...a) => showSelected(...a),
  endTrace: (...a) => endTrace(...a),
  flyTo: (...a) => flyTo(...a),
  unfocus: (...a) => unfocus(...a),
  sfx: (...a) => sfx(...a),
  openPart: (...a) => openPart(...a),
  held: (...a) => held(...a),
  titleOf: (...a) => titleOf(...a),
  paneById: (...a) => paneById(...a),
  toBoard: (...a) => toBoard(...a),
  get pressedAt() {
    return pressedAt;
  },
  get stage() {
    return stage;
  },
  get saveTimer() {
    return saveTimer;
  },
  get undoIds() {
    return undoIds;
  },
  get steps() {
    return steps;
  },
  get paneEls() {
    return paneEls;
  },
  get selected() {
    return selected;
  },
  get sensitive() {
    return sensitive;
  },
  get video() {
    return video;
  },
  get ai() {
    return ai;
  },
  get key() {
    return key;
  },
  get page() {
    return page;
  },
  get filed() {
    return filed;
  },
  get items() {
    return items;
  },
  get menuIcon() {
    return menuIcon;
  },
  get KEY() {
    return KEY;
  },
});
let flashing = false,
  flashTimer = 0;
const {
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
} = makePlacing({
  get phoneList() {
    return phoneList;
  },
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
  flowSoon: (...a) => flowSoon(...a),
  cameraMoved: (...a) => cameraMoved(...a),
  recenter: (...a) => recenter(...a),
  sfx: (...a) => sfx(...a),
  openPart: (...a) => openPart(...a),
  held: (...a) => held(...a),
  get hero() {
    return chartHere();
  },
  get flashing() {
    return flashing;
  },
  set flashing(v) {
    flashing = v;
  },
  get flashTimer() {
    return flashTimer;
  },
  set flashTimer(v) {
    flashTimer = v;
  },
  get makeWay() {
    return makeWay;
  },
  get tooTight() {
    return tooTight;
  },
  get paneEls() {
    return paneEls;
  },
  get showEmpty() {
    return showEmpty;
  },
  get ai() {
    return ai;
  },
  get drawCords() {
    return drawCords;
  },
  get endTrace() {
    return endTrace;
  },
});
startGrowing({ S, el, here, board, soil, cacheSave, flushSoon: () => flushSoon(), flash });
const {
  roomNow,
  makeWay,
  fitMade,
  fitThese,
  fitItem,
  cordsNow,
  showOnce,
  underFeeder,
  tooTight,
  closeCards,
  removePane,
} = makeFitting({
  MIN_H,
  VIDEO_W,
  VIDEO_H,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  board,
  behindOf,
  touch,
  settled,
  ui,
  renderTabs,
  stable,
  endUndo,
  boardsHere,
  notHers,
  typesIn,
  takeStep,
  flash,
  narrowest,
  heroRoom,
  keyOff: (...a) => keyOff(...a),
  keepLive,
  flowSoon: (...a) => flowSoon(...a),
  settleAll: (...a) => settleAll(...a),
  settleFrames: (...a) => settleFrames(...a),
  dropEmptyFolders: (...a) => dropEmptyFolders(...a),
  showSelected: (...a) => showSelected(...a),
  sfx: (...a) => sfx(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  fixed: (...a) => fixed(...a),
  held: (...a) => held(...a),
  locked: (...a) => locked(...a),
  unlockFor: (...a) => unlockFor(...a),
  paneById: (...a) => paneById(...a),
  get undoIds() {
    return undoIds;
  },
  get steps() {
    return steps;
  },
  get stepIs() {
    return stepIs;
  },
  set stepIs(v) {
    stepIs = v;
  },
  get others() {
    return others;
  },
  get paneEls() {
    return paneEls;
  },
  get selected() {
    return selected;
  },
  get leaf() {
    return leaf;
  },
  get titleOf() {
    return titleOf;
  },
  get place() {
    return place;
  },
  get raise() {
    return raise;
  },
  get showEmpty() {
    return showEmpty;
  },
  get key() {
    return key;
  },
  get made() {
    return made;
  },
  get page() {
    return page;
  },
  get filed() {
    return filed;
  },
  get drawCords() {
    return drawCords;
  },
  get drawCordsSoon() {
    return drawCordsSoon;
  },
  get settle() {
    return settle;
  },
  get codeCard() {
    return codeCard;
  },
  get devCard() {
    return devCard;
  },
});
// ---------- panes ----------
const paneEls = new Map();
const selected = new Set(); // the cards chosen to move or fold together, by id
/** The cards that a button on this card's bar is for: all that are chosen when it's one of them, itself first, and else only this one. */
const withChosen = (id) =>
  selected.size > 1 && selected.has(id) && !S.focused && !S.deckOpen
    ? [id, ...[...selected].filter((x) => x !== id && paneById(x))]
    : [id];
let choosing = false; // begun from a card's menu, for a finger, which has no Shift: a press on a bar takes that card in or lets go of it
let zTop = 1;
/** Draw a card again without moving the board. On a phone that's a column that scrolls: it's shorter while a card is drawn, and Safari moves it up then. */
function stay(change) {
  const at = ui.deck.scrollTop;
  change();
  if (PHONE.matches && ui.deck.scrollTop !== at) ui.deck.scrollTop = at;
}
const helpers = {
  night: DARK,
  el,
  fill,
  stay,
  iconButton,
  setIcon,
  icon,
  openMenu,
  turns: (id, state) => turns(id, state),
  clamping: () => clamping, // whether a card's controls are locked (boards/clamping.js)
  shaping: () => acting.shaping, // which shape of screen a card shows (cards/shaping.js)
  driven: () => drives, // the controls that a cord moves (cords/drives.js)
};
// On the phone a card is as high as what's in it, so the last heights are kept, and nothing moves when it comes.
const HEIGHTS = 'hetu-desk:heights',
  heights = (() => {
    try {
      return JSON.parse(localStorage.getItem(HEIGHTS)) || {};
    } catch {
      return {};
    }
  })();
addEventListener('pagehide', () => {
  if (!PHONE.matches || !paneEls.size || S.deckOpen) return;
  const now = {};
  for (const [id, node] of paneEls) {
    const inside = node.querySelector('.pane-body').firstElementChild;
    if (!inside.matches('.pane-wait') && inside.offsetHeight) now[id] = inside.offsetHeight;
  }
  try {
    localStorage.setItem(HEIGHTS, JSON.stringify(now));
  } catch {}
});
/** What's inside the cards comes after the board (parts.js). */
moreFrom(() => get('shared/more-icons.js'));
const parts = makeParts({
  el,
  icon,
  stillHere: (p) => paneById(p.id),
  broke: (e, node) => trouble.show(e, { node }),
  tall: (p) => (PHONE.matches && heights[p.id] ? `${heights[p.id]}px` : null),
  came: () => {
    if (!board()) return;
    keepLive();
    usage.marks();
    if (S.ai) ai.refresh();
    flowSoon();
  },
  drew: () => {
    if (board()) showStarts();
  },
});
/** Open a popup, whose file may still have to come. */
const openPart = (file, open) => get(file).then(open, missing);
/** Say that a file for something they asked for didn't come. */
function missing(e) {
  console.error(e);
  flash(
    e instanceof Updated
      ? 'Hetu has a new version. Reload the page first.'
      : 'That didn’t arrive. Check your connection, then try again.',
  );
}
const { frameFor, redraw, reloadApps, paneTools } = makeFrames({
  OWNERS,
  AI,
  STAGING,
  takesItem,
  iconOf,
  labelFor,
  el,
  iconButton,
  S,
  board,
  here,
  appNamed,
  appOf,
  touch,
  showNew,
  openMade,
  chooseItem,
  guideNeeds,
  sendFeedback,
  sortsFeedback,
  sortFeedback,
  apiKeys,
  wrote,
  cardSteps,
  freshCards,
  flash,
  SYNTH_SIZE,
  addPane,
  closeCards,
  paneEls,
  withChosen,
  helpers,
  parts,
  openPart,
  flowSoon: (...a) => flowSoon(...a),
  askNews: (...a) => askNews(...a),
  focusPane: (...a) => focusPane(...a),
  unfocus: (...a) => unfocus(...a),
  noteHold: (...a) => noteHold(...a),
  held: (...a) => held(...a),
  refused: (...a) => refused(...a),
  lockButton: (...a) => lockButton(...a),
  howtoButton: (...a) => howtoButton(...a),
  paneById: (...a) => paneById(...a),
  pastButton: (...a) => pastButton(...a),
  keepsButton: (...a) => keepsButton(...a),
  drawnButton: (p) => elsewhere.button(p),
  get seatLeaf() {
    return seatLeaf;
  },
  get holdLeaf() {
    return holdLeaf;
  },
  get moreButton() {
    return moreButton;
  },
  get titleOf() {
    return titleOf;
  },
  get setPaneTitle() {
    return setPaneTitle;
  },
  get showTitle() {
    return showTitle;
  },
  get isFolded() {
    return isFolded;
  },
  get foldsTo() {
    return foldsTo;
  },
  get collapse() {
    return collapse;
  },
  get noteText() {
    return noteText;
  },
  get frozen() {
    return frozen;
  },
  get notes() {
    return notes;
  },
  get feedback() {
    return feedback;
  },
  get repo() {
    return repo;
  },
  get empty() {
    return empty;
  },
  get guide() {
    return guide;
  },
  get terms() {
    return terms;
  },
  get numbers() {
    return numbers;
  },
  get video() {
    return video;
  },
  get lights() {
    return lights;
  },
  get acting() {
    return acting;
  },
  get ai() {
    return ai;
  },
  get spot() {
    return spot;
  },
  get listen() {
    return listen;
  },
  get usage() {
    return usage;
  },
  get agentSteps() {
    return agentSteps;
  },
  get ais() {
    return ais;
  },
  get key() {
    return key;
  },
  get style() {
    return style;
  },
  get shot() {
    return shot;
  },
  get made() {
    return made;
  },
  get page() {
    return page;
  },
  get midi() {
    return midi;
  },
  get filed() {
    return filed;
  },
  get records() {
    return records;
  },
  get items() {
    return items;
  },
  get inventory() {
    return ownApps.inventory;
  },
  get tasks() {
    return tasks;
  },
  get garden() {
    return garden;
  },
  get system() {
    return system;
  },
  get words() {
    return words;
  },
  get invites() {
    return invites;
  },
  get flyer() {
    return flyer;
  },
  get gmail() {
    return gmail;
  },
  get appPage() {
    return appPage;
  },
  get pd() {
    return pd;
  },
  get synth() {
    return synth;
  },
  get drawCords() {
    return drawCords;
  },
  get unfreezeCards() {
    return unfreezeCards;
  },
  get FILMS() {
    return FILMS;
  },
  get turnButton() {
    return turnButton;
  },
  get folderTools() {
    return folderTools;
  },
  get settleAll() {
    return settleAll;
  },
  get codeCard() {
    return codeCard;
  },
  get devCard() {
    return devCard;
  },
  get openRepoCode() {
    return openRepoCode;
  },
  get lookInside() {
    return lookInside;
  },
  get canEdit() {
    return canEdit;
  },
  get editCode() {
    return editCode;
  },
  get devOn() {
    return devOn;
  },
  get showTools() {
    return showTools;
  },
  get talkButton() {
    return talkButton;
  },
});
let locks = makeFixed(),
  savingFixed = false;
let drawnClosed = false; // how spreadPorts left them
const {
  isFixed,
  fixed,
  held,
  refused,
  heldBoard,
  noChoice,
  hearFixed,
  beginFixed,
  showFixed,
  closed,
  closeUp,
  lockItems,
  asFixed,
  shutBy,
  clamping,
  noteHold,
} = makePlaying({
  PHONE,
  fill,
  el,
  S,
  board,
  its,
  here,
  cacheSave,
  ui,
  stable,
  togglePanel,
  endUndo,
  clearSelected: (...a) => clearSelected(...a),
  sfx: (...a) => sfx(...a),
  homeOf: (...a) => homeOf(...a),
  get locks() {
    return locks;
  },
  set locks(v) {
    locks = v;
  },
  get savingFixed() {
    return savingFixed;
  },
  set savingFixed(v) {
    savingFixed = v;
  },
  get drawnClosed() {
    return drawnClosed;
  },
  get fitEdges() {
    return fitEdges;
  },
  get nameSockets() {
    return nameSockets;
  },
  get drawCords() {
    return drawCords;
  },
  get endTrace() {
    return endTrace;
  },
  get holdKeys() {
    return holdKeys;
  },
  get heldOn() {
    return heldOn;
  },
  set heldOn(v) {
    heldOn = v;
  },
  get xrays() {
    return xrays;
  },
  get xrayItem() {
    return xrayItem;
  },
  get endXray() {
    return endXray;
  },
  get showXray() {
    return showXray;
  },
});
let sensitive = null;
const {
  homeOf,
  isSensitive,
  locked,
  unlockFor,
  lockButton,
  showLocks,
  sensitiveItem,
  guardLocked,
  hasHowto,
  howtoButton,
  showHowto,
  openHowtoOf,
  storyItem,
} = makeGuarding({
  badgeOf: (p) => el('span', { class: 'badge', style: { color: accentOf(p) } }, icon(iconOf(p))),
  BUILTIN,
  madeOf,
  boardColour,
  DARK,
  fill,
  el,
  iconButton,
  S,
  board,
  appOf,
  cacheSave,
  settled,
  ui,
  flash,
  paneEls,
  openPart,
  fixed,
  paneById: (...a) => paneById(...a),
  get stage() {
    return stage;
  },
  get sensitive() {
    return sensitive;
  },
  get leaf() {
    return leaf;
  },
  get openLeaf() {
    return openLeaf;
  },
  get titleOf() {
    return titleOf;
  },
  get made() {
    return made;
  },
});
let leaf = null; // { id, kind, board, root, close, begin, sides }
const {
  openLeaf,
  seatLeaf,
  holdLeaf,
  howtoItem,
  moreButton,
  paneEl,
  titleOf,
  plainName,
  nameOn,
  nameOnFor,
  setPaneTitle,
  showTitle,
  showDress,
  giveEdge,
  fitEdges,
  dressItem,
  edgeCards,
  edgeItem,
  shownIn,
  place,
  foldsHere,
  isFolded,
  isBrief,
  foldsTo,
  barOnly,
  briefOnly,
  collapse,
  keepFolds,
  phoneList,
  raise,
  comeUp,
  risen,
  upByItself,
  lift,
  liftOne,
  clearCards,
  renderBoard,
  showStarts,
  pointToStart,
  showEmpty,
} = makeFraming({
  madeOf,
  boardOf,
  plainDress,
  iconOf,
  accentOf,
  badge,
  labelFor,
  PHONE,
  helpers,
  el,
  iconButton,
  trouble,
  S,
  board,
  behindOf,
  hadBefore,
  allBack,
  here,
  laidOut,
  appOf,
  touch,
  flush,
  ui,
  render,
  madeBy,
  calm,
  flash,
  roomNow,
  makeWay,
  paneEls,
  frameFor,
  paneTools,
  fixed,
  held,
  isSensitive,
  hasHowto,
  openHowtoOf,
  showCard: (...a) => showCard(...a),
  flowSoon: (...a) => flowSoon(...a),
  seen: (...a) => seen(...a),
  showList: (...a) => showList(...a),
  settleAll: (...a) => settleAll(...a),
  settleFrames: (...a) => settleFrames(...a),
  applyCamera: (...a) => applyCamera(...a),
  needIn: (...a) => needIn(...a),
  toolsHome: (...a) => toolsHome(...a),
  sfx: (...a) => sfx(...a),
  arrange: (...a) => arrange(...a),
  openDeckView: (...a) => openDeckView(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  paneById: (...a) => paneById(...a),
  titleFor: (...a) => titleFor(...a),
  wholeView: (...a) => wholeView(...a),
  devOn: (...a) => devOn(...a),
  get hero() {
    return chartHere();
  },
  get stepIs() {
    return stepIs;
  },
  set stepIs(v) {
    stepIs = v;
  },
  get choosing() {
    return choosing;
  },
  get zTop() {
    return zTop;
  },
  set zTop(v) {
    zTop = v;
  },
  get leaf() {
    return leaf;
  },
  set leaf(v) {
    leaf = v;
  },
  get ai() {
    return ai;
  },
  get usage() {
    return usage;
  },
  get appPage() {
    return appPage;
  },
  get key() {
    return key;
  },
  get made() {
    return made;
  },
  get portEls() {
    return portEls;
  },
  get cordsMoving() {
    return cordsMoving;
  },
  set cordsMoving(v) {
    cordsMoving = v;
  },
  get cordSteady() {
    return cordSteady;
  },
  get drawCords() {
    return drawCords;
  },
  get drawCordsNext() {
    return drawCordsNext;
  },
  get front() {
    return front;
  },
  get leaving() {
    return leaving;
  },
  get FADE() {
    return FADE;
  },
  get STILL() {
    return STILL;
  },
  get beside() {
    return beside;
  },
  get glide() {
    return glide;
  },
  get settle() {
    return settle;
  },
  get codeCard() {
    return codeCard;
  },
  get menuIcon() {
    return menuIcon;
  },
  get menuSize() {
    return menuSize;
  },
  get paneMenu() {
    return paneMenu;
  },
});
// ---------- cords: inlets and outlets, like Pure Data (the rules are in patch.js) ----------
const noteText = new Map(); // a note's id → its text as its card shows it; null when it can't be read
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const paneById = (id) => board()?.layout.panes.find((p) => p.id === id);
/** The same, or a card of a board that goes on in the background. */
const running = (id) => paneById(id) || behindOf(id)?.panes.find((p) => p.id === id);
const titleFor = (id) => {
  const p = running(id);
  return p ? titleOf(p) : 'a closed card';
};

/** Whether a card can be given others as tools here: for an owner, on a board of their own. without: the ports a pane has here, for this person. */
const TOOLS = () => !OPEN && !!S.settings.canDev && !!S.ai;
const KEYS = () => !OPEN && !!S.keys; // whether this person has saved keys, to plug in with a Key card
const without = (ports) => ({
  ...ports,
  in: ports.in.filter((x) => (x.type !== 'tool' || TOOLS()) && (x.type !== 'key' || KEYS())),
});
/** What a cord could plug into on a card: its ports on that side. asTool, a cord from a round point or a Tools socket: that socket, or
 *  the point it's a tool by. Asked for by that, not by name: a custom card may call its own ports "tools" and "agent". */
const endsOf = (p, side, asTool) =>
  !asTool
    ? portsOf(p)[side].filter((x) => x.type !== 'tool')
    : side === 'in'
      ? portsOf(p).in.filter((x) => x.type === 'tool')
      : toolOf(board().layout, p.id)
        ? [{ name: 'agent', type: 'tool', label: 'As a tool' }]
        : [];
const portsHere = (p) =>
  isFolder(p) ? shownFaces(p) : p?.app === 'note' && !S.notes ? portsOf(null) : without(portsOf(p));
const cordInto = (id, port) => board()?.layout.cables.find((c) => c.to === id && c.in === port);
/** The open board, and what goes on in the background beside it, as things flow there: past the cards that are passed by (layers.js). What's plugged in, and may be, is asked of the board itself. */
function flows() {
  const l = flowing(board().layout);
  if (!behind.size) return l;
  const made = [moves, l.cables, l.cables.length, l.panes, l.panes.length];
  if (together.made?.every((x, i) => x === made[i])) return together.all;
  const more = [...behind.values()];
  together = {
    made,
    all: {
      ...l,
      panes: [...l.panes, ...more.flatMap((b) => b.panes)],
      cables: [...l.cables, ...more.flatMap((b) => b.cables)],
    },
  };
  return together.all;
}
let together = {};
const comesInto = (id, port) =>
  board() && flows().cables.find((c) => c.to === id && c.in === port && meets(c.from, id));
const frozen = parts.part(async () =>
  (await get('cards/frozen.js')).makeFrozen(helpers, {
    iconFor: iconOf,
    sealed: (id, ...a) => made.here?.still(id, ...a) || '',
    kept: () => !OPEN && !S.home,
    plain: () => safe.on(),
    unfreeze: (id) => unfreezeCards(withChosen(id)),
  }),
);
/** Notes, the list of feedback, pictures of a repo, and empty places: their files, as parts. */
const notes = parts.part(() => get('notes/notes.js')),
  feedback = parts.part(() => get('settings/feedback.js')),
  repo = parts.part(() => get('repos/repo.js')),
  empty = parts.part(() => get('cards/empty.js')),
  guide = parts.part(() => get('boards/welcome.js')),
  terms = parts.part(() => get('settings/terms.js'));
/** Hetu's sound plays along with music from other apps, except while something here needs the speaker or the microphone. */
const mixing = makeMixing({ site: (node) => node.matches('iframe[src^="/desk/page?"]') });
/** The cards that give out numbers (numbers.js). */
const numbers = parts.part(async () =>
  (await get('cards/numbers.js')).bringNumbers(helpers, {
    mixing,
    pane: running,
    numberInto,
    endsInto: ends.into,
    save: (id, change) => {
      const p = paneById(id);
      if (p && !refused(p, change)) {
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
        if ('low' in change) ends.moved(id);
      }
    },
  }),
);
/** The number a card gives out, by its app. The rest are the Number cards' own. */
const givesNumber = new Map([
  ['made', (id, out) => made.read(id, out)],
  ['usage', (id) => usage.level(id)],
  ['ais', (id) => ais.level(id)],
  ['route', (id) => (ai.here ? ai.sureOf(id) : null)],
  ['midi', (id, out) => midi.read(id, out)],
  ['pd', (id, out) => pd.read(id, out)],
]);
/** The number coming into an inlet, on that inlet's scale, or null (number-ends.js). */
const ends = makeEnds({
    cordInto: comesInto,
    pane: (id) => paneById(id),
    cordsFrom: (id) => flows().cables.filter((c) => c.from === id),
    say: (c, words) => flash(words(nameOnFor(c.to))),
    read: (id, out) => (givesNumber.get(paneById(id)?.app) || numbers.read)(id, out),
  }),
  numberInto = ends.number;
/** The sound plugged into a card, from a Mic, a Pd patch or a File: the card it comes from, a track of it to stop when done, and how loud it is. */
const soundFrom = (id) => comesInto(id, 'sound')?.from ?? null,
  soundMaker = (from, p = running(from)) =>
    ({ pd, file: filed })[p?.app] || (SYNTH_SIZE[p?.app] || soundRole(p) ? synth : numbers);
const soundInto = (id) => {
    const from = soundFrom(id);
    return from ? soundMaker(from).soundOf(from) : null;
  },
  sounding = (id) => soundMaker(soundFrom(id)).hasSound(soundFrom(id));
/** The cards' live video (video.js). */
const video = parts.part(
  async () =>
    (await get('video/video.js')).bringVideo(helpers, {
      pane: paneById,
      sourceOf: (id) => comesInto(id, 'video')?.from || null,
      amountInto: (id, port = 'amount') => numberInto(id, port),
      soundInto,
      feeds: (id) => board().layout.cables.some((c) => c.from === id && c.out === 'image'),
      nudge: (id) => made.nudge(id),
      files: () => filed,
    }),
  ['freeze', 'stillOf'],
);
/** Rooms lit to match a video (lights.js). */
const lights = parts.part(async () => {
  const [{ makeLights }] = await Promise.all([get('cards/lights.js'), video.come()]);
  return makeLights(helpers, {
    tap: video.tap,
    arriving: video.arriving,
    pane: paneById,
    real: !OPEN && !S.home,
    kind: (app) => LABELS[app] || 'A card',
    cables: () => flows().cables,
    levelInto: (id) => numberInto(id, 'level'),
    save: (id, change) => {
      const p = paneById(id);
      if (p && !refused(p, change)) {
        Object.assign(p, change);
        touch();
      }
    },
  });
});
let hand = null;
const acting = makeActing({
  video,
  placing: () => ({ addPane, cordsNow, showOnce, drawCords, held, roomsOf, menuUnder, menuSize, ai }),
  openSite: (...a) => openSite(...a),
  textInto: (...a) => textInto(...a),
  flash,
  crossFade,
  DARK,
  PHONE,
  S,
  board,
  touch,
  ui,
  switchBoard,
  showScheme,
  typesIn,
  standsFor,
  helpers,
  parts,
  refused,
  paneById,
  titleFor,
  comesInto,
  get crossing() {
    return crossing;
  },
  get schemeHere() {
    return schemeHere;
  },
  set schemeHere(v) {
    schemeHere = v;
  },
  get others() {
    return others;
  },
  get stepping() {
    return stepping;
  },
  get hand() {
    return hand;
  },
  get made() {
    return made;
  },
  get flowSoon() {
    return flowSoon;
  },
  get FADE() {
    return FADE;
  },
  get STILL() {
    return STILL;
  },
  get beside() {
    return beside;
  },
  get flyTo() {
    return flyTo;
  },
  get wholeView() {
    return wholeView;
  },
  get GLIDE() {
    return GLIDE;
  },
  get glide() {
    return glide;
  },
  get pinch() {
    return pinch;
  },
  get holds() {
    return holds;
  },
  get devOn() {
    return devOn;
  },
  get sounds() {
    return sounds;
  },
  get tourShows() {
    return tourShows;
  },
  get leavingEnds() {
    return leavingEnds;
  },
  get openedByLink() {
    return openedByLink;
  },
});
const { hooksOff, happen, didIt, homeLight } = acting;
/** Capture cards the last trigger found no video for: what they froze before isn't the new picture it asked for. */
const missed = new Set();
/** The Semantic cards and what sets them off (ai.js). */
/** A run failed on a card that's out of sight: say so over the board, with the way there. The card itself keeps its problem. */
let fellNote = null;
function sayFell(all) {
  const r = ui.stage.getBoundingClientRect(),
    seen = ({ id }) => {
      const n = paneEls.get(id),
        at = n?.getBoundingClientRect();
      return PHONE.matches
        ? (!!at && at.bottom > r.top && at.top < innerHeight && !S.deckOpen) || S.deckOpen === id
        : !!at &&
            at.width > 0 &&
            (!S.focused || S.focused.id === id) &&
            at.right > r.left + 40 &&
            at.left < r.right - 40 &&
            at.bottom > r.top + 40 &&
            at.top < r.bottom - 40;
    };
  const lost = all.filter((x) => paneById(x.id) && !seen(x));
  if (!lost.length) return;
  const [{ id, problem }] = lost,
    note = el(
      'div',
      { class: 'trouble fell card-fade', role: 'alert' },
      el(
        'p',
        {},
        el('b', {}, lost.length > 1 ? `${lost.length} cards didn’t finish.` : `${titleFor(id)} didn’t finish.`),
        lost.length > 1 ? null : ` ${problem.length > 140 ? `${problem.slice(0, 139)}…` : problem}`,
      ),
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            away();
            if (paneById(id)) whoDesk.go(S.current, id);
          },
        },
        'Show it',
      ),
      iconButton('close', 'Put this away', () => away()),
    );
  const away = () => {
    note.hidden = true;
    setTimeout(() => note.remove(), 300);
    if (fellNote === note) fellNote = null;
  };
  fellNote?.remove();
  fellNote = note;
  document.body.append(note);
  fleeting(note, 9000, away);
}
const {
  ai,
  spot,
  listen,
  usage,
  wrong,
  looksForWrong,
  showWrong,
  wrongItem,
  whoDesk,
  showCard,
  ais,
  agentSteps,
  connectAi,
  key,
  style,
  shot,
  keyUsed,
  keysChanged,
  keyYes,
  keyOff,
  usedSoon,
  trust,
  showTrusts,
} = makeAnswering({
  get page() {
    return page;
  },
  phoneList,
  openCardTests: (id) => openCardTests(id),
  settings,
  openMade,
  VIDEO_W,
  VIDEO_H,
  AIS_W,
  AIS_H,
  iconOf,
  accentOf,
  chooseAi,
  labelFor,
  PHONE,
  el,
  iconButton,
  S,
  board,
  here,
  touch,
  dirty,
  lookForChanges,
  flush,
  readyToRun,
  yeses,
  ui,
  setAsking,
  switchBoard,
  apiKeys,
  installBoard,
  edgeOn,
  wrote,
  pinNote,
  flash,
  addPane,
  paneEls,
  helpers,
  parts,
  openPart,
  held,
  refused,
  titleOf,
  showTitle,
  lift,
  showStarts,
  paneById,
  titleFor,
  TOOLS,
  cordInto,
  flows,
  numbers,
  soundFrom,
  soundMaker,
  soundInto,
  sounding,
  video,
  lights,
  missed,
  sayFell,
  flowSoon: (...a) => flowSoon(...a),
  runFlow: (...a) => runFlow(...a),
  seen: (...a) => seen(...a),
  openFolder: (...a) => openFolder(...a),
  goIn: (...a) => goIn(...a),
  unfocus: (...a) => unfocus(...a),
  workingNow: () => workingNow(),
  showWorking: (...a) => showWorking(...a),
  sfx: (...a) => sfx(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  boardWith: (...a) => boardWith(...a),
  get pins() {
    return pins;
  },
  get guideKnows() {
    return guideKnows;
  },
  get made() {
    return made;
  },
  get pd() {
    return pd;
  },
  get synth() {
    return synth;
  },
  get newPorts() {
    return newPorts;
  },
  get plug() {
    return plug;
  },
  get unplug() {
    return unplug;
  },
  get STILL() {
    return STILL;
  },
  get glow() {
    return glow;
  },
  get glide() {
    return glide;
  },
  get settle() {
    return settle;
  },
  get tool() {
    return tool;
  },
  get menuIcon() {
    return menuIcon;
  },
  get menuSize() {
    return menuSize;
  },
});
/** A list under a button. */
function menuUnder(button, items, title) {
  const r = button.getBoundingClientRect();
  return openMenu(r.left, r.bottom + 4, items, { title, icon: menuIcon, size: menuSize(), restore: button });
}
/** A custom card named itself: its bar, the folder it's in, and all else that says its name. */
function renamed(id) {
  const p = paneById(id);
  if (!p) return;
  showTitle(id, titleOf(p));
  for (let f = parentOf(board().layout, p); f; f = parentOf(board().layout, f)) if (paneEls.get(f.id)) showList(f);
  freshFaces();
  if (far.on()) far.fresh(); // the name on its shape, while they're far away
}
let probe = null; // what developer mode notes about the custom cards (probe.js)
const made = parts.part(async () => {
  const [{ makeMade }] = await Promise.all([
    get('custom/made.js'),
    video.come(),
    trust.come(),
    devOn() &&
      get('custom/probe.js').then((m) => {
        probe = m.makeProbe();
      }),
  ]);
  elsewhere.look();
  return makeMade(helpers, {
    elsewhere,
    cardSteps,
    openCompare: (id) => openCompare(id),
    tick: async (id, how) => {
      const p = paneById(id);
      if (!S.notes || p?.app !== 'note' || !p.piece) return 'No note is plugged in there.';
      const r = await (await notes.come()).tickNote(p.piece, how);
      if (r.was) wrote(id, 'note', r.was, r.now, 'ticked a box in', { about: { note: p.piece } });
      return r.error || '';
    },
    sounds: {
      synth,
      mixing,
      menu: menuUnder,
    },
    scheme: () => SCHEME.now,
    look:
      OPEN || S.home
        ? null
        : {
            now: lookNow,
            use: (card, look) => setLook(look, card),
            css: (named) => {
              const l = lookNow();
              return l
                ? {
                    css: lookCss(l, { page: 'card', names: namesFor(l, named) }),
                    chart: chartLook(l),
                    notes: notesLook(l),
                  }
                : null;
            },
          },
    draws:
      OPEN || S.home
        ? null
        : {
            list: drawsNow,
            key: () => {
              const all = drawsOf();
              return all && JSON.stringify([all, drawsHow()]);
            },
            use: (card, which) => setDraws({ card, ...which }),
            stop: (as) => setDraws(null, as),
            ask: async (card, ask) => (drawsNow().length ? (await drawer()).ask(card, ask) : { none: true }),
            forget: (card) => {
              drawing?.then((d) => d.forget(card));
            },
          },
    probe,
    iconFor: iconOf,
    hair: hairNow,
    fieldMenu: madeField,
    up: upByItself,
    opened: (id) => void fitMade(id),
    foot: (id, how, frame) => pressFoot(id, how, frame),
    troubled: () => showWrong(),
    unkept: (name) => flash(`The code of ${name} isn’t saved. It waits there when you open it again.`),
    owner: () => S.makes, // an owner's cards in Work too, where nothing else is an owner's
    trust: OPEN ? null : trust.here,
    sets: { dirty, flush, lookForChanges },
    boards: () => S.boards,
    layout: flows,
    theme: () => (boardColour() ? colourHex(boardColour(), DARK.matches) : ''),
    accent: (id) => {
      const p = running(id),
        colour = p && (p.colour || madeOf(p)?.colour);
      return colour ? colourHex(colour, DARK.matches) : '';
    },
    away: (id) => !!behindOf(id),
    whole: (id) => behindOf(id)?.whole || flows(),
    meets,
    ended: cardEnded,
    hung: (ids) => boardLoad?.hung(ids),
    cut: (id, inlet) => !!behindOf(id)?.cut.has(`${id} ${inlet}`),
    pane: running,
    lit: (id, light) => homeLight.here?.take(id, light) ?? false,
    ...{ numberInto, endsInto: ends.into },
    changed: () => flowSoon(),
    used: usedSoon,
    fileOf: (id) => opening.fileOf(id),
    pictureOf: (id) => (S.ai ? (ai.here ? ai.pictureOf(id) : undefined) : ''),
    video,
    addKey: (card, its) => apiKeys('', { asked: { card, ...its, code: true } }),
    sent: keyUsed,
    settled,
    nameFor: titleFor,
    renamed,
    usable: (id) => !!tool?.usable(id),
    mods: () => mods,
    editing: showEditing,
    addExample,
    ready: readyToEdit,
    asked: () => showAsked(),
    see: OPEN ? null : (id) => openAccess(null, id),
    versionsOf: (id) => openCardVersions(id),
    zooms,
    page: () => ({ big: magnified(), phone: PHONE.matches }),
    thing: (id) => (takesItem(paneById(id)) ? things.here?.of(id) : null),
    placed: () => {
      if (!PHONE.matches) drawCordsNext();
    },
    pinch: (...a) => {
      hand?.turned();
      pinch.fromCard(...a);
    },
    freeze: async (id, outlet) => {
      pd.fire(id, outlet);
      synth.fire(id, outlet);
      if (behindOf(id)) return;
      lights.fire(id, outlet);
      for (const c of flows().cables)
        if (c.from === id && c.out === outlet && c.in === 'freeze') await video.freeze(c.to);
    },
    start: (id, outlet, how) => (S.ai && !behindOf(id) ? ai.start(id, undefined, undefined, outlet, how) : ''),
  });
}, ['paste', 'linked', 'remove', 'edit', 'howto']);
/** Web pages in a frame (page.js), and in the browser of the owner's own computer (browser.js) for a site that refuses to be in one. */
const page = parts.part(async () => {
  const needs = {
    who: () => S.email,
    pane: paneById,
    set: (id, change) => {
      const p = paneById(id);
      if (!p || refused(p, change)) return;
      Object.assign(p, change);
      touch();
    },
  };
  return (await get('cards/page.js')).makePage(helpers, {
    ...needs,
    far: async () => (await get('cards/browser.js')).makeBrowser(helpers, { ...needs, changed: flowSoon }),
  });
}, ['remove']);
/** A note goes on to the cards that take them. */
function played(id, e) {
  made.midi(id, e);
  pd.midi(id, e);
  synth.midi(id, e);
}
/** Knobs, keys and pads (midi.js). A hit goes on at most 20 times a second, and to Semantic cards once every two seconds: those cost money. */
const midi = parts.part(async () =>
  (await get('sound/midi.js')).makeMidi(helpers, {
    pane: paneById,
    save: (id, change) => {
      const p = paneById(id);
      if (!p || refused(p, change)) return;
      Object.assign(p, change);
      for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
      touch();
    },
    heard: played,
    hit: (id) => goesOff(id),
  }),
);
/** A MIDI card or a patch goes off. outlet: which of its triggers, when it has several. */
function goesOff(id, outlet = null) {
  const key = outlet ? `${id} ${outlet}` : id,
    at = performance.now(),
    last = hits.get(key) || { any: -1e9, claude: -1e9 };
  if (at - last.any < 50) return;
  last.any = at;
  hits.set(key, last);
  if (behindOf(id)) {
    made.fire(id, outlet);
    pd.fire(id, outlet);
    synth.fire(id, outlet);
    return;
  } // in the background it starts no AI and reaches no light
  if (S.ai && setOff(awake(board().layout), id, outlet).length && at - last.claude >= 2000) {
    last.claude = at;
    ai.start(id, undefined, undefined, outlet ?? undefined).then((no) => {
      if (no) flash(no);
    });
    return;
  }
  made.fire(id, outlet);
  pd.fire(id, outlet);
  synth.fire(id, outlet);
  lights.fire(id, outlet);
  for (const c of flows().cables)
    if (c.from === id && c.in === 'freeze' && (!outlet || c.out === outlet)) video.freeze(c.to);
}
/** Files on the board (file.js). */
const filed = parts.part(
  async () =>
    (await get('cards/file.js')).makeFiles(helpers, {
      told: () => flowSoon(),
      heal: () => made.here?.heal(),
      there: (id) => !!boardWith(id),
      set: setAnywhere,
      beside: (...a) => fileBeside(...a),
      gives: { layout: flows, on: (id) => synth.on(id), came: () => video.refresh() },
    }),
  ['bring', 'gone', 'stillOf'],
);
const { setAnywhere, FILE_W, FILE_H, boardWith, dropFiles, fileBeside, opening } = makeDropping({
  PHONE,
  S,
  board,
  touch,
  offerUndo,
  flash,
  addPane,
  redraw,
  held,
  refused,
  titleOf,
  showTitle,
  showDress,
  ...{ noteText, paneById, filed, pdPart: () => pd, cardSize, iconOf, settings, nameStep: (...a) => nameStep(...a) },
  ...{ shift: (...a) => shift(...a), plug: (cord) => plug(cord), cacheSave: () => cacheSave() },
  ...{ newPorts: (...a) => newPorts(...a), drawCords: () => drawCords(), flowSoon: () => flowSoon() },
  ...{ settled: () => settled(), sensitive: () => sensitive },
});
const ownApps = makeOwnApps({
  linkedApps,
  typeOf,
  takesItem,
  iconOf,
  accentOf,
  labelFor,
  S,
  board,
  here,
  touch,
  flush,
  settled,
  settings,
  wrote,
  unwrote,
  pinNote,
  flash,
  inView,
  addPane,
  paneEls,
  helpers,
  parts,
  openPart,
  missing,
  isFixed,
  held,
  refused,
  titleOf,
  nameOn,
  setPaneTitle,
  showTitle,
  paneById,
  running,
  cordInto,
  flows,
  numberInto,
  endsInto: ends.into,
  soundFrom,
  soundMaker,
  soundInto,
  sounding,
  whoDesk,
  trust,
  made,
  played,
  goesOff,
  setAnywhere,
  boardWith,
  flowSoon: (...a) => flowSoon(...a),
  flyTo: (...a) => flyTo(...a),
  editCode: (...a) => editCode(...a),
  frozen,
  isSensitive: (id) => sensitive.is(id),
  get newPorts() {
    return newPorts;
  },
  get settle() {
    return settle;
  },
  get mods() {
    return mods;
  },
});
const { records, items, things, tasks, GARDEN_W, GARDEN_H, garden, system, words, invites, flyer, gmail, pd, synth } =
  ownApps;
const { appPage } = ownApps;
const linksOut = makeLinksOut({ el, S, kept: cacheSave });
const hits = new Map();
/** Only the open board's cards, and those that go on in the background, keep what they have: a sound, or a camera, a screen, a file or a microphone. */
function keepLive() {
  const ids = new Set(
    board()
      .layout.panes.filter((p) => !p.frozen)
      .map((p) => p.id),
  );
  for (const b of behind.values()) for (const p of b.panes) ids.add(p.id);
  for (const x of [video, numbers, lights, acting, midi, pd, synth, spot, listen, made]) x.keep(ids);
  for (const x of [records, items, ownApps.inventory, tasks, garden]) x.keep(ids);
  if (board().layout.panes.some(takesItem)) things.come().then((t) => t.keep(), missing);
  else things.keep();
  page.keep(ids);
  if (repoCode && !ids.has(repoCode.id)) repoCode.panel?.close();
  forgetTurns(ids);
}

let peeked = '',
  peekSoon = 0;
const {
  portEl,
  portEls,
  hushSocket,
  aboutPort,
  notePort,
  nameSockets,
  keySockets,
  peek,
  socketsUnder,
  newPorts,
  onTop,
} = makeSockets({
  PHONE,
  el,
  S,
  board,
  ui,
  toBoard,
  paneEls,
  fixed,
  nameOnFor,
  paneById,
  portsHere,
  drawCords: (...a) => drawCords(...a),
  showPortMenu: (...a) => showPortMenu(...a),
  faceEls: (...a) => faceEls(...a),
  boxOf: (...a) => boxOf(...a),
  ownerOf: (...a) => ownerOf(...a),
  textInto: (...a) => textInto(...a),
  get peeked() {
    return peeked;
  },
  set peeked(v) {
    peeked = v;
  },
  get peekSoon() {
    return peekSoon;
  },
  get far() {
    return far;
  },
});
let cordsMoving = false; // a card is being dragged or resized, or is gliding into place
const {
  controlsOf,
  controlOf,
  controlsIn,
  sides,
  controlItems,
  standing,
  boxOf,
  portPoint,
  cordEnds,
  cordKey,
  cordSteady,
  pullSteady,
  kindOf,
  liveCord,
  thick,
  lines,
  drawCords,
} = makeDrawing({
  PHONE,
  el,
  fill,
  iconButton,
  flyTo: (...a) => flyTo(...a),
  S,
  board,
  touch,
  ui,
  paneEls,
  closed,
  fitEdges,
  barOnly,
  paneById,
  made,
  synth,
  unseenCords: (...a) => unseenCords(...a),
  showTag: (...a) => showTag(...a),
  drawCordsNext: (...a) => drawCordsNext(...a),
  followCords: (...a) => followCords(...a),
  showAtHand: (...a) => showAtHand(...a),
  portItems: (...a) => portItems(...a),
  showPortMenu: (...a) => showPortMenu(...a),
  freshFaces: (...a) => freshFaces(...a),
  sfx: (...a) => sfx(...a),
  arrange: (...a) => arrange(...a),
  ownerOf: (...a) => ownerOf(...a),
  get drawnClosed() {
    return drawnClosed;
  },
  set drawnClosed(v) {
    drawnClosed = v;
  },
  get cordsMoving() {
    return cordsMoving;
  },
  get showPast() {
    return showPast;
  },
  get lit() {
    return lit;
  },
  get tracedCord() {
    return tracedCord;
  },
  get showTrace() {
    return showTrace;
  },
  get atHand() {
    return atHand;
  },
  get litness() {
    return litness;
  },
  get fadeCords() {
    return fadeCords;
  },
  get far() {
    return far;
  },
  get settle() {
    return settle;
  },
  get wished() {
    return wished;
  },
  get drawnPaths() {
    return drawnPaths;
  },
  set drawnPaths(v) {
    drawnPaths = v;
  },
  get showTalks() {
    return showTalks;
  },
  get xrays() {
    return xrays;
  },
  get xrayNumbers() {
    return xrayNumbers;
  },
  get menuIcon() {
    return menuIcon;
  },
  get menuSize() {
    return menuSize;
  },
});
let aimed = null,
  atHand = null; // the cord closest to the pointer, and the one that shows it, by their keys: a finger has none of those
const {
  unseenCords,
  showTag,
  cordItemsOf,
  tagMenu,
  drawCordsNext,
  drawCordsSoon,
  followCords,
  cordAt,
  aimCord,
  showAtHand,
  outOfReach,
  plug,
  aisOut,
  unplug,
  pullCord,
  portItems,
  portMenu,
  showPortMenu,
  cordItems,
  drives,
} = makeWiring({
  numberTold: ends.told,
  numberInto,
  toCard: (id) => (PHONE.matches ? whoDesk.go(S.current, id) : goAlong(id)),
  VIDEO_W,
  VIDEO_H,
  iconOf,
  accentOf,
  labelFor,
  fill,
  el,
  S,
  board,
  cardId,
  touch,
  showNew,
  ui,
  kinds,
  toBoard,
  openFinder,
  fitsIn,
  flash,
  cordsNow,
  showOnce,
  paneEls,
  fixed,
  held,
  asFixed,
  shutBy,
  titleOf,
  nameOn,
  nameOnFor,
  showEmpty,
  svgEl,
  paneById,
  titleFor,
  endsOf,
  portsHere,
  cordInto,
  video,
  ais,
  key,
  keyYes,
  keyOff,
  made,
  aboutPort,
  nameSockets,
  peek,
  onTop,
  controlsOf,
  controlOf,
  controlsIn,
  sides,
  controlItems,
  standing,
  portPoint,
  cordEnds,
  cordKey,
  cordSteady,
  pullSteady,
  kindOf,
  liveCord,
  thick,
  lines,
  drawCords,
  flowSoon: (...a) => flowSoon(...a),
  shownFaces: (...a) => shownFaces(...a),
  wishItem: (...a) => wishItem(...a),
  sfx: (...a) => sfx(...a),
  ownerOf: (...a) => ownerOf(...a),
  cardAt: (...a) => cardAt(...a),
  placeOf: (...a) => placeOf(...a),
  textInto: (...a) => textInto(...a),
  get readouts() {
    return readouts;
  },
  get cordsMoving() {
    return cordsMoving;
  },
  set cordsMoving(v) {
    cordsMoving = v;
  },
  get aimed() {
    return aimed;
  },
  set aimed(v) {
    aimed = v;
  },
  get atHand() {
    return atHand;
  },
  set atHand(v) {
    atHand = v;
  },
  get traced() {
    return traced;
  },
  get lit() {
    return lit;
  },
  get tracedCord() {
    return tracedCord;
  },
  get pressCord() {
    return pressCord;
  },
  endTrace: (...a) => endTrace(...a),
  duplicate: (...a) => duplicate(...a),
  joinStep: () => steps?.join(),
  get drag() {
    return drag;
  },
  get drawnPaths() {
    return drawnPaths;
  },
  get tool() {
    return tool;
  },
  get menuIcon() {
    return menuIcon;
  },
  get menuSize() {
    return menuSize;
  },
});
const { flowSoon, runFlow, textInto } = makeFlowing({
  page,
  ...ownApps,
  acting,
  S,
  board,
  paneEls,
  titleOf,
  showTitle,
  noteText,
  paneById,
  titleFor,
  flows,
  video,
  ai,
  spot,
  listen,
  ais,
  style,
  shot,
  made,
  filed,
  later: () => ({ readouts, tool, website: acting.website }),
});
const { seen, ownerOf, cardAt, placeOf, shownFaces, faceEls, freshFaces, front, chooseFront, showList } = makeStacking({
  boardOf,
  iconOf,
  accentOf,
  badge,
  PHONE,
  S,
  board,
  touch,
  paneEls,
  helpers,
  parts,
  openPart,
  held,
  refused,
  locked,
  unlockFor,
  titleOf,
  nameOn,
  nameOnFor,
  place,
  phoneList,
  isFolded,
  collapse,
  lift,
  paneById,
  cordInto,
  numberInto,
  usage,
  made,
  synth,
  portEl,
  portEls,
  controlsOf,
  drawCords,
  upByItself,
  marked: (id) => sensitive.is(ownId(id)) || sensitive.isLive(ownId(id)),
  get showTurn() {
    return showTurn;
  },
  get settleAll() {
    return settleAll;
  },
  get openFolder() {
    return openFolder;
  },
  get clearSelected() {
    return clearSelected;
  },
  get unfocus() {
    return unfocus;
  },
  get arrange() {
    return arrange;
  },
});
const { isLayer, pastSays, pastButton, pastItem, passBy } = makeBypass({
  iconButton,
  board,
  paneById,
  withChosen,
  sfx: (...a) => sfx(...a),
  touch: (...a) => touch(...a),
  drawCords: (...a) => drawCords(...a),
  video,
  flowSoon: (...a) => flowSoon(...a),
});
const { keepsButton, keepsItem } = makeUnseen({
  iconButton,
  paneById,
  withChosen,
  changed: () => {
    touch();
    drawCords();
    made.here?.pace();
  },
});
const elsewhere = makeDrawnChoice({
  kit: () => ({ iconButton, openMenu, menuIcon }),
  may: () => S.owner && !S.home && !S.offline,
  paneById,
  flows,
  sensitive: () => sensitive,
  reload: (id) => made.here?.reload(id),
});
const { freezeItems, unfreezeCards, showPast, FILMS, turnButton, switchesFor, folderTools, showOpen } = makeFreezing({
  boardOf,
  PHONE,
  el,
  iconButton,
  S,
  board,
  touch,
  nameStep,
  closeCards,
  paneEls,
  withChosen,
  missing,
  redraw,
  held,
  moreButton,
  titleOf,
  nameOnFor,
  isFolded,
  collapse,
  showStarts,
  svgEl,
  paneById,
  flows,
  frozen,
  video,
  ai,
  keepLive,
  drawCords,
  flowSoon,
  seen,
  isLayer,
  pastSays,
  pastButton,
  showTurn: (...a) => showTurn(...a),
  pressTurn: (...a) => pressTurn(...a),
  openStacks: (...a) => openStacks(...a),
  goIn: (...a) => goIn(...a),
  stopRuns: (...a) => stopRuns(...a),
  focusPane: (...a) => focusPane(...a),
  unfocus: (...a) => unfocus(...a),
  sfx: (...a) => sfx(...a),
  runsIn: (...a) => runsIn(...a),
  get order() {
    return order;
  },
  get runs() {
    return runs;
  },
  get tools() {
    return tools;
  },
  get showTalks() {
    return showTalks;
  },
  get talkButton() {
    return talkButton;
  },
});
let leaving = [];
const {
  forgetTurns,
  turns,
  showTurn,
  pressTurn,
  settleAll,
  placeFrames,
  settleFrames,
  openFolder,
  openStacks,
  foldCards,
  putFrame,
  frameItem,
  letOut,
  dropEmptyFolders,
  shift,
  renameCard,
  renameItems,
  traceItem,
} = makeFolding({
  boardOf,
  iconOf,
  labelFor,
  PHONE,
  fill,
  el,
  S,
  board,
  cardId,
  touch,
  showNew,
  ui,
  renderTabs,
  flash,
  paneEls,
  fixed,
  held,
  seatLeaf,
  titleOf,
  plainName,
  nameOn,
  nameOnFor,
  shownIn,
  place,
  foldsHere,
  keepFolds,
  phoneList,
  raise,
  lift,
  showEmpty,
  paneById,
  video,
  ai,
  showCard,
  renamed,
  drawCords,
  followCords: (...a) => followCords(...a),
  flowSoon,
  FILMS,
  switchesFor,
  showOpen,
  showCards: (...a) => showCards(...a),
  clearSelected: (...a) => clearSelected(...a),
  cameraMoved: (...a) => cameraMoved(...a),
  unfocus: (...a) => unfocus(...a),
  sfx: (...a) => sfx(...a),
  arrange: (...a) => arrange(...a),
  openPart,
  heroRoom: (...a) => heroRoom(...a),
  get traced() {
    return traced;
  },
  get hasCords() {
    return hasCords;
  },
  get pressTrace() {
    return pressTrace;
  },
  get settle() {
    return settle;
  },
  get menuIcon() {
    return menuIcon;
  },
  get menuSize() {
    return menuSize;
  },
});
const { usedOn, showCards, goIn, showInside, showTrail, copyBoard } = makeNesting({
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
  clearSelected: (...a) => clearSelected(...a),
  applyCamera: (...a) => applyCamera(...a),
  unfocus: (...a) => unfocus(...a),
  arrange: (...a) => arrange(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  wholeView: (...a) => wholeView(...a),
  get stage() {
    return stage;
  },
  get cordsMoving() {
    return cordsMoving;
  },
  set cordsMoving(v) {
    cordsMoving = v;
  },
  get FADE() {
    return FADE;
  },
  get STILL() {
    return STILL;
  },
  get endTrace() {
    return endTrace;
  },
  get repoCode() {
    return repoCode;
  },
});
const { clearSelected, showSelected, selectBox, chooseShape, heldFar } = makeSelecting({
  fill,
  el,
  iconButton,
  S,
  board,
  ui,
  keepCards,
  duplicate,
  paneEls,
  selected,
  edgeCards,
  paneById,
  foldCards,
  get far() {
    return far;
  },
  get traced() {
    return traced;
  },
  get choosing() {
    return choosing;
  },
  set choosing(v) {
    choosing = v;
  },
  get endTrace() {
    return endTrace;
  },
  get askTidy() {
    return askTidy;
  },
  get drag() {
    return drag;
  },
});
let traced = null,
  lit = null; // { id, whole, keyed } or { cord, at, keyed } (keyed: Delete is meant for it), and what joinedTo or joinedBy answers for it
let endedTyping = false;
const {
  FADE,
  STILL,
  hasCords,
  trace,
  tracedCord,
  pressCord,
  endTrace,
  boardKeys,
  toClose,
  pressBar,
  pressFoot,
  chooseItems,
  pressTrace,
  showTrace,
  litness,
  fadeCords,
  slideBy,
  moveCards,
  cordsInto,
  watchInside,
  glow,
  goAlong,
} = makeTracing({
  iconOf,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  board,
  touch,
  ui,
  visits,
  paneEls,
  selected,
  fixed,
  nameOn,
  nameOnFor,
  place,
  lift,
  paneById,
  titleFor,
  ai,
  wrong,
  looksForWrong,
  drawCords,
  drawCordsNext,
  drawCordsSoon,
  flowSoon,
  placeFrames,
  settleFrames,
  putFrame,
  shift,
  clearSelected,
  showSelected,
  putInOrder: (...a) => putInOrder(...a),
  showNumber: (...a) => showNumber(...a),
  showHalt: (...a) => showHalt(...a),
  showGlow: (...a) => showGlow(...a),
  showDue: (...a) => showDue(...a),
  applyCamera: (...a) => applyCamera(...a),
  cameraMoved: (...a) => cameraMoved(...a),
  unfocus: (...a) => unfocus(...a),
  sfx: (...a) => sfx(...a),
  get choosing() {
    return choosing;
  },
  set choosing(v) {
    choosing = v;
  },
  get leaving() {
    return leaving;
  },
  set leaving(v) {
    leaving = v;
  },
  get traced() {
    return traced;
  },
  set traced(v) {
    traced = v;
  },
  get lit() {
    return lit;
  },
  set lit(v) {
    lit = v;
  },
  get endedTyping() {
    return endedTyping;
  },
  set endedTyping(v) {
    endedTyping = v;
  },
  get order() {
    return order;
  },
  get runs() {
    return runs;
  },
  set runs(v) {
    runs = v;
  },
  get beside() {
    return beside;
  },
  get glide() {
    return glide;
  },
  get drag() {
    return drag;
  },
  get settle() {
    return settle;
  },
  get xrays() {
    return xrays;
  },
  get xrayPoint() {
    return xrayPoint;
  },
  get xrayLit() {
    return xrayLit;
  },
  get sounds() {
    return sounds;
  },
  get picking() {
    return picking;
  },
  get menuIcon() {
    return menuIcon;
  },
});
let order = { key: '', chains: [], says: new Map() },
  runs = new Set(); // the numbers on the cards; and the cards at work, in line, or that will run after them
const { putInOrder, showNumber, showHalt, runsIn, stopRuns, haltItem, showGlow, showDue } = makeRunning({
  fill,
  el,
  board,
  ui,
  flash,
  paneById,
  titleFor,
  ai,
  ais,
  wrong,
  looksForWrong,
  showCard: (...a) => showCard(...a),
  get order() {
    return order;
  },
  set order(v) {
    order = v;
  },
  get runs() {
    return runs;
  },
});
let beside = null,
  heldAt = ''; // heldAt: where the open board was left meanwhile
let far = null;
const {
  hairNow,
  applyCamera,
  showScale,
  zoomTo,
  zoomCamera,
  ontoBoard,
  CODE_SHAPE,
  saysOf,
  needIn,
  showNeeds,
  flyTo,
  comeNear,
  farMenu,
  cameraMoved,
  zoomCentre,
  twice,
  setScale,
  wholeView,
  recenter,
} = makeDistance({
  PHONE,
  S,
  board,
  touch,
  ui,
  toBoard,
  placed,
  heroRoom,
  paneEls,
  titleOf,
  barOnly,
  briefOnly,
  lift,
  paneById,
  hooksOff,
  didIt,
  made,
  seen,
  openFolder,
  goIn,
  focusPane: (...a) => focusPane(...a),
  get hero() {
    return chartHere();
  },
  get hand() {
    return hand;
  },
  get beside() {
    return beside;
  },
  get heldAt() {
    return heldAt;
  },
  set heldAt(v) {
    heldAt = v;
  },
  get far() {
    return far;
  },
  get glide() {
    return glide;
  },
  get zooms() {
    return zooms;
  },
  get codeCard() {
    return codeCard;
  },
  get xrays() {
    return xrays;
  },
  get xrayNumbers() {
    return xrayNumbers;
  },
});
const { ofRepo, seeRepo, askNews } = makeMovingOn({
  iconOf,
  accentOf,
  fill,
  el,
  iconButton,
  S,
  dirty,
  here,
  cacheSave,
  soil,
  gather,
  refresh,
  flushSoon,
  flush,
  absorb,
  ui,
  flash,
  helpers,
  openPart,
  titleOf,
  unfocus: (...a) => unfocus(...a),
  get stage() {
    return stage;
  },
  get steps() {
    return steps;
  },
});
updates.start({
  ...{ S, ui, el, fill, iconButton, iconOf, accentOf, titleOf, openPart, goPinned, made, dirty, flush, lookForChanges },
  marked: (id) => !!sensitive?.is(id),
});
const { keepBefore, beforeTidy, askTidy, putBack, GLIDE, glide } = makeTidying({
  iconOf,
  accentOf,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  board,
  here,
  laidOut,
  touch,
  ui,
  endUndo,
  nameStep,
  boardsHere,
  takeStep,
  placed,
  flash,
  heroRoom,
  paneEls,
  openPart,
  held,
  nameOn,
  place,
  paneById,
  portPoint,
  cordEnds,
  followCords,
  flowSoon,
  clearSelected,
  FADE,
  STILL,
  endTrace,
  applyCamera,
  wholeView,
  get steps() {
    return steps;
  },
  get codeCard() {
    return codeCard;
  },
  get devCard() {
    return devCard;
  },
});
const { foldsAway, standBars, keepClear } = makeBars({ PHONE, S, ui });
let clearCorner = () => {};

let holdKeys = null,
  heldOn = ''; // holdkeys.js, and the board its keys were pressed on
let pinch = null,
  wheel = null; // pinch.js, wheel.js
let pointer = { x: -1, y: -1, type: '' }; // where it was last, for the A key
const { holds, zooms, drag, fadeIn, settle, wireBoard, onKey } = makeGestures({
  MIN_H,
  showTheme,
  PHONE,
  S,
  board,
  touch,
  ui,
  closeConfirm,
  toggleMenu,
  calm,
  togglePanel,
  openQuick,
  mouseSpot,
  toBoard,
  openFinder,
  openBoardFinder,
  endUndo,
  undoCard,
  ownUndo,
  typesIn,
  isNewest,
  takeStep,
  duplicate,
  cardKeys,
  flash,
  narrowest,
  roomNow,
  makeWay,
  fitThese,
  closeCards,
  paneEls,
  selected,
  withChosen,
  fixed,
  held,
  noChoice,
  nameOnFor,
  shownIn,
  place,
  comeUp,
  risen,
  paneById,
  usage,
  ais,
  trust,
  dropFiles,
  hushSocket,
  notePort,
  nameSockets,
  keySockets,
  peek,
  socketsUnder,
  drawCordsNext,
  drawCordsSoon,
  followCords,
  cordAt,
  aimCord,
  showAtHand,
  unplug,
  pullCord,
  settleFrames,
  openStacks,
  foldCards,
  renameCard,
  goIn,
  clearSelected,
  showSelected,
  selectBox,
  chooseShape,
  heldFar,
  FADE,
  STILL,
  hasCords,
  tracedCord,
  pressCord,
  endTrace,
  boardKeys,
  toClose,
  pressBar,
  pressFoot,
  pressTrace,
  slideBy,
  moveCards,
  applyCamera,
  zoomTo,
  zoomCamera,
  flyTo,
  cameraMoved,
  zoomCentre,
  twice,
  recenter,
  unfocus: (...a) => unfocus(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  get sliding() {
    return sliding;
  },
  get safety() {
    return safety;
  },
  get undoIds() {
    return undoIds;
  },
  get steps() {
    return steps;
  },
  get typedIn() {
    return typedIn;
  },
  set typedIn(v) {
    typedIn = v;
  },
  get choosing() {
    return choosing;
  },
  get hand() {
    return hand;
  },
  set hand(v) {
    hand = v;
  },
  get peeked() {
    return peeked;
  },
  get peekSoon() {
    return peekSoon;
  },
  set peekSoon(v) {
    peekSoon = v;
  },
  get atHand() {
    return atHand;
  },
  set atHand(v) {
    atHand = v;
  },
  get traced() {
    return traced;
  },
  get endedTyping() {
    return endedTyping;
  },
  set endedTyping(v) {
    endedTyping = v;
  },
  get beside() {
    return beside;
  },
  get far() {
    return far;
  },
  get pinch() {
    return pinch;
  },
  set pinch(v) {
    pinch = v;
  },
  get wheel() {
    return wheel;
  },
  set wheel(v) {
    wheel = v;
  },
  get pointer() {
    return pointer;
  },
  set pointer(v) {
    pointer = v;
  },
  get codeCard() {
    return codeCard;
  },
  get devCard() {
    return devCard;
  },
  get xrays() {
    return xrays;
  },
  get xrayBack() {
    return xrayBack;
  },
  get sounds() {
    return sounds;
  },
});
let repoCode = null; // { id, panel }: a repo part's code beside its card (repo-code.js). One at a time.
let within = null; // what a repo's part is made of, shown over the board (inside.js): { id, board, view }
let codeCard = null;
let devCard = null,
  tools = null,
  toolsPage = 'speed';
const {
  openRepoCode,
  lookInside,
  closeInside,
  canEdit,
  editCode,
  CODE,
  readyToEdit,
  mayDev,
  devOn,
  openCardVersions,
  openCardTests,
  openCardStory,
  openCompare,
  openSite,
  openSiteStory,
  savedItem,
  showTools,
  toolsHome,
  showEditing,
} = makeWorkshop({
  switchBoard: (id) => switchBoard(id),
  openMenu,
  ...{ theTalks: () => theTalks(), canTalk: (p) => canTalk(p), sensitive: () => sensitive },
  iconOf,
  accentOf,
  PHONE,
  fill,
  el,
  iconButton,
  S,
  board,
  here,
  appOf,
  flush,
  lookForChanges,
  ui,
  calm,
  endUndo,
  flash,
  paneEls,
  helpers,
  openPart,
  missing,
  held,
  locked,
  unlockFor,
  titleOf,
  paneById,
  titleFor,
  wrongItem,
  made,
  video,
  clearSelected,
  endTrace,
  glide,
  drag,
  fadeIn,
  fillWithFocused: (...a) => fillWithFocused(...a),
  unfocus: (...a) => unfocus(...a),
  closeDeckView: (...a) => closeDeckView(...a),
  clearCorner: () => clearCorner(),
  get saveTimer() {
    return saveTimer;
  },
  get undoIds() {
    return undoIds;
  },
  get zTop() {
    return zTop;
  },
  set zTop(v) {
    zTop = v;
  },
  get leaf() {
    return leaf;
  },
  get probe() {
    return probe;
  },
  get repoCode() {
    return repoCode;
  },
  set repoCode(v) {
    repoCode = v;
  },
  get within() {
    return within;
  },
  set within(v) {
    within = v;
  },
  get codeCard() {
    return codeCard;
  },
  set codeCard(v) {
    codeCard = v;
  },
  get devCard() {
    return devCard;
  },
  set devCard(v) {
    devCard = v;
  },
  get tools() {
    return tools;
  },
  set tools(v) {
    tools = v;
  },
  get toolsPage() {
    return toolsPage;
  },
  set toolsPage(v) {
    toolsPage = v;
  },
});
const { focusPane, fillWithFocused, unfocus, showWorking, workingNow } = makeFocusing({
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
  openDeckView: (...a) => openDeckView(...a),
  get clearCorner() {
    return clearCorner;
  },
  get codeCard() {
    return codeCard;
  },
});
let wished = null,
  drawnPaths = [],
  pressedAt = { x: 0, y: 0 };
const { theWishes, hearWishes, wishItem } = makeWishing({
  lookForChanges,
  isFixed,
  get theTalks() {
    return theTalks;
  },
  PHONE,
  S,
  dirty,
  board,
  here,
  flush,
  ui,
  toBoard,
  flash,
  paneEls,
  helpers,
  nameOnFor,
  paneById,
  ais,
  seen,
  get wished() {
    return wished;
  },
  set wished(v) {
    wished = v;
  },
  get drawnPaths() {
    return drawnPaths;
  },
  get pressedAt() {
    return pressedAt;
  },
  set pressedAt(v) {
    pressedAt = v;
  },
  get takeOutMade() {
    return takeOutMade;
  },
  get menuIcon() {
    return menuIcon;
  },
  get menuSize() {
    return menuSize;
  },
});
const { theTalks, showTalks, redrawTalks, hearTalks, canTalk, talkButton, talkItems, takeOutMade, hearTest } =
  makeChats({
    agentSteps,
    iconOf,
    accentOf,
    boardColour,
    SCHEME,
    DARK,
    PHONE,
    iconButton,
    S,
    dirty,
    board,
    touch,
    flush,
    ui,
    flash,
    cordsNow,
    showOnce,
    removePane,
    paneEls,
    helpers,
    missing,
    openLeaf,
    titleOf,
    nameOn,
    nameOnFor,
    paneById,
    cordInto,
    video,
    whoDesk,
    ais,
    connectAi,
    settings,
    made,
    drawCords,
    flowSoon,
    seen,
    trace,
    canEdit,
    editCode,
    openCardStory,
    theWishes,
    lookForChanges,
    get frozen() {
      return frozen;
    },
    get steps() {
      return steps;
    },
    get canXray() {
      return canXray;
    },
    get explainCard() {
      return explainCard;
    },
    get menuIcon() {
      return menuIcon;
    },
    get menuSize() {
      return menuSize;
    },
  });
const {
  canXray,
  xrays,
  xrayItem,
  explainCard,
  xrayPoint,
  xrayBack,
  startXray,
  endXray,
  showXray,
  xrayNumbers,
  xrayLit,
  wireXray,
} = makeXraying({
  madeOf,
  iconOf,
  accentOf,
  PHONE,
  frozen,
  S,
  dirty,
  board,
  its,
  here,
  flush,
  ui,
  toggleMenu,
  kinds,
  togglePanel,
  endUndo,
  flash,
  paneEls,
  helpers,
  missing,
  showFixed,
  hasHowto,
  nameOn,
  nameOnFor,
  svgEl,
  paneById,
  whoDesk,
  made,
  nameSockets,
  controlsOf,
  controlsIn,
  drawCordsNext,
  clearSelected,
  isSensitive,
  endTrace,
  showTrace,
  slideBy,
  glide,
  lookInside,
  closeInside,
  unfocus,
  theTalks,
  canTalk,
  closeDeckView: (...a) => closeDeckView(...a),
  menuIcon: (...a) => menuIcon(...a),
  menuSize: (...a) => menuSize(...a),
  get far() {
    return far;
  },
  get pinch() {
    return pinch;
  },
  get drawnPaths() {
    return drawnPaths;
  },
});
let sounds = null;
let mods = null;
let tool = null,
  judge = null;
let picking = null,
  viewing = null;
const { sfx, wireSounds } = makeSounding({
  board,
  flows,
  soundMaker,
  didIt,
  made,
  synth,
  get sounds() {
    return sounds;
  },
  set sounds(v) {
    sounds = v;
  },
});
const { wireMods, wireTool, wirePicked } = makeServing({
  behind,
  flows,
  numberInto,
  textInto,
  boardColour,
  SCHEME,
  DARK,
  PHONE,
  trouble,
  cardKind,
  S,
  dirty,
  board,
  here,
  laidOut,
  touch,
  flush,
  ui,
  openMade,
  addExample,
  notHers,
  flash,
  paneEls,
  selected,
  helpers,
  fitEdges,
  isFolded,
  isBrief,
  paneById,
  titleFor,
  ai,
  made,
  system,
  flowSoon,
  seen,
  STILL,
  tracedCord,
  devOn,
  sfx,
  ...{ frozen, front, synthOf: () => synth },
  get traced() {
    return traced;
  },
  get beside() {
    return beside;
  },
  get far() {
    return far;
  },
  get mods() {
    return mods;
  },
  set mods(v) {
    mods = v;
  },
  get tool() {
    return tool;
  },
  set tool(v) {
    tool = v;
  },
  get judge() {
    return judge;
  },
  set judge(v) {
    judge = v;
  },
  get picking() {
    return picking;
  },
  set picking(v) {
    picking = v;
  },
  get viewing() {
    return viewing;
  },
  set viewing(v) {
    viewing = v;
  },
});
const { hearTour, tourShows, leavingEnds, wireTour } = makeTouring({
  PHONE,
  S,
  board,
  behind,
  whatGoesOn,
  touch,
  lookForChanges,
  ui,
  switchBoard,
  toggleMenu,
  togglePanel,
  notHers,
  paneEls,
  helpers,
  lift,
  paneById,
  drawCords,
  seen,
  settleAll,
  openFolder,
  goIn,
  endTrace,
  applyCamera,
  unfocus,
  sfx,
  labelFor,
  closeDeckView: (...a) => closeDeckView(...a),
  get stage() {
    return stage;
  },
});
const { renderDeck, arrange, openDeckView, closeDeckView } = makeColumn({
  phoneList,
  accentOf,
  el,
  S,
  board,
  hadBefore,
  allBack,
  laidOut,
  ui,
  placed,
  paneEls,
  seatLeaf,
  holdLeaf,
  paneEl,
  nameOnFor,
  place,
  barOnly,
  clearCards,
  showStarts,
  paneById,
  kindOf,
  liveCord,
  flowSoon,
  seen,
  front,
  showList,
  cordsInto,
  toolsHome,
  showTalks,
  xrays,
  xrayNumbers,
  get hero() {
    return chartHere();
  },
  get codeCard() {
    return codeCard;
  },
  get wished() {
    return wished;
  },
});
const { menuIcon, menuSize, KEY, paneMenu } = makeMenus({
  ...{ held, touch, redraw, nameStep, drawCords, openCompare }, // for owning.js
  takesItem,
  boardOf,
  iconOf,
  labelFor,
  PHONE,
  S,
  board,
  appOf,
  switchBoard,
  fold,
  chooseItem,
  feedbackItems,
  kinds,
  create,
  keepLines,
  copyItem,
  settingsItems,
  cardSteps,
  boardItems,
  flash,
  fitItem,
  closeCards,
  removePane,
  paneEls,
  selected,
  reloadApps,
  asFixed,
  shutBy,
  sensitiveItem,
  howtoItem,
  storyItem,
  titleOf,
  dressItem,
  edgeItem,
  isFolded,
  isBrief,
  collapse,
  paneById,
  ai,
  wrongItem,
  made,
  opening,
  things,
  cordItems,
  seen,
  chooseFront,
  isLayer,
  pastItem,
  keepsItem,
  drawnItem: elsewhere.item,
  passBy,
  freezeItems,
  openFolder,
  openStacks,
  foldCards,
  frameItem,
  letOut,
  shift,
  renameItems,
  traceItem,
  goIn,
  copyBoard,
  chooseItems,
  runsIn,
  stopRuns,
  haltItem,
  askTidy,
  canEdit,
  editCode,
  devOn,
  openCardVersions,
  openCardTests,
  openCardStory,
  openSite: (id) => acting.siteOn(id),
  openSiteStory,
  savedItem,
  stackAsCode,
  showTools,
  focusPane,
  unfocus,
  talkItems,
  closeDeckView,
  get pins() {
    return pins;
  },
  get order() {
    return order;
  },
  get runs() {
    return runs;
  },
  get tool() {
    return tool;
  },
  get cardLinkItem() {
    return cardLinkItem;
  },
});
const { openedByLink, follow, unsigned, cardLinkItem, madeField, boardSettings, menuFor } = makeAddresses({
  PLAIN_BOARD,
  chooseAi,
  dressBoard,
  labelFor,
  PHONE,
  S,
  board,
  its,
  behind,
  goOnItem,
  endBehind,
  here,
  laidOut,
  ui,
  styleBoard,
  groupsNow,
  groupChoices,
  groupItems,
  groupMenu,
  keepItems,
  canGo,
  confirmDelete,
  switchBoard,
  newBoard,
  renameBoard,
  openVersions,
  openClosed,
  wrongItem,
  openAccess,
  exportBoard,
  installBoard,
  openOurs,
  openSite: (...a) => openSite(...a),
  feedbackItems,
  placeMade,
  settings,
  apiKeys,
  loadPart,
  togglePanel,
  openFinder,
  boardsHere,
  stepItems,
  pasteItem,
  visits,
  pinNote,
  flash,
  inView,
  helpers,
  openPart,
  missing,
  isFixed,
  fixed,
  lockItems,
  asFixed,
  paneById,
  usage,
  whoDesk,
  trust,
  made,
  cordItemsOf,
  tagMenu,
  cordAt,
  portMenu,
  farMenu,
  setScale,
  recenter,
  ofRepo,
  seeRepo,
  beforeTidy,
  askTidy,
  putBack,
  editCode,
  wishItem,
  xrayItem,
  menuIcon,
  menuSize,
  selected,
  paneMenu,
  get readouts() {
    return readouts;
  },
  get pins() {
    return pins;
  },
  get tabs() {
    return tabs;
  },
  get boardLoad() {
    return boardLoad;
  },
  get steps() {
    return steps;
  },
  get beside() {
    return beside;
  },
  get far() {
    return far;
  },
});
// ---------- start ----------
(async () => {
  build();
  keyboard.begin();
  hero = document.querySelector('.hero');
  if (hero)
    get('boards/hero.js').then(
      (m) =>
        m.wireHero(hero, {
          start: startCard,
          sizeOf: cardSize,
          accentOf: accentFor,
          boardView: () => (PHONE.matches ? null : ui.stage),
          drag,
          pointAt: (x, y) => {
            const r = ui.stage.getBoundingClientRect();
            return screenToWorld(x - r.left, y - r.top, board().layout.camera);
          },
        }),
      (e) => console.error(e),
    );
  const loading = document.getElementById('loading'); // in the page from the start (src/system/loading.js); a page may do without
  const failed = (why) => {
    if (!loading) {
      document.body.append(el('p', { class: 'empty' }, `${why} Reload to try again.`));
      return;
    }
    loading.querySelector('[role="status"]').textContent = why;
    loading.classList.add('failed');
  };
  // What the address asks for (links.js). It's out of the address at once, so that loading the page again doesn't ask again.
  const asked = readLink(location.href, location.origin);
  if (asked) {
    history.replaceState(null, '', '/');
    if (!asked.play) keepLink(asked, location.origin);
  }
  try {
    if (!(await load(asked?.board))) {
      if (!S.leaving) failed(navigator.onLine ? 'Hetu’s server didn’t answer.' : 'You seem to be offline.'); // leaving: on the way to signing in
      return;
    }
    setOffline(S.offline);
    beginFixed();
    sensitive.hear(S.sensitive);
    render();
    if (S.welcomed && !PHONE.matches) recenter();
  } catch (e) {
    console.error(e);
    return failed(`Hetu stopped while drawing this board: ${e?.message || e}`);
  }
  wireTool();
  wirePicked();
  wireSounds();
  wireMods();
  addEventListener('storage', followDev);
  readouts?.begin();
  hearWishes(S.wishes);
  hearTalks(S.talks);
  document.documentElement.dataset.started = ''; // for src/system/watch.js, which loads the page again when a file is missing
  // Without its styles it's still about to load again, and the count of tries has to last so that ends.
  if (!('again' in document.documentElement.dataset))
    try {
      sessionStorage.removeItem('hetu-start-tries');
    } catch {}
  parts.rest(partsAfter(S));
  const inRoom = { S, board, kinds, create, stepItems, paneMenu, paneById, switchBoard, accentOf, applyCamera };
  Object.assign(inRoom, { trace, endTrace, traced: () => traced, lit: () => lit });
  if (window.hetuRoom) get('boards/in-room.js').then((m) => m.begin(inRoom));
  loading?.classList.add('done');
  setTimeout(() => loading?.remove(), 200);
  // Signed out, it waits for the sign-in (links.js). A page on its way there was left above, and keeps it too.
  if (WITH) {
    const m = await get('friends/with-them.js');
    m.beginWith({ el, bar: ui.bar, all: recenter, flash, look: lookForChanges, notes: () => get('notes/notes.js') });
  } else if (OPEN) await unsigned(asked);
  else follow(takeLink(location.origin));
  // Back from a Google sign-in that a risky step began with (settings/back.js).
  const after = new URLSearchParams(location.search);
  if (S.passkeys && (after.has('passkeys') || after.has('again'))) {
    history.replaceState(null, '', '/');
    const say = (text, more) => get('shared/toast.js').then((m) => m.toast(helpers, { kind: 'good', text, more }));
    get('settings/back.js').then((m) => m.comeBack(after.has('passkeys'), { settings, follow, linkedApps, say }));
  }
  // Back from signing in to an app (settings/linked.js).
  if (S.linked && new URLSearchParams(location.search).has('apps')) {
    history.replaceState(null, '', '/');
    linkedApps();
  }
})();
