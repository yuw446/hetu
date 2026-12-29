// A desk with a board that can stay shared, two people with an account here, and one without: for the tests of src/friends/stays.js.
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { makeLastTime } from '../../src/friends/last-time.js';
import { makeShows } from '../../src/friends/shows.js';
import { makeStays } from '../../src/friends/stays.js';
import { makeVisitors } from '../../src/friends/visitors.js';
import { makeWriting } from '../../src/friends/writing.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { makePieces } from '../pieces.js';

export const E = 'fran@example.com',
  MIRA = 'mira@example.com',
  NOA = 'noa@example.com',
  DAY = 24 * 3600_000,
  HIDDEN = 'Bluebeard-hidden';
const T = { name: 'words', type: 'text', label: 'Words' };

export async function boot(t, { results } = {}) {
  let at, w;
  const owners = new Set([E]),
    mails = [],
    told = [],
    clock = { at: Date.now() },
    now = () => clock.at,
    pieces = makePieces(),
    day = pieces.store.createNote(E, { text: '# Day 1\n\nThe bell rings.', by: 'Fran' }),
    diary = pieces.store.createNote(E, { text: `# Diary\n\n${HIDDEN}`, by: 'Fran' }),
    get = async (e, id) => (pieces.store.get(e, id) ? (await pieces.call(e, id, 'get')).note : null);
  let again, left;
  w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    friends: ({ db, desk, made, auth, base, visitorWishes: wishes, histories, shownOn }) => {
      auth.sharing.admit(E, MIRA, 'hetu', []);
      auth.sharing.admit(E, NOA, 'hetu', []);
      const site = makeSite({ db, desk, made, host: 'hetu.example.com', readNote: get, may: () => true }),
        levels = Object.fromEntries(
          ['ofPerson', 'stamp', 'set', 'state', 'ended', 'takeBack'].map((k) => [k, (...a) => w.boardPeople[k](...a)]),
        );
      left = wishes;
      again = () => {
        const visitors = makeVisitors({ db, desk, now }),
          mail = async (to, subject, text) => (mails.push({ to, subject, text }), ''),
          engine = (stays = null) =>
            makeShows({
              ...{
                desk,
                made,
                wishes,
                now,
                levels,
                stays,
                last: makeLastTime({ db, desk, now }),
                shown: stays ? undefined : histories.opened.note,
                boards: site.boards,
                origin: `${base}/friends`,
                send: mail,
              },
              writing: makeWriting({
                ...{ host: 'hetu.example.com', boards: site.boards, visitors, waits: !!stays, now },
                ...{ readNote: get, editNote: pieces.call },
              }),
              newNote: async (e) => pieces.store.createNote(e, { text: '# Untitled note\n', by: 'Fran' }).id,
              binNote: async (e, id) => void pieces.store.toBin(e, id),
              may: (e) => owners.has(e),
              ...(results ? { results } : {}),
            });
        at = makeStays({
          ...{ db, desk, engine, live: engine(), sharing: auth.sharing, visitors, levels, mail, now },
          may: (e) => owners.has(e),
          ...{ home: 'https://hetu.example.com', tell: (x) => told.push(x) },
          shown: histories.opened.note,
        });
      };
      again();
      shownOn.of = (e) => at.shownBoards(e);
      return new Proxy({}, { get: (_, k) => at[k] });
    },
  });
  t.after(() => {
    at.stop(E);
    for (const x of at.stays.list(E)) at.stays.change(E, x.id, { do: 'end' });
  });
  await w.call('/login?rd=/');
  const r = w.made.tool(E, 'artifact_make', { name: 'Lamp', code: '<main></main>', inlets: [T], outlets: [] });
  w.made.went(E, r.artifact, 1, 'ran');
  const id = w.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === r.card)).id,
    board = () => w.desk.list(E).find((b) => b.id === id),
    pane = (x) => board().layout.panes.find((p) => p.id === x),
    change = (fn) => {
      const b = board(),
        layout = structuredClone(b.layout);
      fn(layout);
      const got = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
      assert.equal(got.status, 200, got.error);
    },
    box = { x: 0, w: 360, h: 288 };
  change((l) =>
    l.panes.push(
      { id: 'daynote001', app: 'note', piece: day.id, title: 'Day 1', y: 400, ...box },
      { id: 'diarynote1', app: 'note', piece: diary.id, title: HIDDEN, y: 800, ...box },
      { id: 'dialdial01', app: 'slider', name: 'Dial', value: 0.2, ...box, y: 1600, h: 120 },
    ),
  );
  const what = {
    ...{ board: id, cards: ['daynote001', 'dialdial01', r.card], writes: ['daynote001'] },
    ...{ by: 'Fran', title: 'Our story', people: [MIRA], stays: true },
  };
  const start = async (more = {}) => {
    const seen = await at.offer(E, { ...what, ...more });
    if (!seen.stamp) return seen;
    return at.start(E, seen.chosen, seen.stamp, () => true);
  };
  const share = () => at.stays.list(E)[0];
  /** As their own Hetu opens it. still: whether they're signed in there. */
  const enter = async (who, still = () => true) => {
    const got = at.stays.enter(who, share().id, still),
      guest = { raw: '', status: got.status };
    if (got.status !== 200) return guest;
    guest.token = got.link.split('#')[1];
    guest.post = async (path, body) => {
      const a = await fetch(`${w.base}/friends/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: w.base, cookie: guest.cookie || '' },
          body: JSON.stringify(body),
        }),
        text = await a.text();
      guest.raw += text;
      const c = a.headers.getSetCookie()[0];
      if (c) guest.cookie = c.split(';')[0];
      return { status: a.status, ...JSON.parse(text) };
    };
    guest.get = async (path) => {
      const a = await fetch(`${w.base}/friends/${path}`, { headers: { cookie: guest.cookie || '' } }),
        text = await a.text();
      guest.raw += text;
      return { status: a.status, text };
    };
    guest.do = (...steps) => guest.post('do', { steps });
    guest.open = async () => {
      const x = await guest.get('room');
      if (x.status === 200) guest.room = JSON.parse(x.text);
      return x.status;
    };
    guest.id = (name) => guest.room.board.panes.find((p) => p.name === name || p.app === name).id;
    guest.knock = await guest.post('knock', { token: guest.token });
    if (guest.knock.in) await guest.open();
    return guest;
  };
  const restart = async () => {
    for (const s of [at]) s.stays.list(E); // what was there stays in the database only
    again();
    await at.stays.open();
  };
  clock.at = Date.now() + 1000; // after they were invited
  Object.defineProperty(w, 'friends', { get: () => at });
  return Object.assign(w, {
    ...{
      clock,
      pieces,
      day,
      lamp: r,
      id,
      board,
      pane,
      change,
      start,
      share,
      enter,
      restart,
      mails,
      told,
      what,
      owners,
      left, // the wishes friends left
    },
  });
}
