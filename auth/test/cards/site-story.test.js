// The story of a website (src/cards/site-story.js): each page that went online, what it changed, going back to one, and when they're gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { GONE, KEEP } from '../../src/cards/site-story.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  V = { name: 'video', type: 'video', label: 'Picture' },
  T = { name: 'words', type: 'text', label: 'Words' },
  CODE = `<main id="view"></main><script>hetu.send('video', 1);</script>`,
  PICTURE = `data:image/jpeg;base64,/9j/${'A'.repeat(40)}`;

async function boot(t, aliases = []) {
  let clock = Date.UTC(2026, 11, 27);
  const make = (db, desk, made, auth) =>
    makeSite({ db, desk, made, host: 'hetu.example.com', aliases, now: () => clock, may: (e) => auth.isOwner(e) });
  let site, again;
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    site: ({ db, desk, made, auth }) => {
      again = () => make(db, desk, made, auth);
      w0.db = db;
      return (site = again());
    },
  });
  await w.call('/login?rd=/');
  const card = (name, inlets, cords = []) => {
      const r = w.made.tool(E, 'artifact_make', { name, code: CODE, inlets, outlets: [V], cords });
      assert.ok(r.card, JSON.stringify(r));
      w.made.went(E, r.artifact, 1, 'ran');
      return r;
    },
    letters = card('Letters', [T]),
    tube = card('Tube', [V], [{ from: letters.card, out: 'video', to: 'this', in: 'video' }]);
  const set = (state, id = letters.card) => w.made.keep(E, id, { state: JSON.stringify(state) }),
    update = async (picture = '', also = '') => {
      const r = await site.look(E, tube.card, 'tube', also);
      const done = await site.online(E, tube.card, 'tube', r.hash, picture, also);
      assert.equal(done.status, 200, done.error);
    },
    list = () => site.story.list(E, { card: tube.card });
  return Object.assign(w, {
    site,
    db: w0.db,
    again,
    letters,
    tube,
    set,
    update,
    list,
    one: (n) => site.story.one(E, 'tube', n),
    wait: (ms) => (clock += ms),
    ask: (p, body, method = 'POST') => w.call(p, { method, body, headers: { origin: w.base } }),
  });
}
const w0 = {};

test('each update is kept with its picture and what it changed, and going back brings the very same page', async (t) => {
  const w = await boot(t);
  assert.deepEqual([w.list().name, w.list().pages], ['', []]);
  w.set({ size: 1 });
  await w.update(PICTURE);
  const first = w.site.page('tube').page;
  w.wait(1000);
  w.set({ size: 2 });
  await w.update();
  let l = w.list();
  assert.deepEqual(
    l.pages.map((x) => [x.n, x.how, !!x.now, x.brief]),
    [
      [2, 'update', true, { cards: [{ card: w.letters.card, name: 'Letters', kind: 'changed' }], also: [] }],
      [1, 'online', false, null],
    ],
  );
  assert.ok(!JSON.stringify(l).includes(E));
  const two = w.one(2);
  assert.deepEqual(two.changes.cards[0].saved, { was: { size: 1 }, now: { size: 2 } });
  const one = w.one(1);
  assert.equal(one.picture, PICTURE);
  assert.ok(!('changes' in one), 'nothing before it');

  assert.equal(w.site.story.back(E, 'tube', 1, two.hash).status, 409, 'not the page the window showed');
  assert.equal(w.site.story.back('ann@example.com', 'tube', 1, one.hash).status, 403);
  assert.equal(w.site.story.back(E, 'tube', 2, two.hash).status, 409, 'it’s online already');
  assert.equal(w.site.story.back(E, 'tube', 9, one.hash).status, 404);
  assert.equal(w.site.story.back(E, 'tube', 1, one.hash).status, 200);
  assert.equal(w.site.page('tube').page, first);
  l = w.list();
  assert.deepEqual(
    l.pages.map((x) => [x.n, x.how, x.back]),
    [
      [3, 'back', 1],
      [2, 'update', 0],
      [1, 'online', 0],
    ],
  );
  assert.equal(w.one(3).picture, PICTURE);
  assert.deepEqual(w.one(3).changes.cards[0].saved, { was: { size: 2 }, now: { size: 1 } });
  // The board has what it had, so the next look says what an update would change.
  const look = await w.site.look(E, w.tube.card, 'tube');
  assert.deepEqual(look.changes.cards[0].saved, { was: { size: 1 }, now: { size: 2 } });
  await w.update();
  assert.equal(w.list().pages.length, 4);
});

test('a second address stays through going back, and changing only that is no new page', async (t) => {
  const w = await boot(t, ['tube.example.com', 'other.example.com']);
  w.set({ size: 1 });
  await w.update('', 'tube.example.com');
  await w.update('', 'other.example.com');
  assert.equal(w.list().pages.length, 1);
  w.set({ size: 2 });
  await w.update('', 'other.example.com');
  const seen = w.one(1).hash;
  await w.update('', '');
  assert.equal(w.site.story.back(E, 'tube', 1, seen).status, 409, 'the addresses aren’t those the window showed');
  assert.equal(w.site.story.back(E, 'tube', 1, w.one(1).hash).status, 200);
  assert.equal(w.site.pageAt('other.example.com'), null);
  w.set({ size: 1 });
  const same = await w.site.look(E, w.tube.card, 'tube');
  assert.equal(same.hash, same.live.hash, 'the board is as the page is: nothing to update');
});

test('taken offline they stay 30 days, and one can go online again from there; then they’re gone', async (t) => {
  const w = await boot(t);
  await w.update();
  w.site.offline('tube');
  let l = w.list();
  assert.deepEqual([l.name, l.online, l.pages.length, !!l.pages[0].now], ['tube', false, 1, false]);
  assert.ok(l.until);
  w.wait(GONE - 1);
  assert.equal(w.site.story.back(E, 'tube', 1, w.one(1).hash).status, 200);
  assert.ok(w.site.page('tube'));
  l = w.list();
  assert.deepEqual([l.online, l.until, l.pages.map((x) => x.how)], [true, undefined, ['back', 'online']]);
  w.wait(GONE * 2);
  w.site.story.tidy();
  assert.equal(w.list().pages.length, 2, 'while it’s online they stay');
  w.site.offline('tube');
  w.wait(GONE);
  w.site.story.tidy();
  assert.equal(w.list().pages.length, 0);
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM desk_site_story').get().n, 0);
});

test('one can be deleted, but not the one that’s online, and only the newest stay', async (t) => {
  const w = await boot(t);
  for (let i = 0; i < KEEP + 3; i++) {
    w.set({ size: i });
    await w.update();
  }
  const ns = () => w.list().pages.map((x) => x.n);
  assert.deepEqual([ns().length, ns()[0], ns().at(-1)], [KEEP, KEEP + 3, 4]);
  assert.equal(w.site.story.forget(E, 'tube', KEEP + 3).status, 409);
  assert.equal(w.site.story.forget(E, 'tube', 10).pages.length, KEEP - 1);
  assert.equal(w.site.story.forget(E, 'tube', 10).status, 404);
  assert.deepEqual(
    w.one(11).changes.cards[0].saved,
    { was: { size: 8 }, now: { size: 10 } },
    'beside the one before it that’s kept',
  );
});

test('a page from before there were stories is where one begins', async (t) => {
  const w = await boot(t);
  w.set({ size: 1 });
  await w.update();
  w.db.exec('DELETE FROM desk_site_story');
  w.db.exec("UPDATE desk_site SET parts = ''");
  w.set({ size: 2 });
  await w.update();
  assert.deepEqual(
    w.list().pages.map((x) => x.how),
    ['update', 'began'],
  );
  assert.deepEqual(w.one(2).changes.cards.find((c) => c.saved)?.saved, { was: { size: 1 }, now: { size: 2 } });
});

test('over the desk: only the owner, and going back asks for the fresh check', async (t) => {
  const w = await boot(t);
  w.set({ size: 1 });
  await w.update();
  w.set({ size: 2 });
  await w.update();
  const get = (q) => w.call(`/desk/api/site/story?${q}`);
  const l = await get(`card=${w.tube.card}`);
  assert.equal(l.status, 200);
  const one = await get('name=tube&n=1');
  assert.equal(one.status, 200);
  assert.equal((await get('name=tube&n=0')).status, 400);
  assert.equal((await get('name=../x')).status, 400);
  const { hash } = await one.json(),
    back = await w.ask('/desk/api/site/story/back', { name: 'tube', n: 1, hash });
  assert.notEqual(back.status, 200, 'not without the check');
  assert.equal(w.list().pages.length, 2);
  assert.equal((await w.ask('/desk/api/site/story?name=tube&n=1', undefined, 'DELETE')).status, 200);
  assert.equal(w.list().pages.length, 1);
});

test('before going back it says which of the page’s cards a publish would refuse by now', async (t) => {
  const w = await boot(t);
  w.set({ size: 1 });
  await w.update();
  w.set({ size: 2 });
  await w.update();
  assert.deepEqual(w.one(1).closed, { marked: [], reached: [] });
  w.desk.locks.set(E, [w.letters.card], true);
  assert.deepEqual(
    w.one(1).closed,
    { marked: ['Letters'], reached: ['Tube'] },
    'what it gives reached the card after it',
  );
  assert.equal(w.site.story.back(E, 'tube', 1, w.one(1).hash).status, 200, 'it’s still the owner’s to press');
});
