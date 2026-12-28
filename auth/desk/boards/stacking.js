// Stacks: several cards folded into one, and what shows on its front. The rules are in folder.js, the front's controls in front.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { takesOf } from '../cords/takes.js';
import { shortOf, wordOf, MAX_WORD } from '../cords/patch.js';
import { isFolder, parentOf, coverOf, cardsOf, frontOf, rowsOf, facesOf, widthFor } from './folder.js';
import { tellSheet } from './front-rules.js';
import { isBoardCard } from './nest.js';
import { renewPorts } from '../cords/same-ports.js';
import { get } from '../shared/parts.js';

export function makeStacking(desk) {
  const {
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
    marked,
  } = desk;
  const { el, fill } = helpers;
  // ---------- folders: several cards folded into one (the rules are in folder.js) ----------
  /** The board as it shows here. On the phone, a folder they opened or folded there is its own, like a collapsed card. */
  function seen() {
    const l = board().layout;
    if (!PHONE.matches || !l.panes.some(isFolder)) return l;
    return {
      ...l,
      panes: l.panes.map((p) => (isFolder(p) ? { ...p, open: phoneList.isLaidOut(p), collapsed: isFolded(p) } : p)),
    };
  }
  /** The card a port belongs to: on a folder, the one inside. */
  const ownerOf = (port) => port.dataset.card || port.closest('.pane').dataset.id;
  /** The card, or the folder standing for it, at a point on the page. */
  const cardAt = (x, y) => {
    const id = document.elementFromPoint(x, y)?.closest('.pane')?.dataset.id;
    return id && (coverOf(board().layout, paneById(id))?.id || id);
  };
  /** A card's name in a list, with the folder it's in. */
  const placeOf = (p) => {
    const f = parentOf(board().layout, p);
    return f ? `${nameOn(p)} (in ${titleOf(f)})` : nameOn(p);
  };

  /** The ports a folder shows, each like a card's own port, with the card it belongs to. */
  function shownFaces(p) {
    const all = facesOf(board().layout, p.id),
      side = (s) =>
        all[s].filter((f) => f.shown).map((f) => ({ ...f.port, card: f.card, ...(f.name ? { called: f.name } : {}) }));
    return { in: side('in'), out: side('out') };
  }
  const facesKey = (p) =>
    p.open
      ? String(cardsOf(board().layout, p.id).length)
      : JSON.stringify(
          ['in', 'out'].map((s) => shownFaces(p)[s].map((f) => [f.card, f.name, f.called, nameOnFor(f.card)])),
        );
  const cut = (text) =>
    [...text].length > MAX_WORD
      ? `${[...text]
          .slice(0, MAX_WORD - 1)
          .join('')
          .trim()}…`
      : text;
  function faceEls(p) {
    const ports = shownFaces(p);
    // Two ports by the same name say whose they are instead.
    const word = (f, side) => {
      const own = (x) => shortOf(x, paneById(x.card));
      return f.called ? f.called : ports[side].some((x) => x !== f && own(x) === own(f)) ? nameOnFor(f.card) : own(f);
    };
    // One name does for a card's ports beside each other that would all say the same: the marks in the sockets tell them apart.
    const alone = (side, i) => {
      const f = ports[side][i],
        says = word(f, side);
      return ![i - 1, i + 1].some((k) => ports[side][k]?.card === f.card && word(ports[side][k], side) === says);
    }; // those that share a name have it under them
    const inside = (f, side, i) =>
      !alone(side, i)
        ? ''
        : word(f, side) === shortOf(f, paneById(f.card))
          ? wordOf(f, paneById(f.card))
          : cut(word(f, side));
    const names = (side) => {
      const says = ports[side].map((f) => word(f, side)),
        same = (i) => i > 0 && says[i] === says[i - 1] && ports[side][i].card === ports[side][i - 1].card,
        spans = [];
      says.forEach((text, i) => {
        let more = 0;
        while (i + more + 1 < says.length && same(i + more + 1)) more++;
        spans.push(el('span', same(i) ? { 'data-under': '' } : more ? { 'data-more': more } : {}, same(i) ? '' : text));
      });
      return spans;
    };
    return ['in', 'out'].flatMap((side) =>
      (ports[side].length ? [el('div', { class: `port-row ${side}`, 'aria-hidden': 'true' }, names(side))] : []).concat(
        ports[side].map((f, i) =>
          portEl(
            side,
            f,
            i,
            `${f.called ? `${f.called} · ` : ''}${nameOnFor(f.card)}: ${f.label}`,
            inside(f, side, i),
            {
              'data-card': f.card,
            },
            side === 'in' && takesOf(f, paneById(f.card)) === 'many',
          ),
        ),
      ),
    );
  }
  /** Draw the ports of the folders whose cords or cards changed, and widen a folder that has got more than fit. */
  function freshFaces() {
    for (const p of board().layout.panes) {
      const node = isFolder(p) && paneEls.get(p.id),
        key = node && facesKey(p);
      if (!node || node.dataset.faces === key) continue;
      node.dataset.faces = key;
      renewPorts(node, portEls(p));
      showList(p);
      const w = widthFor(board().layout, p.id);
      if (!p.open && w > p.w && !S.focused) {
        p.w = w;
        place(node, p);
      }
    }
  }
  /** The sliders, buttons and text fields on a folder's front, and choosing what shows (front.js). */
  const front = parts.part(async () => {
    const { makeFront } = await get('boards/front.js');
    const it = makeFront(helpers, {
      pane: paneById,
      node: (id) => paneEls.get(id),
      title: (id) => nameOnFor(id),
      controls: controlsOf,
      made,
      synth: { hit: (...a) => synth.here?.hit(...a) },
      fed: (id, name) => !!cordInto(id, name),
      number: numberInto,
      change: (id, change) => {
        const p = paneById(id);
        if (p && !refused(p, change)) {
          Object.assign(p, change);
          touch();
        }
      },
      boxes: (p) => frontOf(seen(), p).filter((b) => !b.over), // a card over another has its place
      sheets: (id) => sheets.able(id),
      marked,
      rows: (p) => rowsOf(seen(), p),
      cards: (p) => cardsOf(seen(), p.id),
      faces: (p) => facesOf(seen(), p.id),
      word: (f) => shortOf(f.port, paneById(f.card)),
      plain: (p) => p.app !== 'made' && !!paneEls.get(p.id)?.querySelector('.pane-body :is(.card-bar, .card-tab)'),
      phone: () => PHONE.matches,
      may: async (ids) => {
        const p = ids.map(paneById).find((x) => locked(x));
        return !p || unlockFor(p);
      },
      set: changeFolder,
      preview: (p, rows) => {
        p.front = rows;
        settleNow(p);
      },
      started: (id) => paneEls.get(id)?.classList.add('choosing'),
      ended: (id) => paneEls.get(id)?.classList.remove('choosing'),
    });
    setTimeout(() => {
      placeFolders();
      if (PHONE.matches && board()) desk.arrange();
    });
    return it;
  });
  /** Cards that lie over another on a front (sheets.js). What a card's page says of it before that file has come is kept with the card. */
  const sheetPart = parts.part(async () => {
    const { makeSheets } = await get('boards/sheets.js');
    setTimeout(placeFolders);
    return makeSheets({
      el,
      node: (id) => paneEls.get(id),
      view: (id) => made.here?.viewOf(id),
      press: upByItself,
      marked,
      calm: () => PHONE.matches || !!S.focused,
    });
  });
  const sheets = {
    /** A folder was put in place, and shows these. */
    settle(id, boxes) {
      if (sheetPart.here) sheetPart.here.settle(id, boxes);
      else if (boxes.some((b) => b.over)) sheetPart.come();
    },
    said: (v, m) => tellSheet(v, m) && sheetPart.here?.changed(v.id),
    /** Whether a card says it can lie over another. */
    able: (id) => !!made.here?.viewOf(id)?.sheet?.able,
  };
  helpers.sheets = () => sheets; // for framing.js, which settles them, and for a card's page, which says what it is (made-hearing.js)
  const placeFolders = () => {
    for (const p of board()?.layout.panes || []) if (isFolder(p) && paneEls.has(p.id)) place(paneEls.get(p.id), p);
  };
  /** Change what a folder shows. undefined takes a field away. */
  function changeFolder(p, change) {
    if (held(p.id)) return;
    Object.assign(p, change);
    for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
    lift(p);
    desk.settleAll();
    touch();
    drawCords();
    if (PHONE.matches) desk.arrange();
  }
  /** Put a folder and what it shows in place without gliding there, as while a line on its front is dragged. */
  function settleNow(p) {
    const node = paneEls.get(p.id);
    if (node) place(node, p);
  }
  /** Choose what a folder shows: folded, since that's what it's about. */
  async function chooseFront(id) {
    if (held(id)) return;
    if (S.focused) desk.unfocus();
    const was = seen().panes.find((x) => x.id === id);
    if (!was) return;
    if (was.open) desk.openFolder(id, false);
    if (isFolded(paneById(id))) collapse([id], false);
    desk.clearSelected();
    await openPart('boards/front.js', async () => {
      await front.come();
      if (paneById(id)) front.here.choose(id, paneEls.get(id)?.querySelector('.pane-bar [data-act="more"]'));
    });
  }
  /** What's in a folder: how many cards on its bar, and their names in the middle while it shows none of them. */
  function showList(p) {
    const node = paneEls.get(p.id),
      cards = cardsOf(board().layout, p.id);
    if (!node) return;
    desk.showTurn(p);
    node.querySelector('.host').textContent = `${cards.length} card${cards.length === 1 ? '' : 's'}`;
    usage.marks();
    fill(
      node.querySelector('.folder-list'),
      isBoardCard(p) && !cards.length
        ? el(
            'li',
            { class: 'none' },
            !boardOf(p)
              ? 'This board was deleted.'
              : boardOf(p).layout.panes.length
                ? 'Too many layers, or too many cards, to run at once. Open this board by itself.'
                : 'Nothing on this board yet.',
          )
        : null,
      cards.map((c) =>
        el('li', { style: { '--accent': accentOf(c) } }, badge(iconOf(c)), el('span', { class: 'name' }, nameOn(c))),
      ),
    );
  }
  return { seen, ownerOf, cardAt, placeOf, shownFaces, faceEls, freshFaces, front, chooseFront, showList };
}
