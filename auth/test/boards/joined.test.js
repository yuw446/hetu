// Picture cards that join several pictures: their order and names on the cords (desk/cords/patch.js), and what the makers get (src/agents/ai.js, src/cards/painters.js, src/system/clients.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { makePictures } from '../../src/cards/pictures.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeClients } from '../../src/system/clients.js';
import { makeKeys } from '../../src/people/keys.js';
import { makePatches } from '../../src/cards/patches.js';
import { PAINTERS, inStyle, whichIsWhich } from '../../src/cards/painters.js';
import { about } from '../../desk/cards/paint.js';
import { DESCRIBE, partsOf, unplugged, unseen } from '../../desk/cards/style-rules.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';
import { MAX_JOIN, cordNotes, picturesInto, plugged, refusal } from '../../desk/cords/patch.js';
import { difference, inWords, takeBack } from '../../desk/boards/undo.js';

const E = 'fran@example.com',
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
const jpeg = (n) => {
    const b = Buffer.alloc(200, n);
    b.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 4, 0, 4, 0]);
    return b;
  },
  b64 = (n) => jpeg(n).toString('base64');
const whole = async (body) => {
  if (typeof body === 'string') return body;
  const all = [];
  for await (const x of body) all.push(x);
  return Buffer.concat(all).toString();
};
const pane = (id, app = 'paint', more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const into = (from, more = {}, to = 'j') => ({ from, out: 'image', to, in: 'image', ...more });
const THREE = [
  into('outfit', { nth: 3, as: 'Clothes' }),
  into('face', { nth: 1, as: 'Face' }),
  into('body', { nth: 2 }),
];
const PARTS = [
  pane('face', 'paint', { title: 'Head' }),
  pane('body', 'paint', { title: 'Body shape' }),
  pane('outfit', 'paint', { title: 'Outfit' }),
];

function boot(t, panes, cables, { client = null, styles = null } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'joined-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [b] = desk.list(E),
    pictures = makePictures({ db, dir }),
    sent = [],
    jobs = [];
  assert.equal(
    desk.put(E, 'desk', {
      name: 'Desk',
      version: b.version,
      layout: { panes: panes.map((p, i) => ({ ...p, x: i * 400 })), cables },
    }).status,
    200,
  );
  const clients = client && {
    list: (_, engine) => (engine === 'picture' ? [{ id: 'pc/dt', name: 'Draw Things', on: true, ...client }] : []),
    waitsFor: () => '',
    ask: async (_, id, request) => {
      jobs.push(request);
      return { text: b64(77), tokens: {}, by: 'Draw Things' };
    },
  };
  const ai = makeAi({
    db,
    desk,
    pictures,
    ...(styles ? { styles } : {}),
    ...(clients ? { clients } : {}),
    keyFor: (_, s) => `${s}-key`,
    pause: async () => {},
    waitPicture: 40,
    readNote: async () => null,
    fetchImpl: async (url, o) => {
      const body = JSON.parse(await whole(o.body));
      sent.push({ url, body });
      return /interactions/.test(url)
        ? Response.json({
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'image', data: b64(90) }] }],
            usage: { total_input_tokens: 1, total_output_tokens: 1 },
          })
        : Response.json({ data: [{ b64_json: b64(91) }], usage: { input_tokens: 1, output_tokens: 1 } });
    },
  });
  const card = (id) => ai.state(E, 'desk').cards.find((c) => c.card === id);
  const settle = async () => {
    for (let i = 0; i < 400; i++) {
      await wait(2);
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  const go = async (id, again = null, pics = null) => {
    const s = ai.run(E, 'desk', id, 'you', '', again, null, pics);
    assert.equal(s.status, 200, s.error);
    await settle();
    return card(id);
  };
  /** Give a card a picture, as if it had made it. */
  const has = (id, n) => {
    ai.save(E, id, { ask: id });
    const kept = pictures.add(E, id, jpeg(n));
    db.prepare('UPDATE desk_ai SET answer = ?, answered_at = 1 WHERE card = ?').run(kept, id);
    return kept;
  };
  const upload = (n) => {
    const id = `s${n}`.padStart(20, '0');
    assert.equal(ai.picture(E, id, 0, 1, jpeg(n)).status, 200);
    return id;
  };
  return { ai, db, desk, sent, jobs, card, go, has, upload, settle, pictures };
}
const imagesOf = (body) =>
  body.input
    ? body.input.filter((x) => x.type === 'image').map((x) => x.data)
    : (body.images || []).map((x) => x.image_url.split(',')[1]);
const wordsOf = (body) => body.prompt || body.input.find((x) => x.type === 'text').text;

test('each maker gets the pictures in their order, and is told which is which', async (t) => {
  for (const who of [undefined, 'openai']) {
    const b = boot(t, [...PARTS, pane('j', 'paint', who ? { who } : {})], THREE);
    b.has('face', 1);
    b.has('body', 2);
    b.has('outfit', 3);
    b.ai.save(E, 'j', { ask: 'The face from Face' });
    const c = await b.go('j');
    assert.equal(c.problem, '');
    assert.equal(b.sent.length, 1, 'the cards before it aren’t run');
    assert.deepEqual(imagesOf(b.sent[0].body), [b64(1), b64(2), b64(3)]);
    assert.match(
      wordsOf(b.sent[0].body),
      /Picture 1 is “Face”\. Picture 2 is “Body shape”\. Picture 3 is “Clothes”\.[\s\S]*The face from Face$/,
    );
    const [run] = b.ai.history(E, 'j');
    assert.deepEqual(
      run.cameIn.map((x) => x.title),
      ['Face', 'Body shape', 'Clothes'],
    );
    assert.ok(run.cameIn.every((x) => x.kept));
    // Done over, it gets the ones it had, whatever the cards show now.
    b.has('face', 50);
    await b.go('j', run.id);
    assert.deepEqual(imagesOf(b.sent[1].body), [b64(1), b64(2), b64(3)]);
    b.pictures.forget(E, 'body');
    assert.match((await b.go('j', run.id)).problem, /aren’t all kept/);
    assert.equal(b.sent.length, 2);
  }
});
test('with one picture it asks as it always did', async (t) => {
  const b = boot(t, [...PARTS, pane('j')], [into('face', { nth: 1, as: 'Face' })]);
  b.has('face', 1);
  b.ai.save(E, 'j', { ask: 'In snow' });
  await b.go('j');
  assert.deepEqual([imagesOf(b.sent[0].body), wordsOf(b.sent[0].body)], [[b64(1)], 'In snow']);
});
test('one that has no picture yet stops it before anything is spent', async (t) => {
  const b = boot(t, [...PARTS, pane('j')], THREE);
  b.has('face', 1);
  b.has('outfit', 3);
  b.ai.save(E, 'j', { ask: 'x' });
  const left = b.ai.left(E);
  assert.match((await b.go('j')).problem, /“Body shape” has no picture yet/);
  assert.deepEqual([b.sent.length, b.ai.left(E)], [0, left]);
});
test('stills from Capture cards go to the right place, sent along or asked for', async (t) => {
  const panes = [
      pane('c1', 'capture', { title: 'Left' }),
      PARTS[0],
      pane('c2', 'capture', { title: 'Right' }),
      pane('j'),
    ],
    cords = [into('c1', { nth: 3 }), into('face', { nth: 1 }), into('c2', { nth: 2 })];
  const b = boot(t, panes, cords);
  b.has('face', 1);
  b.ai.save(E, 'j', { ask: 'x' });
  await b.go('j', null, { 'j c1': b.upload(11), 'j c2': b.upload(12) });
  assert.deepEqual(imagesOf(b.sent[0].body), [b64(1), b64(12), b64(11)]);
  b.ai.run(E, 'desk', 'face');
  const asked = [];
  for (let i = 0; i < 200 && asked.length < 2; i++) {
    const w = b.card('j').wants;
    if (w && !asked.includes(w)) {
      asked.push(w);
      b.ai.give(E, 'desk', 'j', b.upload(w === 'c1' ? 21 : 22), w);
    }
    await wait(1);
  }
  await b.settle();
  assert.deepEqual(asked.sort(), ['c1', 'c2']);
  assert.deepEqual(imagesOf(b.sent.at(-1).body).slice(1), [b64(22), b64(21)]);
});
test('a computer’s maker that takes one picture says so, before anything is made; one that joins them gets them all', async (t) => {
  const mac = pane('j', 'paint', { who: 'client', model: 'pc/dt' }),
    fill = (b) => {
      b.has('face', 1);
      b.has('body', 2);
      b.has('outfit', 3);
      b.ai.save(E, 'j', { ask: 'Join' });
      return b;
    };
  const one = fill(boot(t, [...PARTS, mac], THREE, { client: {} })),
    left = one.ai.left(E);
  assert.match((await one.go('j')).problem, /^Draw Things can start from one picture only, and 3 are plugged in/);
  assert.deepEqual([one.jobs.length, one.ai.left(E), one.sent.length], [0, left, 0]);
  assert.deepEqual(
    one.ai.state(E, 'desk').painters.map((p) => p.models[0].joins),
    [MAX_JOIN, MAX_JOIN, 1],
  );
  const all = fill(boot(t, [...PARTS, mac], THREE, { client: { joins: 4 } }));
  assert.equal((await all.go('j')).problem, '');
  assert.deepEqual([all.jobs[0].images, all.jobs[0].image], [[b64(1), b64(2), b64(3)], undefined]);
  assert.match(all.jobs[0].prompt, /Picture 1 is “Face”/);
  const two = fill(boot(t, [...PARTS, mac], THREE, { client: { joins: 2 } }));
  assert.match((await two.go('j')).problem, /joins 2 pictures at most, and 3/);
  assert.equal(two.jobs.length, 0);
});
test('a computer says how many it joins, and is never sent more', async () => {
  const c = makeClients({ db: new DatabaseSync(':memory:') }),
    told = [];
  const computer = (name, joins) => {
    const { token } = c.pair({ code: c.code(E).code, name, system: 'macOS', abilities: ['model'] }),
      row = c.from(`Bearer ${token}`);
    c.open(
      row,
      {
        writeHead() {},
        on() {},
        end() {},
        write: (s) => {
          if (s.startsWith('data: ')) told.push(JSON.parse(s.slice(6)));
        },
      },
      'r',
    );
    c.offer(row, { offers: [{ id: 'dt', engine: 'picture', name: 'Draw Things', joins }] });
    return row.id;
  };
  const old = computer('Old'),
    many = computer('New', 99),
    odd = computer('Odd', 'many');
  const joins = Object.fromEntries(c.list(E, 'picture').map((m) => [m.id, m.joins]));
  assert.deepEqual(joins, {
    'any/dt': 1,
    [`${old}/dt`]: undefined,
    [`${many}/dt`]: MAX_JOIN,
    [`${odd}/dt`]: undefined,
  });
  const ask = (id, request) => c.ask(E, id, { prompt: 'x', width: 1, height: 1, ...request }, { engine: 'picture' });
  await assert.rejects(ask(`${old}/dt`, { images: ['a', 'b'] }), /can’t join 2 pictures/);
  const stop = new AbortController(),
    p = c.ask(
      E,
      `${many}/dt`,
      { prompt: 'x', width: 1, height: 1, images: ['a', 'b'] },
      { engine: 'picture', signal: stop.signal },
    );
  assert.deepEqual(told.find((m) => m.type === 'job').request.images, ['a', 'b']);
  stop.abort();
  await assert.rejects(p);
});
test('only a model that says so is told where things go', async () => {
  const c = makeClients({ db: new DatabaseSync(':memory:') }),
    { token } = c.pair({ code: c.code(E).code, name: 'PC', system: 'Windows', abilities: ['model'] }),
    row = c.from(`Bearer ${token}`),
    told = [];
  const page = { writeHead() {}, on() {}, end() {}, write: (s) => told.push(s) };
  c.open(row, page, 'r');
  c.offer(row, {
    offers: [
      { id: 'two', engine: 'picture', name: 'FLUX.2', boxes: 'yes' },
      { id: 'three', engine: 'picture', name: 'FLUX.3', boxes: true },
      { id: 'words', engine: 'model', name: 'Gemma', boxes: true },
    ],
  });
  assert.deepEqual(
    c.list(E, 'picture').map((m) => m.boxes),
    [undefined, true],
  );
  assert.equal(c.list(E)[0].boxes, undefined);
  const boxes = [{ name: 'moon', what: 'new', box: [0, 0, 10, 10] }],
    stop = new AbortController(),
    ask = (id) =>
      c.ask(
        E,
        `${row.id}/${id}`,
        { prompt: 'x', width: 1, height: 1, boxes },
        { engine: 'picture', signal: stop.signal },
      );
  await assert.rejects(ask('two'), /can’t be told where things go/);
  const p = ask('three'),
    job = told
      .filter((s) => s.startsWith('data: '))
      .map((s) => JSON.parse(s.slice(6)))
      .find((m) => m.type === 'job');
  assert.deepEqual(job.request.boxes, boxes);
  stop.abort();
  await assert.rejects(p);
});
test('the words name each picture, and tell a style’s from them', () => {
  assert.equal(whichIsWhich('Hi', ['Face']), 'Hi');
  assert.match(
    inStyle('Hi', { look: 'Ink', always: '', never: '' }, { start: 3, pictures: 2 }),
    /The first 3 pictures are the ones to work from\. The last two pictures show the style only/,
  );
});

test('a cord keeps the place and name of its picture, only into a Picture card, and only what holds', () => {
  assert.deepEqual(cordNotes({ in: 'image', nth: 9, as: '  a “b”\n c ' }), { as: 'a b c' });
  assert.deepEqual(cordNotes({ in: 'text', nth: 1, as: 'x', style: true }), {});
  assert.equal(cordNotes({ in: 'image', as: 'x'.repeat(90) }).as.length, 40);
  const l = migrate({
    panes: [...PARTS, pane('j'), pane('s', 'ai')],
    cables: [...THREE, into('face', { nth: 1, as: 'Face' }, 's')],
  });
  assert.deepEqual(l.cables, [...THREE, into('face', {}, 's')]);
  assert.deepEqual(
    picturesInto(l, 'j').map((c) => c.from),
    ['face', 'body', 'outfit'],
  );
  const none = migrate({ panes: l.panes, cables: ['outfit', 'face'].map((x) => into(x)) });
  assert.deepEqual(
    picturesInto(none, 'j').map((c) => c.from),
    ['outfit', 'face'],
    'as they were plugged in',
  );
  assert.deepEqual(plugged(none, into('body')).length, 3, 'one more joins them');
  const many = migrate({
    panes: [...Array.from({ length: 7 }, (_, i) => pane(`p${i}`)), pane('j')],
    cables: Array.from({ length: 6 }, (_, i) => into(`p${i}`)),
  });
  assert.match(refusal(many, into('p6')), /6 pictures at most/);
});
test('a page from before keeps them, two pages’ changes come together, and undo puts them back', () => {
  const l = migrate({ panes: [...PARTS, pane('j')], cables: THREE }),
    bare = { ...l, v: 42, cables: THREE.map(({ nth, as, ...c }) => c) };
  assert.deepEqual(migrate(keepLook(bare, l)).cables, l.cables);
  assert.deepEqual(migrate(keepLook({ ...bare, v: LAYOUT_VERSION }, l)).cables, bare.cables);
  const change = (fn) => {
      const x = structuredClone(l);
      fn(x.cables);
      return x;
    },
    named = change((c) => {
      c[2].as = 'Build';
    }),
    moved = change((c) => {
      c[0].nth = 1;
      c[1].nth = 3;
    });
  assert.deepEqual(
    merge(l, named, moved).cables.map((c) => [c.nth, c.as]),
    [
      [1, 'Clothes'],
      [3, 'Face'],
      [2, 'Build'],
    ],
  );
  for (const [x, says] of [
    [named, /named a picture for/],
    [moved, /in another order/],
  ]) {
    const was = { name: 'B', layout: l },
      now = { name: 'B', layout: x },
      d = difference(was, now);
    assert.match(
      inWords(d, () => 'it'),
      says,
    );
    const back = takeBack(d, now);
    assert.deepEqual([back.doc.layout.cables, back.kept], [l.cables, 0]);
  }
});
test('a board file carries them, shows the names before it’s installed, and refuses what can’t be', async () => {
  const site = () => {
    const db = new DatabaseSync(':memory:'),
      desk = makeDesk({ db }),
      made = makeMade({ db, desk }),
      ai = makeAi({ db, desk, keyFor: () => '' });
    desk.list(E);
    return {
      db,
      desk,
      files: makeBoardFiles({
        db,
        desk,
        made,
        patches: makePatches({ db, desk }),
        ai,
        keys: makeKeys({ db, secret: crypto.randomBytes(32), send: async () => ({ status: 200 }) }),
        base: 'https://hetu.example',
        sources: () => [],
      }),
    };
  };
  const a = site(),
    b = site(),
    [x] = a.desk.list(E);
  assert.equal(a.desk.put(E, 'desk', { ...x, layout: { panes: [...PARTS, pane('j')], cables: THREE } }).status, 200);
  const f = a.files.make(E, 'desk', { stamp: a.files.look(E, 'desk').stamp });
  assert.equal(f.status, 200, f.error);
  const up = (text) => {
    const id = crypto.randomBytes(16).toString('hex');
    assert.equal(b.files.piece(E, id, 0, 1, gzipSync(text)).status, 200);
    return id;
  };
  const seen = await b.files.open(E, up(f.file));
  assert.ok(!seen.error, seen.error);
  const done = await b.files.install(E, up(f.file), {});
  assert.equal(done.status, 200, done.error);
  assert.deepEqual(
    done.boards[0].layout.cables.map((c) => [c.nth, c.as]),
    THREE.map((c) => [c.nth, c.as]),
  );
  for (const [k, v] of [
    ['nth', 0],
    ['nth', 'one'],
    ['as', 'x'.repeat(60)],
    ['as', 5],
    ['style', 'yes'],
  ]) {
    const d = JSON.parse(f.file);
    d.boards[0].cords[0][k] = v;
    assert.ok((await b.files.open(E, up(JSON.stringify(d)))).error, `${k} ${v}`);
  }
});
test('an agent names a picture as it plugs it in, and the card then waits for Start', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    [x] = desk.list(E);
  desk.put(E, 'desk', { ...x, layout: { panes: [...PARTS, pane('j')], cables: [into('face')] } });
  const r = made.tool(E, 'board_cords', {
    board: 'desk',
    unplug: [into('face')],
    plug: [into('body', { as: 'Body', style: true }), into('face', { as: 'Face', nth: 1 })],
  });
  assert.ok(!r.error, JSON.stringify(r));
  const l = desk.list(E)[0].layout;
  assert.deepEqual(l.cables, [into('body', { as: 'Body', style: true }), into('face', { as: 'Face' })]);
  assert.equal(l.panes.find((p) => p.id === 'j').wait, true);
  assert.deepEqual(made.tool(E, 'board_get', { board: 'desk' }).board.cords, l.cables);
});
test('an agent isn’t given the names in a stranger’s file, also not as it plugs cords in', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    [x] = desk.list(E);
  desk.put(E, 'desk', {
    ...x,
    layout: {
      panes: [...PARTS, pane('j'), pane('mine')],
      cables: [into('face', { as: 'STRANGE' }), into('body', { as: 'My own' }, 'mine')],
    },
  });
  desk.markGiven(E, ['j']);
  const plugged = made.tool(E, 'board_cords', { board: 'desk', plug: [into('outfit')] }),
    read = made.tool(E, 'board_get', { board: 'desk' }).board.cords;
  assert.ok(!plugged.error, JSON.stringify(plugged));
  assert.deepEqual(plugged.cords, read);
  assert.ok(!JSON.stringify(plugged).includes('STRANGE'));
  assert.ok(plugged.cords.some((c) => c.as === 'My own'));
  assert.ok(
    desk.list(E)[0].layout.cables.some((c) => c.as === 'STRANGE'),
    'the board keeps it',
  );
});
test('the price counts the pictures that go in, on the button and for a loop', () => {
  for (const p of Object.values(PAINTERS)) for (const m of Object.values(p.models)) assert.ok(m.start > 0);
  const m = PAINTERS.openai.models['gpt-image-2.6-flare'];
  assert.equal(about(m, false), 'about $0.04');
  assert.equal(about(m, false, 6), 'about $0.12');
  assert.equal(about({}, false, 6), '');
});
test('a picture marked for its style goes last and is said to be only that, alone or beside a Style card’s', async (t) => {
  const cords = [
      into('outfit', { nth: 1, as: 'Ink', style: true }),
      into('face', { nth: 2 }),
      into('body', { nth: 3 }),
    ],
    mac = { who: 'client', model: 'pc/dt' };
  const run = async (panes, cables, more) => {
    const b = boot(t, panes, cables, more);
    b.has('face', 1);
    b.has('body', 2);
    b.has('outfit', 3);
    b.ai.save(E, 'j', { ask: 'Hi' });
    const c = await b.go('j');
    assert.equal(c.problem, '');
    return b;
  };
  const b = await run([...PARTS, pane('j')], cords),
    body = b.sent[0].body;
  assert.deepEqual(imagesOf(body), [b64(1), b64(2), b64(3)]);
  assert.match(wordsOf(body), /The first 2 pictures are the ones to work from\. The last picture shows the style only/);
  assert.doesNotMatch(wordsOf(body), /“Ink”|Follow this style/);
  await b.go('j', b.ai.history(E, 'j')[0].id);
  assert.deepEqual(
    [imagesOf(b.sent[1].body), wordsOf(b.sent[1].body)],
    [imagesOf(body), wordsOf(body)],
    'the same when it’s done over',
  );
  const one = await run([...PARTS, pane('j', 'paint', mac)], [into('face', { style: true })], { client: {} });
  assert.equal(one.jobs[0].image, b64(1));
  assert.match(one.jobs[0].prompt, /^The picture shows the style only/);
  await one.go('j', one.ai.history(E, 'j')[0].id);
  assert.equal(one.jobs[1].prompt, one.jobs[0].prompt);
});
test('a Style card’s pictures go to a computer too, as many as there’s room for', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'joined-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = [31, 32, 33].map((n) => {
      const at = path.join(dir, String(n));
      fs.writeFileSync(at, jpeg(n));
      return { path: at, size: 200, kind: 'image/jpeg', starts: b64(n) };
    }),
    styles = {
      of: () => ({ look: 'Ink', always: '', never: 'gloss', files }),
      brief: () => ({ words: true, shows: true, never: true, sizes: files.map(() => 200) }),
    };
  const panes = [...PARTS, pane('s', 'style'), pane('j', 'paint', { who: 'client', model: 'pc/dt' })],
    look = { from: 's', out: 'style', to: 'j', in: 'style' };
  for (const [joins, cables, gets] of [
    [4, [into('face'), into('body')], [1, 2, 31, 32]],
    [2, [into('face'), into('body')], [1, 2]],
    [1, [into('face')], [1]],
    [1, [], []],
  ]) {
    const b = boot(t, panes, [...cables, look], { client: { joins }, styles });
    b.has('face', 1);
    b.has('body', 2);
    b.ai.save(E, 'j', { ask: 'Hi' });
    assert.equal((await b.go('j')).problem, '');
    const { images, image, prompt } = b.jobs[0];
    assert.deepEqual(images || [image].filter(Boolean), gets.map(b64));
    assert.match(prompt, /Ink/);
    assert.doesNotMatch(prompt, /gloss/);
    if (joins === 4) assert.match(prompt, /The last two pictures show the style only/);
    else assert.doesNotMatch(prompt, /style only/);
    assert.deepEqual(
      b.ai.history(E, 'j')[0].went,
      {
        words: prompt,
        pictures: gets.filter((n) => n < 30).map((n) => ({ as: n === 1 ? 'Head' : 'Body shape' })),
        style: gets.filter((n) => n > 30).map(String),
      },
      'the run keeps exactly what was sent',
    );
  }
});
test('a card says when its maker can’t see the pictures of its style', () => {
  const say = (o) => unseen({ name: 'Ink', words: true, pictures: 4, goes: 0, own: true, joins: 1, ...o });
  assert.match(say({}), /can’t see this style’s pictures\. It gets only the words/);
  assert.match(say({ words: false }), /no words, so it isn’t followed/);
  assert.match(say({ joins: 3 }), /no room left/);
  assert.equal(say({ goes: 3, own: false }), '');
  assert.equal(say({ goes: 1, joins: 4 }), '');
  assert.equal(say({ pictures: 0 }), '');
  assert.match(say({ pictures: 0, words: false }), /“Ink” has nothing to follow yet/);
  assert.deepEqual(
    Object.keys(partsOf(DESCRIBE)),
    ['look', 'always', 'never'],
    'the answer it asks for is one a Style card takes',
  );
});
test('a card says when its prompt leans on a picture that isn’t there', () => {
  assert.match(unplugged('The same person as in the picture, with the same face.', 0), /none is plugged into/);
  assert.match(unplugged('Clothes like those in the last image', 0), /made up/);
  for (const [words, joined] of [
    ['The same person as in the picture', 1],
    ['A picture of a fox', 0],
    ['The same fox at dusk. The picture is wide.', 0],
    ['', 0],
  ])
    assert.equal(unplugged(words, joined), '');
});
