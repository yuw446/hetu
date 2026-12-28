import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeLocal, clean, addCopy, copyOf } from '../../desk/boards/local.js';
import { KEYS } from '../../desk/custom/services.js';
import { bootAuth } from '../helpers.js';

const shelf = (room = Infinity) => {
  const m = new Map();
  return {
    m,
    getItem: (k) => m.get(k) ?? null,
    setItem(k, v) {
      if (v.length > room) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      m.set(k, v);
    },
    removeItem: (k) => {
      m.delete(k);
    },
  };
};
const asker = (options) => {
  const local = makeLocal(options);
  return async (path, method = 'GET', body) => {
    const r = await local(path, { method, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
};

test('signed out, / is the open board, which may reach only the AIs; without a desk it stays the plain sign-in', async (t) => {
  const w = await bootAuth(t, { dev: '' });
  const r = await w.call('/'),
    page = await r.text(),
    csp = r.headers.get('content-security-policy');
  assert.match(page, /<html[^>]* data-open/);
  assert.match(page, /href="\/login">Sign in with Google/);
  assert.match(
    csp,
    /connect-src https:\/\/api\.anthropic\.com https:\/\/api\.openai\.com https:\/\/generativelanguage\.googleapis\.com https:\/\/openrouter\.ai;/,
  );
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, new RegExp(`; frame-src ${w.base}/desk/open/;`), 'only the pages of Hetu’s own cards');
  assert.doesNotMatch(csp, /unsafe/);
  assert.equal((page.match(/<circle/g) || []).length, 55);
  for (const [, f] of page.matchAll(/(?:src|href)="(\/desk\/[^"]+)"/g)) assert.equal((await w.call(f)).status, 200, f);
  assert.equal((await w.call('/desk/api/state')).status, 401, 'the server’s own data still needs a sign-in');
  assert.doesNotMatch(await (await w.call('/account')).text(), /data-open/);
});

test('every script the desk imports is served', async (t) => {
  const w = await bootAuth(t),
    seen = ['desk.js'];
  for (const f of seen) {
    const r = await w.call(`/desk/${f}`);
    assert.equal(r.status, 200, f);
    for (const [, name, later] of (await r.text()).matchAll(
      /(?:^import\b[^'"]*|\bimport\()['"](\.{1,2}\/[\w/-]+\.js)['"]|\bget\('([\w/-]+\.js)'\)/gm,
    )) {
      const at = later ?? path.posix.join(path.posix.dirname(f), name);
      if (!seen.includes(at)) seen.push(at);
    }
  }
  assert.ok(seen.includes('boards/local.js') && seen.includes('boards/layout.js'));
});

test('a board is kept in the browser, and two tabs don’t undo each other', async () => {
  const storage = shelf(),
    a = asker({ storage }),
    b = asker({ storage });
  const [first] = (await a('/desk/api/state')).boards;
  const layout = { panes: [{ id: 'p-1', app: 'wave', x: 0, y: 0, w: 288, h: 216 }] };
  const saved = await a('/desk/api/boards/desk', 'PUT', { ...first, layout });
  assert.equal(saved.status, 200);
  assert.equal(saved.board.version, 2);
  assert.equal((await b('/desk/api/changes')).boards[0].version, 2);
  const late = await b('/desk/api/boards/desk', 'PUT', { ...first, layout: {} });
  assert.equal(late.status, 409);
  assert.equal(late.board.layout.panes[0].app, 'wave');
  assert.equal((await a('/desk/api/boards/desk', 'DELETE')).status, 400, 'the last board stays');
});

test('notes: made, changed, found, put in the bin and taken out', async () => {
  let time = Date.parse('2026-12-23');
  const ask = asker({ storage: shelf(), now: () => time });
  const { note } = await ask('/desk/api/notes', 'POST', { title: 'Milk', body: 'and bread' });
  const next = await ask(`/desk/api/notes/${note.id}`, 'PUT', {
    title: 'Milk',
    body: 'and rice',
    tags: ['shop'],
    version: 1,
  });
  assert.equal(next.note.version, 2);
  assert.equal(
    (await ask(`/desk/api/notes/${note.id}`, 'PUT', { title: 'x', body: '', tags: [], version: 1 })).status,
    409,
  );
  assert.equal((await ask('/desk/api/notes?q=RICE%20shop')).notes.length, 1);
  await ask(`/desk/api/notes/${note.id}/bin`, 'POST');
  assert.equal((await ask('/desk/api/notes')).notes.length, 0);
  assert.equal((await ask(`/desk/api/notes/${note.id}`)).note.binned, true);
  assert.equal((await ask(`/desk/api/notes/${note.id}/unbin`, 'POST')).note.binned, false);
  await ask(`/desk/api/notes/${note.id}/bin`, 'POST');
  time += 31 * 864e5;
  assert.equal((await ask(`/desk/api/notes/${note.id}`)).status, 404);
});

test('a full browser says so and keeps what it had; one that keeps nothing still works', async () => {
  const storage = shelf(900),
    ask = asker({ storage });
  const { note } = await ask('/desk/api/notes', 'POST', { title: 'Small', body: '' });
  const r = await ask(`/desk/api/notes/${note.id}`, 'PUT', {
    title: 'Big',
    body: 'x'.repeat(2000),
    tags: [],
    version: 1,
  });
  assert.equal(r.status, 507);
  assert.match(r.error, /no more room/);
  assert.equal((await ask(`/desk/api/notes/${note.id}`)).note.title, 'Small');
  // What's in the bin makes room, so putting a note there helps.
  const { note: old } = await ask('/desk/api/notes', 'POST', { title: 'Old', body: 'x'.repeat(300) });
  assert.equal((await ask(`/desk/api/notes/${old.id}/bin`, 'POST')).status, 200);
  assert.equal((await ask('/desk/api/notes', 'POST', { title: 'New', body: 'y'.repeat(300) })).status, 200);
  assert.equal((await ask(`/desk/api/notes/${old.id}`)).status, 404);
  const none = asker({
    storage: {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    },
  });
  await none('/desk/api/notes', 'POST', { title: 'Here', body: '' });
  assert.equal((await none('/desk/api/notes')).notes[0].title, 'Here');
});

test('a file is added beside what’s here, and nonsense in it is dropped', () => {
  const here = clean({
    boards: [{ id: 'desk', name: 'Mine', layout: {} }],
    notes: [{ id: 'aaaa1', title: 'Old', body: '' }],
  });
  const file = {
    hetu: 1,
    boards: [
      {
        id: 'desk',
        name: 'Theirs',
        layout: {
          panes: [
            { id: 'p-1', app: 'note', piece: 'aaaa1' },
            { id: 'p-2', app: 'note' },
            { id: '<b>', app: 'note' },
          ],
          cables: [{ from: 'p-1', out: 'text', to: 'p-2', in: 'text' }],
        },
      },
      7,
    ],
    notes: [{ id: 'aaaa1', title: 'New', body: 'x' }, { id: '../x' }],
  };
  const r = addCopy(here, file);
  assert.deepEqual(
    r.boards.map((b) => b.name),
    ['Mine', 'Theirs'],
  );
  assert.deepEqual(
    r.notes.map((n) => n.title),
    ['Old', 'New'],
  );
  assert.equal(r.boards[1].id, r.open);
  assert.equal(r.boards[1].layout.panes.length, 2);
  const {
    panes: [p, q],
    deck,
    cables: [c],
  } = r.boards[1].layout;
  assert.notEqual(p.id, 'p-1');
  assert.deepEqual([c.from, c.to], [p.id, q.id]);
  assert.deepEqual(deck, [p.id, q.id]);
  assert.equal(r.boards[1].layout.panes[0].piece, r.notes[1].id);
  assert.notEqual(r.notes[1].id, 'aaaa1');
});

// ---------- Semantic cards, with a visitor's own key ----------
const KEY = 'sk-ant-visitor-key-000012345678';
const sse = (text, stop = 'end_turn') =>
  [
    '{"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":1}}}',
    JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } }),
    JSON.stringify({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 5 } }),
  ]
    .map((d) => `data: ${d}\n\n`)
    .join('');
const pane = (id, app = 'ai', more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more }),
  cord = (from, to, out = 'text', into = 'text') => ({ from, out, to, in: into });
async function visitor({
  panes = [pane('a')],
  cables = [],
  asks = {},
  key = KEY,
  reply = (p) => `did ${/Instruction: (.*)$/s.exec(p)[1]}`,
} = {}) {
  const storage = shelf(),
    tab = shelf(),
    browser = shelf(),
    sent = [];
  const send = async (url, o) => {
    sent.push({ url, ...o, body: o.body && JSON.parse(o.body) });
    if (o.method === 'GET') return new Response('{"data":[{"id":"claude-x"}]}', { status: 200 });
    const r = await reply(sent.at(-1).body.messages?.[0].content, o);
    return typeof r === 'string' ? new Response(sse(r)) : r;
  };
  const local = makeLocal({ storage, tab: () => tab, browser: () => browser, send, pause: async () => {} });
  const ask = async (path, method = 'GET', body) => {
    const r = await local(path, { method, body: body instanceof Blob ? body : body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const [board] = (await ask('/desk/api/state')).boards;
  await ask('/desk/api/boards/desk', 'PUT', { ...board, layout: { panes, cables } });
  for (const [id, text] of Object.entries(asks)) await ask(`/desk/api/ai/cards/${id}`, 'PUT', { ask: text });
  if (key) assert.equal((await ask('/desk/api/keys', 'POST', { service: 'anthropic', key })).status, 200);
  const state = () => ask('/desk/api/ai?board=desk'),
    card = async (id) => (await state()).cards.find((c) => c.card === id);
  const settle = async () => {
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if ((await state()).cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  const run = async (from, more = {}) => {
    const r = await ask('/desk/api/ai/run', 'POST', { board: 'desk', from, ...more });
    await settle();
    return r;
  };
  return { ask, state, card, run, settle, sent, storage, tab, browser };
}

test('a visitor’s key stays in the tab, or in the browser when they say so, and is never in the board or a file', async () => {
  const v = await visitor({ asks: { a: 'one' } });
  assert.deepEqual([v.tab.m.has(KEYS), v.browser.m.has(KEYS)], [true, false]);
  await v.run('a');
  for (const [, text] of v.storage.m) assert.doesNotMatch(text, /sk-ant-visitor/);
  const saved = JSON.stringify(copyOf(clean(JSON.parse(v.storage.m.get('hetu-open')))));
  assert.doesNotMatch(saved, /sk-ant-visitor|"runs"/);
  assert.match(saved, /"ask":"one"/);
  assert.doesNotMatch(JSON.stringify([await v.ask('/desk/api/keys'), await v.state()]), /sk-ant-visitor/);
  const again = await v.ask('/desk/api/keys', 'POST', { service: 'anthropic', key: KEY, remember: true });
  assert.deepEqual([again.kept, v.tab.m.has(KEYS), v.browser.m.has(KEYS)], ['browser', false, true]);
  const {
    keys: [k],
  } = await v.ask('/desk/api/keys');
  assert.deepEqual([k.ends, k.kept, k.host], ['5678', 'browser', 'api.anthropic.com']);
  assert.equal((await v.ask(`/desk/api/keys/${k.id}`, 'DELETE')).status, 200);
  assert.deepEqual([v.tab.m.has(KEYS), v.browser.m.has(KEYS)], [false, false]);
  await v.run('a');
  assert.match((await v.card('a')).problem, /Add an Anthropic API key/);
  for (const service of ['github', 'router', 'other'])
    assert.equal((await v.ask('/desk/api/keys', 'POST', { service, key: KEY })).status, 400);
});

test('a visitor’s chain: each card works from the one before, asked from the browser, at the AI’s own address only', async () => {
  const v = await visitor({
    panes: [pane('n', 'note', { piece: 'none' }), pane('a'), pane('b'), pane('go', 'button')],
    cables: [cord('go', 'a', 'trigger', 'run'), cord('a', 'b')],
    asks: { a: 'one', b: 'two' },
  });
  assert.equal((await v.run('go')).status, 200);
  assert.deepEqual(
    [(await v.card('a')).answer, (await v.card('b')).answer, (await v.card('b')).by],
    ['did one', 'did two', 'Claude'],
  );
  const posts = v.sent.filter((s) => s.method === 'POST');
  assert.match(posts[1].body.messages[0].content, /did one/);
  for (const s of v.sent) {
    assert.equal(new URL(s.url).host, 'api.anthropic.com');
    assert.doesNotMatch(s.url, /sk-ant/);
    assert.deepEqual(
      [
        s.headers['x-api-key'],
        s.headers['anthropic-dangerous-direct-browser-access'],
        s.credentials,
        s.referrerPolicy,
        s.redirect,
      ],
      [KEY, 'true', 'omit', 'no-referrer', 'error'],
    );
  }
  const {
    runs: [r],
  } = await v.ask('/desk/api/ai/cards/b/history');
  assert.deepEqual([r.answer, r.why, r.tokens, r.cameIn[0].text], ['did two', 'chain', 15, 'did one']);
  await v.run('b', { again: r.id });
  assert.match(v.sent.at(-1).body.messages[0].content, /did one/);
});

test('a visitor’s runs: a card that fails holds up the next, a pinned one costs nothing, Stop stops, a picture goes along', async () => {
  let no = true,
    hang = false;
  const v = await visitor({
    panes: [pane('c', 'camera'), pane('a'), pane('b')],
    cables: [cord('a', 'b'), cord('c', 'a', 'video', 'image')],
    asks: { a: 'one', b: 'two' },
    reply: (p, o) =>
      hang
        ? new Promise((_, stop) => o.signal.addEventListener('abort', () => stop(new Error('aborted'))))
        : no
          ? new Response('{"error":{"type":"authentication_error"}}', { status: 401 })
          : 'fine',
  });
  await v.run('a');
  assert.match((await v.card('a')).problem, /no picture/);
  const bytes = Uint8Array.from([255, 216, 255, 1, 2]),
    id = 'f'.repeat(24);
  const withPicture = async () => {
    await v.ask(`/desk/api/ai/pictures/${id}?piece=0&of=1`, 'PUT', new Blob([bytes]));
    return v.run('a', { pictures: { a: id } });
  };
  await withPicture();
  assert.match((await v.card('a')).problem, /didn’t accept your Anthropic key/);
  assert.equal((await v.card('b')).answer, '');
  no = false;
  await withPicture();
  assert.equal(
    v.sent.findLast((s) => s.body?.messages[0].content[0]?.source).body.messages[0].content[0].source.data,
    Buffer.from(bytes).toString('base64'),
  );
  assert.equal((await v.card('b')).answer, 'fine');
  hang = true;
  await v.ask('/desk/api/ai/run', 'POST', { board: 'desk', from: 'b' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await v.card('b')).state, 'running');
  await v.ask('/desk/api/ai/stop', 'POST', { board: 'desk', card: 'b' });
  await v.settle();
  assert.deepEqual([(await v.card('b')).problem, (await v.card('b')).answer], ['Stopped.', 'fine']);
  await v.ask('/desk/api/ai/run', 'POST', { board: 'desk', from: 'b' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await v.ask('/desk/api/ai/stop', 'POST', { board: 'desk', all: true, cards: ['nothing'] })).stopped, 0);
  assert.equal((await v.card('b')).state, 'running');
  assert.equal((await v.ask('/desk/api/ai/stop', 'POST', { board: 'desk', all: true })).stopped, 1);
  await v.settle();
  assert.equal((await v.card('b')).state, 'idle');
});

test('a circle of cards ends, a file brings none, and a day has a most', async () => {
  const round = { panes: [pane('a'), pane('b')], cables: [cord('a', 'b'), cord('b', 'a')] },
    v = await visitor({ ...round, asks: { a: 'one', b: 'two' } });
  await v.run('a');
  assert.equal(v.sent.filter((s) => s.method === 'POST').length, 2, 'each card once');
  const file = {
      hetu: 1,
      boards: [
        { id: 'desk', name: 'Round', layout: { ...round, panes: round.panes.map((p) => ({ ...p, folded: true })) } },
      ],
      cards: { a: { ask: 'one', answer: 'x' } },
    },
    r = addCopy(clean({}), file);
  assert.deepEqual(
    [r.boards[0].layout.cables.length, r.boards[0].layout.panes.some((p) => p.folded), Object.values(r.cards)[0].fresh],
    [1, false, true],
  );
  const at = Date.now(); // read once: read 99 times, two of these could be the same time, which counts once
  v.browser.setItem('hetu-open:runs', JSON.stringify(Array.from({ length: 99 }, (_, i) => at - 1000 - i)));
  const w = await visitor({ asks: { a: 'one' } });
  w.browser.setItem('hetu-open:runs', v.browser.getItem('hetu-open:runs'));
  await w.run('a');
  assert.equal((await w.card('a')).answer, 'did one');
  await w.run('a');
  assert.match((await w.card('a')).problem, /100 runs in a day/);
  assert.equal(w.sent.filter((s) => s.method === 'POST').length, 1);
});

test('what cards ask and answered goes along in a file, and nothing in it runs by itself', async () => {
  const file = {
    hetu: 1,
    boards: [{ id: 'desk', name: 'Theirs', layout: { panes: [pane('p-1')] } }],
    notes: [],
    cards: {
      'p-1': { ask: 'Hi', answer: 'Ho', runs: [{ id: 1, answer: '<b>' }], key: KEY },
      '__proto__x': { ask: 'no' },
      'p-9': 7,
    },
  };
  const r = addCopy(clean({ boards: [{ id: 'desk', name: 'Mine', layout: {} }] }), file),
    [id] = r.boards[1].layout.panes.map((p) => p.id);
  assert.deepEqual(Object.keys(r.cards), [id]);
  assert.deepEqual([r.cards[id].ask, r.cards[id].answer], ['Hi', 'Ho']);
  assert.doesNotMatch(JSON.stringify(r), /sk-ant/);
});
