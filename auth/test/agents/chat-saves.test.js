// What a card had in it before, for the Claude Code in its Work chat (src/agents/chat-saves.js), with a pretend Hetu client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { E, boot, until } from './agent-boot.js';

const saves = async (b) => (await b.api('/desk/api/talks')).saves;
const press = (b, body) => b.api('/desk/api/agent', 'POST', body);
async function ready(t) {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const made = b.site.desk
    .look(E)
    .flatMap((x) => x.layout.panes)
    .find((p) => p.id === b.one).made;
  let n = 0;
  const save = (state, at) => {
    const doc = gzipSync(JSON.stringify(state));
    b.site.db
      .prepare(
        'INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(E, b.one, ++n, at, at, 'you', made, 1, `h${n}`, doc.length, doc);
    return n;
  };
  const read = (job, a) => b.use(job, 'card_read', { saved: true, ...a });
  return { ...b, save, read };
}
async function answered(b, job, words) {
  const n = (await b.chat(b.one)).length;
  await b.say(job, { took: true }, { text: words }, { done: true });
  await until(async () => (await b.chat(b.one)).length > n);
}

test('it asks under its answer, and after the press the next run reads up to that time', async (t) => {
  const b = await ready(t),
    old = b.save({ words: 'old pears' }, Date.now() - 60_000);
  await b.write('Find what I had here yesterday');
  let job = await b.next(0);
  assert.match((await b.read(job, {})).problem, /ask: true/);
  assert.match((await b.read(job, { version: old })).problem, /ask: true/);
  assert.equal((await b.read(job, { ask: true, why: 'to look for “it”' })).asked, true);
  assert.deepEqual(await saves(b), {}, 'nothing before the answer');
  await answered(b, job, 'I’d look in its older content.');
  const q = (await saves(b))[b.one];
  assert.match(q.asks, /^Let Claude Code read what “.+” had in it before\?$/);
  assert.equal(q.why, 'to look for it');
  await new Promise((r) => setTimeout(r, 10));
  const late = b.save({ words: 'late pears' }, Date.now());
  // The same version without saved is the card's older code, which takes no yes and has none of what it saved (agent-older.js).
  const code = await b.read(job, { saved: undefined, version: 1 });
  assert.doesNotMatch(JSON.stringify(code), /pears/);
  await press(b, { do: 'let-read', card: b.one, id: q.id });
  assert.deepEqual(await saves(b), {});
  await b.write('Yes, you can read that.');
  job = await b.next(1);
  const list = await b.read(job, {});
  assert.deepEqual(
    list.versions.map((v) => v.version),
    [old],
    JSON.stringify(list),
  );
  assert.equal(list.newer.versions, 1);
  assert.match((await b.read(job, { version: old })).text, /old pears/);
  assert.match((await b.read(job, { version: late })).problem, /newer/);
  assert.match((await b.read(job, { version: old, card: b.two })).problem, /own card/);
  await answered(b, job, 'Here it is.');
  const { talks } = await b.api('/desk/api/talks');
  assert.doesNotMatch(JSON.stringify(talks), /old pears/, 'what it read isn’t kept with its steps');
});

test('a no holds for an hour, and a later message ends the question', async (t) => {
  const b = await ready(t);
  b.save({ words: 'pears' }, Date.now() - 60_000);
  await b.write('Find it');
  let job = await b.next(0);
  await b.read(job, { ask: true });
  await answered(b, job, 'I’d look.');
  const q = (await saves(b))[b.one];
  await press(b, { do: 'no-read', card: b.one, id: q.id });
  assert.deepEqual(await saves(b), {});
  await b.write('Go on');
  job = await b.next(1);
  assert.match((await b.read(job, { ask: true })).problem, /said no/);
  assert.match((await b.read(job, {})).problem, /ask: true/);
});

test('not in a run that Fran’s own message in that chat didn’t start', async (t) => {
  const b = await ready(t);
  b.save({ words: 'pears' }, Date.now() - 60_000);
  b.site.histories.set(E, b.one, { conn: 'agent', on: true, up_to: Date.now() });
  await b.write('Fix the other');
  const job = await b.next(0);
  assert.equal((await b.read(job, {})).versions.length, 1);
  const went = await b.use(job, 'card_suggest', { move_to: b.two, found: 'It is there.' });
  assert.equal(went.moved_to, b.two, JSON.stringify(went));
  assert.match((await b.read(job, {})).problem, /own message/);
  assert.match((await b.read(job, { ask: true })).problem, /own message/);
});
