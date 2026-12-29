// A board with cards to show to friends, for the tests beside this file, and a friend's way in.
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { makeShows } from '../../src/friends/shows.js';
import { makeLooks } from '../../src/boards/looks.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

export const E = 'fran@example.com',
  MIRA = 'mira@example.com';
const T = { name: 'words', type: 'text', label: 'Words' },
  N = { name: 'level', type: 'number', label: 'Level' },
  O = { name: 'said', type: 'text', label: 'Said' };
export const CODE = "<main></main><script>hetu.on('words', () => {});</script>";
export const MINUTE = 60_000,
  PAGE = 'a'.repeat(24);

/** A board: Dial (a slider) → Lamp → Sign, and Diary (a note, plugged in later). */
export async function boot(t, { results, ...more } = {}) {
  let friends, looks;
  const mails = [],
    clock = { at: Date.now(), may: true };
  const w = await bootAuth(t, {
    ...more,
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    friends: ({ db, desk, made, auth, base, visitorWishes }) => {
      const site = makeSite({ db, desk, made, host: 'hetu.example.com', readNote: async () => null, may: () => true });
      looks = makeLooks({ db, desk, now: () => clock.at });
      return (friends = makeShows({
        desk,
        made,
        looks,
        wishes: visitorWishes,
        boards: site.boards,
        origin: `${base}/friends`,
        send: async (to, subject, text) => (mails.push({ to, subject, text }), ''),
        may: (e) => clock.may && auth.isOwner(e),
        now: () => clock.at,
        ...(results ? { results } : {}),
      }));
    },
  });
  t.after(() => friends.stop(E)); // an open page would keep the server from closing
  await w.call('/login?rd=/');
  const make = (name, inlets, outlets) => {
    const r = w.made.tool(E, 'artifact_make', { name, code: CODE, inlets, outlets });
    assert.ok(r.card, JSON.stringify(r));
    w.made.went(E, r.artifact, 1, 'ran');
    return r;
  };
  const lamp = make('Lamp', [T, N], [O]),
    sign = make('Noticeboard', [T], []),
    board = () => w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === lamp.card));
  const change = (fn) => {
    const b = board(),
      layout = structuredClone(b.layout);
    fn(layout);
    const r = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
    assert.equal(r.status, 200, r.error);
  };
  change((l) => {
    l.panes.push(
      { id: 'dialdial01', app: 'slider', name: 'Dial', value: 0.5, x: 0, y: 900, w: 288, h: 168 },
      { id: 'p-0123456789abcdef', app: 'note', piece: 'a1'.repeat(8), title: 'Diary', x: 0, y: 1300, w: 360, h: 288 },
    );
    l.cables.push(
      { from: 'dialdial01', out: 'level', to: lamp.card, in: 'level' },
      { from: lamp.card, out: 'said', to: sign.card, in: 'words' },
    );
  });
  const what = (more = {}) => ({
    board: board().id,
    cards: ['dialdial01', lamp.card, sign.card],
    title: 'The lamp',
    by: 'Fran',
    people: [MIRA],
    hours: 2,
    ...more,
  });
  const begin = async (more, still = () => true) => {
    const seen = await friends.offer(E, what(more));
    assert.ok(seen.stamp, JSON.stringify(seen));
    const r = await friends.start(E, seen.chosen, seen.stamp, still);
    assert.equal(r.status, 200, JSON.stringify(r));
    assert.equal(friends.lead(E, PAGE).status, 200);
    return r;
  };
  const tokenOf = (m) => /#([\w-]+)/.exec(m.text)[1],
    codeOf = (m) => /code is (\d{6})/.exec(m.text)[1];
  const post = (path, body, headers = {}) =>
    fetch(`${w.base}/friends/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: w.base, ...headers },
      body: JSON.stringify(body),
    });
  /** Get in as a friend does, over HTTP: { get(path), raw: all bytes they got }. */
  const enter = async (n = mails.length - 1) => {
    const token = tokenOf(mails[n]);
    assert.equal((await post('knock', { token })).status, 200);
    return inside(await post('enter', { token, code: codeOf(mails.at(-1)) }));
  };
  const byKey = async (key) => inside(await post('knock', { key }));
  const inside = (r) => {
    assert.equal(r.status, 200);
    const said = r.headers.getSetCookie()[0];
    assert.match(said, /^hetu_show=[\w-]{43}; Path=\/friends; HttpOnly; SameSite=Strict/);
    const cookie = said.split(';')[0],
      guest = { raw: '', cookie, closed: false };
    guest.get = async (path) => {
      const a = await fetch(`${w.base}/friends/${path}`, { headers: { cookie } });
      const text = await a.text();
      guest.raw += text;
      return { status: a.status, text, headers: a.headers };
    };
    const sends = async (path, body) => {
      const a = await post(path, body, { cookie });
      return { status: a.status, ...(await a.json()) };
    };
    guest.point = (card, why) => sends('point', { card, why });
    guest.wish = (card, words) => sends('wish', { card, words });
    guest.reply = (request, words) => sends('wish', { request, words });
    guest.live = async () => {
      const a = await fetch(`${w.base}/friends/live`, { headers: { cookie } });
      if (a.status !== 200) return a.status;
      (async () => {
        const d = new TextDecoder();
        try {
          for await (const x of a.body) guest.raw += d.decode(x);
        } catch {}
        guest.closed = true;
      })();
      return 200;
    };
    return guest;
  };
  const say = (m) => friends.say(E, { page: PAGE, version: board().version, ...m });
  return Object.assign(w, {
    friends,
    looks,
    mails,
    clock,
    lamp,
    sign,
    board,
    change,
    what,
    begin,
    enter,
    byKey,
    say,
    tokenOf,
    codeOf,
  });
}
export const until = async (what, is) => {
  for (let i = 0; i < 100; i++) {
    if (is()) return;
    await new Promise((r) => {
      setTimeout(r, 20);
    });
  }
  assert.fail(`never: ${what}`);
};
