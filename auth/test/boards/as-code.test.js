// A stack as a folder of code (src/boards/as-code.js): what goes along runs by itself, and what stays is said with its reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeAsCode } from '../../src/boards/as-code.js';
import { secretKind } from '../../src/boards/boardfile.js';
import { looksIn, whoseWords } from '../../src/boards/whose-words.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { unzip } from '../unzip.js';

const E = 'fran@example.com',
  NOTE = 'a1'.repeat(8),
  env = { ...POLICY_ENV, OWNER_EMAILS: E },
  T = (name, label = name) => ({ name, type: 'text', label });
const CODE = (more = '') => `<main></main><script>/* */ ${more}</script>`;

/** The folder on a disk, and its own tests run there. */
function run(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'as-code-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    assert.ok(file.startsWith(dir + path.sep));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const { NODE_TEST_CONTEXT: _, ...rest } = process.env;
  const said = execFileSync(process.execPath, ['--test'], {
    cwd: path.join(dir, fs.readdirSync(dir)[0]),
    encoding: 'utf8',
    env: rest,
  });
  assert.match(said, /pass 3/);
  return dir;
}

/** A stack: Words (a note) into Palette into Letters, with a Slider, a Button and a webcam, and a note outside it into Letters too. */
async function boot(t, { state = { n: 3 }, letters = CODE(), names = ['Palette', 'Letters'] } = {}) {
  const w = await bootAuth(t, {
    env,
    asCode: ({ desk, made }) =>
      makeAsCode({
        desk,
        made,
        host: 'hetu.example.com',
        readNote: async (e, id) => (id === NOTE ? { body: 'NEO LAB https://hetu.example.com/x' } : null),
        secretIn: (e, text) => secretKind(text),
        looksIn: (e, text) => looksIn(text, whoseWords(e, 'https://hetu.example.com')),
      }),
  });
  await w.call('/login?rd=/');
  const make = (name, inlets, outlets, code = CODE()) => {
    const r = w.made.tool(E, 'artifact_make', { name, code, inlets, outlets });
    assert.ok(r.card, JSON.stringify(r));
    w.made.went(E, r.artifact, 1, 'ran');
    return r;
  };
  const a = make(names[0], [T('words'), { name: 'next', type: 'trigger', label: 'Next' }], [T('colors')]),
    b = make(
      names[1],
      [T('colors'), T('title'), { name: 'size', type: 'number', label: 'Size', from: 0, to: 9 }],
      [],
      letters,
    );
  const board = () => w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === a.card));
  const change = (fn) => {
    const x = board(),
      layout = structuredClone(x.layout);
    fn(layout, (id) => layout.panes.find((p) => p.id === id));
    const r = w.desk.put(E, x.id, { name: x.name, version: x.version, layout });
    assert.equal(r.status, 200, r.error);
  };
  const box = { w: 288, h: 192 };
  change((l, at) => {
    l.panes.push(
      { id: 'st', app: 'folder', title: 'Title */ `mark`', x: 0, y: 0, w: 480, h: 360 },
      { id: 'words', app: 'note', piece: NOTE, title: 'x', x: 0, y: 900, folder: 'st', ...box },
      { id: 'go', app: 'button', name: 'Go', x: 960, y: 0, folder: 'st', ...box },
      { id: 'size', app: 'slider', name: 'Size', value: 5, low: 0, high: 10, x: 960, y: 300, folder: 'st', ...box },
      { id: 'cam', app: 'camera', x: 960, y: 600, folder: 'st', w: 480, h: 360 },
      { id: 'far', app: 'note', piece: NOTE, title: 'x', name: 'Far', x: 3000, y: 900, ...box },
    );
    at(a.card).folder = 'st';
    at(b.card).folder = 'st';
    l.cables.push(
      { from: 'words', out: 'text', to: a.card, in: 'words' },
      { from: 'go', out: 'trigger', to: a.card, in: 'next' },
      { from: 'size', out: 'level', to: b.card, in: 'size' },
      { from: a.card, out: 'colors', to: b.card, in: 'colors' },
      { from: 'far', out: 'text', to: b.card, in: 'title' },
    );
  });
  assert.equal(w.made.keep(E, a.card, { state: JSON.stringify(state) }).status, 200);
  assert.equal(w.made.keep(E, a.card, { out: { name: 'colors', text: 'red, blue' } }).status, 200);
  const url = `/desk/api/boards/${board().id}/stacks/st/code`;
  const look = async () => (await w.call(url)).json();
  const get = async (stamp) => w.call(url, { method: 'POST', headers: { origin: w.base }, body: { stamp } });
  return { ...w, a, b, board, change, look, get, url };
}

test('a stack becomes a folder whose own tests pass, with each card an object and each cord a line', async (t) => {
  const w = await boot(t),
    seen = await w.look();
  assert.deepEqual(seen.goes.map((c) => c.name).sort(), ['Go', 'Letters', 'Note', 'Palette', 'Size']);
  assert.deepEqual(
    seen.stays.map((c) => c.why),
    ['It’s built into Hetu, and its code can’t stand alone yet.'],
  );
  assert.equal(seen.cords, 4);
  assert.deepEqual(seen.openings, [{ name: 'Far', app: 'note', last: true }]);
  const r = await w.get(seen.stamp);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/zip');
  const files = unzip(Buffer.from(await r.arrayBuffer())),
    top = 'title-mark/';
  assert.equal(files[`${top}cards/palette/card.html`], CODE(), Object.keys(files).join(' '));
  assert.match(files[`${top}board.js`], /palette\.out\.colors\.plug\(letters\.in\.colors\);/);
  assert.match(files[`${top}board.js`], /far\.plug\(letters\.in\.title\);/);
  assert.deepEqual(JSON.parse(files[`${top}saved.json`]).palette, { n: 3 });
  assert.deepEqual(JSON.parse(files[`${top}recorded.json`]), { palette: { colors: 'red, blue' } });
  assert.match(files[`${top}README.md`], /\*\*Webcam\*\*/);
  assert.ok(!Object.values(files).some((x) => x.includes('hetu.example.com') || x.includes(E)), 'no address of hers');
  run(t, files);
});

test('what was shown is what’s saved: a stack that changed since is looked at again', async (t) => {
  const w = await boot(t),
    { stamp } = await w.look();
  w.change((l, at) => {
    at('go').off = true;
  });
  assert.equal((await w.get(stamp)).status, 409);
  assert.equal((await w.get((await w.look()).stamp)).status, 200);
});

test('a card that goes on saving doesn’t hold it up, and what goes is the latest', async (t) => {
  const w = await boot(t),
    { stamp } = await w.look();
  w.made.keep(E, w.a.card, { state: '{"n":4}' });
  const files = unzip(Buffer.from(await (await w.get(stamp)).arrayBuffer()));
  assert.deepEqual(JSON.parse(files['title-mark/saved.json']).palette, { n: 4 });
});

test('a sensitive card, a bypassed one and one with a key in its code stay, and nothing of them goes along', async (t) => {
  const key = `sk-ant-${'x'.repeat(30)}`,
    w = await boot(t, { letters: CODE(`const k = '${key}';`) });
  w.change((l, at) => {
    at('go').off = true;
  });
  const seen = await w.look(),
    why = Object.fromEntries(seen.stays.map((c) => [c.name, c.why]));
  assert.equal(why.Letters, 'Its code has an API key in it.');
  assert.equal(why.Go, 'It’s bypassed on the board.');
  const files = unzip(Buffer.from(await (await w.get(seen.stamp)).arrayBuffer()));
  assert.ok(!Object.values(files).some((x) => x.includes(key)));
  // One marked as private takes what it fed along: neither is named, and neither goes.
  w.desk.locks.set(E, [w.a.card], 'private');
  const later = await w.look();
  assert.deepEqual(later.goes.map((c) => c.name).sort(), ['Note', 'Size']);
  assert.ok(!/Palette|Letters/.test(JSON.stringify(later)));
});

test('values a card has for one shape of screen stay: its code never sees the name they’re kept under', async (t) => {
  const w = await boot(t, { state: { n: 3, 'hetu:shapes': { upright: { n: 9 } } } }),
    { stamp } = await w.look();
  const files = unzip(Buffer.from(await (await w.get(stamp)).arrayBuffer()));
  assert.deepEqual(JSON.parse(files['title-mark/saved.json']).palette, { n: 3 });
});

test('what a card saved stays when there’s a key in it, and the card goes without', async (t) => {
  const w = await boot(t, { state: { k: `sk-ant-${'x'.repeat(30)}` } }),
    seen = await w.look();
  assert.equal(seen.goes.find((c) => c.name === 'Palette').kept, 'an API key');
  const files = unzip(Buffer.from(await (await w.get(seen.stamp)).arrayBuffer()));
  assert.equal(JSON.parse(files['title-mark/saved.json']).palette, undefined);
  assert.match(files['title-mark/README.md'], /The card starts as new/);
});

test('the owner’s name and email are pointed out by card, and don’t hold it up', async (t) => {
  const w = await boot(t, { state: { by: E }, letters: CODE('// made by Fran') }),
    seen = await w.look(),
    found = Object.fromEntries(seen.looked.map((x) => [x.name, x.found.map((f) => `${f.what} in ${f.where}`)]));
  assert.deepEqual(found.Letters, ['your name in its code']);
  assert.ok(found.Palette.includes('your email address in what it saved'));
  assert.equal((await w.get(seen.stamp)).status, 200);
  // Something new to look at, and the window has to say so first.
  w.made.keep(E, w.a.card, { out: { name: 'colors', text: 'for fran' } });
  assert.equal((await w.get(seen.stamp)).status, 409);
});

test('names can be anything: none ends a comment or a text in the code', async (t) => {
  const w = await boot(t, { names: ['*/ process.exit(1) /*', '河图 "board" ${x}'] }),
    r = await w.get((await w.look()).stamp);
  run(t, unzip(Buffer.from(await r.arrayBuffer())));
});

test('a card can be called constructor', async (t) => {
  const w = await boot(t, { names: ['constructor', 'toString'] }),
    files = unzip(Buffer.from(await (await w.get((await w.look()).stamp)).arrayBuffer()));
  assert.match(files['title-mark/board.js'], /saved: saved\.constructor2/);
  run(t, files);
});

test('only an owner, and only a stack that’s there', async (t) => {
  const w = await boot(t);
  assert.equal((await w.call(w.url.replace('/st/', '/nope/'))).status, 404);
  assert.equal((await w.call(w.url.replace('/st/', '/cam/'))).status, 404);
});
