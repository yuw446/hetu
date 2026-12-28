// X-ray's map: the open board drawn by what feeds what, left to right, with a line on what each card does. And one card in full: what it takes in,
// what it gives out, how it's used, and what's around it (the same card elsewhere, and what the graph links to it or to the board's notes).
//
// It only shows, and no AI is asked. The words are the cards' own: an artifact's `about`, the line in the + panel for one of Hetu's own kinds, the
// sockets' names and the how-to. So a card that says little here should say more itself.
import { among, fit, hairAt } from '../boards/camera.js';
import { broughtIn, makeRoam } from '../boards/roam.js';
import { fadeAway } from '../shared/fading.js';
import { CARD, EDGE, GAP, HEAD, colsOf, placed, rowsOf, wayBetween } from './xray-places.js';

const READS = 0.7, // the smallest it's drawn when it opens
  LEAST = 0.1, // and the smallest one can zoom it to
  SHOT = { w: 420, h: 300 }; // the card of the tour's stop with its picture, and how high that is at most
const NS = 'http://www.w3.org/2000/svg',
  fromWhom = (by) => (by ? `Sent by ${by}` : 'From someone else’s file'), // by: the AI of theirs that sent it, as Hetu took it in
  wholeFrom = (by) => `Every card here ${by ? `was sent by ${by}` : 'came from someone else’s file'}`;
/**
 * The map over the board. h: the desk's helpers. see: { board() → { cards: [{ id, name, icon, accent, says }], cords: [{ from, to }] }, strange() → a Map of the cards from a file: id → the name of their AI that sent it, if one did,
 * pointed() → the ids pointed at, lit() → { cards: id → its number, cords } or null, press(id), escape() }.
 * One moves round it as on a board (boards/roam.js), and the cards are taken along by a drag that starts on them. picture(id) → an <img> of how that card looks, or null.
 * Answers { root, draw(), reveal(ids), focus(id): the tour is at this card, which comes to the middle, with those it's joined to round it, and grows to show how it looks (null: the tour is over), close() }.
 */
export function makeMap({ el, fill, icon, iconButton }, see) {
  const world = el('div', { class: 'xmap-world' }),
    stage = el('div', { class: 'xmap-stage' }, world);
  let was = '',
    nodes = new Map(),
    boxes = new Map(), // id → where that card is, or is on its way to
    lines = [],
    plan = null, // { at, loose, cols, rows, title, svg }: what the cards are laid out by
    size = { w: 0, h: 0 },
    stop = null, // { id, img, w }: the tour's card, its picture and how wide that is
    view = first; // what puts the view right when the room for it changes, or null once a hand has moved it
  const all = (least) => fit([{ x: EDGE, y: HEAD, ...size }], stage.clientWidth, stage.clientHeight, EDGE, least);
  const roam = makeRoam(
    { el, iconButton },
    {
      stage,
      world,
      can: () => !!nodes.size,
      whole: () => all(LEAST),
      least: LEAST,
      playing: () => false, // every card is a button, and two fingers on two of them are a pinch all the same
      shown: (cam, smooth) => {
        view = null;
        root.classList.toggle('gliding', smooth);
        const hair = `${hairAt(cam.scale, devicePixelRatio)}px`;
        if (world.style.getPropertyValue('--hair') !== hair) world.style.setProperty('--hair', hair);
      },
    },
  );
  const root = el('section', { class: 'xmap', 'aria-label': 'Map of this board', tabindex: '-1' }, stage, roam.bar);
  const joins = (l, id) => l.from === id || l.to === id;
  /** Look from here, and go on doing so until a hand moves it. */
  function look(how, cam, smooth) {
    roam.see(cam, smooth);
    view = how;
  }
  /** All of it, or, when that would be too small to read, the start of it. */
  function first(smooth = false) {
    const c = all(READS);
    look(first, { ...c, x: Math.max(c.x, EDGE * (1 - c.scale)), y: Math.max(c.y, EDGE - HEAD * c.scale) }, smooth);
  }
  /** The tour's card in the middle, with those it's joined to round it. */
  function atStop(smooth = false) {
    const box = boxes.get(stop?.id),
      by = lines.filter((l) => joins(l, stop?.id)).flatMap((l) => [l.from, l.to]);
    if (!box) return first(smooth);
    const room = { width: stage.clientWidth, height: stage.clientHeight };
    look(
      atStop,
      among(
        box,
        by.map((id) => boxes.get(id)),
        room,
        { reads: 0.85 },
      ),
      smooth,
    );
  }
  const again = (smooth) => {
    if (size.w && stage.clientWidth) view?.(smooth);
  };
  function build({ cards, cords }, strange) {
    const same =
      cards.length > 1 && cards.every((c) => strange.has(c.id) && strange.get(c.id) === strange.get(cards[0].id)); // said once, over all of them
    const { at, loose, cols, rows } = placed(
      cards.map((c) => c.id),
      cords,
    );
    nodes = new Map(
      cards.map((c) => {
        const p = at.get(c.id),
          theirs = strange.has(c.id);
        return [
          c.id,
          el(
            'button',
            {
              type: 'button',
              class: `xmap-card${loose >= 0 && p.row >= loose ? ' loose' : ''}`,
              'data-id': c.id,
              style: { '--of': c.accent },
              onclick: () => see.press(c.id),
            },
            el('b', {}, icon(c.icon), el('span', {}, c.name)),
            c.says ? el('span', { class: 'xmap-says' }, c.says) : null,
            theirs && !same ? el('small', {}, fromWhom(strange.get(c.id))) : null,
          ),
        ];
      }),
    );
    const title = loose >= 0 ? el('h3', {}, 'Not plugged into another card') : null,
      svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    plan = { at, loose, cols, rows, title, svg };
    fill(
      world,
      svg,
      same ? el('p', { class: 'xmap-whose' }, wholeFrom(strange.get(cards[0].id))) : null,
      title,
      ...nodes.values(),
      cards.length ? null : el('p', { class: 'xmap-none' }, 'There’s no card on this board yet.'),
    );
    const pairs = [
      ...new Map(
        cords.filter((c) => c.from !== c.to && at.has(c.from) && at.has(c.to)).map((c) => [`${c.from} ${c.to}`, c]),
      ).values(),
    ];
    lines = pairs.map(({ from, to }) => {
      const line = document.createElementNS(NS, 'path');
      svg.append(line);
      return { from, to, line };
    });
    if (stop) showStop();
    lay();
    again();
  }
  /** Give every card its place. A card says all it has to say, so how high it is shows only once it's on the page. */
  function lay() {
    const { at, loose, cols, rows, title, svg } = plan,
      big = stop?.img && at.get(stop.id),
      wideOf = big ? Math.max(CARD.w, stop.w + 26) : 0, // as wide as its picture, so both have the same edges
      wide = colsOf(Array.from({ length: cols }, (_, i) => (big?.col === i ? wideOf : CARD.w))),
      had = new Map([...nodes].map(([id, { style }]) => [id, [style.left, style.top, style.width, style.height]]));
    const put = (style, [left, top, width, height]) => Object.assign(style, { left, top, width, height });
    // Measured with nothing on its way, then put back, so that it moves from where it was.
    root.classList.add('measuring');
    for (const { style } of nodes.values()) Object.assign(style, { width: `${CARD.w}px`, height: '' });
    if (big) stop.img.hidden = true;
    const high = Array(rows).fill(CARD.h);
    for (const [id, node] of nodes) high[at.get(id).row] = Math.max(high[at.get(id).row], node.offsetHeight);
    const deep = [...high]; // the row of the picture is deeper, and its other cards stay as they were, in the middle of it
    if (big) {
      const node = nodes.get(stop.id);
      stop.img.hidden = false;
      node.style.width = `${wideOf}px`;
      deep[big.row] = Math.max(high[big.row], node.offsetHeight);
    }
    for (const [id, { style }] of nodes) if (had.get(id)[0]) put(style, had.get(id));
    void world.offsetWidth;
    root.classList.remove('measuring');
    const lie = rowsOf(deep, loose),
      right = wide.at(-1).left + wide.at(-1).w,
      end = rows ? lie.at(-1).top + lie.at(-1).h : HEAD,
      insetOf = (id) => (id === stop?.id ? 0 : (wide[at.get(id).col].w - CARD.w) / 2);
    boxes = new Map(
      [...nodes.keys()].map((id) => {
        const { col, row } = at.get(id),
          inset = insetOf(id),
          h = big && id === stop.id ? deep[row] : high[row];
        return [
          id,
          { x: wide[col].left + inset, y: lie[row].top + (deep[row] - h) / 2, w: wide[col].w - 2 * inset, h },
        ];
      }),
    );
    for (const [id, { style }] of nodes) {
      const { x, y, w, h } = boxes.get(id);
      put(
        style,
        [x, y, w, h].map((n) => `${n}px`),
      );
    }
    if (title) Object.assign(title.style, { left: `${EDGE}px`, top: `${lie[loose].top - 34}px` });
    for (const n of [svg, world]) Object.assign(n.style, { width: `${right + EDGE}px`, height: `${end + GAP}px` });
    size = { w: right - EDGE, h: end - HEAD };
    const spot = (id) => ({ ...at.get(id), inset: insetOf(id) });
    for (const { from, to, line } of lines) line.setAttribute('d', wayBetween(spot(from), spot(to), lie, wide));
  }
  /** The stop's picture on its card, and on no other. */
  function showStop() {
    for (const n of world.querySelectorAll('.xmap-shot')) if (n !== stop?.img) n.remove();
    if (stop?.img && nodes.has(stop.id)) nodes.get(stop.id).firstChild.after(stop.img);
  }
  /** Lay it out anew while it shows: the cards glide, and the cords come in where they are then. */
  function relay() {
    const was = plan.svg.style.height;
    showStop();
    lay();
    if (was && !calm.matches) plan.svg.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], 400);
  }
  async function focus(id) {
    if (id === (stop?.id ?? null)) return void (id && !view && atStop(true));
    const mine = { id, img: null, w: 0 },
      grown = !!stop?.img;
    stop = id === null ? null : mine;
    if (!plan) return;
    draw();
    if (grown) relay();
    if (!stop) {
      view = null;
      return;
    }
    atStop(true);
    const img = await see.picture(id).catch(() => null);
    if (!img || stop !== mine) return;
    // As large as its room allows, and never larger than it is.
    const k = Math.min(1, (SHOT.w - 26) / img.naturalWidth, SHOT.h / img.naturalHeight);
    img.className = 'xmap-shot';
    img.width = mine.w = Math.round(img.naturalWidth * k);
    img.height = Math.round(img.naturalHeight * k);
    mine.img = img;
    relay();
    again(true);
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)'),
    watch = new ResizeObserver(() => again());
  watch.observe(stage);
  function draw() {
    const board = see.board(),
      strange = see.strange(),
      key = JSON.stringify([board, [...strange]]),
      a = document.activeElement,
      held = world.contains(a) && a.dataset.id;
    if (key !== was) {
      was = key;
      build(board, strange);
      if (held) nodes.get(held)?.focus({ preventScroll: true });
    }
    const told = see.lit(),
      me = told ? [] : see.pointed().filter((id) => nodes.has(id)),
      named = new Set(told?.cards.keys());
    const pair = (c) => told?.cords.some((x) => x.from === c.from && x.to === c.to),
      into = new Set(lines.filter((l) => me.includes(l.to)).map((l) => l.from)),
      from = new Set(lines.filter((l) => me.includes(l.from)).map((l) => l.to));
    for (const l of lines)
      if (pair(l)) {
        named.add(l.from);
        named.add(l.to);
      }
    root.classList.toggle('on', !!me.length || !!told);
    for (const [id, node] of nodes) {
      const mine = me.includes(id);
      node.classList.toggle('me', mine);
      node.classList.toggle('told', named.has(id));
      node.classList.toggle('into', !mine && into.has(id));
      node.classList.toggle('from', !mine && !into.has(id) && from.has(id));
      node.classList.toggle(
        'near',
        lines.some((l) => joins(l, stop?.id) && joins(l, id)),
      );
      node.setAttribute('aria-pressed', String(mine));
      const n = told?.cards.get(id),
        had = node.querySelector('.xray-n');
      if (!n) had?.remove();
      else if (had) had.textContent = String(n);
      else node.firstChild.prepend(el('b', { class: 'xray-n' }, String(n)));
    }
    for (const l of lines) {
      const up = me.includes(l.to),
        dn = !up && me.includes(l.from);
      l.line.setAttribute('class', up ? 'into' : dn ? 'from' : pair(l) ? 'told' : joins(l, stop?.id) ? 'near' : '');
      if (up || dn || pair(l)) l.line.parentNode.append(l.line);
    }
  }
  /** Bring cards into view, the first of them for sure. */
  function reveal(ids) {
    const box = ids.map((id) => boxes.get(id)).find(Boolean);
    if (!box || !stage.clientWidth) return;
    const was = roam.cam(),
      to = broughtIn(was, box, stage.clientWidth, stage.clientHeight);
    if (to.x !== was.x || to.y !== was.y) roam.see(to, true);
  }
  // A card the keyboard comes to is shown.
  world.addEventListener('focusin', (e) => {
    if (e.target.matches('.xmap-card:focus-visible')) reveal([e.target.dataset.id]);
  });
  // The board's own keys stay out of it while it's covered: they would move it, or add a card, unseen.
  function key(e) {
    if (
      document.querySelector('dialog[open], .ctx:not(.fading), .inside') ||
      e.target.closest?.('input, textarea, select, .xray, .xray-tour, .bar, .menu, .panel, .spend')
    )
      return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return see.escape();
    }
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if (/^[gz]$/i.test(e.key)) e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (roam.key(e, true)) e.preventDefault();
  }
  document.addEventListener('keydown', key, true);
  return {
    root,
    draw,
    reveal,
    focus,
    close: () => {
      watch.disconnect();
      roam.stop();
      document.removeEventListener('keydown', key, true);
      fadeAway(root);
    },
  };
}

const ICON = {
  board: 'board',
  note: 'note',
  item: 'box',
  box: 'box',
  inventory: 'box',
  thought: 'sprout',
  task: 'checklist',
  list: 'checklist',
  tag: 'keep',
  card: 'card',
  herb: 'flower',
  formula: 'cup',
  url: 'link',
};
/**
 * One card in full, for the panel. see: { board() (as for the map, where a card also has howto: whether it has one, and a cord says: what flows), strange(), howto(id) → { text } or { error },
 * around(id) → { graph, things, more } or { error }, page: what's on a website's page (xray-page.js), words(text) → a node, press(id), go(board, card) }. Answers { root, show(id or null) }.
 */
export function makeSide({ el, fill, icon }, see) {
  const root = el('div', { class: 'xmap-side', role: 'region', 'aria-label': 'This card', tabindex: '0' });
  let turn = 0,
    was = '';
  const strange = (on, by) => (on ? el('small', {}, fromWhom(by)) : null);
  function show(id) {
    const { cards, cords } = see.board(),
      me = cards.find((c) => c.id === id),
      theirs = see.strange(),
      key = JSON.stringify([me, cords.filter((c) => c.from === id || c.to === id), [...theirs]]);
    if (key === was) return;
    was = key;
    const mine = ++turn,
      down = root.dataset.of === id ? root.scrollTop : 0;
    root.dataset.of = id || '';
    if (!me)
      return fill(
        root,
        el(
          'div',
          { class: 'talk-none' },
          icon('card'),
          el('p', {}, 'Press a card to see what it does, what flows through it, and what’s around it.'),
        ),
      );
    const near = (here, there) => {
      const by = new Map();
      for (const c of cords)
        if (c[here] === id && c[there] !== id)
          by.set(c[there], [...new Set([...(by.get(c[there]) || []), c.says].filter(Boolean))]);
      return [...by].map(([of, says]) => ({ card: cards.find((x) => x.id === of), says })).filter((x) => x.card);
    };
    const row = (x) =>
      el(
        'li',
        {},
        el('button', { type: 'button', class: 'xmap-go', onclick: () => see.press(x.card.id) }, x.card.name),
        x.says.length ? el('span', {}, x.says.join('; ')) : null,
        strange(theirs.has(x.card.id), theirs.get(x.card.id)),
      );
    const part = (name, kind, list, none) => [
      el('h3', { class: kind }, name),
      list.length ? el('ul', {}, list) : el('p', { class: 'none' }, none),
    ];
    const around = el('div', { 'aria-busy': 'true' }, el('p', { class: 'none' }, 'Looking…')),
      how = me.howto
        ? el(
            'details',
            {},
            el('summary', {}, icon('book'), 'How to use it'),
            el('div', { class: 'notes-view' }, 'Reading…'),
          )
        : el('p', { class: 'none' }, 'It has no how-to yet.');
    let read = false;
    if (me.howto)
      how.addEventListener('toggle', async () => {
        if (read || !how.open) return;
        read = true;
        const r = await see.howto(id);
        if (mine !== turn) return;
        if (r.error) read = false;
        fill(how.lastChild, r.error ? r.error : see.words(r.text));
      });
    fill(
      root,
      el('h3', { class: 'xmap-name' }, me.name),
      el('p', {}, me.says || 'It doesn’t say what it does.'),
      strange(theirs.has(id), theirs.get(id)),
      how,
      ...(me.page ? [el('h3', {}, 'On the page'), see.page.section(id)] : []),
      ...part('Takes in', 'into', near('to', 'from').map(row), 'Nothing from another card'),
      ...part('Gives out', 'from', near('from', 'to').map(row), 'Nothing to another card'),
      el('h3', {}, 'Around it'),
      around,
    );
    root.scrollTop = down;
    see.around(id).then((r) => {
      if (mine === turn) {
        around.removeAttribute('aria-busy');
        fill(around, ...told(r, id));
      }
    });
  }
  function told(r, id) {
    if (r.error) return [el('p', { class: 'none' }, r.error)];
    const thing = (x) =>
      el(
        'li',
        {},
        icon(ICON[x.type] || 'link'),
        el(
          'div',
          {},
          x.card
            ? el('button', { type: 'button', class: 'xmap-go', onclick: () => see.go(x.board, x.card) }, x.name)
            : x.url
              ? el('a', { class: 'xmap-go', href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.name)
              : el('b', {}, x.name),
          el('span', {}, x.why),
          strange(x.strange),
        ),
      );
    // What's linked to the card itself comes before what only the board's notes say.
    const own = r.things.filter((x) => !x.note || x.note === id),
      board = r.things.filter((x) => x.note && x.note !== id);
    return [
      own.length
        ? el('ul', {}, own.map(thing))
        : r.graph === 'down'
          ? null
          : el('p', { class: 'none' }, 'Nothing is linked to this card itself.'),
      board.length ? el('h4', {}, 'From this board’s notes') : null,
      board.length ? el('ul', {}, board.map(thing)) : null,
      r.more ? el('p', { class: 'none' }, `And ${r.more} more`) : null,
      r.graph === 'down'
        ? el(
            'p',
            { class: 'none' },
            'Notes, parts and tasks can’t be looked up just now, because Hetu’s graph isn’t answering.',
          )
        : null,
    ];
  }
  return {
    root,
    show,
    again: () => {
      was = '';
    },
  };
}
