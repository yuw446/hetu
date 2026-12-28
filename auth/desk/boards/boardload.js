// How much the open board asks of this device: how smoothly it draws, how much of a processor core its cards' code takes, and the memory a browser tells
// about. A small readout on the board when "Performance on the board" is on in Settings, a panel behind it, and one notice for a board that takes a lot,
// which also comes with the setting off. What a browser doesn't tell is said, never guessed: no browser gives a card's memory or the graphics card's work.
//
// A custom card measures itself (made-frame.js), so its figures are only its word: they are drawn, and nothing else follows from them.
// What the board keeps on the server is beside it (boardstore.js). The browser remembers which boards had their notice. For an owner, a time that was slow is
// kept as one short line beside the board (slow.js); nothing else here is saved or sent anywhere.
import { drawChart } from '../shared/kit.js';
import { makeBoardStore } from './boardstore.js';
import { helps, makeTold, suggestion } from './faster.js';
import { fleeting } from './fleeting.js';
import { makeLoadChip } from './load-chip.js';
import { megabytes, noticeOf, percent } from './load-words.js';
import { watchMoves } from './moves.js';
import { KEPT, makeSlow } from './slow.js';

export const SECONDS = 60,
  WINDOW = 6; // what the charts show, and how many seconds are looked at to judge a board
const SETTLE = 12_000,
  AGAIN = 120_000; // ms: a board starts first, and with the readout off it's looked at only now and then
const FRESH = 2500; // ms a card's last word counts
export const LIMITS = { work: 700, some: 300, slow: 24, asleep: 3, memory: 750e6 }; // ms of code a second, frames a second, bytes
const STAYS = 25_000;

/** What a card said about its last second, as figures that can be added up: { work: ms of code a second, canvases: bytes, heap: bytes or null, draw: the part of
 *  work that drew, draws: how often, longest: ms }, or null. */
export function loadOf(m) {
  const good = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0,
    per = m?.per;
  if (![m?.ms, m?.between, m?.canvases, per].every(good) || per < 1) return null;
  return {
    work: Math.min(((m.ms + m.between) * 1000) / per, 1000),
    canvases: Math.min(m.canvases, 64e9),
    heap: good(m.heap) && m.heap ? Math.min(m.heap, 64e9) : null,
    draw: Math.min((m.ms * 1000) / per, 1000),
    draws: good(m.frames) ? (m.frames * 1000) / per : 0,
    longest: good(m.longest) ? m.longest : 0,
  };
}
/** The memory of scripts, all together, or null where the browser doesn't tell. Custom cards share one figure. It's Hetu's own page's too when they share a process. */
export function heapOf(own, cards) {
  const theirs = Math.max(0, ...cards.filter((n) => n !== null));
  if (own === null) return null;
  return Math.abs(own - theirs) <= Math.max(own, theirs) * 0.02 ? Math.max(own, theirs) : own + theirs;
}
const middle = (all) => all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)];
/**
 * What these seconds of a board say: '' or why it's heavy: 'work' (its code), 'memory', or 'slow', where few frames come and the code doesn't explain it.
 * seconds: [{ fps, work, memory }]. One short hitch isn't it, so the middle one counts.
 */
export function heavy(seconds) {
  if (seconds.length < WINDOW) return '';
  const [fps, work, memory] = ['fps', 'work', 'memory'].map((k) => middle(seconds.map((s) => s[k])));
  if (memory >= LIMITS.memory) return 'memory';
  if (fps < LIMITS.asleep) return ''; // the browser holds the page back
  if (work >= LIMITS.work || (fps < LIMITS.slow && work >= LIMITS.some)) return 'work';
  return fps < LIMITS.slow ? 'slow' : '';
}
const OWN = 'Hetu and its own cards',
  BEHIND = 'Boards in the background';

/**
 * desk: { on(): the readout is wanted, board(): { id, name }, cards(): the open board's cards, [{ id, kind: 'made' | 'app' | 'own' }], name(id), icon(id), colour(id), go(id),
 *   faster: { chance(), turn() }, performance mode here (faster.js), watch(hear): each custom card's figures every second to hear(id, figures) until that's null, logs(): slow times are kept (slow.js), camera(), settings(from) }
 * Answers { root, panel, moved(): another board may be open, or the setting changed, open(from), hung(ids): these cards stopped answering }.
 */
export function makeBoardLoad({ el, fill, icon, iconButton }, desk) {
  const seconds = [],
    said = new Map(); // the last minute, and card → { at, work, canvases, heap }
  let running = false,
    frames = 0,
    longest = 0,
    before = 0,
    since = 0,
    own = 0,
    raf = 0,
    moving = false,
    untap = null;
  let board = '',
    at = 0,
    wake = 0,
    slowOnce = false,
    left = WINDOW,
    open = false,
    from = null,
    order = [],
    notice = null;

  // ---------- measuring ----------
  /** Time what Hetu's page itself does as it draws: the cards that are part of it, together. */
  function tap() {
    const real = window.requestAnimationFrame;
    const timed = (fn) =>
      real.call(window, (t) => {
        const a = performance.now();
        try {
          fn(t);
        } finally {
          own += performance.now() - a;
        }
      });
    window.requestAnimationFrame = timed;
    return () => {
      if (window.requestAnimationFrame === timed) window.requestAnimationFrame = real;
    };
  }
  const real = window.requestAnimationFrame.bind(window);
  /** They move the board or something on it. What's pressed inside a custom card isn't seen here. */
  const stirs = (e) => {
    if (e.type === 'wheel' || e.buttons) moving = true;
  };
  const stir = (on) => {
    for (const type of ['pointermove', 'wheel'])
      window[on ? 'addEventListener' : 'removeEventListener'](type, stirs, { capture: true, passive: true });
  };
  function begin() {
    if (running) return;
    running = true;
    left = 1;
    seconds.length = 0;
    said.clear();
    untap = tap();
    stir(true);
    fresh();
    desk.watch((id, m) => {
      const f = loadOf(m);
      if (f) said.set(id, { ...f, at: performance.now() });
    });
    raf = real(frame);
  }
  function fresh() {
    frames = own = longest = 0;
    moving = false;
    before = since = performance.now();
  }
  function end() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    untap();
    stir(false);
    desk.watch(null);
  }
  function frame() {
    if (!running) return;
    raf = real(frame);
    const now = performance.now();
    if (now - before > 4000 || document.hidden) return fresh(); // the page was put away: nobody saw that second
    frames++;
    longest = Math.max(longest, now - before);
    before = now;
    if (now - since >= 1000) second(now);
  }
  const sum = (all, k) => all.reduce((n, x) => n + x[k], 0);
  const cardsNow = (now = performance.now()) =>
    [...said].filter(([, x]) => now - x.at < FRESH).map(([id, x]) => ({ id, ...x }));
  /** What goes on of other boards, in one figure, or null. They run in this page too, so they count. */
  const isBehind = (id) => !desk.cards().some((c) => c.id === id);
  const behindNow = () => {
    const all = cardsNow().filter((c) => isBehind(c.id));
    return all.length ? { work: sum(all, 'work'), canvases: sum(all, 'canvases') } : null;
  };
  function second(now) {
    const per = now - since,
      cards = cardsNow(now),
      heap = heapOf(
        performance.memory?.usedJSHeapSize || null,
        cards.map((c) => c.heap),
      );
    const canvases =
      [...document.querySelectorAll('canvas')].reduce((n, c) => n + c.width * c.height * 4, 0) + sum(cards, 'canvases');
    seconds.push({
      fps: (frames * 1000) / per,
      longest,
      own: (own * 1000) / per,
      work: (own * 1000) / per + sum(cards, 'work'),
      memory: canvases + (heap || 0),
      heap,
      canvases,
      moving,
    });
    if (seconds.length > SECONDS) seconds.shift();
    fresh();
    draw();
    judge();
  }

  // ---------- one notice for a board that takes a lot ----------
  const told = makeTold();
  /** Performance mode was never suggested in this browser, and could be. */
  const news = () => {
    const chance = desk.faster.chance();
    return !!chance && !told.said(chance);
  };
  const looks = (id) => desk.logs() || !told.has(id) || news();
  /** What to say of performance mode for a board that's heavy for this, or ''. */
  const chanceFor = (why) => (why === 'work' && helps(cardsNow().map((c) => c.work)) ? desk.faster.chance() : '');
  const wanted = () => desk.on() || open;
  function judge() {
    const known = told.has(board);
    if (!looks(board)) {
      if (!wanted()) end();
      return;
    }
    if (seconds.length < WINDOW || performance.now() - at < SETTLE || --left > 0) return;
    left = WINDOW;
    const last = seconds.slice(-WINDOW);
    let why = heavy(last);
    // Few frames for no reason that shows could be another program's doing, so that has to be so twice, with this window in use.
    if (why === 'slow') {
      const twice = slowOnce && document.hasFocus();
      slowOnce = true;
      if (!twice) why = '';
    } else slowOnce = false;
    if (why) slow.keep(why, last, around());
    const chance = chanceFor(why);
    if (why && (!known || (chance && news())) && !open && !document.querySelector('dialog[open], body > .trouble'))
      tell(why, last, chance);
    else if (!wanted() && !slowOnce) {
      end();
      later(known ? KEPT : AGAIN);
    }
  }
  /** What a line of the log needs besides its seconds. */
  const around = () => ({
    cards: cardsNow().filter((c) => !isBehind(c.id)),
    all: desk.cards(),
    behind: behindNow(),
    open: (performance.now() - at) / 1000,
  });
  function tell(why, last, chance) {
    told.add(board);
    if (chance) told.suggest(board, chance);
    const others = behindNow(),
      usual = (k) => middle(last.map((s) => s[k])),
      cards = [
        ...cardsNow()
          .filter((c) => !isBehind(c.id))
          .map((c) => ({ name: desk.name(c.id), work: c.work, canvases: c.canvases })),
        ...(others ? [{ name: BEHIND, ...others }] : []),
      ].toSorted((a, b) => b.work - a.work);
    const [what, todo] = noticeOf(
      why,
      { fps: usual('fps'), work: usual('work'), memory: usual('memory') },
      cards,
      !!others && (others.work >= 100 || others.canvases >= 100e6),
      !chance,
    );
    const faster = suggestion({ el }, chance, desk.faster.turn),
      see = el(
        'button',
        {
          type: 'button',
          class: 'dev-words',
          onclick: () => {
            show(null);
            away();
          },
        },
        'See its cards',
      );
    const mine = (notice = el(
      'div',
      { class: 'load-note card-fade', role: 'status' },
      icon('pulse'),
      el(
        'div',
        {},
        el('b', {}, what),
        el('p', {}, todo),
        faster?.text,
        el('div', { class: 'load-do' }, faster?.button, see),
      ),
      iconButton('close', 'Put this away', () => away()),
    ));
    document.body.append(mine);
    fleeting(mine, STAYS, () => {
      if (notice === mine) away();
    });
    if (!wanted()) {
      end();
      if (desk.logs()) later(KEPT);
    }
  }
  function away() {
    const n = notice;
    notice = null;
    if (n) {
      n.hidden = true;
      setTimeout(() => n.remove(), 300);
    }
  }
  function later(ms) {
    clearTimeout(wake);
    wake = setTimeout(() => (document.hidden ? later(AGAIN) : begin()), ms);
  }

  // ---------- the readout and its panel ----------
  const TELLS = !!performance.memory; // Chrome and Edge: what scripts hold
  const fps = el('b'),
    load = el('b'),
    mem = el('b');
  const chip = makeLoadChip(
      { el, icon, iconButton },
      { figures: [fps, load, mem], tells: TELLS, press: () => (open ? shut(true) : show(chip.see)) },
    ),
    { root, see } = chip;
  const TIPS = [
    ['Frames', 'How often Hetu’s page draws each second. Most screens can do 60.'],
    [
      'Load',
      'The part of each second that code takes to draw and to run its timers, in one processor core. Cards that work in a data part, sounds, web pages in cards and the graphics card aren’t in it.',
    ],
    TELLS
      ? [
          'Memory',
          'At least this much: what scripts hold, for all cards together, and the canvases on the board. Photos, videos, sounds and the graphics card come on top. No browser tells them.',
        ]
      : [
          'Canvases',
          'The memory of the canvases on the board, which cards draw in. This browser tells nothing about what else a page holds. Chrome and Edge also tell what scripts hold.',
        ],
  ];
  const rows = TIPS.map(([name, about], i) => {
    const big = el('b'),
      chart = el('div', { class: 'card-chart', role: 'img', style: { '--accent': 'var(--go)' } }),
      tip = el('span', { class: 'card-tip', id: `load-tip-${i}`, role: 'tooltip' }, about);
    return {
      name,
      big,
      chart,
      node: el(
        'div',
        { class: 'load-row' },
        el(
          'div',
          {},
          el(
            'span',
            { class: 'load-name' },
            name,
            el(
              'span',
              { class: 'card-info' },
              iconButton('info', `About ${name.toLowerCase()}`, undefined, {
                'aria-expanded': 'false',
                'aria-describedby': tip.id,
              }),
              tip,
            ),
          ),
          chart,
          big,
        ),
      ),
    };
  });
  const cardsList = el('ul', { class: 'load-cards' }),
    rest = el('p', { class: 'load-rest' }),
    mode = el('div', { class: 'load-mode', hidden: true });
  const store = makeBoardStore({ el, fill, icon, iconButton }, desk, (id) => {
    shut();
    desk.go(id);
  });
  const slow = makeSlow(
    { el, fill, icon, iconButton },
    { board: desk.board, name: desk.name, has: (id) => !isBehind(id), logs: desk.logs },
    { percent, megabytes },
  );
  const panel = el(
    'div',
    { class: 'spend load-panel', hidden: true, role: 'dialog', 'aria-label': 'Performance of this board' },
    el(
      'div',
      { class: 'spend-head' },
      el('h2', {}, 'Performance here'),
      iconButton('gear', 'Settings', () => {
        shut();
        desk.settings(root.hidden ? null : see);
      }),
      iconButton('close', 'Close', () => shut(true)),
    ),
    rows.map((r) => r.node),
    store.row,
    mode,
    el('h3', {}, 'Load of each card'),
    cardsList,
    rest,
    slow.root,
    store.list,
  );
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      shut(true);
    }
  });
  let made = new Map(); // card → its row

  const put = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  function draw() {
    const s = seconds.at(-1),
      says = s
        ? [String(Math.round(s.fps)), percent(s.work), `${TELLS ? '≥ ' : ''}${megabytes(s.memory)}`]
        : ['…', '…', '…'];
    [fps, load, mem].forEach((n, i) => put(n, says[i]));
    root.classList.toggle('high', !!heavy(seconds.slice(-WINDOW)));
    if (!open) return;
    [
      ['fps', 60, [30, 60]],
      ['work', 1000, [500, 1000]],
      ['memory', 100e6, []],
    ].forEach(([k, least, marks], i) => {
      const r = rows[i],
        all = seconds.map((x) => x[k]);
      put(r.big, says[i]);
      drawChart(r.chart, all, { from: 0, to: Math.max(least, ...all) * 1.1, marks, dot: true });
      r.chart.setAttribute('aria-label', `${r.name} in the last ${all.length} seconds: now ${says[i]}`);
    });
    drawCards(s);
  }
  /** The cards stay in the order they had when the panel opened, so nothing moves under a finger. */
  function drawCards(s) {
    const now = new Map(cardsNow().map((c) => [c.id, c])),
      all = desk.cards(),
      customs = all.filter((c) => c.kind === 'made').map((c) => c.id),
      apps = all.filter((c) => c.kind === 'app').length,
      owns = all.length - customs.length - apps;
    if (s) {
      for (const id of customs
        .filter((x) => !order.includes(x))
        .toSorted((a, b) => (now.get(b)?.work || 0) - (now.get(a)?.work || 0)))
        order.push(id);
    }
    order = order.filter((id) => customs.includes(id));
    const others = behindNow(),
      ids = s ? [...order, OWN, ...(others ? [BEHIND] : [])] : [],
      was = [...made.keys()];
    if (ids.join('\n') !== was.join('\n')) {
      made = new Map(ids.map((id) => [id, made.get(id) || row(id)]));
      fill(
        cardsList,
        [...made.values()].map((r) => r.node),
      );
    }
    for (const [id, r] of made) {
      const c = id === OWN ? { work: s.own, canvases: 0 } : id === BEHIND ? others : now.get(id);
      put(r.name, id === OWN || id === BEHIND ? id : desk.name(id));
      put(r.figure, c ? percent(c.work) : 'Not running');
      r.figure.classList.toggle('off', !c);
      r.bar.style.setProperty('--at', Math.min(1, (c?.work || 0) / 1000));
      const stored = id === OWN || id === BEHIND ? '' : desk.stored(id); // of the storage it was given
      put(
        r.small,
        [c?.canvases >= 1e6 ? `${megabytes(c.canvases)} of canvases` : '', stored].filter(Boolean).join('. '),
      );
      r.small.hidden = !r.small.textContent;
    }
    put(
      rest,
      [
        owns ? `Cards that are part of Hetu’s own page can’t be told apart.` : '',
        apps
          ? `${apps === 1 ? 'One card is a site' : `${apps} cards are sites`} of ${apps === 1 ? 'its' : 'their'} own, which Hetu can’t look into.`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
    rest.hidden = !rest.textContent;
  }
  function row(id) {
    const name = el('span'),
      figure = el('span', { class: 'figure' }),
      bar = el('span', { class: 'spend-bar', 'aria-hidden': 'true' }),
      small = el('small');
    const card = id !== OWN && id !== BEHIND,
      head = card
        ? el(
            'button',
            {
              type: 'button',
              class: 'load-card',
              title: 'Go to this card',
              onclick: () => {
                shut();
                desk.go(id);
              },
            },
            icon(desk.icon(id)),
            name,
          )
        : el('span', { class: 'load-card' }, icon(id === BEHIND ? 'keeps' : 'board'), name);
    return {
      name,
      figure,
      bar,
      small,
      node: el('li', { style: { '--accent': card ? desk.colour(id) : 'var(--dim)' } }, head, figure, bar, small),
    };
  }
  /** Settled as the panel opens, so nothing in it moves later. */
  function drawMode() {
    const chance = chanceFor(heavy(seconds.slice(-WINDOW))) || (told.suggested(board) ? desk.faster.chance() : ''),
      it = suggestion({ el }, chance, desk.faster.turn);
    mode.hidden = !it;
    fill(mode, it ? [it.text, it.button].filter(Boolean) : []);
  }
  function show(back) {
    from = back;
    open = true;
    order = [];
    made = new Map();
    drawMode();
    panel.hidden = false;
    see.setAttribute('aria-expanded', 'true');
    clearTimeout(wake);
    begin();
    draw();
    store.load();
    slow.load();
    chip.beside(panel);
    panel.querySelector('.spend-head button:last-child').focus({ preventScroll: true });
  }
  function shut(refocus = false) {
    if (!open) return;
    open = false;
    panel.hidden = true;
    see.setAttribute('aria-expanded', 'false');
    if (refocus && from?.isConnected && !from.hidden) from.focus({ preventScroll: true });
    if (!wanted()) {
      end();
      if (looks(board)) later(AGAIN);
    }
  }
  function moved() {
    const id = desk.board()?.id || '',
      other = id !== board;
    root.hidden = !desk.on();
    chip.place();
    if (other) {
      board = id;
      at = performance.now();
      slowOnce = false;
      left = 1;
      seconds.length = 0;
      said.clear();
      order = [];
      made = new Map();
      if (notice) away();
      if (open) {
        drawMode();
        store.load();
        slow.load();
      }
      if (running) {
        fresh();
        draw();
      }
    }
    if (wanted()) {
      clearTimeout(wake);
      begin();
    } else if (other || running) {
      end();
      clearTimeout(wake);
      if (id && looks(id)) later(SETTLE);
    }
  }
  watchMoves({ ...desk, opened: () => at }, begin, (doing, r) => slow.choppy(doing, r, around()));
  return { root, panel, moved, open: show, shut, hung: (ids) => slow.hung(ids, around()) };
}
