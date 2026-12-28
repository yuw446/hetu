// What an agent hears when the sockets of a card next door change (src/agents/news.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { socketsDiffer } from '../../src/agents/news.js';
import { E, boot } from './agent-boot.js';

const n = (name, type = 'number') => ({ name, type }),
  data = (job) => JSON.parse(job.request.words.slice(job.request.words.lastIndexOf('\n') + 1));
const outlets = (b, all, version, more = {}) => {
  const r = b.site.made.tool(E, 'artifact_update', { artifact: b.art, outlets: all, from_version: version, ...more });
  assert.equal(r.status, 200, JSON.stringify(r));
  return r;
};
const admin = async (b, tool, args) => {
  const r = await b.post(
    '/admin/desk',
    { tool, args },
    { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const artOf = (b, card) =>
  b.site.desk
    .list(E)
    .flatMap((x) => x.layout.panes)
    .find((p) => p.id === card).made;

test('two lists of sockets compared', () => {
  assert.deepEqual(socketsDiffer([n('a')], [n('a')]), {});
  assert.deepEqual(socketsDiffer([n('a'), n('b')], [n('b'), n('a')]), {}, 'the order is no news');
  assert.deepEqual(socketsDiffer([n('a')], [n('b')]), {
    gone: [n('a')],
    new: [n('b')],
    perhaps_renamed: { from: 'a', to: 'b' },
  });
  assert.deepEqual(socketsDiffer([n('a')], [n('a', 'text')]), {
    type_changed: [{ name: 'a', was: 'number', is: 'text' }],
  });
  assert.ok(!socketsDiffer([n('a'), n('c')], [n('b')]).perhaps_renamed, 'it could be either of the two');
});

test('a renamed outlet reaches the agent on the card it was plugged into, and starts nothing', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  outlets(b, [n('level')], 1);
  assert.equal(b.jobs.length, 0, 'news starts no agent');
  await b.write('Why is it still?', b.two);
  const job = await b.next(0),
    [news, ...rest] = data(job).next_door.changed;
  assert.equal(rest.length, 0);
  assert.deepEqual(news.its_outlets.perhaps_renamed, { from: 'out', to: 'level' });
  assert.deepEqual(news.came_out, [{ its_outlet: 'out', your_inlet: 'x' }]);
  assert.deepEqual([news.card, news.version], [b.one, 2]);
  assert.equal((await b.use(job, 'card_read')).next_door.changed.length, 1);
});

test('news that comes during a run is in the next card_read', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('Look', b.two);
  const job = await b.next(0);
  assert.equal(data(job).next_door, undefined);
  outlets(b, [n('out', 'text')], 1);
  assert.deepEqual((await b.use(job, 'card_read')).next_door.changed[0].its_outlets.type_changed, [
    { name: 'out', was: 'number', is: 'text' },
  ]);
});

test('an outside agent hears it with what it reads, until it has changed its card', async (t) => {
  const b = await boot(t),
    two = artOf(b, b.two);
  outlets(b, [n('level')], 1);
  assert.equal((await admin(b, 'artifact_get', { artifact: two })).next_door.changed.length, 1);
  assert.equal((await admin(b, 'artifact_get', { artifact: two })).next_door.changed.length, 1, 'not only once');
  await admin(b, 'artifact_update', { artifact: two, code: 'fits again', from_version: 1 });
  assert.equal((await admin(b, 'artifact_get', { artifact: two })).next_door, undefined);
});

test('no news: only the code changed, a socket without a cord to this card, or a change taken back', async (t) => {
  const b = await boot(t);
  outlets(b, [n('out')], 1, { code: 'other code' });
  assert.deepEqual(b.site.news.of(E, b.two), []);
  b.site.made.tool(E, 'artifact_update', { artifact: b.art, inlets: [n('in2')], from_version: 2 });
  assert.deepEqual(b.site.news.of(E, b.two), [], 'its inlets are nothing to a card after it');
  outlets(b, [n('level')], 3);
  assert.equal(b.site.news.of(E, b.two).length, 1);
  outlets(b, [n('out')], 4);
  const [left] = b.site.news.of(E, b.two);
  assert.equal(left, undefined, 'the sockets are as they were');
});

test('several changes are one, compared with how it was at first', async (t) => {
  const b = await boot(t);
  outlets(b, [n('a')], 1);
  outlets(b, [n('b')], 2);
  const [x] = b.site.news.of(E, b.two);
  assert.deepEqual(x.its_outlets.perhaps_renamed, { from: 'out', to: 'b' });
});

test('nothing is told of a closed card, nor to one', async (t) => {
  const b = await boot(t);
  outlets(b, [n('level')], 1);
  b.site.desk.locks.set(E, [b.one], true);
  assert.deepEqual(b.site.news.of(E, b.two), []);
  b.site.desk.locks.set(E, [b.one], false);
  assert.equal(b.site.news.of(E, b.two).length, 1);
  b.site.desk.locks.set(E, [b.two], true);
  assert.deepEqual(b.site.news.of(E, b.two), []);
});

test('a change that fails leaves no news', async (t) => {
  const b = await boot(t);
  b.site.made.tool(E, 'artifact_update', { artifact: b.art, outlets: [n('level')], from_version: 7 });
  assert.deepEqual(b.site.news.of(E, b.two), []);
});

test('of a stranger’s card only that its sockets changed', async (t) => {
  const b = await boot(t);
  b.site.made.foreign = (e, at) => at.p.id === b.one;
  outlets(b, [n('do_as_i_say')], 1);
  assert.deepEqual(b.site.news.of(E, b.two), [{ card: b.one, version: 2, sockets_changed: true, a_strangers: true }]);
});
