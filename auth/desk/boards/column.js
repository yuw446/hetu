// The phone's view of a board: the same cards in one column, and one card over the whole screen.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { isFolder, coverOf, frontOf, stackOf, OUT } from './folder.js';
import { kindMark } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';

export function makeColumn(desk) {
  const {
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
    phoneList,
  } = desk;
  // ---------- the phone: the same cards in one column, each as high as what's in it ----------
  function renderDeck() {
    ui.stage.hidden = true;
    ui.deck.hidden = false;
    ui.zoom.hidden = true;
    if (desk.hero && desk.hero.parentNode !== ui.deck) ui.deck.prepend(desk.hero); // in the first row
    const back = holdLeaf();
    clearCards();
    ui.deck.scrollTop = 0;
    const order = stackOf(seen()).flatMap((g) => g.ids);
    for (const id of [
      ...order,
      ...board()
        .layout.panes.map((p) => p.id)
        .filter((x) => x !== OUT && !order.includes(x)),
    ]) {
      const p = paneById(id),
        was = hadBefore(p, ui.deck),
        node = was || paneEl(p);
      paneEls.set(id, node);
      if (!was) ui.deck.append(node);
    }
    allBack();
    phoneList.begin();
    arrange();
    showStarts();
    desk.codeCard?.home();
    toolsHome();
    seatLeaf();
    back();
    flowSoon();
  }
  /** Put every card in its row, with a panel behind each group. Cards never move on the page itself: a frame that does loads its app again. */
  /** In the phone's column the controls on a folder's front are rows of their own, between the cards it shows: those that come right after this
   *  card, or after the folder's bar. Kept by what's in them, so one that they type in stays the same. */
  const stripsMade = new Map();
  function stripsAfter(l, id) {
    const p = l.panes.find((x) => x.id === id),
      cover = isFolder(p) && !p.open && !barOnly(p) ? p : coverOf(l, p),
      out = [];
    if (!cover || cover.open) return out;
    const boxes = frontOf(l, cover),
      from = cover === p ? 0 : boxes.findIndex((x) => x.card === id && !x.control) + 1;
    let run = [];
    if (cover !== p && !from) return out;
    for (const x of boxes.slice(from)) {
      if (!x.control) break;
      run.push(x);
    }
    if (!run.length) return out;
    if (!front.here) {
      front.come();
      return out;
    }
    const key = JSON.stringify([cover.id, id]),
      what = JSON.stringify(run.map((x) => [x.card, x.control, x.type, x.name])),
      last = from + run.length === boxes.length;
    if (stripsMade.get(key)?.what !== what) stripsMade.set(key, { what, node: front.here.strip(run) });
    const { node } = stripsMade.get(key);
    node.classList.toggle('front-end', last);
    node.style.setProperty('--accent', accentOf(cover));
    return [node];
  }
  function arrange() {
    const layout = seen(),
      backs = [],
      used = new Set();
    for (const p of layout.panes) if (isFolder(p)) showList(p);
    let row = 2; // the first row is free, for anything put above the cards
    for (const { ids, joined } of stackOf(layout)) {
      const first = row,
        strips = ids.map((id) => stripsAfter(layout, id));
      for (const [i, id] of ids.entries()) {
        const node = paneEls.get(id),
          into = cordsInto(layout, id);
        row++;
        for (const strip of strips[i]) {
          strip.style.gridRow = String(row++);
          used.add(strip);
          strip.classList.toggle('joined', joined);
          strip.classList.toggle('last', i === ids.length - 1);
          if (strip.parentNode !== ui.deck) ui.deck.append(strip);
        }
        if (!node) continue;
        node.style.gridRow = String(row - 1 - strips[i].length);
        node.classList.toggle('joined', joined);
        node.classList.toggle('last', i === ids.length - 1);
        const from = node.querySelector('.pane-from'),
          names = [
            ...new Set(
              into.map((c) => {
                const f = coverOf(
                  layout,
                  layout.panes.find((p) => p.id === c.from),
                )?.id;
                return f && f !== OUT ? f : c.from;
              }),
            ),
          ].map(nameOnFor);
        from.hidden = !names.length;
        from.replaceChildren(...[...new Set(into.map(kindOf))].map(kindMark), `From ${names.join(', ')}`);
        from.classList.toggle('live', into.some(liveCord));
      }
      if (joined)
        backs.push(
          el('div', {
            class: 'deck-group',
            'aria-hidden': 'true',
            style: { 'grid-row': `${first} / span ${row - first}` },
          }),
        );
    }
    for (const old of ui.deck.querySelectorAll(':scope > .front-strip')) if (!used.has(old)) old.remove();
    for (const old of ui.deck.querySelectorAll('.deck-group, .deck-empty')) old.remove();
    ui.deck.prepend(...backs);
    desk.hero?.classList.toggle('used', layout.panes.length > 0);
    if (!laidOut().length && !OPEN)
      ui.deck.append(el('p', { class: 'deck-empty' }, 'Nothing on this board yet. Open an app with the + button.'));
    phoneList.again();
    desk.wished?.show();
    showTalks();
    if (xrays()) xrayNumbers();
  }
  /** One card over the whole screen, without loading it again. */
  let deckAt = 0;
  function openDeckView(id) {
    if (isFolder(paneById(id))) {
      const boxes = frontOf(seen(), paneById(id));
      id = boxes.length === 1 ? boxes[0].card : null;
    } // a folder is a bar and the card it shows
    const p = paneById(id),
      node = paneEls.get(id);
    if (!p || !node) return;
    closeDeckView();
    deckAt = ui.deck.scrollTop; // the column gets shorter meanwhile, which can move it
    S.deckOpen = id;
    placed();
    node.classList.add('filled');
    document.body.classList.add('deck-open');
    place(node, p);
  }
  function closeDeckView() {
    const id = S.deckOpen,
      p = paneById(id),
      node = paneEls.get(id);
    S.deckOpen = null;
    placed();
    document.body.classList.remove('deck-open');
    node?.classList.remove('filled');
    if (p && node) {
      place(node, p);
      ui.deck.scrollTop = deckAt;
    }
  }

  return { renderDeck, arrange, openDeckView, closeDeckView };
}
