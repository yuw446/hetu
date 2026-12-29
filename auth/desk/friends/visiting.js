// The desk as the page of somebody who works together on a board of someone else's (src/friends/room.js). makeVisiting() answers what the desk asks of /desk/api, as boards/local.js does for the open
// board, but from what the host's Hetu sent: one board, the words of its notes, and what its custom cards had saved.
//   - A save of the board is held against the board as it was, and goes on as small steps (steps.js), which the host's Hetu lets through or not. What comes back is the board as it is; the desk takes
//     it in as it does a change from another device.
//   - Nothing is kept in this browser, and nothing else is asked of anyone: any other request is answered "not here".
import { migrate } from '../boards/layout.js';
import { makeGiven } from '../boards/given.js';
import { came } from './came.js';
import { followCaret } from './my-caret.js';
import { showOf, stepsFrom, unlike } from './steps.js';
import { makeTheirNotes } from './their-notes.js';

const BOARD = 'with',
  GO = 60; // steps in one go
const answer = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => n.toString(16).padStart(2, '0')).join('');

/** What the page wants to hear of: say(text), look() when the board or a card is new, fresh(note) when a note is, over(why) when it's ended, room(about) as it stands. */
const page = { say() {}, look() {}, fresh() {}, over() {}, room() {} };
export const hello = (on) => {
  Object.assign(page, on);
  if (now.room) page.room(now.room);
  if (now.over) page.over(now.why);
};
const now = { room: null, over: false };

async function post(at, body) {
  try {
    const r = await fetch(at, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, show: now.room?.show }),
      signal: AbortSignal.timeout(15_000),
    });
    return { ...(await r.json().catch(() => ({}))), status: r.status };
  } catch {
    return { status: 0, error: 'You seem to be offline.' };
  }
}

export async function makeVisiting() {
  const r = await fetch('room');
  if (!r.ok) {
    location.replace('./');
    return () => answer(503, {});
  }
  const room = (now.room = await r.json()),
    { can } = room;
  came.take(room.shown, true);
  let theirs = room.board, // as the host's Hetu sent it last
    layout = migrate(theirs), // as the desk has it, at this version
    version = 1,
    busy = 0,
    saved = Object.fromEntries(
      room.made.map((m) => [m.card, { state: m.saved, kind: '', called: '', outs: {}, turn: 0, at: 0 }]),
    );
  const notes = makeTheirNotes({
    notes: room.notes,
    post,
    by: room.by,
    fresh: (id) => page.fresh(id),
    say: (t) => page.say(t),
    nameOf: (card) => theirs.panes.find((p) => p.id === card)?.name,
  });
  const caret = followCaret(notes.caret);
  const board = () => ({ id: BOARD, name: room.title, position: 0, version, layout });

  /** The board as it is there, with what this page alone knows of its cards. */
  const truth = () => showOf(theirs, layout, { can, piece: notes.idOf });
  /** The desk hears of it, where it differs from what it has. */
  function settle() {
    if (busy) return;
    const is = truth();
    if (!unlike(is, layout, can)) return;
    layout = migrate(is);
    version++;
    page.look();
  }
  function take(b) {
    if (b && b.n >= theirs.n) theirs = b;
    settle();
  }

  async function save(b) {
    if (Number(b.version) !== version) return answer(409, { board: board() });
    const steps = stepsFrom(layout, b.layout, can),
      no = steps.filter((x) => x.no).map((x) => x.no),
      go = steps.filter((x) => !x.no).map(({ note, ...x }) => x);
    busy++;
    try {
      for (let i = 0; i < go.length; i += GO) {
        const got = await post('do', { steps: go.slice(i, i + GO) });
        if (!got.status || got.status >= 500 || got.status === 429) return answer(503, { error: got.error });
        if (got.board?.n >= theirs.n) theirs = got.board;
        no.push(...(got.refused || (got.error ? [got.error] : [])));
      }
      for (const x of steps) if (x.note && theirs.panes.some((p) => p.id === x.card)) notes.placed(x.note, x.card);
      layout = migrate(b.layout);
      version++;
      return answer(200, { board: board() });
    } finally {
      busy--;
      // After the desk has read the answer: then what's different there comes in like any other change.
      setTimeout(settle);
      if (no.length) page.say(no[0]);
    }
  }

  // ---------- what comes in ----------
  const live = new EventSource(`live?show=${encodeURIComponent(room.show)}`);
  function over(why = '') {
    live.close();
    now.over = true;
    now.why = why;
    caret.end();
    notes.end();
    page.over(why);
  }
  live.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.end) return over();
    if (m.again || (m.turn && m.turn !== room.turn)) return location.reload();
    if (m.shown) came.take(m.shown);
    if (m.notes) notes.take(m.notes);
    if (m.board) take(m.board);
    if (m.may) page.room(Object.assign(room, { may: m.may }));
  };
  live.onerror = async () => {
    if (now.over || live.readyState !== EventSource.CLOSED) return;
    const me = await fetch('me').then(
      (x) => x.json(),
      () => null,
    );
    if (me && !me.in) over();
    else if (me && me.show !== room.show)
      over('You opened another board in this browser since. Open this one again from Shared with me.');
    else if (me?.full) page.say(String(me.full));
    else setTimeout(() => now.over || location.reload(), 5000);
  };
  addEventListener('pagehide', () => notes.end());

  const cards = () =>
    room.made.map((m) => {
      const p = theirs.panes.find((x) => x.id === m.card) || {};
      return {
        ...{
          id: m.id,
          name: m.name,
          version: 1,
          edition: '1',
          hosts: [],
          heavy: false,
          words: '',
          howto: '',
          kind: 'part',
        },
        ...{ ports: p.ports || { in: [], out: [] }, saves: m.saves, icon: p.icon, colour: p.colour },
      };
    });
  return async (path, { method = 'GET', body } = {}) => {
    const { pathname: at } = new URL(path, 'http://here'),
      b = body ? JSON.parse(body) : {},
      // What a custom card keeps stays in this page: here everybody tries it by themselves.
      given = makeGiven({
        ...{ hetu: { boards: [], cards: cards() }, newId, now: Date.now, answer },
        save: (doc, says) => {
          saved = doc.made;
          return answer(200, says);
        },
      });
    if (at === '/desk/api/state')
      return answer(200, {
        ...{
          email: '',
          apps: [],
          boards: [board()],
          settings: { dev: false, canDev: false },
          notes: true,
          ai: true,
          adds: can.adds,
        },
        ...{ keys: false, owner: false, made: given.list(), ours: {}, given: [], beside: [], connectors: [] },
      });
    if (at === '/desk/api/changes') return answer(200, { boards: [{ id: BOARD, version }], ...given.versions() });
    if (at === `/desk/api/boards/${BOARD}` && method === 'PUT')
      return now.over ? answer(403, { error: 'This has ended.' }) : save(b);
    const [, note, act] = /^\/desk\/api\/notes(?:\/([\w-]{1,80})(?:\/(\w+))?)?$/.exec(at) || [];
    if (note || at === '/desk/api/notes') {
      const { status, ...says } = act ? { status: 403, error: 'That isn’t here.' } : await notes.ask(note, method, b);
      return answer(status, says);
    }
    return (
      given.ask({ boards: [board()], given: {}, made: saved }, at, method, b) ||
      answer(404, { error: 'That isn’t here.' })
    );
  };
}
