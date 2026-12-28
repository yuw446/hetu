// A call whose answer got lost isn't done a second time (src/again.js), over real connections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { MAYBE, makeAgain, replyOf } from '../src/again.js';
import { makeBoards } from '../src/boards.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
async function served(t, { ms = 60, fails = false, ...more } = {}) {
  const again = makeAgain(more),
    w = { did: 0, ms, fails, again };
  const server = http.createServer(async (req, res) => {
    const { conn = 'c1', id = 1, args = {}, gaveUp } = JSON.parse(await new Response(req).text()),
      from = { who: 'fran', conn, reply: replyOf(res) };
    if (gaveUp !== undefined) {
      again.gaveUp(from, gaveUp);
      return res.end('{}');
    }
    const r = await again.around({ from, id, tool: 'board_add_card', args }, async () => {
      const n = ++w.did;
      await wait(w.ms);
      return { content: [{ type: 'text', text: `made ${n}${w.more || ''}` }], ...(w.fails ? { isError: true } : {}) };
    });
    res.end(JSON.stringify(r));
  });
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  t.after(() => server.close());
  w.call = async (body = {}, signal) =>
    (
      await fetch(`http://127.0.0.1:${server.address().port}`, { method: 'POST', body: JSON.stringify(body), signal })
    ).json();
  w.lose = (body) => w.call(body, AbortSignal.timeout(20)).catch(() => null);
  return w;
}
const words = (r) => r.content.map((c) => c.text).join(' ');

test('a caller that went away gets the same answer when it asks again, while it’s at work and after', async (t) => {
  const w = await served(t);
  await w.lose({ args: { a: 1, b: 2 } });
  assert.match(words(await w.call({ args: { b: 2, a: 1 } })), /made 1 .*wasn’t done a second time/);
  assert.equal(w.did, 1);
  // That answer arrived, so the next is a new call.
  assert.equal(words(await w.call({ args: { a: 1, b: 2 } })), 'made 2');
  await w.lose({ args: { c: 1 } });
  await wait(100);
  assert.match(words(await w.call({ args: { c: 1 } })), /made 3 .*a second time/);
  assert.equal(w.did, 3);
});

test('two alike whose callers are both there are two, and others’ calls stay theirs', async (t) => {
  const w = await served(t);
  await Promise.all([w.call(), w.call()]);
  assert.equal(w.did, 2);
  await w.lose();
  assert.equal(words(await w.call({ conn: 'c2' })), 'made 4');
  assert.equal(words(await w.call({ args: { x: 1 } })), 'made 5');
});

test('a caller that says it gave up counts as gone, though its connection is open', async (t) => {
  const w = await served(t, { ms: 100 }),
    first = w.call({ id: 7 });
  await wait(20);
  await w.call({ gaveUp: 7 });
  await first;
  assert.match(words(await w.call({ id: 8 })), /made 1 /);
  assert.equal(w.did, 1);
});

test('what failed is done anew, and so is what’s long ago', async (t) => {
  let at = 0;
  const w = await served(t, { fails: true, now: () => at });
  await w.lose();
  await wait(100);
  await w.call();
  assert.equal(w.did, 2);
  w.fails = false;
  await w.lose();
  await wait(100);
  at = 11 * 60_000;
  assert.equal(words(await w.call()), 'made 4');
});

test('a very long answer isn’t kept', async (t) => {
  const w = await served(t);
  w.more = 'x'.repeat(100_001);
  await w.lose();
  await wait(100);
  await w.call();
  assert.equal(w.did, 2);
});

test('when the desk doesn’t answer, a change isn’t called not done', async () => {
  const broken = (code) =>
    makeBoards({
      url: 'http://x',
      token: 't',
      fetchImpl: async () => {
        throw Object.assign(new Error('no'), { cause: { code } });
      },
    });
  await assert.rejects(broken('ECONNRESET').call('board_add_card'), { message: MAYBE });
  await assert.rejects(broken('ECONNRESET').call('board_get'), { message: 'Fran’s desk isn’t answering.' });
});
