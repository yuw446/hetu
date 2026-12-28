import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makePictures } from '../../src/cards/pictures.js';
import { makeStyles } from '../../src/cards/styles.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { refusal } from '../../desk/cords/patch.js';
import { sharesOf } from '../../desk/cords/passed.js';
// A Style card's pictures by its image cord, as pictures to work from.

const E = 'fran@example.com';
const jpeg = (n = 0) => {
    const b = Buffer.alloc(200 + n, n);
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
const gemini = (b) =>
  Response.json({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'image', data: b.toString('base64') }] }],
    usage: {
      total_input_tokens: 100,
      total_output_tokens: 1120,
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
const to = (id, more = {}) => ({ from: 'st', out: 'image', to: id, in: 'image', ...more });

const clientsOf = (client, jobs) => ({
  list: (_, engine) =>
    (engine || 'text') === client.engine ? [{ id: 'pc/m', name: 'Mine', on: true, ...client }] : [],
  waitsFor: () => '',
  ask: async (_, id, request) => {
    jobs.push(request);
    return { text: client.engine === 'picture' ? b64(77) : 'fine', tokens: {}, by: 'Mine' };
  },
});
const google = (g) =>
  g.sent
    .at(-1)
    .body.input.filter((x) => x.type === 'image')
    .map((x) => x.data);
const words = (g) =>
  g.sent
    .at(-1)
    .body.input.filter((x) => x.type === 'text')
    .map((x) => x.text)
    .join('');
function boot(t, panes, cables, { client = null } = {}) {
  const db = new DatabaseSync(':memory:'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'styles-')),
    clock = { at: Date.UTC(2026, 11, 24) },
    desk = makeDesk({ db }),
    sent = [],
    jobs = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (layout) => {
    const [b] = desk.list(E),
      r = desk.put(E, 'desk', { name: 'Desk', version: b.version, layout });
    assert.equal(r.status, 200, r.error);
    return r.board;
  };
  const full = (ps, cs) => ({ panes: ps.map((p, i) => ({ x: i * 700, y: 0, w: 672, h: 504, ...p })), cables: cs });
  put(full([{ id: 'st', app: 'style', title: 'Storm' }, ...panes], cables));
  const styles = makeStyles({
      db,
      dir: path.join(dir, 'styles'),
      desk,
      now: () => clock.at,
    }),
    pictures = makePictures({ db, dir: path.join(dir, 'pictures') });
  const ai = makeAi({
    db,
    desk,
    styles,
    pictures,
    ...(client ? { clients: clientsOf(client, jobs) } : {}),
    keyFor: (_, s) => `${s}-key`,
    pause: async () => {},
    waitPicture: 20,
    readNote: async () => null,
    fetchImpl: async (url, o) => {
      const text = await whole(o.body),
        body = JSON.parse(text);
      if (typeof o.body !== 'string') assert.equal(o.headers['content-length'], String(Buffer.byteLength(text)));
      sent.push({ url, body });
      return /interactions/.test(url) ? gemini(jpeg(90)) : /images\//.test(url) ? openai(jpeg(91)) : said('fine');
    },
  });
  const ref = (n, card = 'st') => {
    const id = crypto.randomBytes(16).toString('hex'),
      b = jpeg(n);
    assert.equal(styles.addRef(E, card, id, 0, b.length, b).done, true);
    return id;
  };
  const card = (id) => ai.state(E, 'desk').cards.find((c) => c.card === id);
  const go = async (id, again = null) => {
    assert.equal(ai.run(E, 'desk', id, 'you', '', again).status, 200);
    for (let i = 0; i < 400; i++) {
      await new Promise((x) => setTimeout(x, 2));
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return card(id);
    }
    throw new Error('never settled');
  };
  return {
    db,
    dir,
    desk,
    styles,
    ai,
    sent,
    jobs,
    ref,
    go,
    put,
    full,
    clock,
    files: () => fs.readdirSync(path.join(dir, 'styles')).length,
  };
}

test('every cord gets one picture in, and the first ones the room that’s left', () => {
  assert.deepEqual(sharesOf([5], 6), [5]);
  assert.deepEqual(sharesOf([5], 1), [1]);
  assert.deepEqual(sharesOf([12, 1, 4], 6), [4, 1, 1]);
  assert.deepEqual(sharesOf([0, 3], 6), [0, 3]);
  assert.deepEqual(sharesOf([1, 1], 1), [1, 1], 'more cords than room is said before anything is asked');
  assert.deepEqual(sharesOf([], 6), []);
});

test('a Picture card works from all of a style’s pictures, each by a name of its own', async (t) => {
  const g = boot(t, [{ id: 'a', app: 'paint' }], [to('a')]);
  const ids = [1, 2, 3].map((n) => g.ref(n));
  g.ai.save(E, 'a', { ask: 'A hill' });
  const c = await g.go('a');
  assert.equal(c.problem || '', '');
  assert.deepEqual(google(g), [1, 2, 3].map(b64));
  assert.match(words(g), /3 pictures here. Picture 1 is “Storm 1”. Picture 2 is “Storm 2”. Picture 3 is “Storm 3”/);
  const [run] = g.ai.history(E, 'a');
  assert.deepEqual(
    run.cameIn.map((x) => x.refs),
    ids.map((id) => [id]),
  );
  // Done over, it gets the ones it had, though the style has more by now; not once one is gone.
  g.ref(4);
  await g.go('a', run.id);
  assert.deepEqual(google(g), [1, 2, 3].map(b64));
  g.styles.dropRef(E, 'st', ids[1]);
  const n = g.sent.length;
  assert.match((await g.go('a', run.id)).problem, /aren’t all in their style any more/);
  assert.equal(g.sent.length, n);
});

test('one picture is the one to change, and an empty style says so before anything is asked', async (t) => {
  const g = boot(t, [{ id: 'a', app: 'paint' }], [to('a')]);
  g.ai.save(E, 'a', { ask: 'At night' });
  assert.match((await g.go('a')).problem, /“Storm” has no pictures yet/);
  assert.equal(g.sent.length, 0);
  g.ref(1);
  await g.go('a');
  assert.deepEqual(google(g), [b64(1)]);
  assert.doesNotMatch(words(g), /Picture 1 is/);
});

test('beside another picture it takes the room that’s left, and its style cord still counts', async (t) => {
  const g = boot(
    t,
    [
      { id: 'face', app: 'paint', title: 'Head' },
      { id: 'a', app: 'paint' },
    ],
    [
      to('a', { nth: 1, as: 'Red' }),
      { from: 'face', out: 'image', to: 'a', in: 'image', nth: 2 },
      { from: 'st', out: 'style', to: 'a', in: 'style' },
    ],
  );
  for (let n = 1; n < 9; n++) g.ref(n);
  g.ai.save(E, 'face', { ask: 'A face' });
  await g.go('face');
  g.ai.save(E, 'a', { ask: 'A hill' });
  await g.go('a');
  assert.deepEqual(google(g).slice(0, 6), [...[1, 2, 3, 4, 5].map(b64), b64(90)]);
  assert.deepEqual(google(g).slice(6), [1, 2, 3].map(b64), 'the style’s own');
  assert.match(words(g), /“Red 5”.*“Head”/);
});

test('for its style only, they come last and none is one to work from', async (t) => {
  const g = boot(t, [{ id: 'a', app: 'paint' }], [to('a', { style: true })]);
  g.ref(1);
  g.ref(2);
  g.ai.save(E, 'a', { ask: 'A hill' });
  await g.go('a');
  assert.equal(google(g).length, 2);
  assert.match(words(g), /The two pictures show the style only/);
});

test('a maker on a computer gets as many as it joins', async (t) => {
  for (const joins of [1, 4]) {
    const g = boot(t, [{ id: 'a', app: 'paint', who: 'client', model: 'pc/m' }], [to('a')], {
      client: { engine: 'picture', joins },
    });
    for (let n = 1; n < 6; n++) g.ref(n);
    g.ai.save(E, 'a', { ask: 'A hill' });
    assert.equal((await g.go('a')).problem || '', '');
    assert.equal(g.jobs.length, 1);
    const [run] = g.ai.history(E, 'a');
    assert.equal(run.cameIn.filter((x) => x.refs).length, joins);
  }
});

test('a Semantic card looks at all of them, before those of a style it follows', async (t) => {
  const kinds = {
    claude: (b) => b.messages[0].content.filter((x) => x.type === 'image').map((x) => x.source.data),
    openai: (b) => b.input[0].content.filter((x) => x.type === 'input_image').map((x) => x.image_url.split(',')[1]),
    gemini: (b) => b.contents[0].parts.filter((x) => x.inlineData).map((x) => x.inlineData.data),
  };
  for (const [who, sent] of Object.entries(kinds)) {
    const g = boot(
      t,
      [
        { id: 'other', app: 'style', title: 'Ink' },
        { id: 'r', app: 'ai', ...(who === 'claude' ? {} : { who }) },
      ],
      [to('r'), { from: 'other', out: 'style', to: 'r', in: 'style' }],
    );
    const ids = [1, 2, 3].map((n) => g.ref(n));
    g.ref(9, 'other');
    g.ai.save(E, 'r', { ask: 'What is in them?' });
    await g.go('r');
    const b = g.sent[0].body;
    assert.deepEqual(sent(b), [1, 2, 3, 9].map(b64), who);
    assert.match(JSON.stringify(b), /The first 3 pictures above/);
    assert.match(JSON.stringify(b), /attached, after the ones to look at/);
    const [run] = g.ai.history(E, 'r');
    assert.deepEqual(run.cameIn.find((x) => x.refs).refs, ids);
    await g.go('r', run.id);
    assert.deepEqual(sent(g.sent[1].body).slice(0, 3), [1, 2, 3].map(b64), `${who}, done over`);
  }
});

test('a model on a computer looks at the first, and is told that there are more', async (t) => {
  const g = boot(t, [{ id: 'r', app: 'ai', who: 'client', model: 'pc/m' }], [to('r')], { client: { engine: 'text' } });
  for (let n = 1; n < 4; n++) g.ref(n);
  g.ai.save(E, 'r', { ask: 'What is in them?' });
  assert.equal((await g.go('r')).problem || '', '');
  const asked = JSON.stringify(g.jobs[0]);
  assert.match(asked, /Storm, the first of its 3 pictures/);
  assert.match(asked, /The picture above/);
  const [run] = g.ai.history(E, 'r');
  assert.equal(run.cameIn[0].refs.length, 1);
});

test('someone else’s style gives nothing', (t) => {
  const g = boot(t, [], []);
  const id = g.ref(1);
  assert.ok(g.styles.picture(E, id));
  assert.equal(g.styles.picture('other@example.com', id), null);
});

test('its image cord goes only where pictures of a style are taken, and an older page can’t lose it', () => {
  const l = migrate({
    v: LAYOUT_VERSION,
    panes: [
      { id: 'st', app: 'style' },
      { id: 'a', app: 'paint' },
      { id: 'r', app: 'ai' },
      { id: 's', app: 'shot' },
      { id: 'n', app: 'note' },
      { id: 'f', app: 'flyer' },
    ].map((p, i) => ({ x: i * 700, y: 0, w: 480, h: 400, ...p })),
    cables: [to('a')],
  });
  assert.equal(l.cables.length, 1);
  for (const id of ['r', 's']) assert.equal(refusal(l, to(id)) || '', '', id);
  assert.ok(refusal(l, { ...to('n'), in: 'text' }));
  assert.match(refusal(l, to('f')), /takes its picture from a Picture card/);
  const old = { ...l, v: 73, cables: [] };
  assert.deepEqual(migrate(keepLook(old, l)).cables, l.cables);
  assert.deepEqual(migrate(keepLook({ ...old, panes: l.panes.slice(1) }, l)).cables, [], 'gone with its card');
  assert.deepEqual(migrate(keepLook({ ...l, cables: [] }, l)).cables, [], 'a page that knows it may unplug it');
});
