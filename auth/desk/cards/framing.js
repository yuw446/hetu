// The frame round a card: its bar, title and edge, where it's placed, folding it, and what lies beside it.
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { linking } from '../boards/linking.js';
import { eventFor, EVENTS, METERS, waysOf } from '../cords/patch.js';
import { portWidth } from '../cords/route.js';
import { isDeskCard, promises } from './happen-rules.js';
import { roomOf, hasBrief } from '../boards/space.js';
import { makePhoneList } from '../boards/phone-list.js';
import {
  isFolder,
  parentOf,
  coverOf,
  frontOf,
  shownOf,
  cornersOf,
  frameOf,
  frameCard,
  layersOf,
  plateOf,
  toFront,
  roomsOf,
  makeRisen,
  OUT,
} from '../boards/folder.js';
import { FILTERS, filterOf } from '../video/filters.js';
import { quickOn } from '../boards/ring.js';
import { icon, setIcon } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { spoken } from '../shared/speak.js';
import { PARTS as INVENTORY_PARTS } from './inventory-rules.js';
import { SHOWS } from './system-rules.js';
import { STEPS as STEP_NAMES, titleOfTold } from '../agents/step-rules.js';
import { openDress, TITLED, calledWith } from './dress.js';
import { edged, putEdge, fitEdge, openEdge } from './edge.js';
import { NAMED } from './named.js';
import { apiTitle } from './api-rules.js';
import { calledHere, onCalled } from '../basics/called.js';
import { SOURCES, isSearch, isWebPage, siteOf } from './source-rules.js';
import { isBoardCard, ownId } from '../boards/nest.js';
import { openMenu } from '../shared/menu.js';
import { makeBarRoom } from './bar-room.js';
import { makeRiskMarks } from './risk-marks.js';
import { isSetUp } from '../boards/fixed.js';
import { get } from '../shared/parts.js';

export function makeFraming(desk) {
  const {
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
    showCard,
    flowSoon,
    seen,
    showList,
    settleAll,
    settleFrames,
    applyCamera,
    needIn,
    toolsHome,
    sfx,
    arrange,
    openDeckView,
    closeDeckView,
    paneById,
    titleFor,
    wholeView,
    devOn,
  } = desk;
  const { fill } = helpers;
  const barRoom = makeBarRoom(desk, openMenu);
  // ---------- what lies beside a card: how it's used, or its chat (leaf.js) ----------
  /**
   * One at a time. It's in the card's own element, so it's dragged, glides, fades and zooms with it, and stays while they use the card.
   * kind: howto or talk. from: the button it came from. make(closed): answers { root, close, begin }, or { error }.
   */
  async function openLeaf(id, kind, from, make) {
    if (desk.leaf?.unsaved?.()) {
      if (!(await desk.leaf.leave())) return;
      desk.leaf?.close(false);
    } // something in the open one isn't saved: they may go back to it
    const at = board().id;
    let mine = null;
    const closed = (refocus) => {
      if (!mine || desk.leaf !== mine) return;
      const { root } = mine,
        back =
          from?.isConnected && from.offsetParent
            ? from
            : kind === 'howto' && bookOf(id)?.offsetParent
              ? bookOf(id)
              : root.parentNode?.querySelector(':scope > .pane-bar [data-folds] > [data-act="folded"]') ||
                root.parentNode?.querySelector(':scope > .pane-bar button:not([hidden])');
      desk.leaf = null;
      showBook(id);
      if (refocus && root.contains(document.activeElement)) back?.focus({ preventScroll: true });
      root.classList.add('leaving');
      setTimeout(() => root.remove(), desk.STILL.matches ? 0 : desk.FADE);
    };
    const made = await make(closed),
      sides = made?.root && (await get('shared/leaf.js'));
    if (made?.error) flash(made.error);
    if (!sides || board().id !== at || !paneEls.has(id)) return;
    desk.leaf?.close(false);
    desk.leaf = mine = { ...made, id, kind, board: at, sides };
    seatLeaf(true);
    mine.begin();
  }
  const bookOf = (id) => paneEls.get(id)?.querySelector('[data-act="howto"]');
  const showBook = (id) =>
    bookOf(id)?.setAttribute('aria-expanded', String(desk.leaf?.kind === 'howto' && desk.leaf.id === id));
  /** Put it in its card's element: a new one when the card or the board was drawn again, or the stack's its card went into. Without its card it goes. opens: it's new, so bring it into view. */
  function seatLeaf(opens = false) {
    if (!desk.leaf) return;
    const { id, root } = desk.leaf,
      p = board().id === desk.leaf.board && paneById(id),
      cover = p && coverOf(board().layout, p),
      node = p && paneEls.get(cover?.id || id);
    if (!node) {
      if (desk.leaf.close(false)) flash('How to use that card isn’t saved yet. Open it again to go on.');
      return;
    }
    if (root.parentNode !== node) {
      const back = holdLeaf();
      node.append(root);
      back();
    }
    showBook(id);
    if (!opens) return;
    if (PHONE.matches)
      return root.scrollIntoView({ block: 'nearest', behavior: desk.STILL.matches ? 'auto' : 'smooth' });
    const on = cover || p,
      card = on.open ? frameOf(board().layout, on.id) : roomOf(on),
      { sides } = desk.leaf;
    sides.fitLeaf(root, card, board().layout.camera.scale, ui.stage.clientHeight - 156); // a chat's field is at its bottom, so all of it has to fit
    if (S.focused) return;
    const TOP = 56,
      r = ui.stage.getBoundingClientRect(),
      view = { width: r.width, height: r.height - TOP - 76 },
      h = root.offsetHeight; // between the buttons at the top and at the bottom
    const { x, y, scale } = board().layout.camera,
      cam = { x, y: y - TOP, scale };
    const side = sides.sideOf(card, h, roomsOf(board().layout), cam, view, root.offsetWidth),
      to = sides.viewOf(card, h, side, cam, view, root.offsetWidth);
    root.dataset.side = side;
    if (!cover && !fixed(id)) raise(id);
    if (to) desk.glide(new Map(), () => ({ ...to, y: to.y + TOP }));
  }
  /** An element that's taken off the page loses the keys, the caret and how far it was scrolled. Ask before its card is drawn again; what this answers puts them back. */
  function holdLeaf() {
    const root = desk.leaf?.root,
      field = root?.contains(document.activeElement) ? document.activeElement : null,
      caret = field?.matches('textarea') ? [field.selectionStart, field.selectionEnd, field.selectionDirection] : null;
    const rolled = root ? [...root.querySelectorAll('*')].filter((n) => n.scrollTop).map((n) => [n, n.scrollTop]) : [];
    return () => {
      if (!root || desk.leaf?.root !== root) return;
      if (field && document.activeElement !== field) {
        field.focus({ preventScroll: true });
        if (caret) field.setSelectionRange(...caret);
      }
      for (const [n, top] of rolled) n.scrollTop = top;
    };
  }
  const howtoItem = (p) =>
    hasHowto(p)
      ? { label: 'How to use it', icon: 'book', onSelect: () => openHowtoOf(p.id) }
      : p.app === 'made' && madeOf(p)
        ? { fix: true, label: 'Write how to use it…', icon: 'book', onSelect: () => openHowtoOf(p.id, { write: true }) }
        : null;
  const moreButton = (p) =>
    iconButton(
      'more',
      'More',
      (e) => {
        const b = e.currentTarget,
          at = b.getBoundingClientRect();
        openMenu(at.right, at.bottom + 4, desk.paneMenu(paneById(p.id)), {
          title: titleOf(p),
          icon: desk.menuIcon,
          size: desk.menuSize(),
          restore: b,
        });
      },
      { 'data-act': 'more', 'aria-haspopup': 'menu' },
    );
  const riskMarks = makeRiskMarks(desk);
  function paneEl(p) {
    // One card that can't be drawn mustn't take the board with it.
    let inside,
      failed = null;
    try {
      inside = frameFor(p, labelFor(p.app));
    } catch (e) {
      console.error(e);
      failed = e;
      inside = el('div', { class: 'gone' }, el('p', {}, 'This card can’t be shown just now.'));
    }
    const node = el(
      'section',
      {
        class: `pane${isFolder(p) ? ' folder' : ''}${p.frozen ? ' is-frozen' : ''}`,
        'data-id': p.id,
        'aria-label': spoken(nameOn(p), labelFor(p.app)),
        'data-sets': isSetUp(p.app) ? '' : null,
        style: { '--accent': accentOf(p) },
      },
      el('p', { class: 'pane-from', hidden: true }),
      el(
        'header',
        { class: 'pane-bar' },
        iconButton('back', 'Back to the board', closeDeckView, { 'data-act': 'back' }),
        badge(iconOf(p)),
        el('span', { class: 'title', role: 'heading', 'aria-level': '2' }, nameOn(p)),
        el('span', { class: 'host' }, appOf(p)?.host || ''),
        el('button', { class: 'spent', type: 'button', hidden: true, onclick: () => desk.usage.turn() }),
        el('button', {
          class: 'needs',
          type: 'button',
          hidden: true,
          onclick: () => {
            const now = paneById(p.id);
            if (!isFolder(now)) return collapse([p.id], false);
            const c = needIn(now)[0];
            if (c) showCard(c.id);
          },
        }),
        el('span', { class: 'tools' }, paneTools(p)),
      ),
      el(
        'div',
        { class: 'pane-body' },
        inside,
        el('div', { class: 'shield' }),
        // On the phone an app is shown small, and a tap opens it: scrolling the board never gets caught in it.
        appOf(p) && !p.frozen
          ? el(
              'button',
              {
                class: 'app-open',
                type: 'button',
                'aria-label': `Open ${labelFor(p.app)}`,
                onclick: () => openDeckView(p.id),
              },
              el('span', {}, 'Tap to open'),
            )
          : null,
      ),
      el('div', { class: 'grip', 'aria-hidden': 'true' }),
      desk.portEls(p),
    );
    node.classList.toggle('sensitive', isSensitive(p));
    node.classList.toggle('is-live', !!desk.sensitive?.isLive(ownId(p.id)));
    if (isFolder(p)) linking.mark(node, p.id, () => desk.menuSize());
    place(node, p);
    barRoom.watch(node);
    giveEdge(node, p);
    if (failed) trouble.show(failed, { node });
    return node;
  }
  /** A note card's bar shows the note's title (remembered, so a redrawn bar shows it too). */
  /** An Event trigger says what it waits for: "Invento: new item". */
  const eventTitle = (p) => {
    const e = p.app === 'arrival' && board() && eventFor(board().layout, p.id);
    return e && `${labelFor(e.app)}: ${EVENTS[e.app][e.type].toLowerCase()}`;
  };
  const routeTitle = (p) => {
    const w = waysOf(p);
    return w.length > 1 ? 'Switch' : w[0].trim() ? `If: ${w[0].trim()}` : 'If';
  };
  /** A Source card says what it reads: "GitHub: my-repo", the site of its page, or its search words. */
  const sourceTitle = (p) =>
    (isWebPage(p) && siteOf(p.url)) ||
    (isSearch(p) && p.words) ||
    `${SOURCES[p.from]?.name || labelFor('source')}${p.repo ? `: ${p.repo.split('/')[1]}` : ''}`;
  const ownTitle = (p) =>
    (p.app === 'system' && SHOWS[p.shows]?.name) ||
    (p.app === 'away' ? p.title || labelFor(p.was) : isBoardCard(p) && boardOf(p)?.name) ||
    eventTitle(p) ||
    (p.app === 'inventory' && INVENTORY_PARTS[p.part]?.name) ||
    (p.app === 'key' && desk.key.name(p)) ||
    (p.app === 'apppage' && desk.appPage.here && desk.appPage.titleOf(p.id)) ||
    (p.app === 'routine' && desk.routineCard()?.here?.titleOf(p)) ||
    (NAMED.has(p.app) && p.title) ||
    (p.app === 'filter' && FILTERS[filterOf(p).kind].label) ||
    (p.app === 'osc' && p.octave === 'slow' && 'Slow wave') ||
    (p.app === 'chain' && (S.boards.find((b) => b.id === p.board)?.name || p.title)) ||
    (p.part && { facts: 'What Hetu knows', words: 'What the agent put in' }[p.part]) ||
    (p.verdict && { allow: 'Let it through', ask: 'Ask me', no: 'Refuse' }[p.verdict]) ||
    (p.app === 'route' && routeTitle(p)) ||
    (p.app === 'spot' && p.look && `Look for: ${p.look}`) ||
    (p.app === 'step' && STEP_NAMES[p.step]?.name) ||
    (p.app === 'told' && titleOfTold(p)) ||
    (p.app === 'source' && sourceTitle(p)) ||
    (p.app === 'api' && apiTitle(p)) ||
    (p.app === 'usage' && METERS[p.what] && `Usage: ${METERS[p.what].label.toLowerCase()}`) ||
    labelFor(p.app);
  /** What a card is called: the name they gave it, else its own title. A custom card says its artifact's name beside theirs (dress.js). Whatever asks them for a yes, and whatever goes to other cards or an AI, uses this, which a card's code can't choose. */
  const titleOf = (p) => calledWith(p, ownTitle(p));
  /** What it's called without their name: what its own code calls it, if anything (hetu.name), else its title. */
  const plainName = (p) => (p.app === 'made' && desk.made.here?.called(p.id)) || calledHere(p.id) || ownTitle(p);
  onCalled((id) => paneById(id) && showTitle(id, ''));
  /** A card's name where they look for a card. */
  const nameOn = (p) => (!TITLED.has(p.app) && p.name) || plainName(p);
  const nameOnFor = (id) => (paneById(id) ? nameOn(paneById(id)) : 'a closed card');
  function setPaneTitle(id, text) {
    const b = board(),
      p = b?.layout.panes.find((x) => x.id === id);
    if (p && p.title !== text) {
      p.title = text;
      touch(b);
      flowSoon();
    }
    showTitle(id, text);
  }
  function showTitle(id, text) {
    const p = paneById(id),
      own = p ? nameOn(p) : text,
      bar = paneEls.get(id)?.querySelector('.pane-bar .title');
    if (bar && !bar.querySelector('.card-name-field')) {
      bar.replaceChildren(own);
      if (p) tellKind(bar, p);
    }
    if (p) paneEls.get(id)?.setAttribute('aria-label', spoken(own, labelFor(p.app)));
    if (PHONE.matches) arrange(); // the cards after it say its name
    freshTags(id);
  }
  /** A card with another name says what it is when they point at the name: which artifact, or what its prompt begins with. */
  function tellKind(bar, p) {
    const own = nameOn(p),
      title = ownTitle(p);
    if (own !== title) bar.title = `${own} (${title})`;
    else bar.removeAttribute('title');
  }
  /** The tags of a card's wireless cords say its name, in its icon and colour. */
  function freshTags(id) {
    if (!PHONE.matches && board().layout.cables.some((c) => c.wireless && (c.from === id || c.to === id)))
      desk.drawCordsNext();
  }
  /** Draw a card's icon and colour again, after either changed: on its bar, on the folder it's in, and inside a custom card. */
  function showDress(p) {
    const node = paneEls.get(p.id);
    if (!node) return;
    node.style.setProperty('--accent', accentOf(p));
    node.querySelector('.pane-bar > .badge').replaceChildren(icon(iconOf(p)));
    for (let f = parentOf(board().layout, p); f; f = parentOf(board().layout, f)) showList(f);
    if (p.app === 'made') desk.made.dress(p.id);
    desk.usage.marks();
    freshTags(p.id);
  }
  /** Choose the icon and colour of a card, or of all these. Where they differ none is marked, and "Back to default" gives each its own. */
  function dressCard(p, restore = null, ids = [p.id]) {
    if (held(p.id)) return;
    const node = paneEls.get(p.id),
      away = coverOf(board().layout, p),
      beside = (away ? paneEls.get(away.id) : node).querySelector('.pane-bar'),
      many = ids.length > 1,
      all = ids.map(paneById).filter(Boolean);
    const same = (k) => (new Set(all.map((x) => x[k])).size === 1 ? p[k] : null);
    openDress({
      el,
      iconButton,
      title: titleOf(p),
      count: ids.length,
      beside,
      now: many ? { icon: same('icon'), colour: same('colour') } : p,
      plain: many ? { icon: null, accent: 'var(--dim)' } : plainDress(p),
      restore: restore || node.querySelector('.pane-bar button'),
      set: (change) => {
        const those = ids.map(paneById).filter(Boolean); // one may have been closed meanwhile, on another device
        if (!those.length) return;
        for (const mine of those)
          for (const k of Object.keys(change))
            if (change[k] && !(k === 'icon' && change[k] === plainDress(mine).icon)) mine[k] = change[k];
            else delete mine[k];
        touch();
        for (const mine of those) showDress(mine);
      },
    });
  }
  /** Draw a card's border, or take it away, and keep it fitted to the card's size from then on. */
  function giveEdge(node, p) {
    putEdge(node, p.edge, p.edgeColour, p.id);
    if (p.edge) {
      edgeSizes.observe(node);
      fitEdgeOf(node);
    } else edgeSizes.unobserve(node);
  }
  const edgeSize = new WeakMap(); // a card's node → its size inside its own thin edge, so that drawing the cords never has to ask the page for it
  const edgeSizes = new ResizeObserver((all) => {
    for (const {
      target,
      contentRect: { width: w, height: h },
    } of all) {
      edgeSize.set(target, { w, h });
      fitEdgeOf(target);
    }
  });
  /** The sockets nothing is plugged into, which play mode hides (desk.css has the same list). The slim tab stays while it has cords to show or put away. */
  const IDLE =
    '.port:not(.plugged), .side-sockets:not(.used) > :is(.side-tab, .port), .side-tab.more:not(.plugged), .agent-point:not(.plugged, .on, .changed)';
  /** Leave gaps in a card's border for the sockets it has, by the places they're going to: some glide there. On a phone only the round one shows. */
  function fitEdgeOf(node) {
    const size = edgeSize.get(node);
    if (!size?.w || !node.classList.contains('edged')) return; // the size comes before the card is first drawn; it has none while out of sight
    const px = (x, name) => parseFloat(x.style.getPropertyValue(name)) || 0,
      shows = (x) => !ui.stage.classList.contains('fixed') || !x.matches(IDLE),
      round = node.querySelector(':scope > .agent-point'),
      sockets = PHONE.matches
        ? []
        : [
            ...[...node.querySelectorAll(':scope > .port')].filter(shows).map((x) => ({
              side: x.matches('.in') ? 'top' : 'bottom',
              at: px(x, '--c') - 1,
              wide: px(x, '--w') || portWidth(0),
            })),
            ...[...node.querySelectorAll(':scope > .side-sockets > *')].filter(shows).map((x) => ({
              side: x.dataset.side === 'out' ? 'right' : 'left',
              at: px(x, 'top') + px(x, 'height') / 2,
              wide: px(x, 'height'),
            })),
          ];
    fitEdge(
      node,
      node.dataset.id,
      size,
      sockets,
      round && shows(round) ? { side: 'right', at: size.h / 2, wide: 22 } : null,
    );
  }
  const fitEdges = () => {
    for (const node of paneEls.values()) fitEdgeOf(node);
  };
  const dressItem = (p, ids = [p.id]) => ({
    fix: true,
    label: 'Icon and colour…',
    icon: iconOf(p),
    onSelect: () => dressCard(p, null, ids),
  });
  /** Choose the border of a card (edge.js), or of all that are chosen when it's one of them. */
  function edgeCards(ids, restore = null) {
    if (held(ids[0])) return;
    const p = paneById(ids[0]);
    if (!p) return;
    const node = paneEls.get(p.id),
      away = coverOf(board().layout, p),
      beside = (away ? paneEls.get(away.id) : node).querySelector('.pane-bar'),
      all = ids.map(paneById).filter(Boolean),
      same = (k) => (new Set(all.map((x) => x[k])).size === 1 ? p[k] : null);
    openEdge({
      el,
      iconButton,
      title: titleOf(p),
      id: p.id,
      count: ids.length,
      beside,
      now: { edge: same('edge'), colour: same('edgeColour') },
      restore: restore || node.querySelector('.pane-bar button'),
      set: (change) => {
        for (const mine of ids.map(paneById).filter(Boolean)) {
          edged(mine, change);
          giveEdge(paneEls.get(mine.id), mine);
        }
        touch();
      },
    });
  }
  const edgeItem = (ids) => ({ fix: true, label: 'Border…', icon: 'border', onSelect: () => edgeCards(ids) });
  /** The cards a folded folder shows, each with its element: [[node, pane], …]. */
  function shownIn(p) {
    const it = isFolder(p) && seen().panes.find((x) => x.id === p.id);
    return !it || it.open
      ? []
      : shownOf(seen(), it)
          .map((id) => [paneEls.get(id), paneById(id)])
          .filter(([node]) => node);
  }
  /** Put a card where it belongs now. A folder brings what it shows, so they're always one box. */
  function place(node, p) {
    placeOne(node, p);
    if (!isFolder(p)) return;
    for (const view of shownIn(p)) placeOne(...view);
    const it = seen().panes.find((x) => x.id === p.id),
      boxes = PHONE.matches || !it || it.open || barOnly(it) ? [] : frontOf(seen(), it);
    helpers.sheets().settle(p.id, boxes);
    if (desk.front.here) desk.front.here.draw(node, boxes);
    else if (boxes.some((x) => x.control)) desk.front.come();
  }
  function placeOne(node, p) {
    const l = seen(),
      it = l.panes.find((x) => x.id === p.id) || p,
      cover = coverOf(l, it),
      opened = isFolder(it) && !!it.open;
    // Folded away in a folder: out of sight at the folder's place, or, for the card the folder shows, in the folder's own box, behind its bar and ports.
    const boxes = cover && !barOnly(cover) ? frontOf(l, cover) : [],
      part = boxes.find((x) => x.card === p.id && !x.control),
      viewed = !!part,
      among = viewed && boxes.length > 1;
    node.classList.toggle('part', among);
    node.classList.toggle('only-look', part?.show === 'look');
    node.classList.toggle('only-bar', part?.show === 'bar');
    node.classList.toggle('framed', !!part?.inside);
    if (isFolder(p)) node.classList.toggle('frame', !opened && !barOnly(it) && !!frameCard(l, it));
    if (among) node.style.setProperty('--of-folder', accentOf(cover));
    node.classList.toggle('front-end', among && part === boxes.reduce((a, x) => (x.row >= a.row ? x : a)));
    node.classList.toggle('line-top', among && part.lineTop);
    node.classList.toggle('line-left', among && part.lineLeft);
    for (const c of ['end-left', 'end-right']) node.classList.toggle(c, among && cornersOf(boxes, part).includes(c));
    node.classList.toggle('viewed', viewed);
    node.classList.toggle('tucked', !!cover && !viewed);
    node.classList.toggle('opened', opened);
    node.classList.toggle('focused', S.focused?.id === (viewed ? cover.id : p.id));
    if (isFolder(p)) node.classList.toggle('many', !opened && frontOf(l, it).length > 1);
    if (isFolder(p)) node.classList.toggle('windowed', !opened && !barOnly(it) && frontOf(l, it).length > 0);
    // A collapsed card that fills the window shows what's in it, and is a bar again after.
    const folded = !viewed && !opened && barOnly(p),
      brief = !cover && briefOnly(p),
      { x, y, w, h } = opened
        ? frameOf(l, p.id, new Set(desk.leaving))
        : among
          ? { x: cover.x + 1 + part.x, y: cover.y + 41 + part.y, w: part.w, h: part.h }
          : viewed
            ? cover
            : cover
              ? { x: cover.x, y: cover.y, w: p.w, h: p.h }
              : folded || brief
                ? roomOf({ ...p, collapsed: folded || 'brief' })
                : p;
    if (!PHONE.matches) Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    node.classList.toggle('slim', w < 288 && S.focused?.id !== p.id); // the name needs the room more than the book does, which is in the menu too
    node.classList.toggle('tight', w < 432 && S.focused?.id !== p.id); // its buttons stand closer, so that all of them fit beside the name
    node.classList.toggle('snug', w < 384 && S.focused?.id !== p.id); // and a folder's, more than how many cards it has does, beside its start and stop button
    // What's inside keeps its size out of sight, so an app keeps its place and doesn't lay itself out again.
    const full = among ? (PHONE.matches ? p : { w: part.w + 2, h: part.h + 42 }) : viewed ? cover : p;
    node.style.setProperty('--full-w', `${full.w - 2}px`);
    node.style.setProperty('--full-h', `${full.h - 42}px`);
    const step = brief ? 'brief' : String(folded),
      was = node.dataset.fold || 'false';
    if (was !== step) {
      node.dataset.fold = step;
      node.classList.toggle('collapsed', folded);
      node.classList.toggle('brief', brief);
      barRoom.again(node);
      if (p.app === 'made') desk.made.here?.brief(p.id);
    }
    const button = node.querySelector('[data-act="fold"]'),
      label = folded ? 'Open this card' : foldsTo(p) === 'brief' ? 'Show only its essentials' : 'Collapse to its bar';
    if (button && button.getAttribute('aria-label') !== label)
      setIcon(
        button,
        folded ? 'unfold' : 'fold',
        label,
        !folded && foldsTo(p) === 'brief' ? `${label}. Hold to collapse it to its bar` : label,
      );
  }
  // The phone starts with the cards that are collapsed on the board. Those opened or collapsed on it are its own, kept on
  // this device, so the board on the computer stays as it was. Pane id → collapsed.
  const FOLDS = OPEN ? 'hetu-open:folds' : 'hetu-desk:folds';
  const foldsHere = (() => {
    try {
      return JSON.parse(localStorage.getItem(FOLDS)) || {};
    } catch {
      return {};
    }
  })();
  const foldOf = (p) => (PHONE.matches && p ? (foldsHere[p.id] ?? phoneList.startOf(p)) : p?.collapsed) ?? false;
  /** Whether it's collapsed to its bar, or to its essentials: the step between open and only a bar (BRIEF_H in space.js). */
  const isFolded = (p) => foldOf(p) === true || foldOf(p) === 'aside',
    isBrief = (p) => foldOf(p) === 'brief';
  /** What the arrow on an open card's bar, or on one with its essentials, makes of it: one step smaller. */
  const foldsTo = (p) => (isBrief(p) || !hasBrief(p) || phoneList.listed() ? true : 'brief');
  /** Whether a card shows only its bar now: collapsed, and not filling the window. */
  const barOnly = (p) => isFolded(p) && S.focused?.id !== p.id && S.deckOpen !== p.id;
  const briefOnly = (p) => isBrief(p) && S.focused?.id !== p.id && S.deckOpen !== p.id;
  /** Collapse cards to their bars (true) or their essentials ('brief'), or open them again (false). They stay plugged in, and what flows through them keeps flowing.
   *  Of several, none gets larger by being collapsed: one that's only its bar stays that, and one without essentials goes to its bar. An open stack among them stays open. */
  function collapse(ids, to) {
    if (ids.length > 1)
      ids = ids.filter((id) => {
        const p = paneById(id);
        return p && !p.open && !(to === 'brief' && isFolded(p));
      });
    const wayFor = (p) => (to === 'brief' && !hasBrief(p) && !isBrief(p) ? true : to);
    sfx(to ? 'fold' : 'unfold');
    if (PHONE.matches) {
      for (const p of ids.map(paneById).filter(Boolean)) {
        const on = wayFor(p);
        if (on === phoneList.startOf(p)) delete foldsHere[p.id];
        else foldsHere[p.id] = on;
        phoneList.steady(p.id, () => place(paneEls.get(p.id), p));
      }
      const all = new Set(S.boards.flatMap((b) => b.layout.panes.map((p) => p.id)));
      for (const id of Object.keys(foldsHere)) if (!all.has(ownId(id.split('/')[0]))) delete foldsHere[id];
      keepFolds();
      if (ids.some((id) => isFolder(paneById(id)))) {
        settleAll();
        arrange();
      }
      return;
    }
    const b = board();
    let n = 0;
    for (const id of ids) {
      const p = paneById(id),
        node = paneEls.get(id),
        was = p && roomNow(id),
        on = p && wayFor(p);
      if (!p || !node || (p.collapsed || false) === on) continue;
      if (on) {
        p.collapsed = on;
        if (on === 'brief') raise(id);
      } else {
        delete p.collapsed;
        raise(id);
      } // it may open over cards moved in beside it
      desk.settle(node, p);
      if (!coverOf(b.layout, p))
        makeWay(id, { was, did: ids.length > 1 ? null : on ? 'collapsed' : 'opened', tall: true });
      n++;
    }
    if (n > 1 && !S.focused) desk.stepIs = { says: `${to ? 'collapsed' : 'opened'} ${n} cards` }; // those round them may have moved too
    if (ids.some((id) => isFolder(paneById(id)))) settleAll();
    settleFrames();
    touch(b);
  }
  const keepFolds = () => {
    try {
      localStorage.setItem(FOLDS, JSON.stringify(foldsHere));
    } catch {}
  };
  const phoneList = makePhoneList({
    ...{ PHONE, el, iconButton, ui, board, paneEls, paneById, seen, iconOf, accentOf, nameOn, foldsHere, keepFolds },
    ...{ isFolded, collapse, place, settleAll, arrange, showCard, sfx },
    choosing: () => desk.choosing,
    still: () => desk.STILL.matches,
  });
  /** Put a card on top, also in the order that's saved. Answers whether it lay under something. */
  function raise(id) {
    const under = toFront(board().layout, id);
    lift(paneById(id));
    return under;
  }
  /** A press anywhere on a card brings it to the top, on its buttons and in its text too: a closed stack for a card it shows, and an open stack with
   *  all its cards. In play mode only on the page, since nothing on the board changes there. */
  function comeUp(id) {
    if (!paneById(id) || desk.choosing || S.focused || PHONE.matches || desk.beside?.on()) return; // choosing: it would cover the bars of others they mean to tap
    const p = coverOf(board().layout, paneById(id)) || paneById(id);
    const on = lifted.id === p.id && lifted.z === desk.zTop;
    if (fixed(p.id)) lift(p);
    else if (raise(p.id)) keepOrder();
    lifted = { id: p.id, z: desk.zTop };
    return !on;
  }
  /** The same by a custom card's own word (made.js), which isn't proof of a press. */
  const risen = makeRisen();
  let lifted = { id: '', z: 0 }; // lifted: the card that came up last, still on top while no other got a higher layer
  const upByItself = (id) => {
    if (comeUp(id)) risen.rose();
  };
  /** Save which card is on top, a moment later, and not while one is being dragged: letting it go saves that anyway. It's no step to undo, and no version. */
  let orderTimer = 0;
  function keepOrder() {
    const id = board().id;
    clearTimeout(orderTimer);
    orderTimer = setTimeout(() => {
      if (board()?.id !== id) return;
      if (document.body.classList.contains('dragging')) keepOrder();
      else touch();
    }, 400);
  }
  /** Put a card on top on the page; a folded folder comes with the cards it shows, right under it, and an open one with all that lies in its frame. */
  function lift(p) {
    if (p?.open && !PHONE.matches) for (const x of plateOf(board().layout, p.id)) liftOne(x);
    else liftOne(p);
  }
  function liftOne(p) {
    const node = paneEls.get(p?.id);
    if (!node) return;
    if (isFolder(p)) for (const [view] of shownIn(p)) view.style.zIndex = String(++desk.zTop);
    node.style.zIndex = String(++desk.zTop);
  }

  function clearCards() {
    for (const [id, node] of paneEls) if (!behindOf(id)) node.remove();
    paneEls.clear();
    desk.zTop = 1;
    lifted.id = '';
  }
  function renderBoard() {
    ui.stage.hidden = false;
    ui.deck.hidden = true;
    ui.zoom.hidden = false;
    const back = holdLeaf();
    clearCards();
    if (desk.hero) {
      ui.world.prepend(desk.hero);
      const { layout, inside } = board();
      if (!inside && !layout.camera.x && !layout.camera.y) layout.camera = wholeView(); // not looked at here yet: everything, with the chart in the middle
    }
    for (const p of board().layout.panes)
      if (p.id !== OUT) {
        const was = hadBefore(p, ui.world),
          node = was || paneEl(p);
        paneEls.set(p.id, node);
        if (!was) ui.world.append(node);
      }
    for (const p of layersOf(board().layout)) liftOne(p);
    allBack();
    desk.codeCard?.home();
    toolsHome();
    seatLeaf();
    back();
    desk.cordSteady.forget();
    desk.cordsMoving = false;
    applyCamera();
    showEmpty();
    desk.drawCords();
    flowSoon();
  }
  /** Lets these cards run, which waited for it. */
  function startButton(all) {
    return el(
      'button',
      {
        type: 'button',
        onclick: () => {
          // Only those this bar told of: one that came in just now waits for a press of its own.
          for (const p of board().layout.panes) if (all.some((x) => x.id === p.id)) delete p.wait;
          touch();
          showStarts();
          flush().then(() => desk.ai.refresh());
          if (all.some((p) => p.on && ['spot', 'listen'].includes(p.app))) render(); // they begin now
        },
      },
      'Start',
    );
  }
  /** Cards of a chain that an agent put here or changed do nothing until Start is pressed, here on the desk (src/agents/ai.js checks). */
  function showStarts() {
    riskMarks.show();
    const all = board()?.layout.panes.filter((p) => p.wait && (devOn() || !isDeskCard(p))) || [], // those two aren't asked about while they can't do anything, and go on waiting
      ais = all.length ? desk.ai.here?.whose(all) || [] : [],
      does = all.some(isDeskCard)
        ? promises(board().layout, (does, id) =>
            does === 'board' ? S.boards.find((b) => b.id === id)?.name : paneById(id) && titleFor(id),
          )
        : [],
      key = JSON.stringify([all.map((p) => [p.id, !!p.on]), all.length ? board().layout.cables : 0, ais, does]);
    ui.starts.hidden = !all.length;
    // Each one says what it's waiting for, in place of how it's doing, so its buttons don't seem broken.
    for (const [id, node] of paneEls) {
      const waits = all.some((p) => p.id === id),
        bar = node.querySelector('.card-bar'),
        note = node.querySelector('.card-waits');
      node.classList.toggle('awaits', waits);
      if (!waits) note?.remove();
      else if (bar && !note)
        bar.before(el('p', { class: 'card-waits' }, 'Press Start at the bottom of the board first.'));
    }
    if (!all.length) {
      desk.ai.here?.started();
      desk.made.here?.started();
    }
    if (!all.length || ui.starts.dataset.for === `${S.current} ${key}`) return;
    ui.starts.dataset.for = `${S.current} ${key}`;
    const own = all.filter((p) => p.on).map(titleOf); // these need no press after this one
    if (all.every(isDeskCard))
      return fill(
        ui.starts,
        el('span', {}, [...does, 'None of this happens until you press Start'].map((s) => `${s}.`).join(' ')),
        startButton(all),
      );
    fill(
      ui.starts,
      el(
        'span',
        {},
        `${does.map((s) => `${s}. `).join('')}An agent set up ${all.length === 1 ? 'a card' : `${all.length} cards`} here. ${all.length === 1 ? 'It does' : 'They do'} nothing until you press Start.${own.length ? ` After that, ${own.join(' and ')} can start AI runs without a press.` : ''}`,
        riskMarks.ahead(all, ais),
      ),
      startButton(all),
    );
  }
  /** A press that would set off a card that waits: point to Start instead, which is what it needs first. */
  function pointToStart(e) {
    const node = e.target.closest?.('.pane.awaits');
    if (!node || !e.target.closest('.card-go, .card-power')) return;
    e.preventDefault();
    e.stopPropagation();
    ui.starts.getAnimations().forEach((a) => a.cancel());
    if (!desk.STILL.matches)
      ui.starts.animate(
        calm() ? [{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }] : [{ scale: 1 }, { scale: 1.05 }, { scale: 1 }],
        { duration: 320, iterations: 2, easing: 'ease-in-out' },
      );
    ui.starts.querySelector('button')?.focus();
  }
  function showEmpty() {
    showStarts();
    const none = !laidOut().length;
    ui.empty.hidden = !none || OPEN || PHONE.matches;
    const by = none && !OPEN ? madeBy(here()) : '';
    ui.empty.textContent = `${by ? `${by}. It’s empty so far. ` : ''}${quickOn(S.settings) ? 'Double-click anywhere to make a card, or press Enter to find one by name. Apps are under the + button.' : 'The + button has every card and app. Press A for a quick menu, or Enter to find a card by name.'} Drag a pane by its bar, resize it from the corner, and drag the background to move around.`;
  }

  return {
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
  };
}
