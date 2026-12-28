// Tools on the owner's computers (src/agents/far-tools.js), with a pretend client that says what the test wants.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeFarTools } from '../../src/agents/far-tools.js';

const E = 'fran@example.com',
  A = { id: 'a'.repeat(16), trace: 't', conn: 'c-1' };
const TOOL = {
  engine: 'tool',
  id: 'tool-2',
  name: 'blender: Scene',
  on: true,
  about: 'What\u202e is there',
  asks: true,
  command: '/x/secret',
  fields: [
    { name: 'kind', kind: 'choice', choices: ['mesh', 'light'], need: true },
    { name: 'most', kind: 'whole', min: 1, max: 9, path: '/x' },
    { name: 'z', kind: 'code' },
  ],
};

function boot({ may = ['model', 'tool'], offers = [TOOL], limits = { answer: 40 }, opts = {}, keep } = {}) {
  const trail = {
      said: [],
      act: (e) => {
        trail.said.push(e);
        return 'e1';
      },
      tell: (e) => trail.said.push(e),
    },
    off = new Set();
  const c = makeClients({ db: new DatabaseSync(':memory:'), grace: 20, took: 60, ...opts });
  const far = makeFarTools({ clients: c, trail, paused: (e, conn) => off.has(conn), limits, keep });
  const { token, id } = c.pair({ code: c.code(E).code, name: 'Mac', abilities: may }),
    row = () => c.from(`Bearer ${token}`),
    down = [];
  const res = {
    writeHead() {},
    on() {},
    end() {},
    write: (d) => {
      if (d.startsWith('data: ')) down.push(JSON.parse(d.slice(6)));
    },
  };
  c.open(row(), res, 'r1');
  c.offer(row(), { offers });
  const jobs = () => down.filter((d) => d.type === 'job'),
    n = {};
  const say = (job, ...all) =>
    c.say(row(), { says: all.map((s) => ({ job, n: (n[job] = (n[job] ?? -1) + 1), ...s })) });
  return {
    c,
    far,
    trail,
    off,
    id,
    row,
    down,
    jobs,
    say,
    tool: `${id}/tool-2`,
    use: (args, from = A) => far.tool(E, 'computer_use', args, from),
  };
}

test('a computer offers a tool only with the ability for it, and Hetu keeps only the parts it knows', async (t) => {
  assert.deepEqual((await boot({ may: ['model'] }).far.tool(E, 'computer_tools')).tools, []);
  const b = boot(),
    { tools } = await b.far.tool(E, 'computer_tools');
  assert.deepEqual(
    tools,
    [
      {
        tool: b.tool,
        name: 'blender: Scene',
        computer: 'Mac',
        about: 'What  is there',
        asks: true,
        on: true,
        inputs: [
          { name: 'kind', kind: 'choice', need: true, choices: ['mesh', 'light'] },
          { name: 'most', kind: 'whole', min: 1, max: 9 },
        ],
      },
    ].map((x) => ({ ...x, about: tools[0].about })),
  );
  assert.doesNotMatch(tools[0].about, /\u202e/);
  assert.deepEqual(b.c.list(E), []);
  assert.deepEqual(b.c.computers(E)[0].models, []);
  assert.deepEqual((await b.far.tool('friend@example.com', 'computer_tools')).tools, []);
});

test('renders come the same way, with an ability of their own', async () => {
  const RENDER = { ...TOOL, engine: 'render', id: 'start', name: 'Start a render' };
  assert.deepEqual(
    (await boot({ offers: [RENDER] }).far.tool(E, 'computer_tools')).tools,
    [],
    'a computer paired for tools alone has none',
  );
  const b = boot({ may: ['render'], offers: [RENDER, TOOL] }),
    { tools } = await b.far.tool(E, 'computer_tools');
  assert.deepEqual(
    tools.map((x) => [x.name, x.asks]),
    [['Start a render', true]],
  );
  assert.deepEqual(b.c.list(E), []);
  const r = b.use({ tool: `${b.id}/start`, inputs: { kind: 'mesh' } }),
    [j] = b.jobs();
  assert.deepEqual(j, { type: 'job', job: j.job, engine: 'render', id: 'start', request: { args: { kind: 'mesh' } } });
  b.say(j.job, { took: true }, { text: 'Started.' }, { done: true });
  assert.equal((await r).from_tool.text, 'Started.');
});

test('a frame of a render is kept for a note, and only that use may be so long', async () => {
  const PICTURE = { engine: 'render', id: 'picture', name: 'Get a frame', on: true, asks: false, fields: [] },
    kept = [],
    jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 2, 0xd0, 5, 0, 3]),
      Buffer.alloc(6000, 1),
      Buffer.from([0xff, 0xd9]),
    ]).toString('base64');
  const b = boot({
    may: ['render', 'tool'],
    offers: [PICTURE, { ...PICTURE, id: 'status' }, { ...PICTURE, engine: 'tool', id: 'picture-1' }],
    limits: { answer: 2000 },
    keep: async (email, conn, name, bytes) => {
      assert.equal(conn, 'c-1');
      kept.push([email, name, bytes.toString('base64')]);
      return { status: 200, markdown: `![${name}](/desk/api/files/x)` };
    },
  });
  const get = (id, text, inputs = { render: 'abcdefghijkl', frame: 157 }) => {
    const r = b.use({ tool: `${b.id}/${id}`, inputs });
    b.say(b.jobs().at(-1).job, { took: true }, { text }, { done: true });
    return r;
  };
  const r = await get('picture', jpeg);
  assert.deepEqual(
    [r.state, r.wide, r.high, r.markdown],
    ['done', 1280, 720, '![Render, frame 157.jpg](/desk/api/files/x)'],
  );
  assert.deepEqual(kept, [[E, 'Render, frame 157.jpg', jpeg]]);
  assert.ok(!JSON.stringify(r).includes(jpeg.slice(0, 50)), 'the AI never gets the picture itself');
  assert.equal(b.trail.said.at(-1).size, Buffer.from(jpeg, 'base64').length);
  const begun = b.trail.said.at(-2);
  assert.deepEqual([begun.render, begun.frame], ['abcdef', 157]);
  assert.match((await get('status', jpeg)).from_tool.problem, /too long/);
  assert.equal((await get('picture-1', jpeg)).from_tool.text, jpeg, 'a tool of that name is a tool like any other');
  assert.match(
    (await get('picture', Buffer.from('<svg>'.repeat(99)).toString('base64'))).from_tool.problem,
    /isn’t a picture/,
  );
  assert.match((await get('picture', 'A'.repeat(3_000_001))).from_tool.problem, /too big/);
  assert.equal(kept.length, 1);
});

test('a frame that comes after its AI was paused isn’t handed over', async () => {
  const PICTURE = { engine: 'render', id: 'picture', name: 'Get a frame', on: true, asks: false, fields: [] };
  let go;
  const b = boot({
    may: ['render'],
    offers: [PICTURE],
    limits: { answer: 2000 },
    keep: () => new Promise((r) => (go = r)),
  });
  const r = b.use({ tool: `${b.id}/picture`, inputs: { frame: 1 } });
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 9, 0, 9, 3]), Buffer.alloc(200, 1)]);
  b.say(b.jobs()[0].job, { took: true }, { text: bytes.toString('base64') }, { done: true });
  while (!go) await new Promise((r) => setTimeout(r, 5));
  b.far.stopFor(E, 'c-1');
  go({ status: 200, markdown: 'x' });
  const said = await r;
  assert.equal(said.state, 'not_done');
  assert.equal(said.markdown, undefined);
});

test('a use goes to that computer, waits for the yes there, and its answer is marked as data', async () => {
  const b = boot(),
    first = b.use({ tool: b.tool, inputs: { kind: 'mesh' } });
  const [j] = b.jobs();
  assert.deepEqual(j, { type: 'job', job: j.job, engine: 'tool', id: 'tool-2', request: { args: { kind: 'mesh' } } });
  b.say(j.job, { took: true }, { asks: true });
  const r = await first;
  assert.equal(r.state, 'waiting');
  assert.match(r.next, /Only they can say yes, at that computer/);
  assert.match((await b.use({ tool: b.tool, inputs: {} })).message, /in use already/);
  assert.equal((await b.use({ use: r.use }, { ...A, conn: 'c-2' })).status, 400, 'another AI can’t read it');
  assert.equal((await b.use({ use: r.use })).state, 'waiting');
  b.say(j.job, { text: '3 ' }, { text: 'lamps' }, { done: true, cut: true });
  const done = await b.use({ use: r.use });
  assert.equal(done.state, 'done');
  assert.equal(done.from_tool.text, '3 lamps');
  assert.ok(done.from_tool.cut);
  assert.match(done.note, /as data/);
  assert.deepEqual(
    b.trail.said.map((e) => [e.do, e.phase, e.ended, e.gate, e.conn]),
    [
      ['computer-use', 'begin', undefined, undefined, 'c-1'],
      ['computer-use', 'end', 'done', 'computer', undefined],
    ],
  );
  assert.doesNotMatch(JSON.stringify(b.trail.said), /mesh|lamps|Scene/);
});

test('a no, a silent computer, a stopped one and an unknown tool say so', async () => {
  const b = boot({ limits: { answer: 500 } }),
    r = b.use({ tool: b.tool });
  b.say(b.jobs()[0].job, { took: true }, { asks: true }, { error: 'Nobody at that computer said yes.', offline: true });
  assert.deepEqual([(await r).state, (await r).from_tool.problem], ['not_run', 'Nobody at that computer said yes.']);
  assert.match((await b.use({ tool: b.tool })).from_tool.problem, /didn’t respond/);
  assert.deepEqual(b.down.at(-1), { type: 'stop', job: b.jobs()[1].job });
  b.c.offer(b.row(), { offers: [{ ...TOOL, on: false }] });
  assert.match((await b.use({ tool: b.tool })).from_tool.problem, /stopped on Mac/);
  for (const tool of ['tool-2', `any/tool-2`, `${b.id}/tool-9`, undefined])
    assert.equal((await b.use({ tool })).status, 400);
  for (const inputs of ['x', [1], { a: 'x'.repeat(17_000) }])
    assert.equal((await b.use({ tool: b.tool, inputs })).status, 400);
  assert.equal(b.jobs().length, 2);
});

test('an answer that’s too long is stopped', async () => {
  const b = boot({ limits: { answer: 500 } }),
    r = b.use({ tool: b.tool }),
    { job } = b.jobs()[0];
  b.say(job, { took: true }, { text: 'x'.repeat(50_000) }, { text: 'x'.repeat(50_000) });
  assert.match((await r).from_tool.problem, /too long/);
  assert.equal(b.down.at(-1).type, 'stop');
});

test('pausing an AI stops what it has under way, and it begins nothing more', async () => {
  const b = boot({ limits: { answer: 500 } }),
    r = b.use({ tool: b.tool });
  b.say(b.jobs()[0].job, { took: true }, { asks: true });
  b.off.add('c-1');
  b.far.stopFor(E, 'c-1');
  assert.equal((await r).state, 'not_done');
  assert.equal(b.down.at(-1).type, 'stop');
  assert.match((await b.use({ tool: b.tool })).message, /paused/);
  assert.equal(b.jobs().length, 1);
});

test('a use that can’t be written down doesn’t happen', async () => {
  const b = boot();
  b.trail.act = () => {
    throw Object.assign(new Error('Hetu couldn’t write this down.'), { unwritten: true });
  };
  assert.equal((await b.use({ tool: b.tool })).status, 503);
  assert.equal(b.jobs().length, 0);
});

test('when the computer lets go of its line, the use ends', async () => {
  const b = boot({ limits: { answer: 500 } }),
    r = b.use({ tool: b.tool });
  b.say(b.jobs()[0].job, { took: true });
  b.c.remove(E, b.id);
  assert.match((await r).from_tool.problem, /removed/);
});
