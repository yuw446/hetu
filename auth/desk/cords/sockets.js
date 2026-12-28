// The sockets on a card's edge: making them, their notes and names, and a look at what goes through one.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { isLive, shortOf, wordOf, useOf } from './patch.js';
import { wordWidth, socketsAt, withRoom } from './route.js';
import { isFolder, coverOf, shownOf } from '../boards/folder.js';
import { kindMark } from '../shared/icons.js';
import { doesOf, gathered, orOf, together } from './forms.js';
import { formOf } from './picking.js';
import { takesOf, takesSaid } from './takes.js';
import { modes } from '../settings/modes.js';
import { asMade, renewPorts } from './same-ports.js';

export function makeSockets(desk) {
  const {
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
    drawCords,
    showPortMenu,
    faceEls,
    boxOf,
    ownerOf,
  } = desk;
  /** One port: a button on its card's edge, with the mark of what it carries (icons.js). One that streams has a double edge, as its cord has. */
  const portEl = (side, port, i, label, word, data = {}, many = false) => {
    const name =
      label.toLowerCase().includes(port.type) || (port.type === 'image' && /picture/i.test(label))
        ? label
        : `${label} (${port.type === 'image' ? 'picture' : port.type})`;
    return el(
      'button',
      {
        class: `port ${side}${isLive(port) ? ' live' : ''}${many ? ' many' : ''}`,
        type: 'button',
        'aria-label': `${name}${port.about ? `. ${port.about.replace(/\.$/, '')}` : ''}: connections${many ? '. Takes several' : ''}`,
        'aria-haspopup': 'menu',
        'data-side': side,
        'data-port': port.name,
        ...(port.also ? { 'data-also': port.also.join(' ') } : {}),
        'data-word': wordWidth(word),
        ...data,
        style: { '--c': `${24 + 48 * i}px` },
        // A press of the mouse is pullCord's; this is the keyboard's.
        onclick: (e) => {
          if (!e.detail) showPortMenu(e.currentTarget);
        },
      },
      kindMark(port.type),
      word ? el('span', { class: 'port-word' }, word) : null,
      many ? el('span', { class: 'port-more' }) : null,
    );
  };
  /** Whether each cord into it adds to the others: then there's one more outline behind it. */
  const adds = (side, port, p) => side === 'in' && takesOf(port, p) === 'many';
  /** A pane's ports: buttons on its edges, inlets on top and outlets below. */
  function portEls(p) {
    if (isFolder(p)) return p.open ? [] : faceEls(p);
    const ports = onTop(portsHere(p)); // the sockets of its controls are on its side (sides.js)
    const rows = ['in', 'out']
      .filter((side) => ports[side].length)
      .map((side) =>
        el(
          'div',
          { class: `port-row ${side}`, 'aria-hidden': 'true' },
          ports[side].map((port) => el('span', {}, shortOf(port, p))),
        ),
      );
    return [
      ...rows,
      ...['in', 'out'].flatMap((side) =>
        ports[side].map((port, i) => portEl(side, port, i, port.label, wordOf(port, p), {}, adds(side, port, p))),
      ),
    ];
  }
  /** The browser's own tip over a socket is a name too. In play mode it's put by; a screen reader still has the name. */
  function hushSocket(e) {
    const x = e.target.closest?.('.port.side, .side-tab');
    if (!x) return;
    if (!fixed(x.closest('.pane')?.dataset.id)) {
      if (x.dataset.tip) {
        x.title ||= x.dataset.tip;
        delete x.dataset.tip;
      }
    } else if (x.title) {
      x.dataset.tip = x.title;
      x.removeAttribute('title');
    }
  }
  /** What a socket is for, and what's in it: { word, use, cords }. */
  function aboutPort(port) {
    const { side, port: name } = port.dataset,
      id = ownerOf(port),
      p = paneById(id),
      all = p ? portsHere(p)[side] : [],
      x = all.find((q) => q.name === name);
    if (!x) return null;
    const its = port.dataset.card ? [x] : together(all, name),
      forms = its.flatMap((q) => q.forms || []),
      here = (c) => (side === 'in' ? c.to === id && isOne(c.in) : c.from === id && isOne(c.out)),
      isOne = (n) => its.some((q) => q.name === n),
      layout = board().layout,
      as = (c) => formOf(layout, c, desk.textInto(c.to, c.in).find((t) => t.id === c.from)?.text);
    const ends = [
      ...new Set(
        layout.cables
          .filter(here)
          .map((c) => `${nameOnFor(side === 'in' ? c.from : c.to)}${as(c) ? ` (${as(c)})` : ''}`),
      ),
    ];
    const list =
      ends.length > 3
        ? `${ends.slice(0, 2).join(', ')} and ${ends.length - 2} more`
        : ends.length > 1
          ? `${ends.slice(0, -1).join(', ')} and ${ends.at(-1)}`
          : ends[0];
    return {
      word: wordOf(x, p),
      of: port.dataset.card ? nameOnFor(id) : '',
      use:
        useOf(x, p) ||
        (side === 'in' ? `Takes ${KIND_WORDS[x.type] || x.type}` : `Gives out ${KIND_WORDS[x.type] || x.type}`),
      kind: forms.length ? `${upper(doesOf(x))}, as ${orOf(forms)}` : x.kind ? `Kind of text: ${x.kind}` : '',
      takes: side === 'in' ? takesSaid(takesOf(x, p)) : '',
      cords: list ? `${side === 'in' ? 'From' : 'Goes to'} ${list}` : '',
    };
  }
  const upper = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
  const KIND_WORDS = {
    text: 'text',
    number: 'a number',
    trigger: 'a push that sets something off',
    link: 'the link to another part',
    video: 'video',
    image: 'pictures',
    midi: 'MIDI',
    sound: 'sound',
    event: 'what happens',
    key: 'a key',
    tool: 'tools',
    style: 'an art style',
    box: 'the box that’s picked',
    item: 'the item that’s picked',
    touch: 'touches',
    light: 'light',
    power: 'power',
    file: 'a whole file',
  };
  /** The note by a socket the pointer rests on or the keyboard is at: always at one size, however far the board is zoomed out. A finger gets it in the socket's menu. */
  let noteFor = null,
    noteTimer = 0;
  function notePort(port = null, soon = 250) {
    if (port && (fixed(port.closest('.pane')?.dataset.id) || port.matches('.side'))) port = null;
    if (port === noteFor) return;
    noteFor = port;
    clearTimeout(noteTimer);
    ui.portNote?.remove();
    if (port)
      noteTimer = setTimeout(() => {
        const it =
          port.isConnected &&
          !ui.stage.matches('.cording') &&
          !document.querySelector('.ctx:not(.fading)') &&
          aboutPort(port);
        if (!it) return;
        const note = (ui.portNote = el(
          'div',
          { class: 'port-note', 'aria-hidden': 'true' },
          el('b', {}, it.word, it.of ? el('span', {}, ` · ${it.of}`) : null),
          el('span', {}, it.use),
          it.kind ? el('small', {}, it.kind) : null,
          it.takes ? el('small', {}, it.takes) : null,
          it.cords ? el('small', {}, it.cords) : null,
        ));
        document.body.append(note);
        const r = port.getBoundingClientRect(),
          w = note.offsetWidth,
          h = note.offsetHeight,
          up = port.dataset.side === 'in',
          gap = 10,
          above = r.top - gap - h,
          below = r.bottom + gap;
        note.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
        note.style.top = `${(up ? above >= 8 : below + h > innerHeight - 8) ? above : below}px`;
      }, soon);
  }
  /** Under a stack that shows one card, the row of names has the colour of that card's foot: its bar's, or plain. With more on its front it's the stack's own. */
  function matchFoot(node) {
    const l = board().layout,
      shown = shownOf(l, paneById(node.dataset.id)),
      card = shown.length === 1 && paneEls.get(shown[0]);
    if (!card) return node.style.removeProperty('--foot');
    node.style.setProperty(
      '--foot',
      card.querySelector('.card-root .card-bar:not([hidden]), .made-frame')
        ? getComputedStyle(card).getPropertyValue('--accent')
        : 'var(--surface)',
    );
  }
  /** Show the names of one card's sockets on one side, and put away the ones that showed. */
  let named = { node: null, side: null };
  function nameSockets(node = null, side = null) {
    if (node && fixed(node.dataset.id)) node = side = null; // play mode is for using the cards: a socket says nothing until it's pressed
    if (node === named.node && side === named.side) return;
    delete named.node?.dataset.names;
    named = { node, side };
    if (node?.matches('.windowed') && side === 'out') matchFoot(node);
    if (node) node.dataset.names = side;
  }
  /** The side of a card whose sockets the keyboard is at, for the styles: a :has() that says it would cost the whole board (test/system/has.test.js). */
  let keyed = null;
  function keySockets(port = null) {
    const node = port?.closest('.pane') || null;
    if (node !== keyed) delete keyed?.dataset.keyed;
    keyed = node;
    if (node) node.dataset.keyed = port.matches('.in') ? 'in' : 'out';
  }
  /**
   * For someone who hid the marks in the sockets: all of them at once, with the names that have room, while Shift is held ('key')
   * or since a finger tapped a socket ('tap'). A moment goes by first, so that Shift and a press, which chooses cards, shows nothing.
   */
  function peek(how = '') {
    clearTimeout(desk.peekSoon);
    if (
      how &&
      (modes.on('marks', S.settings.marks !== false) ||
        PHONE.matches ||
        S.focused ||
        desk.far?.on() ||
        document.querySelector('dialog[open]'))
    )
      return;
    if (how && !desk.peeked) {
      const nodes = [...paneEls.values()].filter((n) => !n.matches('.tucked, .viewed, .opened')),
        boxes = nodes.map(boxOf),
        rows = [],
        at = [];
      nodes.forEach((n, i) => {
        for (const row of n.querySelectorAll(':scope > .port-row')) {
          const b = boxes[i],
            h = row.offsetHeight;
          rows.push(row);
          at.push({ x: b.x, y: row.matches('.in') ? b.y - h : b.y + b.h, w: row.offsetWidth, h, of: b });
        }
      });
      withRoom(at, boxes).forEach((free, i) => rows[i].classList.toggle('cramped', !free));
    }
    desk.peeked = how;
    ui.stage.classList.toggle('peeking', !!how);
  }
  /** The card and side whose sockets the pointer is at. What lies over a card hides its sockets, and a page in a card keeps the pointer to itself. */
  function socketsUnder(e) {
    const on = e.target.closest?.('.pane'),
      at = toBoard({ x: e.clientX, y: e.clientY });
    if (desk.far?.on() || e.target.matches?.('iframe')) return [];
    const find = (node) => {
      const rooms = { in: 0, out: 0 };
      for (const row of node.querySelectorAll(':scope > .port-row'))
        rooms[row.matches('.in') ? 'in' : 'out'] = [...row.children].reduce((w, x) => w + x.offsetWidth, 0); // how far its sockets reach: the row itself is as wide as the card
      return socketsAt(boxOf(node), rooms, at, node === named.node ? named.side : null);
    };
    // The card a folder shows is the folder's own face.
    const front = on?.matches('.viewed') ? paneEls.get(coverOf(board().layout, paneById(on.dataset.id))?.id) : on;
    if (front && !front.matches('.opened')) {
      const side = find(front);
      if (side) return [front, side];
    }
    // Beside a card: the one it was at first, then any other.
    for (const node of new Set([named.node, ...(front && !front.matches('.opened') ? [] : paneEls.values())])) {
      if (!node?.isConnected || node === front || node.matches('.tucked, .viewed, .opened')) continue;
      const side = find(node);
      if (side) return [node, side];
    }
    return [];
  }
  /** Bring a card's ports up to date, after they changed. cords: its cords may have too. A new label alone moves nothing, so nothing is drawn again. */
  function newPorts(p, cords = true) {
    const node = paneEls.get(p.id);
    if (node && (renewPorts(node, portEls(p)) || cords)) drawCords();
  }
  /** A card's ports without the sockets of its controls, and those that do the same as one. On a folder each is its own card's. */
  const onTop = (ports) => {
    const own = (list) => (list.some((x) => x.card) ? list : gathered(list));
    return { ...ports, in: own(ports.in.filter((x) => !x.side)), out: own(ports.out) };
  };
  return {
    portEl,
    portEls: (p) => portEls(p).map(asMade),
    hushSocket,
    aboutPort,
    notePort,
    matchFoot,
    nameSockets,
    keySockets,
    peek,
    socketsUnder,
    newPorts,
    onTop,
  };
}
