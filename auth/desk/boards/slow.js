// When this board ran slow: the lines Hetu keeps beside it (src/boards/slow-log.js), sent from here as boardload.js notices, and shown in "Performance here".
// A line has figures, ids and which kind of device, never what's on a card. An AI that's connected reads the same lines when it's asked about the board.
import { api } from '../shared/api.js';
import { placeHere } from '../custom/broken.js';

export const KEPT = 600_000; // ms between two lines about one board
const MOST = 8, // cards in a line
  SHOWN = 6; // lines in the panel
const middle = (all) => all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)];
/**
 * A line of the log from the seconds that were looked at. seconds: [{ fps, longest, own, work, memory, heap, moving }]. cards: their last figures, [{ id, work, draw,
 * draws, longest, canvases }]. runs: how many of each kind of card. behind: what boards in the background take, or null. open: seconds since the board was opened.
 * move: for a choppy move, what it was and what its frames went to (moves.js), { doing, late, layout, code }.
 */
export function lineFor(why, seconds, { cards, runs, behind, open, move }, on = globalThis) {
  const usual = (k) => middle(seconds.map((s) => s[k] || 0));
  return {
    why,
    at: placeHere(on.navigator),
    moving: seconds.filter((s) => s.moving).length * 2 >= seconds.length,
    open: Math.round(open),
    fps: usual('fps'),
    longest: Math.max(...seconds.map((s) => s.longest || 0)),
    work: usual('work'),
    own: usual('own'),
    memory: usual('memory'),
    told: seconds.some((s) => s.heap),
    screen: { w: on.innerWidth, h: on.innerHeight, ratio: on.devicePixelRatio },
    cores: on.navigator?.hardwareConcurrency || 0,
    runs,
    behind,
    ...(move || {}),
    cards: cards
      .toSorted((a, b) => (why === 'memory' ? b.canvases - a.canvases : b.work - a.work))
      .slice(0, MOST)
      .map(({ id, work, draw, draws, longest, canvases }) => ({ id, work, draw, draws, longest, canvases })),
  };
}

const day = (ms, now) => {
  const d = new Date(ms),
    clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString()
    ? `today, ${clock}`
    : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${clock}`;
};
const TITLES = {
  work: ['pulse', 'Its cards’ code took a lot'],
  memory: ['disk', 'It held much memory'],
  slow: ['clock', 'Few frames, not from its code'],
  hung: ['stop', 'Cards stopped answering'],
  drag: ['clock', 'Dragging was choppy'],
  pan: ['clock', 'Moving the view was choppy'],
  zoom: ['clock', 'Zooming was choppy'],
};
/** What most of a choppy move went to, where the browser tells and it's a good part of it. */
const wentTo = ({ layout, code }, percent) =>
  Math.max(layout ?? 0, code ?? 0) < 250
    ? ''
    : layout >= code
      ? `Drawing the page took ${percent(layout)} of the time`
      : `Hetu’s own code took ${percent(code)} of the time`;
/** A line in words: { icon, title, figure, says }. name(id): a card's name, '' for one that's gone. percent, megabytes: as in the panel. */
export function wordsOf(l, name, { percent, megabytes }, now = Date.now()) {
  const [icon, title] = TITLES[l.doing || l.why],
    figure = {
      work: percent(l.worst.work),
      memory: megabytes(l.worst.memory),
      slow: `${l.worst.fps} fps`,
      move: `${l.worst.fps} fps`,
      hung: '',
    }[l.why],
    share = (c) =>
      l.why === 'memory'
        ? c.canvases >= 1e6 && megabytes(c.canvases)
        : ['work', 'move'].includes(l.why) && c.work >= 50 && percent(c.work);
  const most = l.cards
    .filter((c) => l.why === 'hung' || share(c))
    .slice(0, 3)
    .map((c) => `${name(c.id) || 'a card that’s gone'}${l.why === 'hung' ? '' : ` (${share(c)})`}`);
  return {
    icon,
    title,
    figure,
    says: [
      l.why === 'move' ? wentTo(l, percent) : '',
      most.length ? `${{ hung: 'One of', move: 'Cards at work' }[l.why] || 'Most'}: ${most.join(', ')}` : '',
      `${l.device}, ${l.browser}${l.moving && l.why !== 'move' ? ', while you moved something' : ''}`,
      l.n > 1 ? `${l.n} times, last ${day(l.last, now)}` : `Once, ${day(l.last, now)}`,
    ]
      .filter(Boolean)
      .join('. '),
  };
}

/**
 * desk: { board(), name(id), has(id): it's on the open board, logs(): this person's slow times are kept }. words: { percent, megabytes }.
 * Answers { root, load(), keep(why, seconds, around), choppy(doing, what moves.js says, around), hung(ids, around) }. around: { cards: figures of the open board's custom cards, all: its cards with their
 * kind, behind, open }.
 */
export function makeSlow({ el, fill, icon, iconButton }, desk, words) {
  const rows = el('ul', { class: 'load-cards' }),
    note = el('p', { class: 'load-rest' }),
    tip = el(
      'span',
      { class: 'card-tip', id: 'load-tip-slow', role: 'tooltip' },
      'Hetu keeps figures and which cards took part, never what’s on them, for 30 days. AIs you connected can read this when they look into a slow board. It isn’t in a board you share or export.',
    ),
    bin = iconButton('trash', 'Empty this list', empty),
    root = el(
      'div',
      { class: 'load-slow', hidden: true },
      el(
        'h3',
        {},
        el(
          'span',
          { class: 'load-name' },
          'When it ran slow',
          el(
            'span',
            { class: 'card-info' },
            iconButton('info', 'About this list', undefined, { 'aria-expanded': 'false', 'aria-describedby': tip.id }),
            tip,
          ),
        ),
        bin,
      ),
      rows,
      note,
    );
  const at = (id) => `/desk/api/boards/${encodeURIComponent(id)}/slow`;
  function show(lines) {
    fill(
      rows,
      lines.slice(0, SHOWN).map((l) => {
        const w = wordsOf(l, (id) => (desk.has(id) ? desk.name(id) : ''), words);
        return el(
          'li',
          { style: { '--accent': 'var(--dim)' } },
          el('span', { class: 'load-card' }, icon(w.icon), el('span', {}, w.title)),
          el('span', { class: 'figure' }, w.figure),
          el('small', {}, w.says),
        );
      }),
    );
    bin.hidden = !lines.length;
    const more = lines.length - SHOWN;
    note.hidden = lines.length > 0 && more <= 0;
    note.textContent = more > 0 ? `And ${more} earlier.` : 'Not in the last 30 days, as far as an open page noticed.';
    root.hidden = false;
  }
  let asked = 0;
  async function ask(options) {
    const id = desk.board()?.id,
      mine = ++asked;
    if (!id) return;
    const r = await api(at(id), options)
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null);
    if (mine !== asked) return; // another board is open by now
    if (r?.lines) return show(r.lines);
    if (options) {
      note.textContent = 'That didn’t work. Try again in a moment.';
      note.hidden = false;
    }
  }
  function load() {
    root.hidden = true;
    if (desk.logs()) ask();
  }
  function empty() {
    return ask({ method: 'DELETE' });
  }
  /** Send a line, and show it if the list is open. Nothing waits for it, and one that doesn't get through is let go. */
  const send = (board, line) =>
    void api(at(board), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(line),
    })
      .then(() => root.isConnected && root.offsetParent && ask())
      .catch(() => {});
  const runsOf = (cards, all) => {
    const count = (kind) => all.filter((c) => c.kind === kind).length;
    return { custom: cards.length || count('made'), sites: count('app'), hetu: count('own') }; // the ones that answered, or where none was asked, all
  };
  let last = { board: '', at: 0 };
  function keep(why, seconds, { cards, all, behind, open }) {
    const board = desk.board()?.id,
      now = performance.now();
    if (!board || !desk.logs() || (last.board === board && now - last.at < KEPT)) return;
    last = { board, at: now };
    send(board, lineFor(why, seconds, { cards, runs: runsOf(cards, all), behind, open }));
  }
  const moves = new Map(); // board and kind of move → when its last line went
  /** A move on the board was choppy (moves.js). */
  function choppy(doing, { fps, longest, late, layout, code }, { cards, all, behind, open }) {
    const board = desk.board()?.id,
      key = `${board} ${doing}`,
      now = performance.now();
    if (!board || !desk.logs() || now - (moves.get(key) ?? -KEPT) < KEPT) return;
    moves.set(key, now);
    const move = { doing, late, layout, code };
    send(
      board,
      lineFor('move', [{ fps, longest, moving: true }], { cards, runs: runsOf(cards, all), behind, open, move }),
    );
  }
  /** Custom cards stopped answering (made.js). Nothing was measured: a card that hangs says nothing. */
  function hung(ids, { open }) {
    const cards = ids.filter((id) => desk.has(id)).map((id) => ({ id, work: 0, canvases: 0 })),
      board = desk.board()?.id;
    if (cards.length && board && desk.logs())
      send(board, lineFor('hung', [{}], { cards, runs: {}, behind: null, open }));
  }
  return { root, load, keep, choppy, hung };
}
