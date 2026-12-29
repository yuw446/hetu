// The chats of cards in Work (src/agents/work-agent.js) and the computer that answers there (src/system/work-computers.js): what it gets, that nothing of
// Personal's is in it, and what ends it. A pretend Hetu client does what the contract says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { migrate } from '../../desk/boards/layout.js';
import { chatOf } from '../../desk/agents/board-talk.js';
import { SYSTEM } from '../../src/agents/agent-words.js';
import { IN_WORK, LEFT, WORK_SYSTEM, WORK_TOOLS } from '../../src/agents/work-agent.js';
import { mayAskFrom } from '../../src/system/work-computers.js';
import { FRAN, WORD, open, stateOf, whole } from './whole.js';

const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 10));
  }
};
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });

/** All of Hetu, with a pretend client: pair(more), join(pc), offers(pc), say, use. */
async function world(t) {
  const s = await whole(t, { more: { APP_HETU_RESOURCES: 'https://graph.example.com/mcp' } }),
    { call, base, desk } = s;
  const send = (p, method = 'GET', body = undefined) => call(p, { method, body });
  /** Do what asks who it is, signed in once more on the way. */
  const sure = async (p, method, body = {}) => {
    const first = await send(p, method, body);
    assert.equal(first.status, 428, await first.clone().text());
    const { check } = await first.json();
    await call(`/login?rd=/&check=${check.step}&of=${encodeURIComponent(check.of || '')}`);
    return send(p, method, body);
  };
  const post = async (p, body, bearer) => {
    const r = await fetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const code = async () => (await (await sure('/desk/api/computers/code', 'POST')).json()).code;
  const pair = async (more = {}) =>
    post('/desk/client/pair', {
      contract: 1,
      code: await code(),
      name: 'Office PC',
      system: 'Windows (amd64)',
      version: '9.9.9',
      abilities: ['model', 'agent'],
      work: true,
      ...more,
    });
  async function join(token) {
    const stop = new AbortController(),
      jobs = [],
      line = { jobs, over: false };
    const res = await fetch(`${base}/desk/client/jobs?run=r1`, {
      headers: { authorization: `Bearer ${token}` },
      signal: stop.signal,
    });
    t.after(() => stop.abort());
    (async () => {
      let text = '';
      try {
        for await (const c of res.body) {
          text += Buffer.from(c);
          let i;
          while ((i = text.indexOf('\n\n')) >= 0) {
            const m = /^data: (.*)$/m.exec(text.slice(0, i)),
              d = m && JSON.parse(m[1]);
            text = text.slice(i + 2);
            if (d?.type === 'job') jobs.push(d);
          }
        }
      } catch {}
      line.over = true;
    })();
    return line;
  }
  const agent = (more = {}) => ({
    engine: 'agent',
    id: 'claude-sonnet-5-6',
    name: 'Claude Code',
    on: true,
    away: true,
    plan: true,
    ...more,
  });
  const offers = (token, more, others = []) =>
    post('/desk/client/offer', { version: '9.9.9', offers: [agent(more), ...others] }, token);
  const say = (token, job, ...says) =>
    post(
      '/desk/client/say',
      { says: says.map((x) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...x })) },
      token,
    );
  const rpc = async (job, method, params) =>
    (await post(`/desk/client/live/agent/${job.job}`, { jsonrpc: '2.0', id: 1, method, params }, job.request.pass))
      .body;
  /** A tool of a run, as Claude Code calls it: { …, wrong }. */
  const use = async (job, name, args = {}) => {
    const { result } = await rpc(job, 'tools/call', { name, arguments: args });
    return { ...JSON.parse(result.content[0].text), wrong: !!result.isError };
  };
  const talks = async (method = 'GET', body = undefined) => {
    const r = await send('/desk/api/talks', method, body);
    return { status: r.status, ...(await r.json()) };
  };
  const paste = async (name, text) =>
    (await (await call(`/desk/api/made/paste?name=${name}`, { method: 'POST', raw: gzipSync(text) })).json()).made.id;
  /** A board of whoever's: put(space, id, panes). */
  const put = (space, id, panes, more = {}) => {
    const r = desk.put(space, id, { name: id, version: 0, layout: { ...migrate({}), panes, cables: [] }, ...more });
    assert.equal(r.status, 200, r.error);
  };
  return { ...s, send, sure, post, code, pair, join, offers, say, rpc, use, talks, paste, put };
}
/** The same with Work open, a card with code on a board there, and a computer that answers. */
async function atWork(t) {
  const w = await world(t);
  await open(w.call, 'work');
  const { email: space } = await stateOf(w.call),
    made = await w.paste('Planner', '<p>one</p>');
  w.put(space, 'plans', [pane('m1', 'made', { made, title: 'Planner' }), pane('n1', 'text', { text: 'x' })]);
  const pc = (await w.pair()).body,
    line = await w.join(pc.token);
  assert.equal((await w.offers(pc.token)).status, 200);
  return { ...w, space, made, pc, line };
}

test('the words and tools of a run in Work: everything named there is there, and nothing else is', () => {
  for (const start of LEFT)
    assert.ok(
      SYSTEM.split('\n').some((x) => x.startsWith(start)),
      `nothing begins: ${start}`,
    );
  assert.ok(WORK_SYSTEM.length < 8000, `${WORK_SYSTEM.length}`);
  for (const no of ['new_card', 'websites', 'named_elsewhere', 'hetu_code', 'feedback', 'lacks', 'plan:'])
    assert.ok(!WORK_SYSTEM.includes(no), no);
  for (const tool of WORK_TOOLS) {
    const has = Object.keys(tool.inputSchema.properties);
    assert.deepEqual(has.toSorted(), IN_WORK[tool.name].toSorted(), tool.name);
    for (const need of tool.inputSchema.required ?? []) assert.ok(has.includes(need));
  }
});

test('a computer is paired with Work for Claude Code alone, and each profile sees only its own', async (t) => {
  const w = await world(t);
  await open(w.call, 'work');
  assert.equal((await w.pair({ work: undefined })).body.error.includes('too old for Work'), true);
  assert.match((await w.pair({ abilities: ['model'] })).body.error, /no other Hetu/);
  const { status, body: pc } = await w.pair();
  assert.deepEqual([status, pc.work], [200, true]);
  const row = w.db.prepare('SELECT email, may FROM desk_computers').get();
  assert.deepEqual([row.email.startsWith('space:'), row.may], [true, '["agent"]']);
  await w.join(pc.token);
  // Whatever else it says it offers isn't taken.
  await w.offers(pc.token, {}, [{ engine: 'model', id: 'gemma', name: 'Gemma', on: true }]);
  const mine = await (await w.send('/desk/api/computers')).json();
  assert.deepEqual(
    mine.computers.map((c) => [c.name, c.models]),
    [['Office PC', []]],
  );
  for (const [method, p] of [
    ['POST', '/desk/api/computers/try'],
    ['POST', '/desk/api/computers/cancel'],
    ['GET', '/desk/api/computers/google'],
    ['POST', `/desk/api/computers/${pc.id}/code`],
    ['PUT', `/desk/api/storage/home/${pc.id}`],
    ['PUT', `/desk/api/storage/taker/${pc.id}`],
    ['GET', '/desk/api/computers/files/Hetu-Client.zip'],
  ])
    assert.equal((await w.send(p, method, method === 'GET' ? undefined : {})).status, 404, p);
  // What the computer itself may ask is a list too.
  assert.equal((await w.post('/desk/client/figures', {}, pc.token)).status, 404);
  assert.equal(mayAskFrom(row.email, 'GET', '/desk/client/file/board/plans'), false);
  // Personal hears how many there are, and nothing of them.
  await open(w.call, 'personal');
  assert.equal((await stateOf(w.call)).workComputers, 1);
  const text = await (await w.send('/desk/api/computers')).text();
  assert.ok(!text.includes('Office') && !text.includes(pc.id));
  assert.equal((await w.send(`/desk/api/computers/${pc.id}`, 'DELETE')).status, 404);
  // And it can end them.
  const r = await w.send('/desk/api/computers/work', 'DELETE');
  assert.deepEqual(await r.json(), { gone: 1 });
  assert.equal((await w.offers(pc.token)).status, 401);
  assert.equal((await stateOf(w.call)).workComputers, 0);
  // One that's paired in Personal is as before, and a client that knows no Work can do it.
  const own = (await w.pair({ work: undefined })).body;
  assert.equal(own.work, undefined);
  await open(w.call, 'work');
  assert.equal((await (await w.send('/desk/api/computers')).json()).computers.length, 0);
});

test('the check for pairing in Work opens nothing else', async (t) => {
  const w = await world(t);
  await open(w.call, 'work');
  await w.code();
  await open(w.call, 'personal');
  assert.equal((await w.send('/desk/api/computers/code', 'POST', {})).status, 428, 'not Personal’s either');
});

test('a message in a card’s chat is answered by Work’s computer, and a change waits for Fran', async (t) => {
  const w = await atWork(t);
  let a = await w.talks('POST', { card: 'm1', words: 'Say two instead' });
  assert.equal(a.status, 200, a.error);
  const job = await until(() => w.line.jobs[0]);
  assert.deepEqual([job.engine, job.request.system], ['agent', WORK_SYSTEM]);
  assert.ok(!JSON.stringify(job).includes(w.space), 'a job names no space');
  await w.say(w.pc.token, job, { took: true });
  const { result } = await w.rpc(job, 'tools/list');
  assert.deepEqual(result.tools, WORK_TOOLS);
  assert.equal((await w.use(job, 'card_read')).code, '<p>one</p>');
  // An argument that Personal's tools have and Work's don't.
  for (const [tool, args] of [
    ['card_read', { note: 'x' }],
    ['card_read', { hetu_code: 'x' }],
    ['card_suggest', { board: [] }],
    ['card_suggest', { lacks: {} }],
  ]) {
    const r = await w.use(job, tool, args);
    assert.ok(r.wrong && /isn’t there in Work/.test(r.problem), JSON.stringify([args, r]));
  }
  const r = await w.use(job, 'card_suggest', {
    edits: [{ old: 'one', new: 'two' }],
    changes: 'Says two',
    why: 'Fran asked',
  });
  assert.equal(r.wrong, false, JSON.stringify(r));
  await w.say(w.pc.token, job, { text: 'It says two.', new: true }, { done: true });
  a = await until(async () => {
    const x = await w.talks();
    return x.talks[0].said.length > 1 && x;
  });
  assert.equal(a.talks[0].said.at(-1).words, 'It says two.');
  const [o] = (await (await w.send('/desk/api/changes')).json()).offered;
  assert.equal(o.id, w.made);
  const used = await w.send(`/desk/api/made/${w.made}/offer`, 'POST', { offer: o.offer, reach: o.reach });
  assert.equal(used.status, 200, await used.clone().text());
  assert.equal((await (await w.send(`/desk/api/made/${w.made}`)).json()).code, '<p>two</p>');
});

test('boards have no chat in Work, files can’t be sent, and other presses aren’t there', async (t) => {
  const w = await atWork(t);
  assert.match((await w.talks('POST', { card: chatOf('plans'), words: 'Hi' })).error, /no chat in Work/);
  assert.match((await w.talks('POST', { card: 'm1', words: 'Hi', files: ['x'] })).error, /Files/);
  for (const what of ['auto', 'apply', 'go', 'start', 'send-on']) {
    const r = await w.send('/desk/api/agent', 'POST', { do: what, card: 'm1', on: true });
    assert.equal(r.status, 409, what);
  }
  assert.equal(w.line.jobs.length, 0);
});

test('without a computer of Work’s nothing answers, also when Personal has one', async (t) => {
  const w = await world(t),
    pc = (await w.pair({ work: undefined })).body,
    line = await w.join(pc.token);
  await w.offers(pc.token);
  await open(w.call, 'work');
  const { email: space } = await stateOf(w.call),
    made = await w.paste('Planner', '<p>one</p>');
  w.put(space, 'plans', [pane('m1', 'made', { made })]);
  const a = await w.talks('POST', { card: 'm1', words: 'Hello' });
  assert.equal(a.status, 200);
  assert.ok(!a.agent || a.agent.there === 'off', JSON.stringify(a.agent));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(line.jobs.length, 0);
});

test('a card copied from Personal brings its newest code, and no word of what was there', async (t) => {
  const w = await world(t);
  await open(w.call, 'work');
  await open(w.call, 'personal');
  const old = await w.paste('Planner', `<p>${WORD} first</p>`);
  const { draft } = await (await w.send(`/desk/api/made/${old}/edit`)).json();
  // A second version, by the editor, and words of Personal's in all that goes with a card.
  const saved = await w.call(`/desk/api/made/${old}/save`, {
    method: 'PUT',
    raw: gzipSync(JSON.stringify({ code: '<p>newest</p>', rev: draft?.rev })),
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  w.put(FRAN, 'diary', [pane('m1', 'made', { made: old, title: 'Planner' })]);
  await w.talks('POST', { card: 'm1', words: `${WORD} in the chat` });
  await w.send('/desk/api/story', 'POST', { card: 'm1', what: `${WORD} in the story` });
  const look = await (await w.send('/desk/api/boards/diary/work')).json(),
    r = await w.send('/desk/api/boards/diary/work', 'POST', { stamp: look.stamp });
  assert.equal(r.status, 200, await r.clone().text());
  await open(w.call, 'work');
  const state = await stateOf(w.call),
    board = state.boards.find((b) => b.layout.panes.some((p) => p.app === 'made')),
    card = board.layout.panes.find((p) => p.app === 'made').id;
  const pc = (await w.pair()).body,
    line = await w.join(pc.token);
  await w.offers(pc.token);
  const a = await w.talks('POST', { card, words: 'What is it?' });
  assert.equal(a.status, 200, a.error);
  const job = await until(() => line.jobs[0]);
  await w.say(pc.token, job, { took: true });
  const read = [];
  for (const args of [{}, { board: true }, { values: true }, { docs: '' }, { card: 'm1' }, { card }])
    read.push(await w.use(job, 'card_read', args));
  assert.equal(read[0].code, '<p>newest</p>');
  for (const x of [job, a, state, ...read])
    assert.ok(!JSON.stringify(x).includes(WORD), JSON.stringify(x).slice(0, 400));
});

test('Stop everything pressed in Personal, and removing the computer, each end a run', async (t) => {
  const w = await atWork(t),
    begin = async (words) => {
      const n = w.line.jobs.length;
      assert.equal((await w.talks('POST', { card: 'm1', words })).status, 200);
      const job = await until(() => w.line.jobs[n]);
      await w.say(w.pc.token, job, { took: true });
      return job;
    },
    goes = async (job) =>
      (
        await fetch(`${w.base}/desk/client/live/agent/${job.job}`, {
          headers: { authorization: `Bearer ${w.pc.token}` },
        })
      ).status;
  const one = await begin('One');
  assert.equal(await goes(one), 200);
  // Pressed in Personal, it ends what goes on in Work.
  await open(w.call, 'personal');
  assert.equal((await w.send('/desk/api/halt', 'POST', {})).status, 200);
  assert.equal(await goes(one), 404);
  assert.equal((await w.sure('/desk/api/halt', 'POST', { on: false })).status, 200);
  await open(w.call, 'work');
  const two = await begin('Two');
  assert.equal(await goes(two), 200);
  assert.equal((await w.send(`/desk/api/computers/${w.pc.id}`, 'DELETE')).status, 200);
  assert.equal(await goes(two), 401);
  assert.equal((await w.rpc(two, 'tools/list'))?.result, undefined);
  await until(() => w.line.over);
});

test('from Personal, and for its AIs, no chat or computer of Work is there', async (t) => {
  const w = await atWork(t);
  assert.equal((await w.talks('POST', { card: 'm1', words: `${WORD} at work` })).status, 200);
  await until(() => w.line.jobs[0]);
  await open(w.call, 'personal');
  for (const p of [
    '/desk/api/talks',
    '/desk/api/computers',
    '/desk/api/state',
    '/desk/api/changes',
    '/desk/api/ais/x',
  ]) {
    const text = await (await w.send(p)).text();
    for (const x of [WORD, w.space, w.pc.id, 'Office PC']) assert.ok(!text.includes(x), `${p} tells of ${x}`);
  }
  for (const tool of [
    'pending_messages',
    'wish_list',
    'card_chat',
    'feedback_list',
    'computer_tools',
    'board_working',
  ]) {
    const r = await w.post('/admin/desk', { tool, args: { card: 'm1' } }, 'a'.repeat(40)),
      text = JSON.stringify(r.body);
    for (const x of [WORD, w.space, w.pc.id, 'Office PC']) assert.ok(!text.includes(x), `${tool} tells of ${x}`);
  }
});
