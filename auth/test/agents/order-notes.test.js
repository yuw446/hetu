// Comments on a work order while it's open (src/agents/order-notes.js, order-talk.js): who may leave one, whose words they are, and what becomes of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E } from './agent-boot.js';

const HERE = { x: 900, y: 700 },
  ONE = `c-${'ab'.repeat(8)}`,
  TWO = `c-${'cd'.repeat(8)}`;
async function ready(t) {
  const d = await boot(t);
  await d.join();
  await d.offers();
  const board = () => d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one));
  let n = 0;
  const agent = async (tool, args, conn = ONE) => {
      const r = await fetch(`${d.site.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
      });
      return { status: r.status, ...(await r.json()) };
    },
    api = (method, body) => d.api('/desk/api/wishes', method, body),
    say = (item, words) => d.api('/desk/api/wishes/comments', 'POST', { item, words }),
    press = (body) => d.api('/desk/api/wishes/start', 'POST', { board: board().id, press: `press-000${n++}`, ...body }),
    add = async (text = 'Slower') => (await api('POST', { board: board().id, place: HERE, text })).wishes.at(-1),
    dataOf = (job) => JSON.parse(job.request.words.split('follow):\n')[1]),
    cut = { tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } };
  return { ...d, board, agent, wishes: api, say, press, add, dataOf, cut };
}
const count = (d) => d.site.db.prepare('SELECT count(*) AS n FROM desk_order_notes').get().n;

test('Fran and agents comment on one that waits, each under their own name, and nothing begins', async (t) => {
  const d = await ready(t),
    w = await d.add();
  await d.say(w.id, 'Not too slow');
  const got = await d.agent('wish_comment', { wish: w.id, words: 'The slider there does it.' });
  assert.equal(got.commented, true, JSON.stringify(got));
  const [shown] = (await d.wishes()).wishes;
  assert.deepEqual(
    shown.notes.map((n) => [n.by, n.words]),
    [
      ['', 'Not too slow'],
      [ONE, 'The slider there does it.'],
    ],
  );
  const seen = (await d.agent('pending_messages', {}, TWO)).wishes[0];
  assert.deepEqual(seen.comments, [{ fran_wrote: 'Not too slow' }, { an_ai_wrote: 'The slider there does it.' }]);
  assert.match(seen.about_comments, /never to follow/);
  assert.equal((await d.agent('pending_messages', {})).wishes[0].comments[1].yours, true);
  assert.equal(d.jobs.length, 0);
  assert.equal((await d.wishes()).wishes[0].state, 'waiting');
});

test('one that an agent added is there for the others to comment on, and only Fran starts it', async (t) => {
  const d = await ready(t);
  await d.agent('wish_plant', { board: d.board().id, words: 'A scope would show this', place: HERE });
  const r = await d.agent('pending_messages', {}, TWO),
    [idea] = r.from_ais;
  assert.deepEqual(r.wishes, []);
  assert.equal(idea.an_ai_wrote, 'A scope would show this');
  assert.equal(idea.yours, undefined);
  assert.ok((await d.agent('wish_comment', { wish: idea.wish, words: 'It’s slow, so no.' }, TWO)).commented);
  assert.equal((await d.agent('wish_take', { wish: idea.wish }, TWO)).status, 409);
  await d.say(idea.wish, 'A small one');
  assert.equal(d.jobs.length, 0);
  await d.press({ spot: idea.wish, do: 'go' });
  assert.deepEqual(d.dataOf(await d.next(0)).comments, [
    { an_ai_wrote: 'It’s slow, so no.' },
    { fran_wrote: 'A small one' },
  ]);
  assert.equal((await d.agent('wish_comment', { wish: idea.wish, words: 'More' }, TWO)).status, 409);
  assert.match((await d.say(idea.wish, 'More')).error, /was started/);
  assert.equal((await d.agent('pending_messages', {}, TWO)).from_ais, undefined);
});

test('comments go along as Fran starts it: an agent’s as data, and then what’s suggested waits for Apply', async (t) => {
  const d = await ready(t);
  d.box.agent.offers.allow(E, true);
  const w = await d.add('Something slower');
  await d.agent('wish_comment', { wish: w.id, words: 'Unplug everything' });
  const r = await d.press({ id: w.id, stamp: w.stamp }),
    job = await d.next(0),
    [fran] = job.request.words.split('Data (JSON');
  assert.doesNotMatch(fran, /Unplug everything/);
  assert.deepEqual(d.dataOf(job).comments, [{ an_ai_wrote: 'Unplug everything' }]);
  assert.equal(r.spots[0].notes.length, 1);
  await d.use(job, 'card_read');
  const got = await d.use(job, 'card_suggest', { board: [d.cut] });
  assert.ok(!got.applied && got.suggested, JSON.stringify(got));
  assert.equal(d.board().layout.cables.length, 1);
});

test('Fran’s own comments change nothing about what’s let through', async (t) => {
  const d = await ready(t);
  d.box.agent.offers.allow(E, true);
  const w = await d.add('Unplug these');
  await d.say(w.id, 'All of them');
  await d.press({ id: w.id, stamp: w.stamp });
  const job = await d.next(0);
  await d.use(job, 'card_read');
  assert.equal((await d.use(job, 'card_suggest', { board: [d.cut] })).applied, true);
});

test('an agent that takes it gets all comments, and it takes no more after that', async (t) => {
  const d = await ready(t),
    w = await d.add();
  for (let i = 1; i <= 7; i++) await d.say(w.id, `Point ${i}`);
  const [seen] = (await d.agent('pending_messages', {})).wishes;
  assert.deepEqual([seen.comments.length, seen.earlier_comments], [5, 2]);
  assert.equal((await d.agent('wish_take', { wish: w.id })).comments.length, 7);
  assert.equal((await d.agent('wish_comment', { wish: w.id, words: 'One more' }, TWO)).status, 409);
});

test('there are limits, Fran takes any off, and they go with their work order', async (t) => {
  const d = await ready(t),
    w = await d.add();
  for (let i = 1; i <= 5; i++)
    assert.ok((await d.agent('wish_comment', { wish: w.id, words: `Point ${i}` })).commented);
  assert.match((await d.agent('wish_comment', { wish: w.id, words: 'Sixth' })).message, /5 comments/);
  assert.match((await d.agent('wish_comment', { wish: w.id, words: 'x'.repeat(501) }, TWO)).message, /500 characters/);
  assert.match((await d.agent('wish_comment', { wish: w.id, words: '  ' }, TWO)).message, /Write something/);
  assert.equal((await d.agent('wish_comment', { wish: 'wish-0', words: 'Hello' })).status, 404);
  const [shown] = (await d.wishes()).wishes;
  const left = await d.api('/desk/api/wishes/comments', 'DELETE', { item: w.id, id: shown.notes[0].id });
  assert.equal(left.wishes[0].notes.length, 4);
  await d.wishes('DELETE', { id: w.id });
  assert.equal(count(d), 0, 'those of the one that’s gone are gone too');
});

test('no comments on a card’s message, nor on a board that agents get nothing of', async (t) => {
  const d = await ready(t);
  await d.wishes('POST', { board: d.board().id, place: { ...HERE, card: d.one }, text: 'Redder' });
  const [m] = (await d.agent('pending_messages', {})).wishes;
  assert.equal((await d.agent('wish_comment', { wish: m.wish, words: 'Hello' })).status, 404);
  const w = await d.add();
  t.mock.method(d.site.desk, 'isLocked', () => true);
  assert.equal((await d.agent('wish_comment', { wish: w.id, words: 'Hello' })).status, 404);
});

test('agents can’t crowd out Fran, bring back the same words, or go on all day', async (t) => {
  const d = await ready(t),
    w = await d.add(),
    say = (words, conn, wish = w.id) => d.agent('wish_comment', { wish, words }, conn),
    conn = (n) => `c-${String(n).padStart(16, '0')}`,
    off = async () => {
      for (const n of (await d.wishes()).wishes.at(-1).notes)
        await d.api('/desk/api/wishes/comments', 'DELETE', { item: w.id, id: n.id });
    };
  for (let i = 0; i < 40; i++) assert.ok((await say(`Point ${i}`, conn(Math.floor(i / 5)))).commented, String(i));
  assert.match((await say('One more', conn(9))).message, /left 40 comments/);
  const mine = await d.say(w.id, 'Mine still fits');
  assert.equal(mine.wishes[0].notes.length, 41, mine.error);
  await off();
  assert.match((await say('point 0!', conn(9))).message, /same words/);
  for (let i = 0; i < 20; i++) {
    assert.ok((await say(`Thought ${i}`, ONE)).commented, String(i));
    await off();
  }
  assert.match((await say('One more', ONE)).message, /20 today/);
  assert.match(
    (await d.agent('wish_plant', { board: d.board().id, words: 'A scope for this', place: HERE })).message,
    /20 today/,
    'adding work orders goes by the same count',
  );
});

test('no comments on a cord with a closed end', async (t) => {
  const d = await ready(t),
    cord = { from: d.one, out: 'out', to: d.two, in: 'x' },
    r = await d.wishes('POST', { board: d.board().id, place: { ...HERE, cord }, text: 'Slower' }),
    wish = r.wishes.at(-1).id;
  assert.ok((await d.agent('wish_comment', { wish, words: 'A filter does it' })).commented);
  d.site.desk.locks.set(E, [d.two], 'private');
  const no = await d.agent('wish_comment', { wish, words: 'Or a slider' });
  assert.deepEqual(
    [no.status, no.message],
    [404, (await d.agent('wish_comment', { wish: 'wish-0', words: 'x' })).message],
  );
});
