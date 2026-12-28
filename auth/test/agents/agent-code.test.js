// Claude Code in a Work chat looks into Hetu's own code: through the graph, which has it packed (../../../src/code/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeReader } from '../../src/system/readers.js';
import { stepOf } from '../../src/agents/run-steps.js';
import { boot } from './agent-boot.js';

test('card_read with hetu_code asks the graph, and says what it answered', async (t) => {
  const asked = [],
    code = async (email, a) => {
      asked.push(a);
      return a.file ? { problem: 'There’s no file x.js.' } : { version: 'abcd1234', found: ['src/a.js:1: one'] };
    };
  const began = async (more) => {
      const b = await boot(t, more);
      await b.join();
      await b.offers();
      await b.write('Why does Hetu do that?');
      return { b, job: await b.next(0) };
    },
    { b, job } = await began({ code });
  assert.deepEqual((await b.use(job, 'card_read', { hetu_code: { find: 'one', extra: 'no' } })).found, [
    'src/a.js:1: one',
  ]);
  assert.equal(asked[0].find, 'one');
  assert.ok(!('extra' in asked[0]));
  assert.match((await b.use(job, 'card_read', { hetu_code: { file: 'x.js' } })).problem, /no file/);
  assert.ok(await b.use(job, 'card_read', { hetu_code: 'x' }));
  const none = await began({});
  assert.match((await none.b.use(none.job, 'card_read', { hetu_code: {} })).problem, /can’t be read here/);
});
test('a chat that read something from outside isn’t given the code, however it came', async (t) => {
  let asked = 0;
  const b = await boot(t, { code: async () => ({ n: ++asked }) }),
    was = b.site.made.foreign;
  await b.join();
  await b.offers();
  await b.write('Why does Hetu do that?');
  const job = await b.next(0),
    ask = () => b.use(job, 'card_read', { hetu_code: { find: 'one' } });
  assert.equal((await ask()).n, 1);
  b.site.made.foreign = (e, at) => at.p.id === b.two || was(e, at);
  await b.use(job, 'card_read', { card: b.two });
  assert.match((await ask()).problem, /from someone else.*nothing was read/);
  assert.equal(asked, 1);
  // The chat stays so for the next message too, though that card isn't read again.
  await b.say(job, { text: 'Done.', new: true }, { done: true });
  await b.write('And now?');
  const next = await b.next(1);
  assert.match((await b.use(next, 'card_read', { hetu_code: { find: 'one' } })).problem, /nothing was read/);
  assert.equal(asked, 1);
});
test('the desk’s service asks with its own token, and a graph that is away is a plain no', async () => {
  let got;
  const read = codeReader({ ADMIN_TOKEN: 'a'.repeat(40) }, async (url, o) => {
    got = { url, o };
    return Response.json({ found: [] });
  });
  assert.deepEqual(await read({ find: 'x' }), { found: [] });
  assert.equal(got.url, 'http://127.0.0.1:8792/api/code');
  assert.equal(got.o.headers.authorization, `Bearer ${'a'.repeat(40)}`);
  const away = codeReader({ ADMIN_TOKEN: 'a' }, async () => {
    throw new Error('refused');
  });
  assert.match((await away({})).problem, /can’t be read now/);
  const no = codeReader({ ADMIN_TOKEN: 'a' }, async () => Response.json({ error: 'secret inside' }, { status: 500 }));
  assert.doesNotMatch((await no({})).problem, /secret/);
  assert.equal(codeReader({}), null);
});
test('the open chat says what it looks at', () => {
  assert.deepEqual(stepOf('card_read', { hetu_code: { find: 'cord' } }, 'c'), { do: 'code', note: '“cord”' });
  assert.deepEqual(stepOf('card_read', { hetu_code: { file: 'auth/src/a.js' } }, 'c'), {
    do: 'code',
    note: 'src/a.js',
  });
});
