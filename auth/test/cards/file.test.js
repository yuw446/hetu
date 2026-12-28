// File cards: what each kind of file is shown by, the limits, the sealed page that reads PDFs and 3D models, and the words in a
// file on their way to a chain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { FILE_ICONS } from '../../desk/cards/file-icons.js';
import { ICONS } from '../../desk/shared/icons.js';
import { fitted, kindOf, MOST, onlyFile, rowsOf, separatorOf, typeOf } from '../../desk/cards/file-kinds.js';
import { keepLook, LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { madePorts, portsOf, refusal } from '../../desk/cords/patch.js';
import { wayIn } from '../../desk/cords/file-ports.js';
import { textFrom } from '../../desk/agents/uses.js';
import {
  canvasSize,
  check3mf,
  checkGltf,
  checkPly,
  checkStl,
  checkXml,
  checkZip,
  fitsPicture,
  glbText,
  leftOut,
  newFile,
  pictureSize,
  TOO_BIG,
} from '../../libs/viewers/bounds.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeFiled } from '../../src/cards/filed.js';
import { makeMade } from '../../src/custom/made.js';
import { VIEWERS } from '../../src/cards/viewers.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const E = 'fran@example.com',
  ID = '0123456789abcdef',
  pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });

test('a file’s kind goes by its ending, and each kind has an icon', () => {
  assert.deepEqual(
    [
      'Shelf.GLB',
      'a.b.pdf',
      'parts.csv',
      'fade.ino',
      'x.svg',
      'x.html',
      'p.jpeg',
      'v.mov',
      's.mp3',
      'shelf.blend',
      'noending',
      '.pdf',
    ].map(kindOf),
    ['model', 'pdf', 'table', 'text', 'drawing', 'text', 'image', 'video', 'audio', 'other', 'other', 'pdf'],
  );
  for (const [kind, name] of Object.entries(FILE_ICONS)) assert.ok(ICONS[name], kind);
  for (const kind of Object.keys(MOST)) assert.ok(FILE_ICONS[kind], kind);
});
test('a page from before File cards saves its board, and none loses its file', () => {
  const stored = { panes: [pane('f', 'file', { piece: 'note1', file: 'pdf', title: 'a.pdf' })] },
    sent = (v) => migrate(keepLook({ v, panes: [pane('f', 'file', { x: 24 })], cables: [] }, stored)).panes[0];
  for (const v of [25, 26])
    assert.deepEqual(sent(v), pane('f', 'file', { x: 24, piece: 'note1', title: 'a.pdf', file: 'pdf' }));
  assert.equal(sent(LAYOUT_VERSION).piece, undefined);
});
test('another app hears what a shared file is', () => {
  assert.deepEqual(
    ['a.pdf', 'Shelf.STL', 'p.jpg', 'p.webp', 'v.mov', 's.mp3', 'fade.ino', 'x.csv', 'shelf.blend', 'noending'].map(
      typeOf,
    ),
    [
      'application/pdf',
      'model/stl',
      'image/jpeg',
      'image/webp',
      'video/quicktime',
      'audio/mpeg',
      'text/plain',
      'text/csv',
      'application/octet-stream',
      'application/octet-stream',
    ],
  );
});
test('a CSV is read with its quotes, new lines and separators', () => {
  assert.deepEqual(rowsOf('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n"two\nlines",\n\n1,2'), [
    ['a', 'b'],
    ['x, y', 'say "hi"'],
    ['two\nlines', ''],
    ['1', '2'],
  ]);
  assert.deepEqual(rowsOf(''), []);
  assert.deepEqual(rowsOf('5" pipe,1'), [['5" pipe', '1']], 'a quote inside a cell is a quote');
  assert.equal(separatorOf('a.csv', 'Name;Price\nLamp;1,50'), ';');
  assert.equal(separatorOf('a.csv', 'one\ntwo'), ',');
  assert.equal(separatorOf('a.tsv', 'a,b,c'), '\t');
});
test('a card stands for a note with one file and nothing else', () => {
  const at = `/desk/files/${ID}/a%20b.pdf`;
  assert.deepEqual(
    [onlyFile(`[a b.pdf](${at}#1200)\n`)?.name, onlyFile(`![p.png](/desk/files/${ID}/p.png#8x9)`)?.name],
    ['a b.pdf', 'p.png'],
  );
  for (const body of [
    '',
    'words',
    `see [a](${at})`,
    `[a](${at}) [b](${at})`,
    `[a](${at})\nmore`,
    '[a](https://a.b/c.pdf)',
  ])
    assert.equal(onlyFile(body), null, body);
});
test('a card keeps its file and kind, and gives out what its kind of file has', () => {
  const [p, odd, note] = migrate({
    v: LAYOUT_VERSION,
    panes: [
      pane('f', 'file', { piece: 'note1', file: 'pdf', title: 'a.pdf' }),
      pane('g', 'file', { piece: '../x', file: 'exe' }),
      pane('n', 'note', { file: 'pdf' }),
    ],
  }).panes;
  assert.deepEqual([p.piece, p.file, p.title], ['note1', 'pdf', 'a.pdf']);
  assert.deepEqual([odd.piece, odd.file, note.file], [undefined, undefined, undefined]);
  const gives = (file) => portsOf({ app: 'file', file }).out.map((x) => x.type);
  assert.deepEqual(Object.fromEntries(Object.keys(FILE_ICONS).map((file) => [file, gives(file)])), {
    model: ['image', 'video', 'file'],
    pdf: ['text', 'file'],
    table: ['text', 'file'],
    image: ['image', 'video', 'file'],
    drawing: ['image', 'video', 'text', 'file'],
    video: ['video', 'image', 'sound', 'file'],
    audio: ['sound', 'file'],
    text: ['text', 'file'],
    other: ['file'],
  });
  assert.deepEqual(gives(undefined), []); // nothing chosen yet
});
test('text that goes out fits in one request', async () => {
  const short = await fitted(ID, 'hello');
  assert.deepEqual(JSON.parse(zlib.gunzipSync(short.body)), { file: ID, text: 'hello' });
  let s = 1;
  const noise = Array.from({ length: 200_000 }, () =>
    String.fromCharCode(0x4e00 + ((s = (s * 48271) % 2147483647) % 8000)),
  ).join('');
  const long = await fitted(ID, noise);
  assert.ok(
    long.body.length <= 60_000 && long.text.length > 10_000 && noise.startsWith(long.text),
    `${long.body.length} ${long.text.length}`,
  );
});

test('a file that asks for too much is refused before it’s read', () => {
  const big = { message: TOO_BIG },
    buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  assert.throws(() => checkGltf({ accessors: [{ count: 9e8 }] }), big);
  const mesh = { accessors: [{ count: 1e6 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] };
  assert.doesNotThrow(() => checkGltf({ ...mesh, nodes: [{ mesh: 0 }] }));
  assert.throws(() => checkGltf({ ...mesh, nodes: Array(30).fill({ mesh: 0 }) }), big, 'one part used again and again');
  assert.throws(
    () =>
      checkGltf({
        ...mesh,
        accessors: [{ count: 1e6 }, { count: 50 }],
        nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 1 } } } }],
      }),
    big,
    'many copies by one node',
  );
  assert.throws(() => checkGltf({ buffers: [{ uri: 'shelf.bin' }] }), /other files/);
  assert.doesNotThrow(() => checkGltf({ buffers: [{ uri: 'data:application/octet-stream;base64,AA==' }] }));
  assert.throws(() => glbText(buffer(Buffer.from('not a model at all, sorry'))), /GLB/);
  const glb = (...docs) => {
    const b = docs.map((d) => {
        const x = Buffer.alloc(8 + d.length);
        x.writeUInt32LE(d.length, 0);
        x.write('JSON', 4);
        x.write(d, 8);
        return x;
      }),
      h = Buffer.alloc(12);
    h.write('glTF');
    h.writeUInt32LE(2, 4);
    h.writeUInt32LE(12 + Buffer.concat(b).length, 8);
    return buffer(Buffer.concat([h, ...b]));
  };
  assert.equal(glbText(glb('{"a":1}')), '{"a":1}');
  assert.throws(() => glbText(glb('{}  ', '{"b":2} ')), /GLB/, 'the loader would read the second');
  const stl = Buffer.alloc(134);
  stl.writeUInt32LE(1, 80);
  assert.doesNotThrow(() => checkStl(buffer(stl)));
  stl.writeUInt32LE(4e9, 80);
  assert.throws(() => checkStl(buffer(stl)), /cut off/);
  const zip = (says) => {
    const c = Buffer.alloc(47),
      e = Buffer.alloc(22);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt32LE(says, 24);
    c.writeUInt16LE(1, 28);
    e.writeUInt32LE(0x06054b50, 0);
    e.writeUInt16LE(1, 10);
    return buffer(Buffer.concat([c, e]));
  };
  assert.doesNotThrow(() => checkZip(zip(1000)));
  assert.throws(() => checkZip(zip(3e8)), big);
  assert.throws(() => checkZip(buffer(Buffer.alloc(50))), /zip/);
  for (const [w, h] of [
    [600, 800],
    [600, 840_000],
    [90_000, 10],
  ]) {
    const c = canvasSize(w, h, 2);
    assert.ok(c.w >= 1 && c.h >= 1 && c.w <= 8192 && c.h <= 8192 && c.w * c.h <= 12_100_000, `${w} by ${h}`);
  }
});

test('a 3MF made of copies of copies is counted before it’s built', () => {
  const made = (objects, items = ['0']) => ({
    texture: {},
    model: {
      m: { resources: { object: new Map(Object.entries(objects)) }, build: items.map((objectId) => ({ objectId })) },
    },
  });
  const of = (id, n) => ({ components: Array(n).fill({ objectId: id }) }),
    mesh = { mesh: { vertices: Array(9), triangles: Array(4) } };
  assert.doesNotThrow(() => check3mf(made({ 0: of('1', 10), 1: of('2', 10), 2: mesh })));
  assert.throws(
    () =>
      check3mf(
        made({ ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i, of(String(i + 1), 10)])), 12: mesh }),
      ),
    { message: TOO_BIG },
  );
  assert.throws(() => check3mf(made({ 0: of('1', 1), 1: of('0', 1) })), /part of itself/);
  assert.throws(() => check3mf(made({ 0: of('9', 1) })), /missing/);
  assert.throws(() => check3mf(made({ 0: { mesh: { vertices: { length: 9e7 }, triangles: [] } } })), {
    message: TOO_BIG,
  });
  assert.throws(() => check3mf(made({ 0: of('1', 100), 1: mesh }, Array(300).fill('0'))), { message: TOO_BIG });
});
test('a model’s text and header are counted before they’re read', () => {
  const big = { message: TOO_BIG };
  newFile();
  assert.equal(checkXml('<a b="1"/>'), '<a b="1"/>');
  assert.doesNotThrow(
    () => checkXml('<triangle v1="0" v2="1" v3="2"/>'.repeat(3e6)),
    'a real print of three million triangles',
  );
  newFile();
  assert.throws(() => checkXml('<v/>'.repeat(9e6)), big);
  newFile();
  assert.throws(() => checkXml(`<v ${'a="" '.repeat(33e6)}/>`), big);
  newFile();
  assert.throws(
    () => {
      for (let i = 0; i < 9; i++) checkXml('<v/>'.repeat(1e6));
    },
    big,
    'all its texts together',
  );
  newFile();
  assert.throws(() => checkXml('<!DOCTYPE m [<!ENTITY a "b">]><m/>'), /no such thing/);
  assert.doesNotThrow(() => checkPly({ elements: [{ count: 4 }, { count: 4 }] }, 200));
  for (const counts of [[1e14], [150, 150], [NaN], [-1e14, 1e14]])
    assert.throws(() => checkPly({ elements: counts.map((count) => ({ count })) }, 200), /cut off/);
});
test('a picture in a model is measured before it’s opened', () => {
  const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const png = (w, h) => {
    const b = Buffer.alloc(33);
    b.write('89504e470d0a1a0a0000000d49484452', 'hex');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return buffer(b);
  };
  const jpg = buffer(Buffer.from('ffd8ffe000044a46ffc2001108012c019003011100', 'hex'));
  const webp = (kind, rest) => {
    const b = Buffer.alloc(30);
    b.write('RIFF');
    b.write('WEBP', 8);
    b.write(kind, 12);
    b.write(rest, 20, 'hex');
    return buffer(b);
  };
  assert.deepEqual(
    [pictureSize(png(640, 480)), pictureSize(jpg)],
    [
      { w: 640, h: 480 },
      { w: 400, h: 300 },
    ],
  );
  assert.deepEqual(
    [webp('VP8X', '000000007f02000f0000'), webp('VP8 ', '0000009d012a80026801'), webp('VP8L', '2f7fc25900')].map(
      pictureSize,
    ),
    [
      { w: 640, h: 16 },
      { w: 640, h: 360 },
      { w: 640, h: 360 },
    ],
  );
  for (const odd of [
    Buffer.from('<svg width="9">'),
    Buffer.from('ffd8ffda0008', 'hex'),
    Buffer.from('ffd8ff'),
    Buffer.alloc(0),
  ])
    assert.equal(pictureSize(buffer(odd)), null);
  newFile();
  assert.ok(fitsPicture(png(4096, 4096)));
  assert.ok(!fitsPicture(png(12_000, 12_000)));
  assert.ok(!fitsPicture(buffer(Buffer.from('<svg/>'))));
  assert.equal(leftOut(), 2);
  assert.equal(
    Array.from({ length: 20 }, () => fitsPicture(png(4096, 4096))).filter(Boolean).length,
    6,
    'all of them together have a limit too',
  );
  newFile();
  assert.equal(leftOut(), 0);
});
test('an agent can’t read a file’s words by plugging its card into one of its own, but they can plug it in', () => {
  const m = {
      made: 'a-0',
      ports: {
        in: [{ name: 'text', type: 'text', label: 'Text in' }],
        out: [{ name: 'out', type: 'text', label: 'Text out' }],
      },
    },
    file = pane('f', 'file', { piece: 'note1', file: 'pdf' });
  const into = (from, to) => ({ from, out: 'text', to, in: 'text' });
  const start = (panes, cables = []) => {
    const db = new DatabaseSync(':memory:'),
      desk = makeDesk({ db }),
      made = makeMade({ db, desk });
    desk.list(E);
    const save = (c) =>
      desk.put(E, 'desk', {
        name: 'Desk',
        version: desk.list(E)[0].version,
        layout: { v: LAYOUT_VERSION, panes: [...panes, pane('m', 'made', m)], cables: c },
      });
    assert.equal(save(cables).status, 200);
    return { desk, save, plug: (from, to) => made.tool(E, 'board_cords', { board: 'desk', plug: [into(from, to)] }) };
  };
  assert.match(start([file]).plug('f', 'm').message, /Only Fran can plug in a File card/);
  for (const between of [pane('s', 'note', { piece: 'note2' }), pane('s', 'ai')]) {
    assert.match(start([file, between]).plug('f', 's').message, /Only Fran can plug in a File card/);
    assert.match(
      start([file, between], [into('f', 's')]).plug('s', 'm').message,
      /a file’s words, to a custom card/,
      between.app,
    );
  }
  const s = start([file]);
  assert.ok(!s.desk.rowCards(E).has('m'));
  assert.equal(s.save([into('f', 'm')]).status, 200);
  assert.ok(s.desk.rowCards(E).has('m'), 'what it gives out is closed to agents');
  s.save([]);
  assert.ok(s.desk.rowCards(E).has('m'), 'and stays so');
});

test('the page that reads a file is sealed, and may load its one script', async (t) => {
  const w = await bootAuth(t, { dev: E });
  for (const name of ['pdf', 'model']) {
    const r = await w.call(`${VIEWERS}${name}`),
      csp = r.headers.get('content-security-policy'),
      script = `${w.base}${VIEWERS}${name}.js`;
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('connection-allowlist'), `("${script}")`, 'calls between browsers');
    for (const rule of [
      'sandbox allow-scripts;',
      "default-src 'none'",
      `script-src ${script};`,
      'connect-src blob: data:;',
      "form-action 'none'",
      `frame-ancestors ${w.base}`,
    ])
      assert.ok(csp.includes(rule), rule);
    assert.doesNotMatch(csp, /allow-same-origin|unsafe-eval|script-src[^;]*(blob|unsafe-inline)/);
    const js = await w.call(`${VIEWERS}${name}.js`);
    assert.deepEqual([js.status, js.headers.get('content-type')], [200, 'text/javascript']);
    const code = await js.text();
    assert.match(code.slice(0, 1500), /RTCPeerConnection/, 'the way out is closed first thing');
    if (name === 'pdf') assert.ok(code.split('Too big unpacked').length >= 3, 'both limits are in the worker');
  }
  assert.equal((await w.call(`${VIEWERS}other`)).status, 404);
  assert.ok(
    fs
      .readFileSync(new URL('../../desk/cards/file.js', import.meta.url), 'utf8')
      .includes(`const VIEWERS = '${VIEWERS}'`),
    'the same address on both sides',
  );
});

test('the words in a file are kept for its card, and go when the card has', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clock = { at: 1e12 },
    filed = makeFiled({ db, desk, now: () => clock.at });
  const at = (note, file = ID) => filed.textOf(E, note, `[a.pdf](/desk/files/${file}/a.pdf)`);
  const put = (panes) =>
    desk.put(E, 'desk', { name: 'Desk', version: desk.list(E)[0].version, layout: { panes, cables: [] } });
  assert.deepEqual(filed.get(E, 'note1'), { status: 200, file: '', text: '' });
  assert.equal(at('note1'), null);
  put([pane('f', 'file', { piece: 'note1', file: 'pdf' })]);
  assert.equal(filed.put(E, 'note1', { file: ID, text: 'soup' }).status, 200);
  assert.deepEqual(
    [at('note1'), filed.textOf('other@example.com', 'note1', `[a.pdf](/desk/files/${ID}/a.pdf)`)],
    ['soup', null],
  );
  assert.deepEqual(
    [at('note1', 'fedcba9876543210'), filed.textOf(E, 'note1'), filed.textOf(E, 'note1', 'other words')],
    [null, null, null],
    'not for a file that took its place',
  );
  for (const [note, body] of [
    ['../x', { file: ID, text: '' }],
    ['note1', { file: 'x', text: '' }],
    ['note1', { file: ID }],
    ['note1', { file: ID, text: 'x'.repeat(200_001) }],
    ['note1', null],
  ])
    assert.ok(filed.put(E, note, body).status >= 400);
  put([]);
  clock.at += 3600_000;
  filed.put(E, 'note2', { file: ID, text: 'b' });
  assert.equal(at('note1'), 'soup', 'an hour later it’s still there');
  clock.at += 48 * 3600_000;
  filed.put(E, 'note3', { file: ID, text: 'c' });
  assert.deepEqual([at('note1'), at('note3')], [null, 'c']);
});
test('only someone with notes can keep them, and they come packed', async (t) => {
  const w = await bootAuth(t, {
      env: { ...OPEN_ENV, OWNER_EMAILS: E },
      dev: E,
      pieces: { url: 'http://127.0.0.1:1', token: 't'.repeat(40) },
    }),
    at = '/desk/api/filed/note1';
  assert.equal((await w.call(at)).status, 401);
  await w.call('/login?rd=/');
  const put = (raw) =>
    w.call(at, { method: 'PUT', raw, headers: { origin: w.base, 'content-type': 'application/gzip' } });
  assert.equal((await put(zlib.gzipSync(JSON.stringify({ file: ID, text: '汤' })))).status, 200);
  assert.deepEqual(await (await w.call(at)).json(), { file: ID, text: '汤' });
  assert.equal((await put(Buffer.from('not packed'))).status, 400);
  assert.equal((await put(zlib.gzipSync(Buffer.alloc(5e6, 32)))).status, 400, 'nor one that unpacks to too much');
});

test('a chain reads the words in a file, also through a note, and says when nobody has read it yet', async () => {
  for (const [name, words] of [
    ['straight', 'soup'],
    ['through', 'soup'],
    ['straight', null],
    ['through', null],
  ]) {
    const db = new DatabaseSync(':memory:'),
      desk = makeDesk({ db }),
      prompts = [],
      on = name === 'through' ? 'n' : 'a',
      cord = (from, to) => ({ from, out: 'text', to, in: 'text' });
    desk.list(E);
    desk.put(E, 'desk', {
      name: 'Desk',
      version: desk.list(E)[0].version,
      layout: {
        panes: [
          pane('f', 'file', { piece: 'note1', file: 'pdf', title: 'a.pdf' }),
          pane('n', 'note', { piece: 'note2' }),
          pane('a', 'ai'),
        ],
        cables: [cord('f', on), ...(on === 'n' ? [cord('n', 'a')] : [])],
      },
    });
    const ai = makeAi({
      db,
      desk,
      keyFor: () => 'k',
      pause: async () => {},
      readNote: async (_, id) =>
        id === 'note1'
          ? { title: 'a.pdf', body: `[a.pdf](/desk/files/${ID}/a.pdf)` }
          : { title: 'Mine', body: 'my own' },
      fileText: (_, note) => (note === 'note1' ? words : null),
      fetchImpl: async (_, o) => {
        prompts.push(JSON.parse(o.body).messages[0].content);
        return new Response('event: message_stop\ndata: {"type":"message_stop"}\n\n');
      },
    });
    ai.save(E, 'a', { ask: 'sum it up' });
    ai.run(E, 'desk', 'a');
    for (let i = 0; i < 200 && !ai.state(E, 'desk').cards.every((c) => c.state === 'idle'); i++)
      await new Promise((r) => setTimeout(r, 2));
    if (words) {
      assert.match(prompts[0], /soup/, name);
      assert.doesNotMatch(prompts[0], /desk\/files/);
    } else {
      assert.equal(prompts.length, 0, name);
      assert.match(JSON.stringify(ai.state(E, 'desk')), /hasn’t been read yet/);
    }
  }
});
test('what a file says counts as words from outside', () => {
  const layout = {
    panes: [
      pane('f', 'file', { file: 'pdf' }),
      pane('n', 'note', { piece: 'note2' }),
      pane('x', 'note', { piece: 'note3' }),
    ],
    cables: [{ from: 'f', out: 'text', to: 'n', in: 'text' }],
  };
  assert.deepEqual([...textFrom([{ id: 'b', layout }], (p) => p.app === 'file')].sort(), ['f', 'n']);
  assert.match(
    fs.readFileSync(new URL('../../src/agents/uses.js', import.meta.url), 'utf8'),
    /\['hook', 'feedback', 'file', 'source', 'api', 'job', 'browser', 'apppage'\]\.includes\(\s*holdsFile\(p\) \? 'file' : p\.app/,
  );
});

test('a picture, a video and a sound go only from a file that has them, and are kept with the board', () => {
  const all = [
      { from: 'f', out: 'image', to: 'a', in: 'image' },
      { from: 'f', out: 'video', to: 's', in: 'video' },
      { from: 'f', out: 'sound', to: 'v', in: 'sound' },
    ],
    board = (file, cables = []) => ({
      panes: [
        pane('f', 'file', { file, piece: 'piece123' }),
        pane('a', 'ai'),
        pane('s', 'filter'),
        pane('v', 'volume'),
      ],
      cables,
    }),
    goes = (file) => all.filter((c) => !refusal(board(file), c)).map((c) => c.out);
  assert.deepEqual(goes('image'), ['image', 'video']);
  assert.deepEqual(goes('video'), ['image', 'video', 'sound']);
  assert.deepEqual(goes('audio'), ['sound']);
  assert.deepEqual(goes('model'), ['image', 'video']);
  assert.deepEqual(goes('other'), []);
  assert.deepEqual(
    migrate({ v: LAYOUT_VERSION, ...board('video', all) }).cables.map((c) => c.out),
    ['image', 'video', 'sound'],
  );
});

test('a file let go on a card goes into the first free socket that fits, and a File socket comes first', () => {
  const free = () => false,
    yes = () => true,
    semantic = portsOf({ app: 'ai' }).in;
  assert.deepEqual(wayIn('image', semantic, free, yes), ['image', 'image']);
  assert.deepEqual(wayIn('video', semantic, free, yes), ['image', 'image']);
  assert.deepEqual(wayIn('pdf', semantic, free, yes), ['text', 'text']);
  assert.equal(
    wayIn('image', semantic, (name) => name === 'image', yes),
    null,
    'what’s plugged in stays',
  );
  assert.equal(wayIn('other', semantic, free, yes), null);
  assert.equal(
    wayIn('image', semantic, free, () => false),
    null,
  );
  const reads = madePorts(
    [
      { name: 'words', type: 'text' },
      { name: 'whole', type: 'file' },
    ],
    'in',
  ).ports;
  assert.deepEqual(wayIn('table', reads, free, yes), ['file', 'whole']);
  assert.match(madePorts([{ name: 'whole', type: 'file' }], 'out').problem, /only takes in/);
});
test('a page from before File sockets leaves a card’s socket and its cord', () => {
  const made = (ports) => pane('m', 'made', { made: 'x1', ports }),
    cord = { from: 'f', out: 'file', to: 'm', in: 'whole' },
    f = pane('f', 'file', { piece: 'piece123', file: 'other' }),
    ports = { in: [{ name: 'whole', type: 'file', label: 'File' }], out: [] },
    stored = { v: LAYOUT_VERSION, panes: [f, made(ports)], cables: [cord] },
    old = { panes: [f, made({ in: [], out: [] })], cables: [] };
  const kept = keepLook({ ...old, v: 78 }, stored);
  assert.deepEqual([kept.panes[1].ports.in.map((x) => x.name), kept.cables], [['whole'], [cord]]);
  assert.deepEqual(keepLook({ ...old, v: 84 }, stored).cables, [], 'one that knows them may take it out');
});
