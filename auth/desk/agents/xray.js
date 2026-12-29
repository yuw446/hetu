// X-ray: a mode of the whole board, switched on beside Play mode, for understanding what's there. Fran presses cards and cords to
// point at them, asks anything, and the answer lights up the ones it's about. A card can be opened into its parts (inside.js) and asked about too.
//
// It only shows. While it's on, a press on a card points at it and never works it, and the board can't be changed. The talk is in this
// page and nowhere else: it's gone when X-ray is turned off, and it never goes into a card's chat. What the AI is told is
// up to the server (src/agents/xray.js). Its answer is words: a card or cord in it is known by a short name, and what shows is the desk's own name for it.
import { renderWithCopy } from '../notes/code-copy.js';
import { render } from '../notes/markdown.js';
import { THINGS } from '../shared/icons.js';
import { makeGive } from './xray-give.js';
import { makeLinked } from './xray-along.js';
import { settle } from '../shared/settle.js';
import { makeNow } from './xray-now.js';
import { makePage } from './xray-page.js';
import {
  aboutMind,
  chosen,
  cordId,
  costLine,
  edgeGrip,
  idOf,
  kept,
  linesOf,
  mindLines,
  named,
  numberSpots,
  saidIn,
  wayOf,
  whole,
} from './xray-parts.js';
import { makeSet } from './talk-set.js';
import { chatField } from './chat-field.js';
import { linkedWords, yourWords } from './talk-links.js';
import { calmTabs, startIn } from '../shared/typing.js';

const LONGEST = 2000,
  MOST = 12,
  CODES = 4; // as in src/agents/xray.js
/**
 * h: the desk's helpers. desk: { api, board() → { id, name }, saved() → '' or why not, card(own id) → { name, icon, accent, thing: one of THINGS } or null, cord(cord) → its name or null, inside(own id) → the controls and displays in that card: [{ is, name, label, type }], light(): draw what's lit again,
 * show(cards, close): bring them into view, close enough to see a control, open(card, top), shut(): the opened card, talks(card) → whether it has a chat, chats() → the chats' part (talks.js), look(card): turn X-ray off and open its chat, menu(at, items, title, more), ended(), dead() → whether it's offline }.
 * tour(): the file of the tour (xray-tour.js). For the map (xray-map.js): map(): its file, cover(root or null): lay it over the board, mapped() → its cards and cords, howto(card), go(board, card).
 * Answers { root, sync(): the map and the card's own side drawn again, point(card), pointCord(cord), about(card, question), pointed, lit(): as in xray-now.js, goNow(), back(), stop() }.
 */
export function makeXray(h, desk) {
  const { el, fill, iconButton, setIcon, icon } = h,
    board = desk.board();
  let known = null,
    listed = null, // who could answer when that was last heard, also after a try that failed
    who = desk.who || '', // desk.who, desk.back(): it stands in for a board's chat, answered by this one, and Claude Code there is the way back
    turns = [],
    cards = [],
    cords = [],
    parts = [],
    codes = [],
    put = '',
    lit = null,
    going = null,
    opened = null,
    over = false,
    frame = 0;
  let tour = null; // the tour while it runs (xray-tour.js)
  const now = makeNow({
    turn: () => lit,
    writing: () => (going ? turns.at(-1) : null),
    stop: () => {
      const at = tour?.at();
      return at && cards.length === 1 && !cords.length && cards[0] === at.id ? at : null;
    },
    told: (t) => toldOf(t),
    part: () => (tab === 'card' ? page.lit(cards.at(-1)) : null),
    changed: () => desk.light(),
  });
  // What X-ray gives to a card's own chat (xray-give.js): the box under an answer, and the list of what was given.
  const give = makeGive(h, {
    card: (id) => desk.card(id),
    talks: () => desk.chats(),
    look: (id) => desk.look(id),
    menu: (at, items) => desk.menu(at, items),
    strange: (id) => !!known?.strange.includes(id),
    called: (t, k) => toldOf(t).find((x) => x.k === k)?.name,
    drawn: () => draw(),
    shut: () => startIn(box),
    give: async (body) => {
      const no = await desk.saved();
      return no ? { error: no } : call('POST', '/hand', { board: board.id, ...body });
    },
  });
  let map = null,
    side = null,
    tab = 'talk',
    coming = null,
    theirs = new Map(); // map: while it shows. side: one card in full, the panel's other tab. theirs: the cards from someone else, or from which AI

  // What has to be known before anything is sent, or what went wrong. Who answers, and how that's paid, is behind the settings icon.
  const note = el('p', { class: 'xray-note', role: 'status' }),
    wrong = (words) => {
      fill(note, words);
      note.classList.add('bad');
    };
  const sign = (thing) => icon(THINGS[thing].sign);
  const log = el('div', { class: 'chat-list xray-log', role: 'log', 'aria-label': 'What you asked', tabindex: '0' });
  const chips = el('div', { class: 'xray-points', role: 'group', 'aria-label': 'What you’re pointing at' });
  const linked = makeLinked(h, {
    cards: () => cards.filter((id) => known && !known.closed.includes(id)),
    ask: async (ids) => {
      const no = await desk.saved(),
        of = ids.map((id) => `&card=${encodeURIComponent(id)}`).join('');
      return no ? { error: no } : call('GET', `/around?ai=1&board=${encodeURIComponent(board.id)}${of}`);
    },
    to: () => mind() && `${named(mind())}, ${wayOf(mind()).toLowerCase()}`,
    name: (id) => desk.card(id)?.name || '',
    changed: () => {
      if (over) return;
      drawChips();
      ready();
    },
    focus: () => startIn(box),
  });
  const box = chatField({ el }, { label: 'Ask about this board', most: LONGEST, placeholder: 'Ask anything' });
  const set = makeSet(h, {
    area: box,
    menu: (at, items, { title, ...more }) => desk.menu(at, items, title, more),
    title: 'Who reads this board and answers',
    items: () => [
      { label: mind() ? named(mind()) : 'Nobody is chosen yet', hint: true, strong: true },
      { label: `${mind() ? `${wayOf(mind())}. ` : ''}Hetu doesn’t keep this talk.`, hint: true },
      'sep',
      ...(desk.back
        ? [{ label: 'Claude Code', says: 'Can suggest changes', checked: false, one: true, onSelect: desk.back }, 'sep']
        : []),
      ...mindLines(minds(), who, (id) => {
        who = id;
        reads();
      }),
    ],
  });
  const halt = iconButton('stop', 'Stop', () => going?.abort.abort(), { hidden: true }),
    go = iconButton('up', 'Ask', () => ask(), { class: 'icon card-go', disabled: true });
  const beside = el('div', { class: 'xray-beside', hidden: true }),
    tabs = [
      ['talk', desk.back ? 'Chat' : 'Talk', () => log],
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
    }));
  const tablist = el(
      'div',
      { class: 'talk-tabs', role: 'tablist', 'aria-label': 'The talk, or one card in full' },
      tabs.map((t) => t.tab),
    ),
    round = iconButton('tour', 'Show me round this board', () => (tour ? endTour() : startTour()), {
      'aria-pressed': 'false',
      'data-act': 'tour',
    }),
    mapped = iconButton('flow', 'Show this board as a map', () => toggleMap(), {
      'aria-pressed': 'false',
      'data-act': 'map',
    });
  calmTabs(tablist).addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      turnTo(tab === 'talk' ? 'card' : 'talk');
      tabs.find((t) => t.key === tab).tab.focus();
    }
  });
  const root = el(
    'aside',
    { class: `xray${desk.back ? ' stands-in' : ''}`, 'aria-label': 'X-ray', style: { '--accent': 'var(--go)' } },
    el(
      'header',
      { class: 'xray-bar' },
      desk.back ? null : el('span', { class: 'badge' }, icon('xray')),
      desk.back ? null : el('h2', {}, 'X-ray'),
      tablist,
      round,
      mapped,
      iconButton('close', desk.back ? 'Close. This talk goes with it' : 'Turn off X-ray. The talk goes with it', () =>
        desk.ended(),
      ),
    ),
    log,
    beside,
    give.list,
    note,
    el('div', { class: 'xray-write' }, linked.root, chips, el('div', { class: 'xray-line' }, set.root, box, halt, go)),
  );
  root.append(edgeGrip(el, root, false), edgeGrip(el, root, true));
  box.addEventListener('input', ready);
  // Its keys are its own: the board's would move it, or add a card.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      if (going) going.abort.abort();
      else if (!give.shut() && !back()) desk.ended();
      return;
    }
    e.stopPropagation();
    if (e.target === box && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      ask();
    }
  });

  // ---------- who answers ----------
  const minds = () => known?.minds || [],
    mind = () => minds().find((m) => idOf(m) === who);
  async function look() {
    const no = await desk.saved(),
      r = no ? { ok: false, error: no } : await call('GET', `?board=${encodeURIComponent(board.id)}`);
    if (over) return;
    if (!r.ok) {
      known = null;
      wrong(r.error);
      return ready();
    }
    if (desk.back) r.minds = r.minds.filter((m) => !m.looks);
    who = chosen(who, r, listed);
    known = listed = r;
    if (map || side) strangers();
    reads();
    draw();
  }
  function noted() {
    if (!known) return;
    const m = mind(),
      words = m ? aboutMind(m, known, cards.length) : wayOf(m, minds().length);
    note.classList.remove('bad');
    fill(note, [words, m?.way === 'metered' ? 'Paid by use.' : ''].filter(Boolean).join(' ') || null);
  }
  function reads() {
    const m = mind();
    set.root.hidden = !minds().length && !desk.back;
    set.says(m ? `${named(m)}, ${wayOf(m).toLowerCase()}` : 'Choose who answers');
    noted();
    linked.draw();
    ready();
  }
  async function call(method, path, body) {
    try {
      const r = await desk.api(`/desk/api/xray${path}`, {
        method,
        ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      return {
        ...(await r.json().catch(() => ({ error: 'That didn’t work. Try again in a moment.' }))),
        ok: r.ok,
        status: r.status,
      };
    } catch {
      return { ok: false, error: 'Hetu can’t be reached just now. Try again in a moment.' };
    }
  }

  // ---------- pointing ----------
  const at = (list, x, same) => list.findIndex((y) => same(x, y)),
    cardSame = (a, b) => a === b,
    cordSame = (a, b) => cordId(a) === cordId(b);
  function toggle(list, x, same) {
    const i = at(list, x, same);
    if (i >= 0) list.splice(i, 1);
    else {
      if (list.length >= MOST) list.shift();
      list.push(x);
    }
    lit = null;
    draw();
    desk.light();
  }
  const point = (id, part) => (part ? pointPart(id, part) : toggle(cards, id, cardSame)),
    pointCord = (c) => toggle(cords, { from: c.from, out: c.out, to: c.to, in: c.in }, cordSame);
  /** Point at one card alone, with a question ready to send. What's typed already stays. */
  function aboutCard(id, say) {
    if (opened) desk.shut();
    cards = desk.card(id) ? [id] : [];
    cords = [];
    codes = [];
    lit = null;
    if (!box.value.trim()) box.value = put = say;
    draw();
    desk.light();
  }
  /** Take back what's lit or pointed at. On a tour that's back to its stop, and then the end of it. Answers whether there was any. */
  function back() {
    if (opened) {
      desk.shut();
      return true;
    }
    if (tab === 'card' && page.drop(cards.at(-1))) return true;
    if (tour) {
      const { id } = tour.at();
      if (!lit && !cords.length && !codes.length && cards.length === 1 && cards[0] === id) endTour();
      else stopAt(id);
      return true;
    }
    if (!lit && !cards.length && !cords.length && !codes.length) {
      if (!map) return false;
      toggleMap();
      return true;
    }
    lit = null;
    cards = [];
    cords = [];
    codes = [];
    draw();
    desk.light();
    return true;
  }
  const cordOf = (c) => {
      const name = desk.cord(c);
      return name ? { name, thing: 'cord', accent: 'var(--fg)' } : null;
    },
    partOf = (p) => ({ name: p.name, thing: 'part', accent: 'var(--fg)' });
  const codeAs = (c) => ({
    name: `${opened?.id === c.card ? '' : `${desk.card(c.card).name}, `}${opened?.id === c.card ? linesOf(c.lines) : linesOf(c.lines).toLowerCase()}`,
    thing: 'part',
    accent: 'var(--fg)',
    code: c.text,
  });
  function drawChips() {
    const off = (x, does) =>
      el(
        'button',
        {
          type: 'button',
          class: 'talk-card xray-chip',
          style: { '--of': x.accent },
          title: x.code ? `${x.code.slice(0, 300)}${x.code.length > 300 ? '…' : ''}` : `Stop pointing at ${x.name}`,
          'aria-label': x.code ? `Take out ${x.name}` : `Stop pointing at ${x.name}`,
          onclick: () => {
            does();
            startIn(box);
          },
        },
        sign(x.thing),
        el('span', {}, x.name),
        icon('close'),
      );
    const one = !opened && !cords.length && cards.length === 1 && known?.opens.includes(cards[0]) ? cards[0] : null,
      x = one && desk.card(one);
    cards = cards.filter((id) => desk.card(id));
    cords = cords.filter((c) => desk.cord(c));
    codes = codes.filter((c) => desk.card(c.card));
    noted();
    linked.draw();
    const more = linked.button();
    fill(
      chips,
      ...(opened
        ? [
            el('span', { class: 'xray-in' }, `Inside ${opened.name}`),
            ...parts.map((p) => off(partOf(p), () => pickPart(p))),
          ]
        : [
            ...cards.map((id) => off(desk.card(id), () => point(id))),
            ...cords.map((c) => off(cordOf(c), () => pointCord(c))),
          ]),
      ...codes.map((c) =>
        off(codeAs(c), () => {
          codes = codes.filter((x) => x !== c);
          drawChips();
          opened?.view?.asked();
        }),
      ),
      x || more
        ? el(
            'div',
            { class: 'xray-acts' },
            x
              ? el(
                  'button',
                  {
                    type: 'button',
                    class: 'xray-open',
                    title: `See how ${x.name} works inside`,
                    onclick: () => openUp(one),
                  },
                  icon('enter'),
                  'Open it up',
                )
              : null,
            more,
          )
        : null,
    );
    chips.hidden = !chips.childElementCount;
    box.placeholder = codes.length
      ? 'Ask about this code'
      : parts.length || cards.length + cords.length
        ? tour && !parts.length && cards.length === 1 && cards[0] === tour.at().id
          ? 'Ask about this stop'
          : 'Ask about what you point at'
        : opened
          ? `Ask how ${opened.name} works`
          : 'Ask anything about this board';
  }

  // ---------- the map, and one card in full (xray-map.js) ----------
  /** The file with both, once. */
  const mapFile = () =>
    (coming ||= desk.map().catch(() => {
      coming = null;
      return null;
    }));
  async function strangers() {
    const r = await call('GET', `/around?board=${encodeURIComponent(board.id)}`);
    if (r.ok && !over) {
      theirs = new Map(r.strange.map((id) => [id, r.sent?.[id]]));
      sync();
    }
  }
  const page = makePage(h, {
    sources: async (id) => {
      await desk.texts();
      const no = await desk.saved();
      return no
        ? { error: no }
        : call('GET', `/page?board=${encodeURIComponent(board.id)}&card=${encodeURIComponent(id)}`);
    },
    board: desk.mapped,
    show: (id) => (map ? map.reveal([id]) : desk.show([id])),
    changed: () => over || desk.light(),
  });
  /** A part of a website's page: what lies behind it comes up in “This card”. */
  function pointPart(id, part) {
    if (opened) desk.shut();
    pointOnly([id]);
    page.pick(id, part);
    draw();
    turnTo('card');
  }
  const sees = {
    page,
    board: desk.mapped,
    picture: desk.picture,
    strange: () => theirs,
    lit: now.lit,
    pointed: () => cards,
    press,
    escape: () => {
      if (!back()) desk.ended();
    },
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
    around: async (id) => {
      const no = await desk.saved();
      return no
        ? { error: no }
        : call('GET', `/around?board=${encodeURIComponent(board.id)}&card=${encodeURIComponent(id)}`);
    },
  };
  /** These cards are pointed at, and nothing else. */
  function pointOnly(ids) {
    cards = ids;
    cords = [];
    codes = [];
    lit = null;
  }
  /** On the map one card is pointed at at a time, and what's told of it comes up beside it. */
  function press(id) {
    if (opened) desk.shut();
    pointOnly(cards.length === 1 && cards[0] === id ? [] : [id]);
    draw();
    desk.light();
    if (cards.length) turnTo('card');
  }
  async function turnTo(key) {
    tab = key;
    for (const t of tabs) {
      t.tab.setAttribute('aria-selected', String(t.key === key));
      t.tab.tabIndex = t.key === key ? 0 : -1;
      t.at().hidden = t.key !== key;
    }
    if (key !== 'card') return;
    if (!side) {
      const m = await mapFile();
      if (over) return;
      if (!m)
        return void fill(
          beside,
          el('p', { class: 'chat-problem', role: 'alert' }, 'This couldn’t be loaded. Try again in a moment.'),
        );
      if (!side) {
        side = m.makeSide(h, sees);
        fill(beside, side.root);
        strangers();
      }
    }
    sync();
  }
  let turning = false;
  async function toggleMap() {
    if (turning) return;
    if (map) {
      const m = map;
      map = null;
      m.close();
      desk.cover(null);
    } else {
      turning = true;
      mapped.setAttribute('aria-busy', 'true');
      const m = await mapFile();
      turning = false;
      mapped.removeAttribute('aria-busy');
      if (over) return;
      if (!m) {
        wrong('The map couldn’t be loaded. Try again in a moment.');
        return;
      }
      if (opened) desk.shut();
      map = m.makeMap(h, sees);
      desk.cover(map.root);
      strangers();
    }
    mapped.setAttribute('aria-pressed', String(!!map));
    setIcon(mapped, 'flow', map ? 'Back to the board' : 'Show this board as a map');
    sync();
    if (tour) map?.focus(tour.at().id);
    else if (map && cards.length) map.reveal(cards);
  }
  /** Draw both again, when the board, what's pointed at or what's lit has changed. */
  function sync() {
    if (over) return;
    if (tour) {
      const { id } = tour.at();
      if (!tour.sync()) return endTour();
      if (tour.at().id !== id) return stopAt(tour.at().id); // the stop's card was taken off
    }
    map?.draw();
    if (side && tab === 'card') side.show(cards.at(-1) || null);
  }

  // ---------- a tour of the board (xray-tour.js) ----------
  /** The stop is what's pointed at, so a question is about it. */
  function stopAt(id) {
    pointOnly([id]);
    if (put && box.value === put) box.value = put = ''; // the ready question was about the last stop
    draw();
    desk.light();
  }
  async function startTour() {
    if (turning || tour) return;
    turning = true;
    round.setAttribute('aria-busy', 'true');
    const m = await desk.tour().catch(() => null);
    turning = false;
    round.removeAttribute('aria-busy');
    if (over) return;
    if (!m || !desk.mapped().cards.length) {
      wrong(m ? 'There are no cards on this board yet.' : 'The tour couldn’t be loaded. Try again in a moment.');
      return;
    }
    // What a closed card's own words say stays out, as it does for an AI: only what kind of card it is.
    const board = () => {
      const b = desk.mapped(),
        shut = new Set(known?.closed);
      return {
        ...b,
        cards: b.cards.map((c) =>
          shut.has(c.id)
            ? { ...c, says: `${c.made ? 'A custom card' : c.says || 'A card'}. It’s closed to AIs.`.replace('..', '.') }
            : c,
        ),
      };
    };
    tour = m.makeTour(h, {
      board,
      parts: (id) => (!known || known.closed.includes(id) ? [] : desk.inside(id)),
      now,
      go: (id) => {
        if (opened) desk.shut();
        turnTo('talk');
        stopAt(id);
        if (map) map.focus(id);
        else desk.near(id);
      },
      more: (id) => {
        stopAt(id);
        if (!box.value.trim())
          box.value = put = 'What does this card do here, and how does it work with the cards around it?';
        ready();
        startIn(box);
      },
      ended: endTour,
    });
    if (!desk.below(tour.root)) log.before(tour.root);
    turnRound();
    tour.begin();
  }
  function endTour() {
    if (!tour) return;
    tour.root.remove();
    tour = null;
    map?.focus(null);
    pointOnly([]);
    if (put && box.value === put) box.value = put = '';
    turnRound();
    draw();
    desk.light();
    startIn(box);
  }
  function turnRound() {
    round.setAttribute('aria-pressed', String(!!tour));
    setIcon(round, 'tour', tour ? 'End the tour' : 'Show me round this board');
  }

  // ---------- a card opened into its parts ----------
  /** Code that's highlighted goes into the question, in place of what it overlaps. c: { from, to, text, lines }, a stretch of the card's code. */
  function addCode(card, c) {
    if (!c.text) return;
    codes = codes.filter((x) => x.card !== card || x.to <= c.from || x.from >= c.to);
    if (codes.length >= CODES) codes.shift();
    codes.push({ card, ...c });
    if (put && box.value === put) box.value = ''; // the ready question was about the whole card
    drawChips();
    opened?.view?.asked();
    startIn(box);
  }
  function openUp(id) {
    const x = desk.card(id);
    if (!x) return;
    parts = [];
    opened = { id, name: x.name, want: {}, view: null };
    const mine = opened,
      body = { board: board.id, card: id };
    draw();
    desk.open(id, {
      part: { name: x.name, code: [{ file: 'card.js' }, { file: 'card.jsx' }] },
      from: null,
      name: board.name,
      ask: (want) => call('POST', '/open', { ...body, want }),
      load: () => call('POST', '/open', { ...body, code: true }),
      add: (c) => addCode(id, c),
      asked: () => codes.filter((c) => c.card === id).map((c) => [c.from, c.to]),
      pick: pickPart,
      picked: (key) => parts.some((p) => p.key === key),
      level: (want, view) => {
        if (opened !== mine) return;
        mine.want = want;
        mine.view = view;
        parts = [];
        lit = null;
        drawChips();
      },
      closed: () => {
        if (opened !== mine) return;
        opened = null;
        parts = [];
        if (over) return;
        draw();
        desk.light();
        startIn(box);
      },
    });
  }
  function pickPart(p) {
    const i = parts.findIndex((x) => x.key === p.key);
    if (i >= 0) parts.splice(i, 1);
    else {
      if (parts.length >= MOST) parts.shift();
      parts.push({ key: p.key, name: p.name });
    }
    drawChips();
    opened?.view?.redraw();
  }

  // ---------- asking ----------
  function ready() {
    go.disabled = !box.value.trim() || !!going || !mind()?.ready || linked.looking();
    go.hidden = !!going;
    halt.hidden = !going;
  }
  async function ask() {
    const say = box.value.trim(),
      m = mind();
    if (!say || going || !m?.ready || linked.looking()) return;
    const inside = opened && { card: opened.id, want: opened.want, parts: parts.map((p) => p.key) },
      level = opened && `${opened.id} ${JSON.stringify(opened.want)}`;
    const t = {
      ask: say,
      ready: say === put, // Hetu's own question, not one Fran wrote
      about: (opened
        ? [desk.card(opened.id), ...parts.map(partOf)]
        : [...cards.map((id) => desk.card(id)), ...cords.map(cordOf)]
      )
        .concat(codes.map(codeAs))
        .filter(Boolean),
      on: [
        ...cards,
        ...codes.map((c) => c.card),
        ...cords.flatMap((c) => [c.from, c.to]),
        ...(opened ? [opened.id] : []),
      ],
      text: '',
      names: null,
      note: '',
      level,
      by: named(m),
      looks: !!m.looks,
      read: [],
      show: [],
      looking: '',
      aimed: opened ? [opened.id] : [...new Set([...cards, ...codes.map((c) => c.card)])],
    };
    const mine = (going = { abort: new AbortController() }),
      body = {
        board: board.id,
        say,
        cards,
        cords,
        who: m.who,
        model: m.model,
        turns: turns
          .filter((x) => x.done)
          .map((x) => ({
            ask: x.ask,
            said: kept(x.text, x.names),
            cards: x.on,
            ...(x.looks ? { looked: true } : {}),
            ...(x.along ? { around: x.along } : {}),
          })),
        ...(linked.stamp() ? { around: linked.stamp() } : {}),
        ...(inside ? { open: inside } : {}),
        ...(codes.length ? { codes: codes.map(({ card, from, to, text }) => ({ card, from, to, text })) } : {}),
        // Claude Code may look at any card that isn't closed, so it hears what's in all of them.
        inside: Object.fromEntries(
          [
            ...new Set([
              ...cards,
              ...(opened ? [opened.id] : []),
              ...(m.looks
                ? desk
                    .cards()
                    .filter((id) => !known.closed.includes(id))
                    .slice(0, 200)
                : []),
            ]),
          ].map((id) => [id, desk.inside(id)]),
        ),
      };
    turnTo('talk');
    turns.push(t);
    box.value = '';
    give.shut(true);
    lit = null;
    draw();
    desk.light();
    log.scrollTop = log.scrollHeight;
    try {
      const no = await desk.saved();
      if (no) throw new Error(no);
      const r = await desk.api('/desk/api/xray', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: mine.abort.signal,
      });
      if (!r.ok) {
        const no = await r.json().catch(() => ({}));
        if (no.around) linked.hold(no.around);
        throw new Error(no.error || 'That didn’t work. Try again in a moment.');
      }
      linked.clear();
      drawChips();
      const from = r.body.getReader(),
        words = new TextDecoder();
      let rest = '';
      for (;;) {
        const { done, value } = await from.read();
        if (done) break;
        rest += words.decode(value, { stream: true });
        for (let i; (i = rest.indexOf('\n\n')) >= 0; rest = rest.slice(i + 2))
          if (rest.startsWith('data: ')) hear(t, JSON.parse(rest.slice(6, i)), m);
      }
      if (!t.done && !t.problem) throw new Error('The answer broke off. Try again.');
    } catch (e) {
      t.problem = mine.abort.signal.aborted
        ? ''
        : e instanceof TypeError
          ? 'Hetu can’t be reached just now. Try again in a moment.'
          : e.message;
      if (mine.abort.signal.aborted) t.note = 'You stopped it';
    }
    if (going === mine) going = null;
    if (over) return;
    if (t.problem && !box.value) {
      box.value = say;
    } // so that asking again is one press
    draw();
    light(t);
    startIn(box);
  }
  /** Show what it's at: the panel says so, and the card is lit until the answer names what matters. */
  function showing(t) {
    draw();
    light(t);
  }
  function hear(t, x, m) {
    if (x.new) t.text = '';
    if (x.looking) {
      t.looking = x.looking;
      t.text = '';
      showing(t);
    }
    if (x.read) {
      if (!t.read.includes(x.read)) t.read.push(x.read);
      if (!t.on.includes(x.read)) t.on.push(x.read);
      showing(t);
    }
    if (x.show) {
      t.show = x.show;
      showing(t);
    }
    if (x.around) t.along = x.around;
    if (x.names) {
      t.names = x.names;
      t.short = x.short;
      const no = new Set(known?.closed);
      t.no = no;
    }
    if (x.text) {
      t.text += x.text;
      t.looking = '';
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (over) return;
        drawTalk();
        light(t);
      });
    }
    if (x.problem) t.problem = x.problem;
    if (x.done) {
      t.done = true;
      t.on.push(
        ...saidIn(t.text)
          .map((k) => t.names.cards[k])
          .filter((id) => id && !t.no.has(id)),
      );
      t.on = [...new Set(t.on)].filter((id) => !t.no.has(id));
      t.note = [
        costLine(m.way, x.cost),
        x.cut ? 'cut off at its longest' : '',
        t.short ? 'the board was too long to read whole' : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
  }

  // ---------- what's lit ----------
  /** What an answer names that's still there: [{ k, card } or { k, cord } or { k, part }], numbered as they come. */
  function toldOf(t) {
    const out = [];
    if (!t.names) return out;
    // Until the answer names any, it's what Claude Code shows, or the card that it looks at.
    const said = saidIn(whole(t.text)),
      at = t.looking && Object.keys(t.names.cards).find((k) => t.names.cards[k] === t.looking);
    for (const k of said.length ? said : t.show.length ? t.show : at ? [at] : []) {
      const card = t.names.cards[k],
        cord = t.names.cords[k],
        within = t.names.inside?.[k];
      if (t.names.parts.includes(k)) {
        const p = t.level === (opened && `${opened.id} ${JSON.stringify(opened.want)}`) && opened.view?.part(k);
        if (p) (t.partNames ||= {})[k] = p.name;
        if (t.partNames?.[k]) out.push({ k, part: k, thing: 'part', name: t.partNames[k], here: !!p });
      } else if (within) {
        const x =
          desk.card(within.card) && desk.inside(within.card).find((y) => y.is === within.is && y.name === within.name);
        if (x) out.push({ k, within, thing: x.is, name: x.label, of: desk.card(within.card).name });
      } else if (card && desk.card(card))
        out.push({ k, card, thing: desk.card(card).thing, name: desk.card(card).name });
      else if (cord && desk.cord(cord)) out.push({ k, cord, thing: 'cord', name: desk.cord(cord) });
    }
    return out.map((x, i) => ({ ...x, n: i + 1 }));
  }
  function light(t) {
    const told = toldOf(t);
    if (!told.length) return;
    lit = t;
    desk.light();
    if (opened) opened.view?.mark(new Map(told.filter((x) => x.here).map((x) => [x.part, x.n])));
  }
  function goTo(t, x) {
    light(t);
    if (x.part) return x.here ? opened.view.reveal(x.part) : undefined;
    if (opened) desk.shut();
    const at = x.within ? [x.within.card] : x.card ? [x.card] : [x.cord.from, x.cord.to];
    if (map) map.reveal(at);
    else desk.show(at, !!x.within);
  }
  function answer(t) {
    const told = new Map(toldOf(t).map((x) => [x.k, x])),
      body = el('div', { class: 'chat-text' });
    body.append(
      renderWithCopy(iconButton, whole(t.text), {
        onWiki: (k) => {
          const x = told.get(k);
          return x
            ? el(
                'button',
                {
                  type: 'button',
                  class: 'xray-name',
                  'data-key': k,
                  title:
                    x.part && !x.here
                      ? 'Open the card again to see this part'
                      : `${THINGS[x.thing].name}${x.of ? ` in ${x.of}` : ''}. Press to show it`,
                  ...now.on({ t, k }),
                  onclick: () => {
                    goTo(t, toldOf(t).find((y) => y.k === k) || x);
                    now.keep({ t, k });
                  },
                },
                el('b', {}, sign(x.thing), String(x.n)),
                el('span', {}, x.name),
              )
            : document.createTextNode('');
        },
        onFile: ({ name }) => document.createTextNode(name),
      }),
    );
    // It read cards that others may have written, so nothing in it leads anywhere: a link is only its words.
    for (const a of body.querySelectorAll('a')) a.replaceWith(...a.childNodes);
    for (const x of body.querySelectorAll('img, video, audio, iframe, object, embed')) x.remove();
    return body;
  }
  /** Under an answer: what it cost, the cards that Claude Code looked at by itself, as Hetu gave them, and the way on to a card's chat. */
  function footOf(t) {
    const read = t.read.map((id) => desk.card(id)?.name).filter(Boolean),
      note = [t.note, read.length ? `Read: ${read.join(', ')}` : ''].filter(Boolean).join(' · '),
      on = () => (t.done ? wishOn(t) : []);
    return [
      note ? el('p', { class: 'chat-note', title: `Answered by ${t.by}` }, note) : null,
      ...give.under(t, on, () => turns.slice(0, turns.indexOf(t) + 1)),
    ];
  }
  /** The cards an answer is about that have a chat: what was pointed at, then what it names. */
  const wishOn = (t) =>
    [...new Set([...t.aimed, ...saidIn(t.text).map((k) => t.names?.cards[k])])]
      .filter((id) => id && desk.card(id) && desk.talks(id))
      .slice(0, 8);
  function draw() {
    if (over) return;
    drawTalk();
    drawChips();
    ready();
  }
  /** The talk alone. Only what changed is drawn again, so an answer that's being written doesn't blink. */
  function drawTalk() {
    const down = log.scrollHeight - log.scrollTop - log.clientHeight < 40,
      last = turns.at(-1);
    settle(log, [
      turns.length
        ? null
        : el(
            'div',
            { class: 'talk-none' },
            icon('xray'),
            el(
              'p',
              {},
              tour
                ? 'Ask about any stop. Hetu doesn’t keep this talk.'
                : desk.back
                  ? 'Press a card or a cord, then ask. This AI only answers, and Hetu doesn’t keep the talk.'
                  : 'Press a card or a cord to point at it, then ask. Basic questions are what this is for. Hetu doesn’t keep this talk.',
            ),
            tour ? null : el('button', { type: 'button', class: 'tour-word', onclick: startTour }, 'Show me round'),
          ),
      ...turns.flatMap((t) => [
        el(
          'div',
          { class: 'talk-you' },
          yourWords(el, t.ask, (words) => linkedWords(words, () => null)),
          t.about.length
            ? el(
                'div',
                { class: 'xray-about', role: 'group', 'aria-label': 'Asked about' },
                t.about.map((x) =>
                  el(
                    'span',
                    { class: 'talk-card', style: { '--of': x.accent } },
                    sign(x.thing),
                    el('span', {}, x.name),
                  ),
                ),
              )
            : null,
        ),
        t.text
          ? el('div', { class: `chat-answer${lit === t ? ' lit' : ''}` }, answer(t), footOf(t))
          : t === last && going
            ? el(
                'p',
                { class: 'xray-wait', role: 'status' },
                t.looking && desk.card(t.looking) ? `Looking at ${desk.card(t.looking).name}…` : 'Reading…',
              )
            : t.note
              ? el('p', { class: 'chat-note' }, t.note)
              : null,
        t.problem ? el('p', { class: 'chat-problem', role: 'alert' }, t.problem) : null,
      ]),
    ]);
    give.place(log);
    if (down) log.scrollTop = log.scrollHeight;
  }
  draw();
  look();
  give.sync();
  return {
    root,
    board: board.id,
    point,
    pointCord,
    about: aboutCard,
    back,
    look,
    focus: () => startIn(box, root),
    openUp,
    sync,
    lit: now.lit,
    goNow: () => {
      const x = now.lit()?.now;
      if (x && lit) goTo(lit, x);
      else if (x) desk.show([x.within?.card || x.card], !!x.within);
    },
    pointed: () => ({ cards, cords }),
    spots: numberSpots,
    stop: () => {
      over = true;
      box.close();
      give.end();
      cancelAnimationFrame(frame);
      going?.abort.abort();
      if (opened) desk.shut();
      if (map) {
        map.close();
        map = null;
        desk.cover(null);
      }
      turns = [];
      root.remove();
    },
  };
}
