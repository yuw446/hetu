// One picture of a File card's .blend, rendered on the owner's Mac: Hetu's side (src/cards/rendered.js). The Go one's side is in client-go/still_test.go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { E, OFFERS, blend, job, setUp, until } from './opened-with.js';

/** The start of a JPEG that says it's this large, which is all that Hetu reads of one. */
const jpeg = (w, h, size = 400) => {
  const b = Buffer.alloc(size, 7);
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255]).copy(b);
  return b;
};
const STILL = { engine: 'still', id: 'blender', name: 'Blender' };
async function mac(t, more = {}) {
  const s = setUp(t, { abilities: ['model', 'open', 'render'], offers: [...OFFERS, STILL], ...more }),
    r = s.o.renders,
    fileOf = (id) => /\/desk\/files\/([0-9a-f]{16})/.exec(s.store.get(E, id).content)[1],
    mine = async (name = 'River Chart.blend', b = blend('one')) => {
      const c = await s.card(name, b);
      assert.equal(r.own(E, fileOf(c.id)).status, 200);
      return c;
    },
    of = (id) => s.o.of(E, id, 'a.blend', fileOf(id)).render,
    start = (id) => r.start(E, { note: id, to: `${s.id}/blender` });
  /** Press Render, say yes there, and send this back. */
  const go = async (id, b = jpeg(960, 540)) => {
    const x = await start(id);
    assert.equal(x.status, 200, x.error);
    const j = x.render.job;
    s.say(j, { took: true });
    s.say(j, { asks: true });
    s.say(j, { begins: true });
    assert.equal(of(id).now.state, 'rendering');
    s.say(j, { text: b.toString('base64') });
    s.say(j, { done: true });
    await until(() => !['asking', 'rendering'].includes(of(id).now.state));
    return of(id).now;
  };
  return { ...s, r, fileOf, mine, of, start, go, openIt: s.go };
}

test('a press renders one picture, which becomes a note, and the next one its next version', async (t) => {
  const s = await mac(t),
    first = blend('one'),
    card = await s.mine('River Chart.blend', first);
  assert.deepEqual(s.of(card.id), { to: [{ id: `${s.id}/blender`, name: 'Blender on Mac' }], now: null });
  const x = await s.start(card.id),
    j = x.render.job;
  assert.equal(x.render.state, 'asking');
  assert.equal(job(s).engine, 'still');
  assert.equal((await s.o.give({ id: 'pc-other', email: E }, j)).status, 404, 'another computer gets nothing');
  assert.deepEqual(Object.keys(job(s).request), ['name', 'size', 'sum'], 'nothing else goes to the Mac');
  s.say(j, { took: true });
  s.say(j, { asks: true });
  s.say(j, { begins: true });
  assert.ok(Buffer.from(await (await s.o.give(s.row, j)).arrayBuffer()).equals(first));
  assert.equal((await s.o.give(s.row, j)).status, 404, 'only once');
  assert.equal(s.o.awaits(s.row, j).status, 404, 'and it can’t save over the card');
  const one = jpeg(960, 540);
  s.say(j, { text: one.toString('base64').slice(0, 200) });
  s.say(j, { text: one.toString('base64').slice(200) });
  s.say(j, { done: true });
  await until(() => s.of(card.id).now.state === 'done');
  const now = s.of(card.id).now;
  assert.equal(now.name, 'River Chart render.jpg');
  assert.ok(s.now(now.picture).equals(one));
  assert.equal(now.placed, false);
  assert.equal(s.r.place('friend@example.com', j).status, 409);
  assert.equal(s.r.place(E, j).status, 200);
  assert.equal(s.r.place(E, j).status, 409, 'one page shows it');
  assert.equal(s.store.get(E, card.id).version, 1, 'the .blend is as it was');

  const again = await s.go(card.id, jpeg(1920, 1080));
  assert.equal(again.picture, now.picture);
  assert.equal(s.store.get(E, now.picture).version, 2);
  s.store.saveNote(E, now.picture, { text: '# Mine\n\nwords' });
  assert.notEqual((await s.go(card.id)).picture, now.picture, 'what its owner made of it stays');
  assert.ok(!JSON.stringify(s.log).includes('River'), 'the log has no file names');
});

test('only a file its owner picked is rendered, and what came back from Blender of it', async (t) => {
  const s = await mac(t),
    strange = await s.card('strange.blend', blend('x'));
  assert.equal(s.of(strange.id).why, 'other');
  assert.equal((await s.start(strange.id)).status, 403);
  // A save from Blender keeps what was hostile in it.
  let j = await s.openIt(strange.id);
  await s.send(j, blend('saved'));
  assert.equal(s.of(strange.id).why, 'other');
  const card = await s.mine();
  j = await s.openIt(card.id);
  await s.send(j, blend('two'));
  await s.send(j, blend('three'));
  assert.equal(s.of(card.id).why, undefined);
  assert.equal(s.r.own(E, 'x').status, 400);
  // Someone else's word counts for nobody else.
  s.r.own('friend@example.com', s.fileOf(strange.id));
  assert.equal(s.of(strange.id).why, 'other');
  // An agent puts another file into the note.
  s.store.saveNote(E, card.id, { text: s.store.get(E, strange.id).content });
  assert.equal((await s.start(card.id)).status, 403);
});

test('a private card’s file isn’t rendered, and marking it ends what goes on', async (t) => {
  const shut = new Set(),
    s = await mac(t, { closed: (e, note) => shut.has(note) }),
    card = await s.mine();
  const x = await s.start(card.id);
  s.o.marked(E, [card.id]);
  assert.match(s.of(card.id).now.problem, /marked as sensitive/);
  assert.deepEqual(s.down.at(-1), { type: 'stop', job: x.render.job });
  const y = await s.start(card.id),
    j = y.render.job;
  s.say(j, { took: true });
  s.say(j, { begins: true });
  shut.add(card.id);
  s.say(j, { text: jpeg(9, 9).toString('base64') });
  s.say(j, { done: true });
  await until(() => s.of(card.id).now.state === 'ended');
  assert.equal(s.of(card.id).why, 'closed');
  assert.equal((await s.start(card.id)).status, 403);
});

test('what isn’t such a picture isn’t kept', async (t) => {
  const s = await mac(t),
    card = await s.mine();
  for (const b of [
    Buffer.from('<svg>'.repeat(99)),
    jpeg(3841, 10),
    jpeg(10, 0),
    Buffer.from('89504e470d0a1a0a', 'hex'),
  ]) {
    const now = await s.go(card.id, b);
    assert.equal(now.state, 'ended');
    assert.match(now.problem, /isn’t a picture/);
  }
  const x = await s.start(card.id);
  s.say(x.render.job, { took: true });
  s.say(x.render.job, { begins: true });
  s.say(x.render.job, { text: 'A'.repeat(3_000_001) });
  await until(() => s.of(card.id).now.state === 'ended');
  assert.match(s.of(card.id).now.problem, /too big/);
});

test('one at a time, 20 an hour, and it can be stopped or refused', async (t) => {
  const s = await mac(t),
    card = await s.mine(),
    other = await s.mine('b.blend');
  const x = await s.start(card.id);
  assert.equal((await s.start(other.id)).status, 409);
  assert.equal(s.r.stop('friend@example.com', x.render.job).status, 404);
  assert.equal(s.r.stop(E, x.render.job).render.state, 'ended');
  assert.deepEqual(s.down.at(-1), { type: 'stop', job: x.render.job });
  assert.equal((await s.o.give(s.row, x.render.job)).status, 404);
  const y = await s.start(card.id);
  s.say(y.render.job, { took: true });
  s.say(y.render.job, { error: 'Nobody at that computer said yes.' });
  await until(() => s.of(card.id).now.state === 'ended');
  assert.equal(s.of(card.id).now.problem, 'Nobody at that computer said yes.');
  for (let i = 0; i < 18; i++) s.r.stop(E, (await s.start(card.id)).render.job);
  assert.equal((await s.start(card.id)).status, 429);
  s.clock.at += 3600_001;
  const z = await s.start(card.id);
  assert.equal(z.status, 200);
  assert.match(s.make().of(E, card.id, 'a.blend', s.fileOf(card.id)).render.now.problem, /restarted/);
});

test('why it can’t be rendered: the Mac may not yet, its Blender is old, or it’s away', async (t) => {
  const s = await mac(t, { offers: OFFERS }),
    card = await s.mine();
  assert.equal(s.of(card.id).why, 'pair');
  s.c.offer(s.row, { offers: [...OFFERS, { ...STILL, on: false }] });
  assert.equal(s.of(card.id).why, 'old');
  assert.equal(s.c.list(E, 'model').length, 0, 'it isn’t among the models');
  assert.deepEqual(s.c.tools(E), [], 'nor among what an AI may use');
  const less = await mac(t, { abilities: ['model', 'open'] });
  assert.deepEqual(less.c.list(E, 'still'), [], 'without the ability it isn’t offered');
});
