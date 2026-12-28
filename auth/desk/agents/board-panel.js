// The panel of the open board, where Claude Code on a computer of the owner's answers: the board's Work chat (talks.js) with what X-ray has besides its
// talk. So there's one place to ask about a board and to have it changed. Without such a computer X-ray has its own talk (xray.js).
//
// The board can be used while it's open. With the X-ray button in its bar a press on a card points at it instead: the card goes into the message as a link.
// The cards an answer names have its numbers. The map, the tour and "This card" are X-ray's own (xray-map.js, xray-tour.js).
import { render } from '../notes/markdown.js';
import { makeNow } from './xray-now.js';
import { makePage } from './xray-page.js';
import { makeLinked } from './xray-along.js';
import { ONLY_ANSWERS, edgeGrip, linesOf, mindLines, numberSpots } from './xray-parts.js';
import { calmTabs, startIn } from '../shared/typing.js';

/**
 * h, desk: as makeXray has them (xray.js), and desk.held(): whether a press points has changed. chat: the board's chat (talks.js): { root, close, newest(): the answer whose
 * numbers show, told(answer): what it names, pointed(), point(card), pointCord(from, to), ask(before, card, after), quote(words, card), picking(), more(): lines for its menu }.
 * Answers what xraying.js asks of a panel: the same as makeXray, and holds(), fades() and rest().
 */
export function makeBoardPanel(h, desk, chat) {
  const { el, fill, iconButton, setIcon, icon } = h,
    board = desk.board();
  let over = false,
    tab = 'talk',
    aims = false, // they turned pointing on
    shown = '', // the card that "This card" shows
    known = null,
    theirs = new Map(),
    map = null,
    side = null,
    tour = null,
    opened = null,
    turning = false,
    was = '';
  const now = makeNow({
    turn: () => (tour ? null : chat.newest()),
    writing: () => null,
    stop: () => tour?.at() || null,
    told: chat.told,
    part: () => (tab === 'card' ? page.lit(shown) : null),
    changed: () => desk.light(),
  });
  const looks = () => tab === 'card' || !!map, // a press shows the card, and doesn't go into the message
    holds = () => aims || looks() || !!tour || !!opened;

  // ---------- the bar ----------
  const aim = iconButton('xray', 'X-ray: press cards to ask about them', () => point_(!aims), {
      'aria-pressed': 'false',
      'data-act': 'aim',
    }),
    round = iconButton('tour', 'Show me round this board', () => (tour ? endTour() : startTour()), {
      'aria-pressed': 'false',
      'data-act': 'tour',
    }),
    mapped = iconButton('flow', 'Show this board as a map', () => toggleMap(), {
      'aria-pressed': 'false',
      'data-act': 'map',
    }),
    more = iconButton('more', 'More', () => desk.menu(more, chat.more(more), 'This chat'), { 'aria-haspopup': 'menu' });
  const beside = el('div', { class: 'xray-beside', hidden: true }),
    into = el(
      'button',
      { type: 'button', class: 'xray-open board-into', hidden: true, onclick: () => openUp(shown) },
      icon('enter'),
      'Open it up',
    ),
    tabs = [
      ['talk', 'Chat', () => chat.root],
      ['card', 'This card', () => beside],
    ].map(([key, name, at]) => ({
      key,
      at,
      tab: el(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': String(key === tab),
          tabindex: key === tab ? '0' : '-1',
          onclick: () => turnTo(key),
        },
        name,
      ),
    })),
    tablist = el(
      'div',
      { class: 'talk-tabs', role: 'tablist', 'aria-label': 'The chat, or one card in full' },
      tabs.map((t) => t.tab),
    ),
    said = el('p', { class: 'board-said', role: 'status', hidden: true });
  calmTabs(tablist).addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    turnTo(tab === 'talk' ? 'card' : 'talk');
    tabs.find((t) => t.key === tab).tab.focus();
  });
  // Another AI has a talk of its own in this place, which isn't kept and changes nothing (xray.js).
  chat.others = () => {
    const minds = (known?.minds || []).filter((m) => !m.looks);
    return minds.length ? [ONLY_ANSWERS, ...mindLines(minds, '', desk.other)] : [];
  };
  const root = el(
    'aside',
    { class: 'xray board-panel', 'aria-label': 'Chat' },
    el(
      'header',
      { class: 'xray-bar' },
      tablist,
      aim,
      round,
      mapped,
      more,
      iconButton('close', 'Close', () => chat.close()),
    ),
    said,
    beside,
    into,
    chat.root,
  );
  root.append(edgeGrip(el, root, false), edgeGrip(el, root, true));
  // One step back before the chat closes. Its own lists take the key first.
  root.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || chat.picking() || !back()) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  root.addEventListener('keydown', (e) => e.stopPropagation()); // the board's keys would move it, or add a card
  function tell(words) {
    said.textContent = words;
    said.hidden = !words;
  }
  /** What a press on the board does may be different now. */
  function changed() {
    aim.setAttribute('aria-pressed', String(aims));
    desk.held();
    sync();
  }
  function point_(on) {
    aims = on;
    if (on && looks()) turnTo('talk');
    changed();
  }
  function turnTo(key) {
    tab = key;
    for (const t of tabs) {
      t.tab.setAttribute('aria-selected', String(t.key === key));
      t.tab.tabIndex = t.key === key ? 0 : -1;
      t.at().hidden = t.key !== key;
    }
    changed();
    if (key === 'card' && !side)
      mapFile().then((m) => {
        if (over) return;
        if (!m) return tell('This couldn’t be loaded. Try again in a moment.');
        side ||= m.makeSide(h, sees);
        fill(beside, side.root);
        sync();
      });
  }

  // ---------- pointing ----------
  const placeOf = (id) => {
    const c = desk.card(id);
    return c && { card: id, name: c.name, icon: c.icon };
  };
  function point(id, part) {
    if (part) {
      page.pick(id, part);
      if (shown !== id) shown = id;
      if (tab !== 'card') turnTo('card');
      return desk.light();
    }
    if (looks()) return press(id);
    const p = placeOf(id);
    if (p) chat.point(p);
  }
  function pointCord(c) {
    const from = placeOf(c.from),
      to = placeOf(c.to);
    if (from && to && !looks()) chat.pointCord(from, to);
  }
  /** On the map and in "This card" one card is pointed at at a time. */
  function press(id) {
    shown = shown === id ? '' : id;
    if (shown && tab !== 'card') turnTo('card');
    else sync();
    desk.light();
  }
  /** One step back: whether there was one. */
  function back() {
    if (opened) desk.shut();
    else if (tour) endTour();
    else if (map) toggleMap();
    else if (tab === 'card') page.drop(shown) || turnTo('talk');
    else if (aims) point_(false);
    else return false;
    return true;
  }
  function rest() {
    while (back());
  }

  // ---------- the map, and one card in full ----------
  let coming = null;
  const mapFile = () =>
    (coming ||= desk.map().catch(() => {
      coming = null;
      return null;
    }));
  async function ask(path) {
    try {
      const no = await desk.saved();
      if (no) return { error: no };
      const r = await desk.api(`/desk/api/xray${path}`);
      return { ...(await r.json()), ok: r.ok };
    } catch {
      return { error: 'Hetu can’t be reached just now. Try again in a moment.' };
    }
  }
  const mine = `board=${encodeURIComponent(board.id)}`;
  const page = makePage(h, {
    sources: async (id) => {
      await desk.texts();
      return ask(`/page?${mine}&card=${encodeURIComponent(id)}`);
    },
    board: desk.mapped,
    show: (id) => (map ? map.reveal([id]) : desk.show([id])),
    changed: () => over || desk.light(),
  });
  const sees = {
    page,
    board: desk.mapped,
    picture: desk.picture,
    strange: () => theirs,
    lit: now.lit,
    pointed: () => (shown ? [shown] : []),
    press,
    escape: () => back(),
    go: (b, c) => {
      if (b !== board.id) return desk.go(b, c);
      if (map) toggleMap();
      desk.show([c]);
    },
    howto: desk.howto,
    words: (text) => {
      const n = el('div', {});
      n.append(render(text));
      for (const a of n.querySelectorAll('a')) a.replaceWith(...a.childNodes);
      return n;
    },
    around: (id) => ask(`/around?${mine}&card=${encodeURIComponent(id)}`),
  };
  async function toggleMap() {
    if (turning) return;
    if (map) {
      map.close();
      map = null;
      desk.cover(null);
    } else {
      turning = true;
      const m = await mapFile();
      turning = false;
      if (over) return;
      if (!m) return tell('The map couldn’t be loaded. Try again in a moment.');
      if (opened) desk.shut();
      map = m.makeMap(h, sees);
      desk.cover(map.root);
    }
    tell('');
    mapped.setAttribute('aria-pressed', String(!!map));
    setIcon(mapped, 'flow', map ? 'Back to the board' : 'Show this board as a map');
    changed();
    if (tour) map?.focus(tour.at().id);
    else if (map && shown) map.reveal([shown]);
  }
  /** Draw it again, when the board, what's pointed at or what's lit has changed. */
  function sync() {
    if (over) return;
    if (shown && !desk.card(shown)) shown = '';
    if (tour && !tour.sync()) return endTour();
    map?.draw();
    if (tab === 'card') side?.show(shown || null);
    into.hidden = tab !== 'card' || !shown || !!opened || !known?.opens.includes(shown);
  }
  async function look() {
    const [r, a] = await Promise.all([ask(`?${mine}`), ask(`/around?${mine}`)]);
    if (over) return;
    if (r.ok) known = r;
    if (a.ok) theirs = new Map(a.strange.map((id) => [id, a.sent?.[id]]));
    drawBeside();
    sync();
  }

  // ---------- the tour ----------
  async function startTour() {
    if (turning || tour) return;
    turning = true;
    const m = await desk.tour().catch(() => null);
    turning = false;
    if (over) return;
    if (!m || !desk.mapped().cards.length)
      return tell(m ? 'There are no cards on this board yet.' : 'The tour couldn’t be loaded. Try again in a moment.');
    tell('');
    turnTo('talk');
    tour = m.makeTour(h, {
      board: desk.mapped,
      parts: desk.inside,
      now,
      go: (id) => {
        if (opened) desk.shut();
        desk.light();
        if (map) map.focus(id);
        else desk.near(id);
      },
      more: (id) => chat.ask('What does ', placeOf(id), 'do here, and how does it work with the cards around it?'),
      ended: endTour,
    });
    if (!desk.below(tour.root)) chat.root.before(tour.root);
    turnRound();
    tour.begin();
  }
  function endTour() {
    if (!tour) return;
    tour.root.remove();
    tour = null;
    map?.focus(null);
    turnRound();
    desk.light();
  }
  function turnRound() {
    round.setAttribute('aria-pressed', String(!!tour));
    setIcon(round, 'tour', tour ? 'End the tour' : 'Show me round this board');
    changed();
  }

  // ---------- a card opened into its parts ----------
  /** Lines of code and parts go into the message by their names: Claude Code reads the code itself. */
  function openUp(id) {
    const x = desk.card(id);
    if (!x) return;
    const it = (opened = { id }),
      body = { board: board.id, card: id },
      post = async (more) => {
        try {
          const r = await desk.api('/desk/api/xray/open', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...body, ...more }),
          });
          return { ...(await r.json()), ok: r.ok, status: r.status };
        } catch {
          return { ok: false, error: 'Hetu can’t be reached just now. Try again in a moment.' };
        }
      },
      quote = (words) => {
        turnTo('talk');
        chat.quote(words, placeOf(id));
      };
    desk.open(id, {
      part: { name: x.name, code: [{ file: 'card.js' }, { file: 'card.jsx' }] },
      from: null,
      name: board.name,
      ask: (want) => post({ want }),
      load: () => post({ code: true }),
      add: (c) => c.text && quote(linesOf(c.lines).toLowerCase()),
      asked: () => [],
      pick: (p) => quote(`“${String(p.name).replace(/\s+/g, ' ').slice(0, 80)}”`),
      picked: () => false,
      level: () => {},
      closed: () => {
        if (opened !== it) return;
        opened = null;
        if (!over) changed();
      },
    });
    changed();
  }

  // ---------- over the field: open the card in the message, and add what's linked ----------
  const linked = makeLinked(h, {
    cards: () => chat.pointed().filter((id) => known && !known.closed.includes(id)),
    ask: (ids) => ask(`/around?ai=1&${mine}${ids.map((id) => `&card=${encodeURIComponent(id)}`).join('')}`),
    to: () => 'Claude Code',
    name: (id) => desk.card(id)?.name || '',
    changed: () => over || drawBeside(),
    focus: () => startIn(chat.root.querySelector('.chat-field')),
  });
  chat.beside.parentNode.before(linked.root);
  function drawBeside() {
    const [one, ...rest] = chat.pointed();
    linked.draw();
    fill(
      chat.beside,
      one && !rest.length && !opened && known?.opens.includes(one)
        ? el(
            'button',
            {
              type: 'button',
              class: 'xray-open',
              title: `See how ${desk.card(one)?.name} works inside`,
              onclick: () => openUp(one),
            },
            icon('enter'),
            'Open it up',
          )
        : null,
      linked.button(),
    );
  }
  chat.also = () => ({
    inside: Object.fromEntries(
      desk
        .cards()
        .filter((id) => !known?.closed.includes(id))
        .slice(0, 200)
        .map((id) => [id, desk.inside(id)])
        .filter(([, all]) => all.length),
    ),
    ...(linked.stamp() ? { around: linked.stamp() } : {}),
  });
  chat.went = () => {
    linked.clear();
    drawBeside();
  };
  /** One that wasn't sent is in the field again. What's linked to its cards may be otherwise by now, so it's looked up anew and seen before it's sent. */
  chat.back = (also) => also?.around && linked.add();

  chat.names = {
    on: now.on,
    inside: desk.inside,
    press: (x, told) => {
      now.keep(x);
      if (opened) desk.shut();
      const id = told.within?.card || told.card;
      if (map) map.reveal([id]);
      else desk.show([id], !!told.within);
    },
  };
  /** The talk or the draft changed. It's called with every letter, so the board is drawn only when it shows something else. */
  chat.changed = () => {
    if (over) return;
    const key = JSON.stringify([chat.newest(), chat.pointed()]);
    if (key === was) return;
    was = key;
    drawBeside();
    desk.light();
  };
  look();
  return {
    root,
    board: board.id,
    point,
    pointCord,
    about: (id) => {
      const p = placeOf(id);
      if (!p) return;
      if (tab !== 'talk') turnTo('talk');
      chat.ask('What does ', p, 'do, and how do I use it?');
    },
    back,
    rest,
    holds,
    fades: () => !!tour || (tab === 'card' && !!page.lit(shown)),
    aim: () => point_(true),
    focus() {},
    sync,
    lit: now.lit,
    goNow: () => {
      const x = now.lit()?.now;
      if (x) desk.show([x.within?.card || x.card], !!x.within);
    },
    pointed: () => ({ cards: looks() ? sees.pointed() : chat.pointed(), cords: [] }),
    spots: numberSpots,
    stop: () => {
      over = true;
      if (opened) desk.shut();
      if (map) {
        map.close();
        desk.cover(null);
      }
      root.remove();
      chat.close(false);
    },
  };
}
