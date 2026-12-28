import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { makeRelay } from '../src/relay.js';

/** A stand-in app MCP server. `sse` answers as an event stream, like Invento's SDK server does. */
async function fakeApp(t, { token = 'tok', sse = false } = {}) {
  const state = {
    tools: [{ name: 'whoami', description: 'Who you are', inputSchema: { type: 'object' } }],
    calls: [],
    down: false,
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (state.down) {
        res.writeHead(503);
        return res.end();
      }
      if (req.headers.authorization !== `Bearer ${token}`) {
        res.writeHead(401);
        return res.end();
      }
      const m = JSON.parse(body);
      const result =
        m.method === 'tools/list'
          ? { tools: state.tools }
          : (state.calls.push(m.params),
            state.reply ? state.reply(m.params) : { content: [{ type: 'text', text: `ran ${m.params.name}` }] });
      const msg = JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
      if (sse) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`event: message\ndata: ${msg}\n\n`);
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(msg);
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, state };
}

test("each app's tools show with its prefix, JSON or event stream, and calls go to the right app under the original name", async (t) => {
  const a = await fakeApp(t, { sse: true }),
    b = await fakeApp(t);
  const relay = makeRelay([
    { prefix: 'invento', label: 'Invento', url: a.url, token: 'tok' },
    { prefix: 'garden', label: 'Thought garden', url: b.url, token: 'tok' },
  ]);
  const { tools } = await relay.list();
  assert.deepEqual(
    tools.map((x) => x.name),
    ['invento_whoami', 'garden_whoami'],
  );
  assert.match(tools[0].description, /^\[Invento\]/);
  const r = await relay.call('garden_whoami', { x: 1 });
  assert.equal(r.content[0].text, 'ran whoami');
  assert.deepEqual(b.state.calls[0], { name: 'whoami', arguments: { x: 1 } });
  assert.equal(await relay.call('search', {}), null, 'not a relayed tool');
});

test('a tool added in the app shows once the short cache runs out, with no restart, and the change is noticed', async (t) => {
  const a = await fakeApp(t);
  let clock = 0;
  const relay = makeRelay([{ prefix: 'invento', label: 'Invento', url: a.url, token: 'tok' }], { now: () => clock });
  await relay.list();
  a.state.tools.push({ name: 'add_item', description: 'Add', inputSchema: { type: 'object' } });
  assert.equal((await relay.list()).tools.length, 1, 'cached for a moment');
  clock += 31_000;
  const next = await relay.list();
  assert.deepEqual(
    next.tools.map((x) => x.name),
    ['invento_whoami', 'invento_add_item'],
  );
});

test('an app that is down drops out, the others stay, and a call to it says so', async (t) => {
  const a = await fakeApp(t),
    b = await fakeApp(t);
  let clock = 0;
  const relay = makeRelay(
    [
      { prefix: 'invento', label: 'Invento', url: a.url, token: 'tok' },
      { prefix: 'garden', label: 'Thought garden', url: b.url, token: 'tok' },
    ],
    { now: () => clock },
  );
  a.state.down = true;
  assert.deepEqual(
    (await relay.list()).tools.map((x) => x.name),
    ['garden_whoami'],
  );
  assert.match(relay.status()[0].error, /503/);
  const r = await relay.call('invento_whoami', {});
  assert.equal(r.isError, true);
  a.state.down = false;
  clock += 31_000;
  assert.equal((await relay.list()).tools.length, 2, 'back once it answers again');
});

test('an app with no URL or token is left out; a wrong token makes it drop out', async (t) => {
  const a = await fakeApp(t);
  const relay = makeRelay([
    { prefix: 'invento', label: 'Invento', url: a.url, token: 'wrong' },
    { prefix: 'garden', label: 'Thought garden', url: '', token: 'x' },
  ]);
  assert.deepEqual(relay.apps, ['invento']);
  assert.deepEqual((await relay.list()).tools, []);
});

test("an app's own error comes back as its message; a timeout says the change may have gone through", async (t) => {
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      const m = JSON.parse(b);
      if (m.method === 'tools/list') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: m.id,
            result: { tools: [{ name: 'slow' }, { name: 'bad' }, { name: 'bad' }] },
          }),
        );
      }
      if (m.params.name === 'slow') return setTimeout(() => res.end('{}'), 500);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'Unknown tool bad' } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const relay = makeRelay(
    [{ prefix: 'invento', label: 'Invento', url: `http://127.0.0.1:${server.address().port}/mcp`, token: 't' }],
    { callTimeoutMs: 100, reserved: ['invento_reserved'] },
  );
  assert.deepEqual(
    (await relay.list()).tools.map((x) => x.name),
    ['invento_slow', 'invento_bad'],
    'duplicates dropped',
  );
  assert.match((await relay.call('invento_bad', {})).content[0].text, /Unknown tool bad/);
  assert.match((await relay.call('invento_slow', {})).content[0].text, /may have gone through/);
});

test('an app cannot add a tool under a name the graph keeps for itself', async (t) => {
  const a = await fakeApp(t);
  a.state.tools.push({ name: 'search', description: 'x' });
  const relay = makeRelay([{ prefix: 'invento', label: 'Invento', url: a.url, token: 'tok' }], {
    reserved: ['invento_search'],
  });
  assert.deepEqual(
    (await relay.list()).tools.map((x) => x.name),
    ['invento_whoami'],
  );
});

test('graph ids in the arguments reach the app as its own ids', async (t) => {
  const a = await fakeApp(t);
  const relay = makeRelay([{ prefix: 'garden', label: 'Thought garden', url: a.url, token: 'tok' }]);
  await relay.call('garden_whoami', {
    id: 'garden:thought:ab12',
    ids: ['garden:thought:cd34'],
    other: 'invento:item:3',
  });
  assert.deepEqual(a.state.calls[0].arguments, { id: 'ab12', ids: ['cd34'], other: 'invento:item:3' });
});

test('to-do ids and box ids reach the app as its own: a box by the code on its label', async (t) => {
  const a = await fakeApp(t),
    b = await fakeApp(t);
  const codes = { 'invento:box:1': 'F-001' };
  const relay = makeRelay(
    [
      { prefix: 'todo', label: 'To-do', url: a.url, token: 'tok' },
      { prefix: 'invento', label: 'Invento', url: b.url, token: 'tok' },
    ],
    {
      resolve: (id) => {
        if (id === 'invento:box:9') throw new Error('db');
        return codes[id] ?? null;
      },
    },
  );
  await relay.call('todo_whoami', {
    id: 'todo:task:9f00ab',
    list: 'todo:list:L1',
    ids: ['todo:task:012345678901234567890123'],
  });
  assert.deepEqual(
    a.state.calls[0].arguments,
    { id: '9f00ab', list: 'L1', ids: ['012345678901234567890123'] },
    'an all-digit task id stays text',
  );
  const r = await relay.call('invento_whoami', {
    code: 'invento:box:1',
    other: 'invento:box:2',
    broken: 'invento:box:9',
    item_id: 'invento:item:31',
  });
  assert.ok(!r.isError);
  assert.deepEqual(
    b.state.calls[0].arguments,
    { code: 'F-001', other: 'invento:box:2', broken: 'invento:box:9', item_id: 31 },
    'an unknown box, or a lookup that fails, is left for the app to answer',
  );
});

test("an app's own tool names in descriptions and error hints carry the prefix they have here", async (t) => {
  const a = await fakeApp(t);
  a.state.tools = [
    {
      name: 'get_task',
      description: 'One task. Find ids with find_tasks or search.',
      inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'From find_tasks' } } },
    },
    { name: 'find_tasks', description: 'Tasks in a list. Not todo_find_tasks twice.', inputSchema: { type: 'object' } },
    { name: 'search', description: 'x' },
  ];
  a.state.reply = (p) =>
    p.name === 'get_task'
      ? { content: [{ type: 'text', text: 'No task "x". Find it with find_tasks first.' }], isError: true }
      : { content: [{ type: 'text', text: '{"note":"find_tasks"}' }] };
  const relay = makeRelay([{ prefix: 'todo', label: 'To-do', url: a.url, token: 'tok' }]);
  const { tools } = await relay.list();
  assert.equal(
    tools[0].description,
    '[To-do] One task. Find ids with todo_find_tasks or search.',
    'one-word names like search are ordinary words and stay',
  );
  assert.equal(tools[0].inputSchema.properties.id.description, 'From todo_find_tasks');
  assert.equal(tools[1].description, '[To-do] Tasks in a list. Not todo_find_tasks twice.', 'never prefixed twice');
  assert.equal(
    (await relay.call('todo_get_task', {})).content[0].text,
    'No task "x". Find it with todo_find_tasks first.',
  );
  assert.equal(
    (await relay.call('todo_find_tasks', {})).content[0].text,
    '{"note":"find_tasks"}',
    "answers that are not errors are the app's data and stay as sent",
  );
});
