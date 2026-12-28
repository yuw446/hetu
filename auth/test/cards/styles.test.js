import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeLibrary } from '../../src/cards/library.js';
import { makePictures } from '../../src/cards/pictures.js';
import { makeStyles } from '../../src/cards/styles.js';
import { inStyle } from '../../src/cards/painters.js';
import { partsOf } from '../../desk/cards/style-rules.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { refusal } from '../../desk/cords/patch.js';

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
const to = (id) => ({ from: 'st', out: 'style', to: id, in: 'style' });

function boot(t, panes, cables, { room = Infinity, ...more } = {}) {
  const db = new DatabaseSync(':memory:'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'styles-')),
    clock = { at: Date.UTC(2026, 11, 24) },
    desk = makeDesk({ db }),
    sent = [];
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
      noRoom: (e, n) =>
        n > 0 && (db.prepare('SELECT SUM(size) AS n FROM desk_style_refs WHERE email = ?').get(e).n || 0) + n > room
          ? 'No room.'
          : '',
      ...more,
    }),
    pictures = makePictures({ db, dir: path.join(dir, 'pictures') });
  const ai = makeAi({
    db,
    desk,
    styles,
    pictures,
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
    ref,
    go,
    put,
    full,
    clock,
    files: () => fs.readdirSync(path.join(dir, 'styles')).length,
  };
}
const WORDS = { look: 'Flat shapes, thin outline', always: 'Light from one side', never: 'No gloss' };

test('a style keeps its words and up to twelve pictures, for its owner only', (t) => {
  const g = boot(t, [], []);
  assert.equal(g.styles.of(E, 'st'), null, 'empty, it says nothing');
  assert.equal(g.styles.save(E, 'st', WORDS).status, 200);
  assert.equal(g.styles.save(E, 'st', { never: '' }).status, 200);
  assert.deepEqual(g.styles.state('FRAN@example.com', 'st'), {
    status: 200,
    ...WORDS,
    never: '',
    passed: '',
    refs: [],
  });
  assert.equal(g.styles.save(E, 'st', { look: 'x'.repeat(1501) }).status, 400);
  assert.equal(g.styles.save(E, 'st', { look: 7 }).status, 400);
  assert.equal(g.styles.save(E, 'other', WORDS).status, 404);
  const [a] = [...Array(12).keys()].map((n) => g.ref(n)),
    id = 'f'.repeat(32),
    b = jpeg(4);
  assert.match(g.styles.addRef(E, 'st', id, 0, b.length, b).error, /12 pictures at most/);
  assert.deepEqual(fs.readFileSync(g.styles.file(E, a).path), jpeg(0));
  assert.equal(g.styles.file('x@example.com', a), null);
  assert.equal(g.styles.file(E, '../auth.db'), null);
  g.styles.dropRef('x@example.com', 'st', a);
  assert.equal(g.files(), 12);
  g.styles.dropRef(E, 'st', a);
  assert.equal(g.files(), 11);
});

test('a picture comes in pieces, whole or not at all', (t) => {
  const g = boot(t, [], [], { room: 1000 }),
    id = 'a'.repeat(32),
    b = jpeg(100),
    put = (from, bytes, of = b.length) => g.styles.addRef(E, 'st', id, from, of, bytes);
  assert.equal(put(0, b.subarray(0, 120)).size, 120);
  assert.equal(put(0, b.subarray(0, 120)).size, 120, 'sent twice');
  assert.equal(g.styles.state(E, 'st').refs.length, 0);
  assert.equal(put(120, b.subarray(120)).done, true);
  assert.equal(put(120, b.subarray(120)).done, true);
  assert.deepEqual(fs.readFileSync(g.styles.file(E, id).path), b);
  const no = (n, bytes, of = bytes.length) => g.styles.addRef(E, 'st', n.repeat(32), 0, of, bytes).status;
  assert.equal(no('b', Buffer.from('<svg onload="x">'.padEnd(200))), 400);
  assert.equal(no('c', b, 2_000_000), 413);
  assert.equal(no('d', jpeg(700)), 409);
  assert.equal(no('Z', b), 400);
  assert.equal(put(50, b.subarray(0, 20), 90).status, 409);
  assert.equal(g.files(), 1);
});

test('a card that’s gone for a week takes its style with it, and one that comes back keeps it', (t) => {
  const g = boot(t, [], []);
  g.styles.save(E, 'st', WORDS);
  g.ref(1);
  const later = (days) => {
    g.clock.at += days * 86400_000;
    g.styles.tidy();
  };
  g.put(g.full([], []));
  later(3);
  g.put(g.full([{ id: 'st', app: 'style' }], []));
  later(8);
  assert.equal(g.styles.state(E, 'st').look, WORDS.look);
  g.put(g.full([], []));
  later(6);
  assert.equal(g.files(), 1);
  later(2);
  assert.equal(g.files(), 1, 'it’s among the board’s closed cards');
  g.desk.closed.forget(E, 'desk', ['st']);
  later(0);
  assert.equal(g.files(), 0);
  assert.equal(g.styles.of(E, 'st'), null);
});

test('Picture cards follow the style: its words in front, its pictures last, and which is which', async (t) => {
  const g = boot(
    t,
    [
      { id: 'a', app: 'paint' },
      { id: 'b', app: 'paint', who: 'openai' },
    ],
    [to('a'), to('b'), { from: 'a', out: 'image', to: 'b', in: 'image' }],
  );
  g.styles.save(E, 'st', WORDS);
  g.ref(1);
  g.ref(2);
  g.ai.save(E, 'a', { ask: 'Red on the plane' });
  g.ai.save(E, 'b', { ask: 'Now at dusk' });
  await g.go('a');
  await g.go('b');
  const one = g.sent[0].body.input;
  assert.deepEqual(
    one.slice(0, -1).map((x) => x.data),
    [b64(1), b64(2)],
  );
  assert.equal(
    one.at(-1).text,
    'Follow this style:\nFlat shapes, thin outline\nAlways: Light from one side\nNever: No gloss\nThe two pictures show the style only. Take their line, colour, light and texture, and none of the people, things or places.\n\nWhat to show:\nRed on the plane',
  );
  const two = g.sent.findLast((s) => /images/.test(s.url));
  assert.match(two.url, /images\/edits$/);
  assert.deepEqual(
    two.body.images.map((x) => x.image_url.split(',')[1]),
    [b64(90), b64(1), b64(2)],
  );
  assert.match(two.body.prompt, /The first picture is the one to change\. The last two pictures show the style only/);
  assert.ok(
    g.ai.history(E, 'a')[0].cameIn.some((p) => p.title === 'Style: Storm' && /thin outline/.test(p.text)),
    'the run says which style it had',
  );
});

test('a run done over takes the style as it is now, once; without one nothing changes', async (t) => {
  const g = boot(
    t,
    [
      { id: 'a', app: 'paint' },
      { id: 'n', app: 'paint' },
    ],
    [to('a')],
  );
  g.ai.save(E, 'a', { ask: 'A hill' });
  g.ai.save(E, 'n', { ask: 'A hill' });
  g.styles.save(E, 'st', { look: 'Ink' });
  await g.go('a');
  g.styles.save(E, 'st', { look: 'Chalk' });
  await g.go('a', g.ai.history(E, 'a')[0].id);
  const last = g.sent.at(-1).body.input.at(-1).text;
  assert.match(last, /Chalk/);
  assert.doesNotMatch(last, /Ink/);
  assert.equal(last.match(/Chalk/g).length, 1);
  await g.go('n');
  assert.equal(g.sent.at(-1).body.input.at(-1).text, 'A hill');
  g.styles.save(E, 'st', { look: '' });
  await g.go('a');
  assert.equal(g.sent.at(-1).body.input.at(-1).text, 'A hill', 'an empty style says nothing');
});

test('a small model of one’s own is told the look, never what to leave out', () => {
  assert.equal(
    inStyle('A hill', { ...WORDS, files: [] }, { never: false }),
    'Flat shapes, thin outline\nAlways: Light from one side\n\nA hill',
  );
  assert.equal(inStyle('A hill', null), 'A hill');
});

test('a Semantic card reads the style’s words and rules, and its text goes to any card', async (t) => {
  const g = boot(
    t,
    [
      { id: 'w', app: 'ai' },
      { id: 'x', app: 'ai' },
    ],
    [to('w'), { from: 'st', out: 'text', to: 'x', in: 'text' }],
  );
  g.styles.save(E, 'st', WORDS);
  g.ref(1);
  g.ai.save(E, 'w', { ask: 'Write a prompt' });
  g.ai.save(E, 'x', { ask: 'Shorten it' });
  for (const id of ['w', 'x']) {
    await g.go(id);
    assert.match(JSON.stringify(g.sent.at(-1).body), /Never: No gloss/);
    assert.equal(JSON.stringify(g.sent.at(-1).body).split('No gloss').length, 2);
  }
});

test('its cord goes only where a style is understood, and an older page can’t lose it', () => {
  const l = migrate({
    v: LAYOUT_VERSION,
    panes: [
      { id: 'st', app: 'style', title: 'Storm' },
      { id: 'a', app: 'paint' },
      { id: 'n', app: 'note' },
    ].map((p, i) => ({ x: i * 700, y: 0, w: 480, h: 400, ...p })),
    cables: [to('a')],
  });
  assert.equal(l.cables.length, 1);
  assert.equal(refusal({ ...l, cables: [] }, to('a')) || '', '');
  assert.ok(refusal(l, to('n')));
  const old = { ...l, v: 41, panes: l.panes.map(({ title, ...p }) => p), cables: [] },
    kept = migrate(keepLook(old, l));
  assert.deepEqual([kept.panes[0].title, kept.cables], ['Storm', l.cables]);
  assert.deepEqual(migrate(keepLook({ ...l, cables: [] }, l)).cables, [], 'a page that knows it may unplug it');
});

test('the library keeps a style with its pictures, as a copy', async (t) => {
  const g = boot(t, [], []),
    library = makeLibrary({
      db: g.db,
      desk: g.desk,
      made: makeMade({ db: g.db, desk: g.desk }),
      patches: makePatches({ db: g.db, desk: g.desk }),
      ai: g.ai,
      styles: g.styles,
    });
  g.styles.save(E, 'st', WORDS);
  g.ref(1);
  g.ref(2);
  const kept = library.save(E, { board: 'desk', cards: ['st'], name: 'Storm' });
  assert.equal(kept.status, 200, kept.error);
  g.styles.save(E, 'st', { look: 'Other' });
  const r = await library.take(E, kept.library[0].id);
  assert.equal(r.status, 200, r.error);
  const s = g.styles.of(E, r.panes[0].id);
  assert.deepEqual(
    [s.look, s.never, s.files.map((f) => fs.readFileSync(f.path).toString('base64'))],
    [WORDS.look, WORDS.never, [b64(1), b64(2)]],
  );
  const id = kept.id,
    doc = () => g.db.prepare('SELECT doc FROM desk_library WHERE id = ?').get(id).doc;
  assert.ok(!doc().includes(b64(1).slice(0, 40)), 'its pictures are files');
  assert.equal(g.files(), 6);
  g.styles.tidy();
  g.clock.at += 9 * 86400_000;
  g.styles.tidy();
  assert.equal(g.files(), 4, 'the new card was on no board, the copy stays');
  g.ref(3);
  assert.equal(library.save(E, { board: 'desk', cards: ['st'], name: 'Storm', item: id }).status, 200);
  g.styles.tidy();
  const again = await library.take(E, id);
  assert.equal(again.status, 200, again.error);
  assert.equal(g.styles.of(E, again.panes[0].id).files.length, 3, 'saved over');
  library.remove(E, id);
  assert.equal(g.db.prepare("SELECT count(*) AS n FROM desk_style_refs WHERE card LIKE 'library/%'").get().n, 0);
  const early = g.styles.put(E, 'early', { ...WORDS, pictures: [b64(5)] });
  assert.equal(early.status, 200);
  assert.equal(g.styles.of(E, 'early').files.length, 1, 'a copy from before, with its pictures written in it');
});

test('copies in the library take room too', async (t) => {
  const g = boot(t, [], [], { room: 1000 }),
    library = makeLibrary({
      db: g.db,
      desk: g.desk,
      made: makeMade({ db: g.db, desk: g.desk }),
      patches: makePatches({ db: g.db, desk: g.desk }),
      ai: g.ai,
      styles: g.styles,
    }),
    save = (more) => library.save(E, { board: 'desk', cards: ['st'], name: 'Storm', ...more });
  g.ref(0);
  g.ref(0);
  const a = save();
  assert.equal(a.status, 200);
  assert.equal(g.files(), 4);
  assert.match(save().error, /No room/);
  assert.equal(library.list(E).length, 1);
  assert.equal(g.files(), 4);
  assert.equal(save({ item: a.id }).status, 200, 'saving over needs no more room');
  assert.equal(g.files(), 4);
  assert.match((await library.take(E, a.id)).error, /No room/);
  library.remove(E, a.id);
  assert.equal(g.files(), 2);
});

test('nobody has to open a style for a deleted one to go, and a file that is no card’s goes too', (t) => {
  const g = boot(t, [], []);
  g.ref(1);
  g.put(g.full([], []));
  g.desk.closed.forget(E, 'desk', ['st']);
  g.clock.at += 400 * 86400_000;
  g.put(g.full([{ id: 'n', app: 'note' }], []));
  assert.equal(g.files(), 0, 'any change to a board is enough');
  g.put(g.full([{ id: 'st', app: 'style' }], []));
  const kept = g.ref(2);
  fs.writeFileSync(path.join(g.dir, 'styles', 'e'.repeat(32)), jpeg(3));
  g.styles.tidy();
  assert.equal(g.files(), 1);
  assert.ok(g.styles.file(E, kept));
});

test('a Semantic card looks at every picture of the style, each kind of AI in its own way; a picture maker gets three', async (t) => {
  const kinds = {
    claude: (b) => b.messages[0].content.filter((x) => x.type === 'image').map((x) => x.source.data),
    openai: (b) => b.input[0].content.filter((x) => x.type === 'input_image').map((x) => x.image_url.split(',')[1]),
    gemini: (b) => b.contents[0].parts.filter((x) => x.inlineData).map((x) => x.inlineData.data),
  };
  for (const [who, sent] of Object.entries(kinds)) {
    const g = boot(
      t,
      [
        { id: 'r', app: 'ai', ...(who === 'claude' ? {} : { who }) },
        { id: 'a', app: 'paint' },
      ],
      [to('r'), to('a')],
    );
    for (let n = 1; n < 6; n++) g.ref(n);
    g.ai.save(E, 'r', { ask: 'Only the light' });
    await g.go('r');
    const b = g.sent[0].body;
    assert.deepEqual(sent(b), [1, 2, 3, 4, 5].map(b64), who);
    assert.match(JSON.stringify(b), /5 pictures to go by are attached/);
    g.ai.save(E, 'a', { ask: 'A hill' });
    await g.go('a');
    assert.equal(g.sent.at(-1).body.input.filter((x) => x.type === 'image').length, 3);
  }
});

test('an AI’s words are read into their parts, however it marks them', () => {
  assert.deepEqual(partsOf('Look: Ink.\nSoft edges\n\n**Always:** one light\n## Never\n- gloss\n- text'), {
    look: 'Ink.\nSoft edges',
    always: 'one light',
    never: '- gloss\n- text',
  });
  assert.deepEqual(partsOf('Looks like ink. Never mind the rest.'), { look: 'Looks like ink. Never mind the rest.' });
  assert.deepEqual(partsOf('Never: gloss'), { never: 'gloss' });
  assert.deepEqual(partsOf(' \n'), {});
  const long = `look${' '.repeat(200_000)}x`,
    t0 = performance.now();
  assert.equal(partsOf(long).look, long);
  assert.ok(performance.now() - t0 < 100, 'a very long line is quick');
  assert.equal(partsOf(`Always:${' '.repeat(60)}ink`).always, 'ink');
});

test('words that come in change nothing by themselves, and what was turned down is remembered', async (t) => {
  const g = boot(
    t,
    [
      { id: 'j', app: 'ai' },
      { id: 'a', app: 'paint' },
    ],
    [{ from: 'j', out: 'text', to: 'st', in: 'text' }, to('a')],
  );
  g.styles.save(E, 'st', WORDS);
  g.ai.save(E, 'j', { ask: 'Join them' });
  await g.go('j');
  assert.equal(g.styles.state(E, 'st').look, WORDS.look);
  g.ai.save(E, 'a', { ask: 'A hill' });
  await g.go('a');
  assert.doesNotMatch(JSON.stringify(g.sent.at(-1).body), /fine/);
  assert.equal(g.styles.save(E, 'st', { passed: '4 123' }).status, 200);
  assert.equal(g.styles.state(E, 'st').passed, '4 123');
  assert.equal(g.styles.save(E, 'st', { passed: '<b>' }).status, 400);
  assert.equal(g.styles.state(E, 'st').look, WORDS.look);
});

test('a style on a closed board is kept', (t) => {
  const g = boot(t, [], []),
    later = (days) => {
      g.clock.at += days * 86400_000;
      g.styles.tidy();
    };
  g.put(g.full([{ id: 'st', app: 'style' }], []));
  g.styles.save(E, 'st', WORDS);
  g.ref(1);
  g.desk.put(E, 'b-2', { name: 'Other', position: 2, layout: {} });
  assert.equal(g.desk.close(E, 'desk').status, 200);
  later(1);
  later(20);
  assert.equal(g.files(), 1);
  g.desk.openAgain(E, 'desk');
  later(0);
  assert.equal(g.styles.state(E, 'st').look, WORDS.look);
  g.desk.close(E, 'desk');
  g.desk.forget(E, 'desk');
  later(1);
  later(8);
  assert.equal(g.files(), 0);
});
