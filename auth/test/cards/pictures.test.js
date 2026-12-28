import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makePictures, kindOf, sizeOf } from '../../src/cards/pictures.js';
import { makeLine, standIn, withPicture } from '../../src/agents/lending.js';
import { PAINTERS } from '../../src/cards/painters.js';
import { migrate, keepLook, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { foldChain, madePorts, refusal } from '../../desk/cords/patch.js';

const E = 'fran@example.com';
/** The start of a JPEG of this size, with n to tell one from another. */
const jpeg = (n = 0, w = 1024, h = 1024) => {
  const b = Buffer.alloc(200, n);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255]);
  return b;
};
const png = (w, h) => {
  const b = Buffer.alloc(200);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const seen = (file) => fs.readFileSync(file.path),
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A request's body as text, whether it came at once or bit by bit. */
const whole = async (body) => {
  if (typeof body === 'string') return body;
  const all = [];
  for await (const x of body) all.push(x);
  return Buffer.concat(all).toString();
};
const folder = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const gemini = (b) =>
  Response.json({
    status: 'completed',
    steps: [
      { type: 'thought', content: [{ type: 'image', data: jpeg(99).toString('base64') }] },
      { type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: b.toString('base64') }] },
    ],
    usage: {
      total_input_tokens: 100,
      total_output_tokens: 1120,
      total_thought_tokens: 0,
      output_tokens_by_modality: [{ modality: 'image', tokens: 1120 }],
    },
  });
const openai = (b) =>
  Response.json({
    data: [{ b64_json: b.toString('base64') }],
    usage: { input_tokens: 100, output_tokens: 1000, input_tokens_details: { text_tokens: 100, image_tokens: 0 } },
  });
const said = (text) =>
  new Response(
    [
      { type: 'content_block_delta', delta: { type: 'text_delta', text } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    ]
      .map((e) => `data: ${JSON.stringify(e)}\n\n`)
      .join(''),
  );

function boot(t, panes, cables, reply, more = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    sent = [],
    [b] = desk.list(E),
    pictures = makePictures({ db, dir: folder(t) });
  const r = desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: { panes: panes.map((p, i) => ({ x: i * 400, y: 0, w: 360, h: 360, ...p })), cables },
  });
  assert.equal(r.status, 200);
  const ai = makeAi({
    db,
    desk,
    pictures,
    keyFor: (_, s) => `${s}-key`,
    pause: async () => {},
    waitPicture: 20,
    readNote: async () => null,
    fetchImpl: async (url, o) => {
      const text = await whole(o.body),
        body = JSON.parse(text);
      if (typeof o.body !== 'string') assert.equal(o.headers['content-length'], String(Buffer.byteLength(text)));
      sent.push({ url, headers: o.headers, body });
      return reply(url, body, sent.length);
    },
    ...more,
  });
  const card = (id) => ai.state(E, 'desk').cards.find((c) => c.card === id);
  const go = async (id, again = null) => {
    const s = ai.run(E, 'desk', id, 'you', '', again);
    assert.equal(s.status, 200, s.error);
    for (let i = 0; i < 400; i++) {
      await new Promise((x) => setTimeout(x, 2));
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return card(id);
    }
    throw new Error('never settled');
  };
  return { ai, sent, card, go, pictures, desk };
}

test('a picture is known by its own bytes, with its size', () => {
  assert.deepEqual([kindOf(jpeg()), sizeOf(jpeg(0, 1536, 1024))], ['image/jpeg', { w: 1536, h: 1024 }]);
  assert.deepEqual([kindOf(png(8, 9)), sizeOf(png(8, 9))], ['image/png', { w: 8, h: 9 }]);
  const webp = Buffer.alloc(200);
  webp.write('RIFF');
  webp.write('WEBPVP8X', 8);
  webp.writeUIntLE(639, 24, 3);
  webp.writeUIntLE(479, 27, 3);
  assert.deepEqual([kindOf(webp), sizeOf(webp)], ['image/webp', { w: 640, h: 480 }]);
  for (const no of ['<svg xmlns="http://www.w3.org/2000/svg"></svg>', '<html>', ''])
    assert.equal(kindOf(Buffer.from(no.padEnd(200))), '');
  assert.equal(sizeOf(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda]), Buffer.alloc(200)])), null);
});

test('pictures are kept for their owner only, and the last ones of a card', (t) => {
  const db = new DatabaseSync(':memory:'),
    dir = folder(t),
    p = makePictures({ db, dir, noRoom: (email, n) => (email === E && n >= 1e6 ? 'Full.' : '') });
  const id = p.add(E, 'a', jpeg(1));
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.deepEqual(
    [seen(p.file('FRAN@example.com', id)), p.file(E, id).kind, p.file(E, id).size],
    [jpeg(1), 'image/jpeg', 200],
  );
  assert.equal(p.file('someone@example.com', id), null);
  assert.equal(p.file(E, '../auth.db'), null);
  assert.equal(p.add(E, 'a', Buffer.from('<html>'.padEnd(200))), '');
  assert.equal(p.add(E, 'a', jpeg(1, 9000, 10)), '', 'small in bytes, huge to show');
  for (let i = 2; i < 30; i++) p.add(E, 'a', jpeg(i), new Set([id]));
  assert.ok(p.has(E, id), 'one a card shows stays');
  assert.equal(fs.readdirSync(dir).length, 21);
  assert.equal(p.full('FRAN@example.com'), 'Full.');
  p.forget(E, 'a');
  assert.deepEqual([fs.readdirSync(dir).length, p.cards(E)], [0, []]);
});

test('a custom card holds on to pictures past the last ones of their card, within a room of its own', (t) => {
  const db = new DatabaseSync(':memory:'),
    dir = folder(t),
    p = makePictures({ db, dir, held: 600 }),
    files = () => fs.readdirSync(dir).length;
  const ids = [1, 2, 3, 4].map((i) => p.add(E, 'a', jpeg(i)));
  assert.deepEqual(
    p.last(E, ['a', 'b']).map((x) => x.id),
    ids,
    'oldest first',
  );
  assert.deepEqual(
    [ids[0], ids[0], ids[1], ids[2], ids[3], 'f'.repeat(32)].map((id) => p.hold(E, 'rate', id)),
    ['', '', '', '', 'full', 'gone'],
  );
  assert.equal(p.hold('someone@example.com', 'rate', ids[0]), 'gone', 'nobody holds another’s');
  assert.equal(p.hold(E, 'other', ids[0]), '', 'one that’s held already takes no more room');
  for (let i = 5; i < 40; i++) p.add(E, 'a', jpeg(i));
  assert.deepEqual(
    ids.map((id) => p.has(E, id)),
    [true, true, true, false],
  );
  assert.equal(files(), 23);
  p.letGo(E, 'rate', [ids[0], ids[1]]);
  assert.deepEqual(
    ids.map((id) => p.has(E, id)),
    [true, false, true, false],
    'the first is still held by the other card',
  );
  const old = p.last(E, ['a'])[0].id;
  assert.equal(p.hold(E, 'rate', old), '');
  for (let i = 40; i < 65; i++) p.add(E, 'a', jpeg(i));
  p.letGo(E, 'rate', [old], new Set([old]));
  assert.ok(p.has(E, old), 'its Picture card still shows it');
  assert.equal(p.hold(E, 'rate', old), '');
  p.letGo(E, 'rate', [old]);
  assert.ok(!p.has(E, old), 'nothing shows it now');
  p.forget(E, 'a');
  assert.equal(files(), 2);
  assert.deepEqual(p.cards(E), []);
  p.letGo(E, 'other');
  p.letGo(E, 'rate');
  assert.equal(files(), 0, 'its own card is gone, so nothing keeps it');
});

test('a custom card is given what the Picture cards plugged into it made, with the words', async (t) => {
  const image = { in: [{ name: 'pictures', type: 'image', label: 'Pictures' }], out: [] },
    cable = { from: 'a', out: 'image', to: 'rate', in: 'pictures' };
  const g = boot(
    t,
    [
      { id: 'a', app: 'paint' },
      { id: 'rate', app: 'made', made: 'a1', ports: image },
      { id: 'cap', app: 'capture' },
    ],
    [cable],
    () => gemini(jpeg(7)),
  );
  const l = g.desk.list(E)[0].layout;
  assert.deepEqual(l.cables.length, 1);
  assert.equal(l.panes[1].ports.in[0].type, 'image');
  assert.match(refusal(l, { ...cable, from: 'cap' }), /Picture cards only/);
  assert.match(madePorts(image.in, 'out').problem, /only takes in/);
  g.ai.save(E, 'a', { ask: 'A red kite' });
  await g.go('a');
  const [x] = g.ai.lastDrawn(E, ['a', 'rate', 'nowhere']);
  assert.deepEqual([x.card, x.words, x.id], ['a', 'A red kite', g.card('a').answer]);
  assert.deepEqual(g.ai.holding(E, 'rate', { keep: x.id }), { status: 200, kept: [x.id] });
  assert.equal(g.ai.holding(E, 'a', { keep: x.id }).status, 404, 'only a custom card holds some');
  assert.equal(g.ai.holding(E, 'rate', { keep: 'nothing' }).status, 404);
  assert.deepEqual(g.ai.holding(E, 'rate', { drop: [x.id] }).kept, []);
  assert.ok(g.pictures.has(E, x.id));
});

test('a loop with Picture cards says how many pictures it can make and what they cost, and goes round with them', async (t) => {
  const c = (from, out, to, into) => ({ from, out, to, in: into });
  const g = boot(
    t,
    [
      { id: 'loop', app: 'loop', rounds: 5 },
      { id: 'words', app: 'ai' },
      { id: 'a', app: 'paint' },
      { id: 'look', app: 'ai' },
      { id: 'b', app: 'paint', fine: true },
    ],
    [
      c('loop', 'round', 'words', 'text'),
      c('words', 'text', 'a', 'text'),
      c('a', 'image', 'look', 'image'),
      c('look', 'text', 'b', 'text'),
      c('a', 'image', 'b', 'image'),
      c('look', 'text', 'loop', 'back'),
    ],
    (url) => (/generativelanguage/.test(url) ? gemini(jpeg(g.sent.length)) : said('brighter')),
  );
  for (const id of ['words', 'look']) g.ai.save(E, id, { ask: id });
  assert.deepEqual(g.card('loop').loop, { per: 4, most: 20, pictures: 10, about: 0.44 });
  assert.equal(g.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 20 }).status, 200);
  for (let i = 0; i < 500 && g.card('loop').way !== 'done'; i++) await wait(4);
  assert.equal(g.card('loop').way, 'done', g.card('loop').problem);
  assert.equal(g.sent.length, 20);
  const all = g.ai.lastDrawn(E, ['a', 'b']);
  assert.equal(all.length, 10);
  assert.equal(new Set(all.map((x) => x.id)).size, 10);
  assert.match(all[0].words, /brighter/);
});

test('each maker is asked in its own way, with the shape and the detail of the card', async (t) => {
  const g = boot(t, [{ id: 'a', app: 'paint' }], [], () => gemini(jpeg(7)));
  g.ai.save(E, 'a', { ask: 'A red kite' });
  let c = await g.go('a');
  assert.deepEqual([c.problem, c.by], ['', 'Gemini']);
  assert.deepEqual(seen(g.ai.drawn(E, c.answer)), jpeg(7), 'the answer, not a sketch from its thinking');
  assert.equal(g.sent[0].url, `${PAINTERS.gemini.base}/interactions`);
  assert.equal(g.sent[0].headers['x-goog-api-key'], 'gemini-key');
  assert.deepEqual(g.sent[0].body.response_format, {
    type: 'image',
    mime_type: 'image/jpeg',
    aspect_ratio: '1:1',
    image_size: '1K',
  });
  assert.equal(g.sent[0].body.input.at(-1).text, 'A red kite');
  assert.equal(Number(g.ai.state(E, 'desk').usage.total.day.cost.toFixed(4)), 0.0338);
  assert.equal(g.ai.left(E), 99);
  const o = boot(t, [{ id: 'a', app: 'paint', who: 'openai', frame: 'wide', fine: true }], [], () => openai(jpeg(8)));
  o.ai.save(E, 'a', { ask: 'A red kite' });
  c = await o.go('a');
  assert.equal(c.by, 'OpenAI');
  assert.equal(o.sent[0].url, `${PAINTERS.openai.base}/images/generations`);
  assert.deepEqual(
    [o.sent[0].body.size, o.sent[0].body.quality, o.sent[0].body.model],
    ['1536x1024', 'high', 'gpt-image-2.6-flare'],
  );
  assert.equal(Number(o.ai.state(E, 'desk').usage.total.day.cost.toFixed(4)), 0.0305);
});

const LOOP = {
  panes: [
    { id: 'idea', app: 'ai' },
    { id: 'one', app: 'paint', who: 'openai', title: 'First try' },
    { id: 'critic', app: 'ai' },
    { id: 'two', app: 'paint', who: 'openai' },
  ],
  cables: [
    { from: 'idea', out: 'text', to: 'one', in: 'text' },
    { from: 'one', out: 'image', to: 'critic', in: 'image' },
    { from: 'one', out: 'image', to: 'two', in: 'image' },
    { from: 'critic', out: 'text', to: 'two', in: 'text' },
  ],
};
test('a chain: words make a picture, another card looks at it, and its notes make a second one from the first', async (t) => {
  let made = 0,
    asked = 0;
  const b = boot(t, LOOP.panes, LOOP.cables, (url) =>
    /images/.test(url) ? openai(jpeg(++made)) : said(['A kite over the sea', 'Make the sea calmer'][asked++]),
  );
  b.ai.save(E, 'idea', { ask: 'Write a prompt' });
  b.ai.save(E, 'critic', { ask: 'What should change?' });
  await b.go('idea');
  assert.deepEqual(
    b.sent.map((s) => s.url.split('/').slice(-2).join('/')),
    ['v1/messages', 'images/generations', 'v1/messages', 'images/edits'],
  );
  assert.equal(b.sent[1].body.prompt, 'A kite over the sea');
  assert.ok(
    JSON.stringify(b.sent[2].body).includes(jpeg(1).toString('base64')),
    'the critic is sent the first picture',
  );
  assert.deepEqual(
    [b.sent[3].body.prompt, b.sent[3].body.images],
    ['Make the sea calmer', [{ image_url: `data:image/jpeg;base64,${jpeg(1).toString('base64')}` }]],
  );
  assert.deepEqual(seen(b.ai.drawn(E, b.card('two').answer)), jpeg(2));
  // Done over later, the critic looks at the picture it had then.
  const was = b.ai.history(E, 'critic')[0];
  assert.equal(was.cameIn[0].kept, b.ai.history(E, 'one')[0].answer);
  await b.go('one');
  asked = 0;
  assert.ok(!JSON.stringify(b.sent.findLast((s) => /messages/.test(s.url)).body).includes(jpeg(1).toString('base64')));
  await b.go('critic', was.id);
  assert.ok(JSON.stringify(b.sent.findLast((s) => /messages/.test(s.url)).body).includes(jpeg(1).toString('base64')));
});

test('what can go wrong is said, costs nothing when nothing was made, and isn’t paid for twice', async (t) => {
  const lost = () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } });
    },
    unsent = () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    };
  const cases = [
    [
      'openai',
      () => Response.json({ error: { code: 'moderation_blocked', message: 'no' } }, { status: 400 }),
      /OpenAI declined/,
      100,
      1,
    ],
    ['openai', () => new Response('{}', { status: 429 }), /busy/, 100, 3],
    ['openai', lost, /broke before the picture came/, 99, 1],
    ['openai', unsent, /can’t be reached/, 100, 3],
    ['openai', () => openai(Buffer.from('<html>'.padEnd(200))), /isn’t a picture/, 99, 1],
    ['openai', () => new Response('nonsense'), /no answer Hetu can read/, 99, 1],
    ['gemini', () => Response.json({ status: 'completed', steps: [] }), /Gemini declined/, 99, 1],
  ];
  for (const [who, reply, problem, left, times] of cases) {
    const b = boot(t, [{ id: 'a', app: 'paint', who }], [], reply);
    b.ai.save(E, 'a', { ask: 'x' });
    const c = await b.go('a');
    assert.match(c.problem, problem);
    assert.equal(c.answer, '');
    assert.deepEqual([b.ai.left(E), b.sent.length], [left, times], c.problem);
  }
  const none = boot(t, [{ id: 'a', app: 'paint' }], [], () => gemini(jpeg()));
  assert.match((await none.go('a')).problem, /Write what to show/);
  const bare = boot(t, LOOP.panes.slice(1, 3), LOOP.cables.slice(1, 2), () => said('hm'));
  bare.ai.save(E, 'critic', { ask: 'Look' });
  assert.match((await bare.go('critic')).problem, /“First try” has no picture yet/);
  assert.equal(bare.sent.length, 0);
});

test('a failed one keeps the picture before it, a pinned one makes none, and a past one can be put back', async (t) => {
  let n = 0;
  const b = boot(t, [{ id: 'a', app: 'paint' }], [], () =>
    ++n === 3 ? new Response('{}', { status: 400 }) : gemini(jpeg(n)),
  );
  b.ai.save(E, 'a', { ask: 'x' });
  const first = (await b.go('a')).answer,
    second = (await b.go('a')).answer,
    third = await b.go('a');
  assert.equal(third.answer, second);
  assert.ok(third.problem);
  assert.equal(b.ai.putBack(E, 'a', b.ai.history(E, 'a').at(-1).id).status, 200);
  assert.equal(b.card('a').answer, first);
  const x = b.desk.list(E)[0];
  b.desk.put(E, 'desk', {
    name: 'Desk',
    version: x.version,
    layout: { ...x.layout, panes: x.layout.panes.map((p) => ({ ...p, pinned: true })) },
  });
  await b.go('a');
  assert.equal(n, 3);
});

test('a program on their own computer makes one: free, from a size, and only a JPEG goes along', async (t) => {
  const jobs = [],
    clients = {
      list: (_, engine) =>
        engine === 'picture' ? [{ id: 'pc/dt', name: 'Draw Things on Mac', sees: true, on: true }] : [],
      waitsFor: () => '',
      ask: async (_, id, request, how) => {
        jobs.push({ id, request, engine: how.engine });
        return { text: jpeg(5).toString('base64'), tokens: { in: 0, out: 0 }, by: 'Draw Things on Mac' };
      },
    };
  const b = boot(
    t,
    [{ id: 'a', app: 'paint', who: 'client', model: 'pc/dt', frame: 'tall' }],
    [],
    () => {
      throw new Error('no one else is asked');
    },
    { clients },
  );
  b.ai.save(E, 'a', { ask: 'A kite' });
  const c = await b.go('a');
  assert.deepEqual([c.problem, c.by], ['', 'Draw Things on Mac']);
  assert.deepEqual(jobs, [
    { id: 'pc/dt', engine: 'picture', request: { prompt: 'A kite', width: 1024, height: 1536, image: '' } },
  ]);
  assert.equal(b.ai.state(E, 'desk').usage.total.day.cost, 0);
  assert.equal(b.ai.left(E), 99, 'it counts as a run all the same');
  assert.deepEqual(
    b.ai.state(E, 'desk').painters.map((p) => [p.id, p.ready]),
    [
      ['gemini', true],
      ['openai', true],
      ['client', true],
    ],
  );
});

test('a board keeps what a Picture card is set to, an old page can’t lose it, and what it can be plugged into', () => {
  const pane = {
    id: 'a',
    app: 'paint',
    x: 0,
    y: 0,
    w: 360,
    h: 360,
    who: 'openai',
    model: 'gpt-image-2.6-flare',
    frame: 'wide',
    fine: true,
    pinned: true,
    title: 'Kite',
  };
  const stored = migrate({ v: 19, panes: [pane], cables: [] });
  assert.deepEqual(stored.panes, [pane]);
  assert.deepEqual(migrate({ v: 19, panes: [{ ...pane, frame: 'round', fine: 1 }] }).panes[0].frame, undefined);
  const { who, model, frame, fine, ...old } = pane;
  assert.deepEqual(migrate(keepLook({ v: 18, panes: [old], cables: [] }, stored)).panes[0], pane);
  const l = migrate({ v: 19, ...LOOP, panes: LOOP.panes.map((p, i) => ({ x: i * 400, y: 0, w: 360, h: 360, ...p })) });
  assert.equal(l.cables.length, 4);
  assert.match(refusal(l, { from: 'two', out: 'image', to: 'idea', in: 'image' }), /loop/);
  assert.match(foldChain(l, 'idea', () => 'n').problem, /makes pictures/);
});

test('a page from before a custom card took pictures saves its board, and loses neither the inlets nor the cords', () => {
  const at = { x: 0, y: 0, w: 300, h: 300 },
    ports = {
      in: [
        { name: 'pics', type: 'image', label: 'Pictures' },
        { name: 'words', type: 'text', label: 'Words' },
      ],
      out: [{ name: 'hold', type: 'text', label: 'Hold' }],
    };
  const cords = [
      { from: 'p', out: 'image', to: 'm', in: 'pics' },
      { from: 'm', out: 'hold', to: 'l', in: 'wait' },
    ],
    P = [
      { id: 'm', app: 'made', made: 'a123456789abc', ports, ...at },
      { id: 'p', app: 'paint', ...at },
      { id: 'l', app: 'loop', rounds: 3, ...at },
    ];
  const stored = migrate({ v: LAYOUT_VERSION, panes: P, cables: cords }),
    blind = { ...P[0], x: 24, ports: { in: [], out: ports.out } };
  const kept = migrate(keepLook({ v: 27, panes: [blind, P[1], P[2]], cables: [] }, stored));
  assert.deepEqual([kept.panes[0].x, kept.panes[0].ports, kept.cables], [24, stored.panes[0].ports, cords]);
  assert.deepEqual(
    migrate(keepLook({ v: 27, panes: [blind, P[2]], cables: [] }, stored)).cables,
    [cords[1]],
    'a card it closed takes its cords along',
  );
  assert.deepEqual(
    migrate(keepLook({ v: LAYOUT_VERSION, panes: P, cables: [] }, stored)).cables,
    [],
    'a page that knows them may unplug them',
  );
});
test('a picture goes into a request bit by bit, whole, whatever its size', async (t) => {
  const file = path.join(folder(t), 'x');
  for (const n of [199, 200, 201, 48 * 1024, 48 * 1024 + 1, 300_001]) {
    const bytes = Buffer.alloc(n, 'picture ✓');
    bytes.set([0xff, 0xd8, 0xff]);
    fs.writeFileSync(file, bytes);
    const f = { path: file, size: n, starts: bytes.toString('base64', 0, 12) },
      stand = standIn(f);
    let sent = 0;
    const body = withPicture(JSON.stringify({ say: 'a “kite”', image: stand }), stand, f, () => {
        sent++;
      }),
      text = await whole(body.bits);
    assert.deepEqual(JSON.parse(text), { say: 'a “kite”', image: bytes.toString('base64') });
    assert.deepEqual([body.length, sent], [Buffer.byteLength(text), 1]);
  }
});

test('one waits for the one before, and giving up lets nobody in early', async () => {
  const line = makeLine(),
    never = new AbortController().signal,
    stop = new AbortController(),
    order = [];
  const first = await line(never),
    second = line(stop.signal),
    third = line(never).then((over) => {
      order.push('third');
      return over;
    });
  stop.abort();
  await assert.rejects(second);
  await wait(5);
  assert.deepEqual(order, []);
  first();
  (await third)();
  (await line(never))();
});

test('cards that look at a kept picture are sent it one at a time, on every board', async (t) => {
  const looks = ['x', 'y', 'z'];
  let now = 0,
    most = 0,
    n = 0;
  const c = boot(
    t,
    [{ id: 'a', app: 'paint' }, ...looks.map((id) => ({ id, app: 'ai' }))],
    looks.map((to) => ({ from: 'a', out: 'image', to, in: 'image' })),
    () => gemini(jpeg(3)),
    {
      fetchImpl: async (url, o) => {
        if (typeof o.body === 'string') return gemini(jpeg(3));
        now++;
        most = Math.max(most, now);
        const all = [];
        for await (const x of o.body) {
          await wait(3);
          all.push(x);
        }
        now--;
        n++;
        assert.ok(Buffer.concat(all).toString().includes(jpeg(3).toString('base64')));
        await wait(10);
        return said('nice');
      },
    },
  );
  for (const id of ['a', ...looks]) c.ai.save(E, id, { ask: 'Look' });
  await c.go('a');
  assert.deepEqual([n, most, ...looks.map((id) => c.card(id).answer)], [3, 1, 'nice', 'nice', 'nice']);
});

test('Stop is heard by a card that waits for another’s picture to come in', async (t) => {
  let free;
  const held = new Promise((r) => {
    free = r;
  });
  const b = boot(
    t,
    [
      { id: 'a', app: 'paint' },
      { id: 'b', app: 'paint' },
    ],
    [],
    async (_, body) =>
      body.input.at(-1).text === 'slow'
        ? new Response(
            new ReadableStream({
              async pull(c) {
                await held;
                c.enqueue(Buffer.from(await gemini(jpeg(1)).text()));
                c.close();
              },
            }),
          )
        : gemini(jpeg(2)),
  );
  b.ai.save(E, 'a', { ask: 'slow' });
  b.ai.save(E, 'b', { ask: 'quick' });
  b.ai.run(E, 'desk', 'a');
  await wait(20);
  b.ai.run(E, 'desk', 'b');
  await wait(20);
  b.ai.stop(E, 'desk', 'b');
  await wait(20);
  assert.deepEqual([b.card('b').state, b.card('b').problem, b.card('a').state], ['idle', 'Stopped.', 'running']);
  free();
  await wait(30);
  assert.deepEqual(seen(b.ai.drawn(E, b.card('a').answer)), jpeg(1));
});

test('an answer that only looks like a picture’s id is still an answer', async (t) => {
  const hex = 'a'.repeat(32),
    b = boot(t, [{ id: 'a', app: 'ai' }], [], () => said(hex));
  b.ai.save(E, 'a', { ask: 'x' });
  await b.go('a');
  assert.equal(b.ai.putBack(E, 'a', b.ai.history(E, 'a')[0].id).status, 200);
});

test('feedback isn’t taken up by a Picture card without a key', async (t) => {
  const sorting = [],
    tickets = { toSort: () => [{ id: 't1', text: 'A wish' }], sorting: (id) => sorting.push(id) };
  let at = 1_800_000_000_000;
  const b = boot(
    t,
    [
      { id: 'f', app: 'feedback' },
      { id: 'n', app: 'arrival', on: true },
      { id: 'a', app: 'paint' },
    ],
    [
      { from: 'f', out: 'events', to: 'n', in: 'events' },
      { from: 'n', out: 'text', to: 'a', in: 'text' },
    ],
    () => gemini(jpeg()),
    { tickets, now: () => at, hasKey: () => false, keyFor: () => '' },
  );
  await b.ai.tick();
  at += 60_000;
  await b.ai.tick();
  assert.deepEqual([sorting, b.card('n').problem], [[], 'Add your Google API key in Hetu’s settings first.']);
});

test('who can make pictures is told before the board has a Picture card: a new one asks before it is saved', (t) => {
  const b = boot(t, [{ id: 'n', app: 'button' }], [], () => null);
  assert.deepEqual(
    b.ai.state(E, 'desk').painters.map((p) => p.id),
    ['gemini', 'openai', 'client'],
  );
});

test('someone who isn’t an owner makes pictures on a key of their own, and is offered no computer', async (t) => {
  const asked = [],
    b = boot(t, [{ id: 'p', app: 'paint' }], [], () => gemini(jpeg(1)), {
      isOwner: () => false,
      keyFor: (email, s) => {
        asked.push(email);
        return s === 'gemini' ? 'their-key' : '';
      },
    });
  b.ai.save(E, 'p', { ask: 'A lamp' });
  assert.ok(b.pictures.has(E, (await b.go('p')).answer));
  assert.equal(b.sent[0].headers['x-goog-api-key'], 'their-key');
  assert.deepEqual([...new Set(asked)], [E], 'no other person’s key was looked up');
  assert.deepEqual(
    b.ai.state(E, 'desk').painters.map((m) => m.id),
    ['gemini', 'openai'],
  );
});

test('Make goes again while the cards after it are still at work, and isn’t taken up twice', async (t) => {
  const free = [];
  const b = boot(
    t,
    [
      { id: 'a', app: 'paint' },
      { id: 'b', app: 'paint' },
    ],
    [{ from: 'a', out: 'image', to: 'b', in: 'image' }],
    (_, body) =>
      new Promise((r) => {
        free.push({ who: JSON.stringify(body).includes('second') ? 'b' : 'a', go: (n) => r(gemini(jpeg(n))) });
      }),
  );
  b.ai.save(E, 'a', { ask: 'first' });
  b.ai.save(E, 'b', { ask: 'second' });
  const asked = () => free.map((x) => x.who).join('');
  b.ai.run(E, 'desk', 'a');
  await wait(20);
  assert.equal(b.ai.run(E, 'desk', 'a').skipped, true, 'it’s being made already');
  free[0].go(1);
  await wait(20);
  assert.deepEqual([b.card('a').state, b.card('b').state, asked()], ['idle', 'running', 'ab']);

  assert.equal(b.ai.run(E, 'desk', 'a').skipped, undefined);
  await wait(20);
  assert.deepEqual([b.card('a').state, b.card('b').state, asked()], ['running', 'running', 'aba']);
  assert.equal(b.ai.run(E, 'desk', 'a').skipped, true);
  free[2].go(2);
  await wait(20);
  assert.equal(asked(), 'aba', 'the card after it does one at a time');
  free[1].go(3);
  await wait(20);
  assert.equal(asked(), 'abab');
  assert.deepEqual(seen(b.ai.drawn(E, b.card('b').answer)), jpeg(3), 'the first run kept its picture');
  free[3].go(4);
  await wait(20);
  assert.deepEqual([b.card('a').state, b.card('b').state], ['idle', 'idle']);
  assert.deepEqual(seen(b.ai.drawn(E, b.card('b').answer)), jpeg(4));
});
