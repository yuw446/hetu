// The history of a board's notices (src/boards/notices.js): what the list behind "things to fix" showed, sent from here once each, with what they did about it.
// A line has ids, figures and words from fixed lists, never an error's words or a name out of the data.
import { api } from '../shared/api.js';
import { inShort, kindOfProblem } from '../custom/broken.js';
import { ownId } from './nest.js';

const SOON = 1000, // ms, so that what comes together goes together
  AGAIN = 30_000,
  MOST = 100, // in one message, and shown
  WAITING = 500;
const FIX = {
  key: 'its key wasn’t accepted',
  billing: 'no credit on the account',
  model: 'its model isn’t there',
  pictures: 'the pictures weren’t taken',
  size: 'too much was sent',
  declined: 'the company declined it',
  busy: 'the AI was too busy',
};
const some = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The lines of one cause (why.js), one for each of its cards. What only waits is none: nothing went wrong. A test that fails is kept with its card. */
export function linesOf(c) {
  if (c.kind === 'wait' || c.kind === 'test') return [];
  if (c.kind === 'code')
    return c.its.map((x) => ({ card: x.id, kind: 'code', ...what(x.problem), version: x.version || 0 }));
  if (c.kind === 'data')
    return c.its.map((x) => ({
      card: x.id,
      kind: 'data',
      from: ownId(x.from),
      version: x.version || 0,
      gone: x.d.gone.length,
      more: x.d.more.length,
      kinds: x.d.kinds.length,
    }));
  return c.its.map((x) => ({ card: x.id, kind: 'run', fix: x.fix || '', since: x.at || 0 }));
}
const what = (problem) => {
  const { kind, line } = kindOfProblem(problem);
  return { what: kind, line };
};
/** What makes a line the same again. The server's own is made of the same parts. */
const keyOf = (l) =>
  JSON.stringify([ownId(l.card), l.kind, l.what, l.line, l.version, l.from, l.gone, l.more, l.kinds, l.fix, l.since]);

/** A line in words. nameOf(id): a card's name, '' for one that's gone. */
export function wordsOf(l, nameOf) {
  const since = l.version ? ` (version ${l.version})` : '';
  if (l.kind === 'code') return `Its code had a problem: ${inShort({ kind: l.what, line: l.line })}${since}`;
  if (l.kind === 'data') {
    const parts = [
      l.kinds ? `${some(l.kinds, 'value')} of another kind` : '',
      l.gone ? `${some(l.gone, 'name')} gone` : '',
      l.more ? `${some(l.more, 'name')} new` : '',
    ].filter(Boolean);
    return `${nameOf(l.from) || 'A card that’s gone'} changed its data${parts.length ? `: ${parts.join(', ')}` : ''}${since}`;
  }
  return `Its run didn’t finish${FIX[l.fix] ? `: ${FIX[l.fix]}` : ''}`;
}
const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** The day of a time, as a heading: "Today", "Yesterday" or "Dec 24". */
export function dayOf(ms, now = Date.now()) {
  const d = new Date(ms),
    before = new Date(now);
  if (d.toDateString() === before.toDateString()) return 'Today';
  before.setDate(before.getDate() - 1);
  return d.toDateString() === before.toDateString()
    ? 'Yesterday'
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
/** What became of it. still: it's on the board now. */
export function became(l, still, now = Date.now()) {
  if (!l.done) return still ? 'Still there' : 'Not there any more';
  const day = dayOf(l.done, now),
    at = time(l.done);
  const when =
    day !== dayOf(l.first, now)
      ? `, ${day === 'Yesterday' || day === 'Today' ? day.toLowerCase() : day}, ${at}`
      : at === time(l.first)
        ? ''
        : `, ${at}`;
  return `${l.kind === 'data' ? 'You said it’s fine' : 'You put it away'}${when}`;
}
/** The lines as they're shown: { cards, says, became, day, at }, where one change that reached several cards in the same minute is one. */
export function groupsOf(lines, nameOf, isNow, now = Date.now()) {
  const found = new Map();
  for (const l of lines) {
    const x = {
        says: wordsOf(l, nameOf),
        became: became(l, isNow(l), now),
        day: dayOf(l.first, now),
        at: time(l.first),
      },
      key = JSON.stringify([x, l.kind, l.from, l.what, l.line, l.version]);
    if (l.kind !== 'run' && found.has(key)) found.get(key).cards.push(l.card);
    else found.set(l.kind === 'run' ? found.size : key, { cards: [l.card], ...x });
  }
  return [...found.values()];
}

/** desk: { board(card): the id of the board it's on, open(): the open board's id, logs(): this person's notices are kept }. */
export function makeNoticeLog({ el, fill }, desk) {
  const told = new Set(), // what this page said already
    waiting = new Map(); // key → { board, line }
  let timer = 0,
    sending = null,
    now = new Set();
  const addressOf = (board) => `/desk/api/boards/${encodeURIComponent(board)}/notices`;
  function put(all, done) {
    if (!desk.logs()) return;
    for (const line of all) {
      const key = keyOf(line),
        board = desk.board(line.card);
      if (!board || (!done && told.has(key))) continue;
      told.add(key);
      waiting.set(key, { board, line: { ...line, card: ownId(line.card), ...(done ? { done } : {}) } });
    }
    for (const key of [...waiting.keys()].slice(0, -WAITING)) waiting.delete(key);
    if (waiting.size && !timer) timer = setTimeout(send, SOON);
  }
  /** Send what waits. What doesn't get through goes again later. */
  async function send() {
    clearTimeout(timer);
    timer = 0;
    if (sending) await sending;
    if (!waiting.size) return;
    let again = false;
    sending = (async () => {
      for (const [board, all] of Map.groupBy([...waiting], ([, x]) => x.board))
        for (let i = 0; i < all.length; i += MOST) {
          const some = all.slice(i, i + MOST);
          const r = await api(addressOf(board), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ notices: some.map(([, x]) => x.line) }),
          }).catch(() => null);
          if (!r || r.status >= 500 || r.status === 429) again = true;
          else for (const [key, x] of some) if (waiting.get(key) === x) waiting.delete(key);
        }
    })();
    await sending;
    sending = null;
    if (again) timer ||= setTimeout(send, AGAIN);
  }
  const settled = new Map(); // board → { at: what S.settled was when it was read, keys: what was settled there, on any device }
  let reading = null;
  /** Read what was settled on other devices for these causes' boards, if that's news. Answers a promise while it's read, or null when it's known. */
  function readSettled(causes, at) {
    if (!desk.logs()) return null;
    const boards = new Set(causes.flatMap(linesOf).map((l) => desk.board(l.card))),
      ask = [...boards].filter((b) => b && settled.get(b)?.at !== at);
    if (!ask.length) return null;
    return (reading ||= Promise.all(
      ask.map(async (b) => {
        const r = await api(addressOf(b))
          .then((x) => (x.ok ? x.json() : null))
          .catch(() => null);
        const keys = r ? r.notices.filter((l) => l.done).map(keyOf) : settled.get(b)?.keys || [];
        settled.set(b, { at, keys: new Set(keys) }); // one that failed is read again once something else is settled
      }),
    ).finally(() => {
      reading = null;
    }));
  }
  /** Whether each of a cause's lines was settled, on any device. One without lines, such as a test, never is. */
  function isSettled(c) {
    const lines = linesOf(c);
    return lines.length > 0 && lines.every((l) => settled.get(desk.board(l.card))?.keys.has(keyOf(l)));
  }
  /** The board's history as a list. chip(id): a button that goes to a card, or null for one that's gone. nameOf(id): its name or ''. */
  async function view(root, { chip, nameOf }) {
    fill(root, el('p', { class: 'spend-all' }, 'Looking…'));
    const board = desk.open();
    await send();
    const r = await api(addressOf(board))
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null);
    if (!root.isConnected) return;
    if (!r)
      return fill(
        root,
        el('p', { class: 'spend-all' }, 'The history can’t be reached just now. Try again in a moment.'),
      );
    if (!r.notices.length)
      return fill(root, el('p', { class: 'spend-all' }, 'Nothing yet. What cards say here is kept for 90 days.'));
    const all = groupsOf(r.notices.slice(0, MOST), nameOf, (l) => !l.done && now.has(keyOf(l)));
    fill(
      root,
      [...Map.groupBy(all, (x) => x.day)].map(([day, some]) =>
        el(
          'section',
          { class: 'wrong-part', 'aria-label': day },
          el('h3', {}, day),
          el(
            'ul',
            { class: 'wrong-list wrong-log' },
            some.map((x) =>
              el(
                'li',
                {},
                el(
                  'div',
                  { class: 'wrong-cards' },
                  x.cards.map((id) => chip(id) || el('span', { class: 'spend-all' }, 'A card that’s gone')),
                ),
                el('small', {}, x.at),
                el('div', { class: 'wrong-say' }, el('p', {}, x.says), el('small', {}, x.became)),
              ),
            ),
          ),
        ),
      ),
      el(
        'p',
        { class: 'spend-all wrong-kept' },
        r.notices.length > MOST ? `And ${r.notices.length - MOST} earlier.` : 'Kept for 90 days.',
      ),
    );
  }
  return {
    /** What the list has now. */
    shows(causes) {
      const lines = causes.flatMap(linesOf);
      now = new Set(lines.map(keyOf));
      put(lines);
    },
    /** They said it's fine, or put it away. */
    settled: (causes) => causes.forEach((c) => put(linesOf(c), c.kind === 'data' ? 'fine' : 'away')),
    readSettled,
    isSettled,
    view,
  };
}
