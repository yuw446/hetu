// What a run in a Work chat did, step by step (src/agents/run-steps.js), and the open chat that follows it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRunSteps, stepOf } from '../../src/agents/run-steps.js';
import { E, boot, until } from './agent-boot.js';

test('words, tools and pauses become steps, and a watcher hears only what changed', async () => {
  let t = 1000;
  const s = makeRunSteps({ now: () => t, soon: 0 }),
    r = { email: E, card: 'c', at: t, last: t, doing: 'think', steps: [] },
    heard = [];
  s.begin(r);
  const stop = s.watch(r, (x) => heard.push(structuredClone(x)));
  s.say(r, 'Let me ', true);
  s.say(r, 'look.');
  const went = s.use(r, 'card_read', {});
  assert.equal(r.steps[1].live, true);
  t += 200;
  went({ code: 'x', lines: '1 to 2 of 2' });
  t += 5000;
  s.say(r, 'Found it.', true);
  assert.deepEqual(
    r.steps.map((x) => [x.do, x.more ?? x.note ?? x.ms, !!x.live]),
    [
      ['say', 'Let me look.', false],
      ['read', 'lines 1 to 2 of 2', false],
      ['think', 5000, false],
      ['say', 'Found it.', false],
    ],
  );
  await until(() => heard.length > 1);
  assert.equal(heard[0].from, 0);
  s.say(r, ' It is here.');
  await until(() => heard.at(-1).steps.at(-1)?.more === 'Found it. It is here.');
  assert.equal(heard.at(-1).from, 3, 'only the last step goes again');
  assert.ok(!s.kept(r, 'Found it. It is here.').includes('Found it'), 'the answer isn’t kept twice');
  s.over(r);
  assert.deepEqual(heard.at(-1), { over: true });
  stop();
});

test('a sentence stays whole when a tool overtakes its words', () => {
  let t = 1000;
  const s = makeRunSteps({ now: () => t }),
    r = { email: E, card: 'c', at: t, last: t, steps: [] },
    list = () => r.steps.map((x) => (x.do === 'say' ? x.more : x.do));
  s.say(r, 'So I’ll read its ', true);
  const read = s.use(r, 'card_read', {});
  s.use(r, 'card_read', { values: true });
  s.say(r, 'code and its cords first.');
  assert.deepEqual(list(), ['So I’ll read its code and its cords first.', 'read', 'values']);
  read({ lines: '1 to 2 of 2' });
  assert.equal(r.steps[1].note, 'lines 1 to 2 of 2', 'the tool still finds its step');
  // All of a text can come late too: while its tool is under way, or just after that ended.
  t += 5000;
  const other = s.use(r, 'card_read', { card: 'other' });
  s.say(r, 'Now the other one.', true);
  assert.deepEqual(list().slice(3), ['think', 'Now the other one.', 'near']);
  other({});
  t += 1000;
  s.say(r, 'Found it.', true);
  assert.equal(list().at(-1), 'Found it.', 'the answer to a tool comes after it');
});

test('a refused tool says why, and what stays of a long run is short', () => {
  const s = makeRunSteps(),
    r = { email: E, card: 'c', at: 0, last: Date.now(), steps: [] };
  s.use(r, 'card_suggest', { edits: [{ old: 'a', new: 'b' }], changes: 'B.' })({ problem: 'No such text.' });
  assert.equal(r.steps[0].bad, true);
  assert.equal(r.steps[0].why, 'No such text.');
  assert.match(r.steps[0].more, /− a\n\+ b/);
  // A card that has a problem was read all the same.
  s.use(r, 'card_read', { card: 'other' })({ problem: 'SyntaxError: x', code: 'let' });
  assert.equal(r.steps[1].bad, undefined);
  s.use(r, 'card_read', { card: 'gone' })({ problem: 'There’s no such card.' }, true);
  assert.equal(r.steps[2].why, 'There’s no such card.');
  for (let i = 0; i < 60; i++) s.say(r, `${i} ${'x'.repeat(900)}`, true);
  assert.ok(s.kept(r).length < 20_000);
  // Nor past its most, by messages that go before a tool under way.
  const full = { email: E, card: 'c', at: 0, last: Date.now(), steps: [] };
  s.use(full, 'card_read', {});
  for (let i = 0; i < 500; i++) s.say(full, `${i}`, true);
  assert.equal(full.steps.length, 80);
  assert.deepEqual(stepOf('card_read', { card: 'other' }, 'c'), { do: 'near', card: 'other' });
  assert.equal(stepOf('card_read', { card: 'c', files: true }, 'c').do, 'files');
  assert.equal(stepOf('card_read', { values: true }, 'c').do, 'values');
});

test('the open chat follows the run, its steps stay with the answer, and no AI reads them', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const at = `${b.site.base}/desk/api/agent/watch?card=${b.one}`;
  assert.equal((await fetch(at, { redirect: 'manual' })).status, 401, 'only signed in');
  await b.write('Two, please');
  const job = await b.next(0),
    cookie = [...b.site.jar].map((x) => x.join('=')).join('; ');
  assert.equal((await fetch(`${b.site.base}/desk/api/agent/watch?card=nope`, { headers: { cookie } })).status, 404);
  const res = await fetch(at, { headers: { cookie } });
  assert.match(res.headers.get('content-type'), /event-stream/);
  let text = '';
  const read = (async () => {
    for await (const c of res.body) text += Buffer.from(c);
  })();
  await b.say(job, { took: true }, { text: 'A secret aside.', new: true });
  await b.use(job, 'card_read');
  await until(() => text.includes('A secret aside.') && text.includes('"do":"read"'));
  await b.say(job, { text: 'Done.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await read;
  assert.match(text, /"over":true/);
  await until(async () => (await b.chat()).includes('Done.'));
  const kept = JSON.stringify((await b.api('/desk/api/talks')).talks);
  assert.ok(kept.includes('A secret aside.'), 'the owner still sees them');
  assert.ok(!JSON.stringify(b.trail).includes('secret aside'));
  await b.write('And now?', b.one);
  assert.ok(!(await b.next(1)).request.words.includes('secret aside'), 'nor does the next run');
});
