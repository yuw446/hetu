// A key in the link of what's shown to friends (src/friends/door.js): whoever has it gets in, until its owner takes it back, and nobody named by email loses their place to them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDoor } from '../../src/friends/door.js';
import { makeStreams } from '../../src/friends/streams.js';
import { E, MIRA, boot, until } from './boot.js';

const keyOf = (w) => new URL(w.friends.link(E, '', true).link).hash.slice('#key='.length);
const post = (w, path, body) =>
  fetch(`${w.base}/friends/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: w.base },
    body: JSON.stringify(body),
  });

test('the key opens it at once, without an email, and shows the same as a friend gets', async (t) => {
  const w = await boot(t);
  await w.begin({ people: [], key: true, cards: ['dialdial01', w.lamp.card] });
  assert.equal(w.mails.length, 0);
  const key = keyOf(w);
  assert.match(key, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  const g = await w.byKey(key);
  assert.equal((await g.get('board.js')).status, 200);
  assert.equal((await g.get('card/c1')).status, 200);
  assert.equal((await g.get('card/c2')).status, 404);
  assert.equal(await g.live(), 200);
  w.say({ cards: { dialdial01: { value: 0.25 }, [w.sign.card]: { hears: { words: { text: 'NOTSHOWN' } } } } });
  await until('the news', () => g.raw.includes('0.25'));
  for (const no of ['NOTSHOWN', 'Diary', 'Noticeboard', E, key]) assert.ok(!g.raw.includes(no), no);
  assert.deepEqual(w.friends.state(E).key, { watching: 1 });
  assert.equal((await g.point('c1', 'Look')).status, 403, 'nobody knows who they are');
  assert.match((await g.get('board.js')).text, /"points":false,"wishes":false,"watches":true/);
  assert.ok(!JSON.stringify(w.friends.state(E)).includes(key), 'it isn’t in how things stand');
  // Typed by hand, small and without its dashes.
  assert.equal((await post(w, 'knock', { key: key.toLowerCase().replaceAll('-', ' ') })).status, 200);
});

test('its page leads to the privacy notice, before anyone is in, and only while there is one', async (t) => {
  const page = async (w) => (await fetch(`${w.base}/friends/`)).text();
  assert.doesNotMatch(await page(await boot(t)), /privacy/);
  const details = {
    who: 'A',
    contact: 'a@example.com',
    place: 'B',
    age: '18',
    server: 'B',
    host: 'B',
    backups: 'B',
    law: 'B',
  };
  const w = await boot(t, { terms: { details } }),
    href = /<a class="privacy" href="([^"]+)" target="_blank" rel="noopener noreferrer">/.exec(await page(w))[1];
  assert.equal(new URL(href).pathname, '/privacy');
  assert.equal((await fetch(`${w.base}/privacy`)).status, 200);
});

test('without the tick there’s no key, and a wrong or empty one opens nothing', async (t) => {
  const w = await boot(t);
  await w.begin();
  assert.equal(w.friends.link(E, '', true).status, 404);
  assert.equal(w.friends.state(E).key, null);
  for (const key of ['', null, 0, '----', '0000-0000-0000', 'x'.repeat(43), {}, []])
    assert.equal((await post(w, 'knock', { key })).status, 404, JSON.stringify(key));
  // A friend's own link isn't a key either, and the other way round.
  assert.equal((await post(w, 'knock', { key: w.tokenOf(w.mails[0]) })).status, 404);
  await w.begin({ key: true });
  assert.equal((await w.friends.knock(keyOf(w))).status, 404);
  assert.equal((await w.friends.knock(`key=${keyOf(w)}`)).status, 404);
});

test('who came by the key alone can neither ask nor wish, and their page doesn’t offer it', async (t) => {
  const w = await boot(t);
  await w.begin({ key: true, wishes: true });
  const g = await w.byKey(keyOf(w)),
    mira = await w.enter(0);
  assert.match((await mira.get('board.js')).text, /"points":true,"wishes":true/);
  assert.match((await g.get('board.js')).text, /"points":false,"wishes":false/);
  assert.equal((await g.point('c1', 'here')).status, 403);
  assert.equal((await g.wish('c1', 'a wish')).status, 403);
  assert.equal((await mira.wish('c1', 'a wish')).status, 200);
});

test('taking it back closes the pages it opened at once, keeps the friends, and the next key is another', async (t) => {
  const w = await boot(t);
  await w.begin({ key: true });
  const mira = await w.enter(0),
    g = await w.byKey(keyOf(w)),
    old = keyOf(w);
  await mira.live();
  await g.live();
  await w.begin({ key: true });
  assert.equal(keyOf(w), old, 'an update keeps it');
  assert.equal((await g.get('board.js')).status, 200);
  const r = await w.call('/desk/api/friends/less', {
    method: 'POST',
    body: { key: false },
    headers: { origin: w.base },
  });
  assert.equal(r.status, 200, 'without a check');
  await until('it’s closed', () => g.closed);
  assert.match(g.raw, /"end":true/);
  assert.equal((await g.get('board.js')).status, 401);
  assert.equal((await post(w, 'knock', { key: old })).status, 404);
  assert.equal(mira.closed, false);
  assert.equal((await mira.get('board.js')).status, 200);
  assert.equal((await w.friends.offer(E, { board: w.board().id })).chosen.key, false);
  await w.begin({ key: true });
  assert.notEqual(keyOf(w), old);
  assert.equal((await g.get('board.js')).status, 401, 'who came by the old one stays out');
  // An update without the tick takes it back too.
  const next = keyOf(w);
  await w.begin({ key: false });
  assert.equal((await post(w, 'knock', { key: next })).status, 404);
});

test('it ends with what’s shown, and with the last who may watch', async (t) => {
  const w = await boot(t);
  await w.begin({ people: [], key: true });
  let key = keyOf(w);
  w.clock.at += 2 * 60 * 60_000 + 1;
  assert.equal((await post(w, 'knock', { key })).status, 404, 'also before the next look at the time');
  w.friends.tick();
  await w.begin({ people: [], key: true });
  key = keyOf(w);
  w.friends.stop(E);
  assert.equal((await post(w, 'knock', { key })).status, 404);
  await w.begin({ people: [], key: true });
  w.friends.less(E, { key: false });
  assert.equal(w.friends.state(E), null, 'nobody is left to show it to');
  await w.begin({ key: true });
  w.friends.less(E, { person: MIRA });
  assert.ok(w.friends.state(E), 'the key still opens it');
});

test('turning it on is part of what the check is for', async (t) => {
  const w = await boot(t);
  const seen = await w.friends.offer(E, w.what({ people: [] }));
  assert.equal((await w.friends.start(E, seen.chosen, seen.stamp, () => true)).status, 400, 'nobody could watch');
  const more = await w.friends.start(E, { ...seen.chosen, key: true }, seen.stamp, () => true);
  assert.equal(more.status, 409);
  const on = await w.friends.offer(E, w.what({ people: [], key: true }));
  const r = await w.call('/desk/api/friends/start', {
    method: 'POST',
    body: { what: on.chosen, stamp: on.stamp },
    headers: { origin: w.base },
  });
  assert.equal(r.status, 428, 'a check first');
  assert.equal(w.friends.state(E), null);
});

test('many by the key leave room for a friend, whose place they never take', async (t) => {
  const w = await boot(t);
  await w.begin({ key: true });
  const mira = await w.enter(0),
    key = keyOf(w),
    all = [];
  for (let i = 0; i < 8; i++) {
    all.push(await w.byKey(key));
    assert.equal(await all[i].live(), 200);
  }
  const ninth = await w.byKey(key);
  assert.equal(await ninth.live(), 429);
  assert.equal(await mira.live(), 200);
  for (let i = 0; i < 100; i++) assert.equal(w.friends.unlock(key).status, 200);
  assert.equal((await mira.get('board.js')).status, 200);
  assert.equal((await all[0].get('board.js')).status, 200, 'nor that of someone who’s watching');
  assert.equal((await ninth.get('board.js')).status, 401, 'the oldest who isn’t makes room');
});

test('a key opens the one it belongs to', () => {
  const shows = new Map(),
    door = makeDoor({ shows, origin: 'https://live.example', now: () => 1, send: async () => '' });
  for (const id of ['a', 'b']) {
    const s = { id, until: 9, key: '', people: new Map(), guests: new Map(), codes: [] };
    s.streams = makeStreams({ whole: () => ({}), now: () => 1 });
    shows.set(id, s);
  }
  assert.equal(door.unlock('').status, 404);
  door.makeKey(shows.get('b'));
  const { cookie } = door.unlock(shows.get('b').key);
  assert.equal(door.of(cookie).s.id, 'b');
});
