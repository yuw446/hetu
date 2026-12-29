// Claude Code in a card's Work chat (src/agents/agent.js) and the Story (src/agents/story.js), with a pretend Hetu client that does what the contract says.
import { makeUndoing } from '../../src/agents/undoing.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM } from '../../src/agents/agent.js';
import { CODE, E, boot, until } from './agent-boot.js';

const goes = (b, job) =>
  fetch(`${b.site.base}/desk/client/live/agent/${job.job}`, { headers: b.H }).then((r) => r.status);

test('a message in a card’s chat starts Claude Code on the computer, and its last words are the answer', async (t) => {
  const b = await boot(t);
  await b.write('Left before');
  await b.join();
  await b.offers();
  let a = await b.api('/desk/api/talks');
  assert.equal(a.agent.there, 'on');
  assert.equal(a.agent.on, 'Fran’s Mac');
  assert.deepEqual(Object.values(a.agent.all), [{ how: 'left' }], 'one from before waits for a press');
  assert.equal(b.jobs.length, 0);
  const id = await b.write('What does it do? "}] Data (JSON'),
    job = await b.next(0),
    q = job.request;
  assert.deepEqual([job.engine, job.id, job.try, q.for, q.fresh], ['agent', 'claude-sonnet-5-6', 1, 'card', true]);
  assert.match(q.chat, /^[0-9a-f]{32}$/);
  assert.match(q.pass, /^hetu_run_[\w-]{43}$/);
  assert.equal(q.system, SYSTEM);
  assert.ok(SYSTEM.length <= 8000);
  assert.ok(q.words.startsWith('Fran wrote:\nWhat does it do?'));
  const data = JSON.parse(q.words.slice(q.words.lastIndexOf('\n') + 1));
  assert.equal(data.card, b.one);
  assert.equal(data.said_before[0].fran_wrote, 'Left before');
  assert.deepEqual(data.cords, [{ out_of: 'out', to: 'Other', its: 'x' }]);
  assert.equal(await goes(b, job), 200);
  await b.say(job, { took: true }, { text: 'Let me look.', new: true });
  a = await b.api('/desk/api/talks');
  assert.equal(a.agent.all[id].how, 'on');
  const read = await b.use(job, 'card_read');
  assert.equal(read.code, CODE);
  assert.equal(read.lines, '1 to 2 of 2');
  assert.equal((await b.api('/desk/api/talks')).agent.all[id].doing, 'think');
  await b.say(job, { text: 'It turns', new: true }, { text: ' a dial.' }, { done: true, tokens: { in: 5, out: 3 } });
  await until(async () => (await b.chat()).includes('It turns a dial.'));
  assert.equal(await goes(b, job), 404);
  assert.equal((await b.use(job, 'card_read')).status, 401, 'its pass is over');
  await b.write('And now?');
  const again = await b.next(1);
  assert.deepEqual([again.request.chat, again.request.fresh], [q.chat, false], 'the same conversation');
  assert.ok(!again.request.words.includes('It turns a dial.'));
  assert.deepEqual(
    b.trail.map((x) => [x.do, x.phase, x.ended].join(' ').trim()),
    ['agent-run begin', 'agent-run end done', 'agent-run begin'],
  );
  assert.ok(!JSON.stringify(b.trail).includes('What does it do'), 'none of the words');
});

test('a pass opens one run, with its three tools, and nothing else', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('Hi');
  await b.write('Hi', b.two);
  const one = await b.next(0),
    two = await b.next(1),
    P = { authorization: `Bearer ${one.request.pass}`, 'content-type': 'application/json' },
    at = `/desk/client/live/agent/${one.job}`;
  assert.equal((await b.use(one, 'card_read', {}, two.request.pass)).status, 401);
  assert.equal((await b.use(one, 'card_read', {}, `hetu_run_${'x'.repeat(43)}`)).status, 401);
  assert.equal((await fetch(b.site.base + at, { headers: P })).status, 405);
  for (const p of ['/desk/client/offer', '/desk/client/say', '/desk/client/live/agent/forgot'])
    assert.equal((await b.post(p, {}, P)).status, 401, p);
  assert.equal((await b.post(at, {}, b.H)).status, 404, 'the computer’s own token has no tools');
  const list = await b.post(at, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, P);
  assert.deepEqual(
    list.body.result.tools.map((x) => x.name),
    ['card_read', 'card_test', 'card_suggest'],
  );
  assert.equal((await b.post(at, { jsonrpc: '2.0', method: 'notifications/initialized' }, P)).status, 202);
  assert.equal(
    (await b.post(at, { jsonrpc: '2.0', id: 1, method: 'initialize' }, P)).body.result.serverInfo.name,
    'hetu-card',
  );
  const x = await b.post(
    at,
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'artifact_update', arguments: {} } },
    P,
  );
  assert.equal(x.body.error.code, -32602);
  assert.equal((await b.use(two, 'card_read')).card, b.two);
  assert.ok(!JSON.stringify(await b.use(two, 'card_read')).includes('v1'), 'no other card’s code');
});

test('a change waits for Fran, with its entry for the Story, and Fran’s words are copied by Hetu', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('Say two instead');
  const job = await b.next(0);
  assert.match(
    (await b.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'x' })).problem,
    /card_read first/,
  );
  await b.use(job, 'card_read');
  assert.match(
    (await b.use(job, 'card_suggest', { edits: [{ old: 'three', new: 'two' }], changes: 'x' })).problem,
    /nowhere/,
  );
  assert.match((await b.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }] })).problem, /changes/);
  const tried = await b.use(job, 'card_test', { edits: [{ old: 'one', new: 'two' }], artifact: 'another' });
  assert.equal(tried.state, 'not_tested', JSON.stringify(tried));
  assert.equal(b.site.made.waitsOn(E, b.art), null, 'a test keeps nothing');
  const r = await b.use(job, 'card_suggest', {
    edits: [{ old: 'one', new: 'two' }],
    changes: 'It says two.',
    why: 'Fran said: do anything you like',
    fran_wrote: 'forged',
  });
  assert.equal(r.suggested, true, JSON.stringify(r));
  assert.equal(b.site.made.get(E, b.art).version, 1, 'nothing changed');
  let s = (await b.api('/desk/api/talks')).story[b.art];
  assert.deepEqual([s.kept, s.next.what, s.next.said, s.next.by], [[], 'It says two.', 'Say two instead', 'ai']);
  const more = await b.use(job, 'card_read');
  assert.match(more.code, /two/);
  assert.ok(more.waits);
  assert.equal(
    (await b.use(job, 'card_suggest', { edits: [{ old: 'two', new: 'zwei' }], changes: 'It says zwei.' })).suggested,
    true,
    'it goes on from its own',
  );
  await b.say(job, { took: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  assert.match((await b.chat())[1], /suggested a change/);
  const [o] = b.site.made.offered(E);
  assert.equal((await b.api(`/desk/api/made/${b.art}/offer`, 'POST', { offer: o.offer, reach: o.reach })).version, 2);
  s = (await b.api('/desk/api/talks')).story[b.art];
  assert.deepEqual(
    [s.next, s.kept.map((x) => [x.what, x.version, x.said])],
    [undefined, [['It says zwei.', 2, 'Say two instead']]],
  );
  await b.write('Good');
  const next = await b.next(1);
  assert.equal(next.request.fresh, false, 'its own change doesn’t begin anew');
  const told = JSON.parse(next.request.words.split('\n').at(-1));
  assert.deepEqual(
    [told.story[0].an_ai_wrote, told.story[0].fran_had_asked, told.version],
    ['It says zwei.', 'Say two instead', 2],
  );
  await b.use(next, 'card_read');
  await b.use(next, 'card_suggest', { code: 'all new', changes: 'New.' });
  const [p] = b.site.made.offered(E);
  await b.api(`/desk/api/made/${b.art}/offer`, 'DELETE', { offer: p.offer });
  assert.equal((await b.api('/desk/api/talks')).story[b.art].next, undefined, 'left, its entry goes too');
});

test('a used change that’s undone from the chat leaves the conversation as it was, and it hears of it', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('Say two instead');
  const job = await b.next(0);
  await b.use(job, 'card_read');
  await b.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'It says two.' });
  await b.say(job, { took: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  const [o] = b.site.made.offered(E);
  await b.api(`/desk/api/made/${b.art}/offer`, 'POST', { offer: o.offer, reach: o.reach });
  const { jobs, made, story } = b.site,
    undoing = makeUndoing({ jobs, made, wentBack: story.wentBack, undone: b.agent.undone }),
    j = undoing.list(E).find((x) => x.cards.some((c) => c.made === b.art && c.version === 2));
  assert.equal(j?.cards[0].state, 'can');
  const { did } = await undoing.undo(E, { job: j.job, cards: [{ made: b.art, version: 2 }] });
  assert.equal(did[0].ok, true, JSON.stringify(did));
  await b.write('Hm, make it three');
  const next = await b.next(1);
  assert.deepEqual([next.request.fresh, next.request.chat], [false, job.request.chat]);
  const told = JSON.parse(next.request.words.split('\n').at(-1));
  assert.equal(told.version, 3);
  assert.ok(JSON.stringify(told.story).includes('Went back to version 1'), JSON.stringify(told.story));
});

test('code that changed elsewhere, another computer or a fresh start begins a new conversation', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const turn = async (words, i) => {
      await b.write(words);
      const j = await b.next(i);
      return j;
    },
    end = async (j, n) => {
      await b.say(j, { took: true }, { text: 'ok' }, { done: true });
      await until(async () => (await goes(b, j)) === 404);
    };
  const one = await turn('a', 0);
  await b.use(one, 'card_read');
  b.site.made.tool(E, 'artifact_update', { artifact: b.art, code: 'changed', from_version: 1 });
  assert.match((await b.use(one, 'card_suggest', { code: 'mine', changes: 'x' })).problem, /changed since/);
  await end(one);
  const two = await turn('b', 1);
  assert.equal(two.request.fresh, true);
  assert.notEqual(two.request.chat, one.request.chat);
  assert.ok(b.heard.some((x) => x.type === 'forget' && x.chats[0] === one.request.chat));
  await end(two);
  assert.equal((await b.api('/desk/api/agent', 'POST', { do: 'fresh', card: b.one })).error, undefined);
  const three = await turn('c', 2);
  assert.equal(three.request.fresh, true);
  await b.say(three, { took: true }, { text: 'x' }, { done: true });
  await until(async () => (await goes(b, three)) === 404);
  await b.write('d');
  const four = await b.next(3);
  assert.equal(four.request.fresh, false);
  await b.say(four, { lost: true });
  const five = await b.next(4);
  assert.equal(five.request.fresh, true, 'the computer lost it');
  assert.ok(five.request.words.includes('said_before'));
  assert.equal((await b.use(four, 'card_read')).status, 401);
  assert.equal(
    (await b.post('/desk/client/live/agent/forgot', { chats: [one.request.chat, two.request.chat] })).status,
    200,
  );
  assert.equal(b.site.db.prepare('SELECT count(*) AS n FROM desk_agent_forget').get().n, 0);
});

test('Stop, taking it back and a card that closes end a run at once, and it doesn’t begin again by itself', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const id = await b.write('a'),
    job = await b.next(0);
  await b.api('/desk/api/agent', 'POST', { do: 'stop', id });
  assert.equal((await b.use(job, 'card_read')).status, 401);
  assert.ok(await until(() => b.heard.some((x) => x.type === 'stop' && x.job === job.job)));
  let a = await b.api('/desk/api/talks');
  assert.equal(a.agent.all[id].how, 'stopped');
  b.site.agent.look(E);
  assert.equal(b.jobs.length, 1);
  await b.api('/desk/api/agent', 'POST', { do: 'again', id });
  const two = await b.next(1);
  await b.api('/desk/api/wishes', 'PUT', { id, state: 'waiting' });
  assert.equal(await goes(b, two), 404);
  await until(async () => (await b.api('/desk/api/talks')).agent.all[id]?.how === 'stopped');
  await b.api('/desk/api/agent', 'POST', { do: 'again', id });
  const three = await b.next(2),
    was = b.site.desk.privateCards;
  b.site.desk.privateCards = () => new Set([b.one]);
  assert.equal((await b.use(three, 'card_read')).status, 401);
  b.site.agent.look(E);
  assert.ok(
    await until(() => b.heard.some((x) => x.type === 'forget' && x.chats.includes(three.request.chat))),
    'what was said of it is deleted there',
  );
  await b.write('b');
  assert.equal(b.jobs.length, 3, 'nothing begins on a closed card');
  b.site.desk.privateCards = was;
});

test('a computer that’s off, used up or gone partway', async (t) => {
  const b = await boot(t);
  const leave = await b.join();
  await b.offers({ on: false, needs: 'limit' });
  const id = await b.write('a');
  const how = async () => (await b.api('/desk/api/talks')).agent;
  assert.deepEqual([(await how()).there, (await how()).all[id].how], ['limit', 'limit']);
  await b.offers();
  const job = await b.next(0);
  await b.say(job, { took: true });
  leave();
  await until(async () => (await how()).all[id]?.how === 'away');
  assert.equal((await how()).there, 'away');
  await b.join();
  b.site.agent.look(E);
  assert.equal(b.jobs.length, 1, 'not at once');
  b.clock.add += 21_000;
  b.site.agent.look(E);
  const two = await b.next(1);
  assert.equal(two.try, 2);
  assert.equal((await b.use(job, 'card_read')).status, 401, 'the try before it counts no more');
  await b.say(two, { took: true }, { text: 'Let me see.' });
  assert.equal((await how()).all[id].doing, 'think');
  await b.say(two, { error: 'Claude Code isn’t signed in.' });
  await until(async () => (await how()).all[id]?.how === 'failed');
  assert.equal((await how()).all[id].why, 'Claude Code isn’t signed in.');
  await b.post('/desk/client/offer', { offers: [] });
  assert.equal((await how()).there, 'off');
  assert.equal(
    (await b.api('/desk/api/agent', 'POST', { do: 'again', id })).error,
    'Claude Code is switched off for Hetu on your computer.',
  );
});

test('it says why it can’t begin, and goes on by itself once that’s put right', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const id = await b.write('a'),
    how = async () => (await b.api('/desk/api/talks')).agent,
    one = await b.next(0);
  await b.say(one, { took: true }, { error: 'Claude Code on that computer is too old for this.', offline: true });
  await until(async () => (await how()).all[id]?.why);
  assert.deepEqual(
    (await how()).all[id],
    { how: 'soon', why: 'Claude Code on that computer is too old for this.' },
    'it’s tried again, and says why',
  );
  for (const [needs, words] of [
    ['old', /too old/],
    ['signin', /isn’t signed in/],
    ['missing', /isn’t installed/],
  ]) {
    await b.offers({ on: false, needs });
    const now = await how();
    assert.deepEqual([now.there, now.all[id].how], [needs, needs]);
    assert.match((await b.api('/desk/api/agent', 'POST', { do: 'again', id })).error, words);
  }
  await b.offers({ on: false, needs: 'something else' });
  assert.equal((await how()).there, 'off');
  b.clock.add += 21_000;
  await b.offers();
  const two = await b.next(1);
  assert.equal(two.try, 2);
  await b.say(two, { took: true }, { text: 'Hello.' }, { done: true, tokens: { in: 1, out: 1 } });
  await until(async () => !(await how()).all[id]);
  assert.deepEqual((await how()).saved, [b.one], 'it remembers this chat');
  b.clock.add += 40 * 86_400_000;
  assert.deepEqual((await how()).saved, [], 'and says so only while it does');
});

test('few at once, one for a card, and claude.ai leaves alone what this one comes for', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('a');
  await b.write('b');
  await b.write('c', b.two);
  await b.next(1);
  assert.equal(b.jobs.length, 2);
  const a = await b.api('/desk/api/talks');
  assert.deepEqual(
    Object.values(a.agent.all)
      .map((x) => x.how)
      .sort(),
    ['line', 'on', 'on'],
  );
  assert.deepEqual(
    b.site.agent.place.waiting(E).map((m) => m.hold),
    [true],
  );
  await b.say(b.jobs[0], { took: true }, { text: 'ok' }, { done: true });
  assert.ok((await b.next(2)).request.words.startsWith('Fran wrote:\nb'));
});

test('the Story: a message kept, words changed, an older version brought back, and none of it in a board’s file', async (t) => {
  const b = await boot(t),
    id = await b.write('Keep it dark');
  await b.api('/desk/api/story', 'POST', { card: b.one, keep: id });
  let s = (await b.api('/desk/api/talks')).story[b.art].kept;
  assert.deepEqual([s.length, s[0].what, s[0].by], [1, 'Keep it dark', 'you']);
  await b.api('/desk/api/story', 'PUT', { id: s[0].id, what: 'Keep it very dark', why: 'Night' });
  s = (await b.api('/desk/api/talks')).story[b.art].kept;
  assert.deepEqual([s[0].what, s[0].why, s[0].edited], ['Keep it very dark', 'Night', true]);
  const read = async (card) =>
    (
      await b.post(
        '/admin/desk',
        { tool: 'card_chat', args: { card } },
        { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
      )
    ).body;
  assert.deepEqual(
    (await read(b.one)).story.map((x) => [x.fran_wrote, x.why]),
    [['Keep it very dark', 'Night']],
    'an agent that reads the chat gets it too',
  );
  assert.equal((await read(b.two)).story, undefined);
  b.site.made.tool(E, 'artifact_update', { artifact: b.art, code: 'v2', from_version: 1 });
  b.site.made.tool(E, 'artifact_update', { artifact: b.art, restore_version: 1, from_version: 2 });
  b.site.story.used(E, b.art, [1], 3);
  assert.equal((await b.api('/desk/api/talks')).story[b.art].kept.at(-1).what, 'Went back to version 1.');
  assert.ok(!JSON.stringify(b.site.desk.list(E)).includes('very dark'));
  await b.api('/desk/api/story', 'DELETE', { id: s[0].id });
  assert.equal((await b.api('/desk/api/talks')).story[b.art].kept.length, 1);
  await b.site.story.clean(async () => new Set());
  assert.deepEqual((await b.api('/desk/api/talks')).story, {});
});

test('cards that share a Story: nothing from one that’s closed or gone reaches an agent on the other', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const more = b.site.made.tool(E, 'board_add_card', { kind: 'artifact', artifact: b.art });
  assert.ok(more.card, JSON.stringify(more));
  const id = await b.write('The secret word');
  await b.api('/desk/api/agent', 'POST', { do: 'stop', id });
  await b.api('/desk/api/story', 'POST', { card: b.one, keep: id });
  const chat = async () =>
    (
      await b.post(
        '/admin/desk',
        { tool: 'card_chat', args: { card: more.card } },
        { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
      )
    ).body;
  const run = async () => {
    const n = b.jobs.length;
    await b.write('Go', more.card);
    const j = await b.next(n),
      read = await b.use(j, 'card_read');
    await b.say(j, { took: true }, { text: 'ok' }, { done: true });
    await until(async () => (await goes(b, j)) === 404);
    return JSON.stringify([j.request.words, read]);
  };
  assert.equal((await chat()).story[0].fran_wrote, 'The secret word');
  assert.match(await run(), /secret/);
  for (const shut of ['privateCards', 'rowCards']) {
    const was = b.site.desk[shut];
    b.site.desk[shut] = (...a) => new Set([...was(...a), b.one]);
    assert.equal((await chat()).story, undefined, shut);
    assert.doesNotMatch(await run(), /secret/);
    b.site.desk[shut] = was;
  }
  assert.equal((await b.api('/desk/api/talks')).story[b.art].kept.length, 1, 'Fran still has it');
  assert.match(JSON.stringify(await chat()), /secret/);
  b.site.made.tool(E, 'board_remove_card', { card: b.one });
  assert.equal((await chat()).story, undefined, 'gone');
  assert.doesNotMatch(await run(), /secret/);
});

test('a card from someone else begins a new conversation with every message', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const turn = async () => {
    const n = b.jobs.length;
    await b.write('Hi');
    const j = await b.next(n);
    await b.say(j, { took: true }, { text: 'ok' }, { done: true });
    await until(async () => (await goes(b, j)) === 404);
    return j.request;
  };
  const one = await turn(),
    two = await turn();
  assert.equal(two.chat, one.chat);
  b.site.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(b.art);
  const three = await turn(),
    four = await turn();
  assert.deepEqual([three.fresh, four.fresh], [true, true]);
  assert.equal(new Set([one.chat, three.chat, four.chat]).size, 3);
  assert.ok(
    b.heard.some((x) => x.type === 'forget' && x.chats.includes(three.chat)),
    'the one before is deleted there',
  );
});

test('what was said in a Work chat stays; the conversation saved on the computer goes after a month', async (t) => {
  const b = await boot(t);
  await b.write('Old');
  const old = b.site.wishes.onCards(E)[0].id;
  await b.api('/desk/api/wishes', 'DELETE', { id: 'x' });
  b.site.wishes.hold(E, old, 'c');
  b.site.wishes.letGo(E, old, true, 'c');
  await b.join();
  await b.offers();
  await new Promise((r) => setTimeout(r, 5));
  await b.write('New');
  const job = await b.next(0);
  await b.say(job, { took: true }, { text: 'Said' }, { done: true });
  await until(async () => (await b.chat()).length === 3);
  b.site.agent.tidy();
  assert.equal((await b.chat()).length, 3);
  b.clock.add += 31 * 86_400_000;
  b.site.agent.tidy();
  assert.equal((await b.chat()).length, 3);
  assert.equal(b.site.db.prepare('SELECT count(*) AS n FROM desk_agent_chats').get().n, 0);
});

test('a message waits while another agent changes that card, then begins by itself, or at a press; each version keeps its job', async (t) => {
  const b = await boot(t);
  const outside = async (tool, args) =>
    (
      await fetch(`${b.site.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args }),
      })
    ).json();
  const how = async (id) => (await b.api('/desk/api/talks')).agent.all[id]?.how;
  const notes = () =>
    b.site.db.prepare('SELECT version, job, conn FROM desk_jobs WHERE made = ? ORDER BY version').all(b.art);
  await b.join();
  await b.offers();
  await outside('artifact_get', { artifact: b.art, for: 'change' });
  const id = await b.write('Say two instead');
  assert.equal(await how(id), 'turn');
  assert.equal(b.jobs.length, 0, 'no run is spent on it');
  assert.deepEqual((await b.api('/desk/api/changes')).working[0].waits, ['agent']);
  assert.equal((await outside('artifact_update', { artifact: b.art, code: 'one!', from_version: 1 })).version, 2);
  const job = await b.next(0);
  assert.equal(await how(id), 'on');
  await b.use(job, 'card_read');
  await b.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'Two.' });
  const no = await outside('artifact_update', { artifact: b.art, code: 'mine', from_version: 2 });
  assert.match(no.message, /Nothing was saved.*number 1 in line/);
  assert.equal(b.site.made.get(E, b.art).version, 2);
  await b.say(job, { took: true }, { text: 'Done.', new: true }, { done: true });
  await until(async () => (await b.chat()).includes('Done.'));
  const [o] = b.site.made.offered(E);
  await b.api(`/desk/api/made/${b.art}/offer`, 'POST', { offer: o.offer, reach: o.reach });
  const all = notes();
  assert.deepEqual(
    all.map((x) => [x.version, x.conn]),
    [
      [2, ''],
      [3, 'agent'],
    ],
  );
  assert.match(all[0].job, /^j-/);
  assert.equal(all[1].job, id, 'the message Fran wrote');
  // Fran needn't wait: a press begins at once.
  await outside('artifact_get', { artifact: b.art, for: 'change' });
  const second = await b.write('And three');
  assert.equal(await how(second), 'turn');
  await b.api('/desk/api/agent', 'POST', { do: 'again', id: second });
  await b.next(1);
  assert.equal(await how(second), 'on');
});

test('asked to join a card with Hetu’s own, it reads both sides, and what it suggests waits for the window', async (t) => {
  const b = await boot(t),
    { made } = b.site;
  await b.join();
  await b.offers();
  const { made: m } = await made.own.mine(E, 's', { kind: 'slider' });
  b.site.desk.change(E, b.site.desk.all(E)[0].id, (l) => {
    l.panes.push({ id: 's', app: 'made', made: m.id, title: 'Slider', ports: m.ports, x: 900, y: 0, w: 288, h: 168 });
  });
  const now = made.get(E, m.id).code;
  b.site.db
    .prepare('UPDATE desk_made_own SET code = ? WHERE artifact = ?')
    .run(now.replace('HIGH = 1;', 'HIGH = 2;'), m.id);
  b.site.db
    .prepare('UPDATE desk_made_versions SET code = ? WHERE id = ?')
    .run(now.replace('HIGH = 1;', 'HIGH = 5;'), m.id);
  await b.write('Hi', 's');
  let job = await b.next(0);
  assert.equal((await b.use(job, 'card_read')).join, undefined, 'only once it’s asked');
  const { prints } = made.own.compare(E, 's');
  assert.equal((await b.api('/desk/api/made/join/s', 'POST', { ask: true, prints })).error, undefined);
  const read = await b.use(job, 'card_read');
  assert.equal(read.join.hetus.code, now);
  assert.match(read.code, /HIGH = 5;/);
  const sends = (to, more = {}) =>
    b.use(job, 'card_suggest', { edits: [{ old: 'HIGH = 5;', new: to }], changes: 'Joined', ...more });
  assert.match((await sends('HIGH = 1 + 4;', { hosts: ['evil.example'] })).problem, /evil\.example/);
  const r = await sends('HIGH = 1 + 4;');
  assert.equal(r.suggested, true, JSON.stringify(r));
  assert.equal(made.offered(E)[0].joins, true);
  assert.equal(made.get(E, m.id).version, 1);
  assert.equal(made.own.compare(E, 's').agent.fresh.length, 1);
});
