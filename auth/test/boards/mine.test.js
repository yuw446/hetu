// Boards that are only on a computer, without an account (home/mine.js): the program with --mine, its notes, and a visitor's board out of a file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { start } from '../../home/index.js';
import { OPEN_KINDS } from '../../home/mine.js';
import { copyOf } from '../../desk/boards/local.js';
import { OURS } from '../../src/boards/ours.js';
import { idOf } from '../../src/boards/shown.js';

const room = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-mine-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const enter = async (home, address = home.ticket()) => {
  const r = await fetch(address),
    page = await r.text(),
    cookie = r.headers.getSetCookie()[0].split(';')[0],
    keys = JSON.parse(/'(\{.*?\})'/.exec(page)[1]);
  const call = async (p, method = 'GET', body, headers = {}) => {
    const a = await fetch(home.base + p, {
      method,
      headers: { cookie, 'x-hetu-home': keys.page, origin: home.base, 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: a.status, j: await a.json().catch(() => null) };
  };
  return { cookie, page, call, state: async () => (await call('/desk/api/state')).j };
};
async function atMine(t, folder = path.join(room(t), 'mine')) {
  const home = await start({ folder, mine: true, port: 0 });
  t.after(() => home.close().catch(() => {}));
  return { home, folder, ...(await enter(home)) };
}
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 384, ...more });
const layout = (panes, cables = []) => ({
  v: 9,
  camera: { x: 0, y: 0, scale: 1 },
  panes,
  cables,
  deck: panes.map((p) => p.id),
});
/** A visitor's file with these cards on one board. */
function file(t, panes, { cables = [], ...more } = {}) {
  const at = path.join(room(t), 'hetu-board.json'),
    doc = copyOf({
      boards: [{ id: 'desk', name: 'From the web', position: 0, version: 3, layout: layout(panes, cables) }],
      notes: [],
      cards: {},
      ...more,
    });
  fs.writeFileSync(at, JSON.stringify(doc));
  return at;
}

test('without an account there’s a board at once, more can be made and deleted, and it’s all there the next time', async (t) => {
  const folder = path.join(room(t), 'mine'),
    a = await atMine(t, folder);
  const s = await a.state();
  assert.equal(s.boards.length, 1);
  assert.equal(s.home.mine, true);
  assert.equal(s.notes, true);
  assert.equal(s.keys, false);
  assert.equal(fs.statSync(folder).mode & 0o777, 0o700);
  for (const f of ['home.db', 'notes.db', 'line.json'])
    assert.equal(fs.statSync(path.join(folder, f)).mode & 0o077, 0, f);
  assert.match(a.cookie, /^hetu_mine=/);
  assert.equal(
    (await a.call('/desk/api/boards/b-new', 'PUT', { name: 'Second', position: 1, version: 0, layout: layout([]) }))
      .status,
    200,
  );
  assert.equal((await a.call('/desk/api/boards/desk', 'DELETE')).status, 200);
  await a.home.close();
  const b = await atMine(t, folder);
  assert.deepEqual(
    (await b.state()).boards.map((x) => x.name),
    ['Second'],
  );
});

test('notes keep every version, and a save on an older one is refused', async (t) => {
  const { call } = await atMine(t);
  const { note } = (await call('/desk/api/notes', 'POST', { title: 'Tea', body: 'green' })).j;
  assert.equal(
    (await call(`/desk/api/notes/${note.id}`, 'PUT', { title: 'Tea', body: 'black', version: 1 })).j.note.version,
    2,
  );
  assert.equal(
    (await call(`/desk/api/notes/${note.id}`, 'PUT', { title: 'Tea', body: 'white', version: 1 })).status,
    409,
  );
  assert.equal((await call(`/desk/api/notes/${note.id}/versions/1`)).j.version.body.trim(), 'green');
  assert.equal((await call('/desk/api/notes?q=black')).j.notes.length, 1);
  const kept = await call(`/desk/api/notes/${note.id}/draft`, 'POST', { version: 2, why: 'stronger' });
  assert.deepEqual([kept.j.version.draft, kept.j.version.why], [1, 'stronger'], 'a draft can be kept here too');
  assert.equal((await call(`/desk/api/notes/${note.id}`)).j.note.draft, 1);
  assert.equal((await call(`/desk/api/notes/${note.id}/bin`, 'POST')).status, 200);
  assert.equal((await call('/desk/api/notes')).j.notes.length, 0);
  assert.equal((await call('/desk/api/files', 'POST', {})).status, 400);
});

test('a visitor’s file comes in beside what’s here: notes, prompts and answers, as a stranger’s, and with nothing on', async (t) => {
  const { home, call, state, folder } = await atMine(t),
    at = file(
      t,
      [
        pane('p-n', 'note', { piece: 'note1' }),
        pane('p-a', 'ai', { folded: true, on: true }),
        pane('p-b', 'button', { on: true }),
        pane('p-s', 'send'),
        pane('p-t', 'timer', { every: 5, on: true }),
        pane('p-k', 'key', { service: 'openai' }),
        pane('p-m', 'made', { made: 'abcdef123456' }),
      ],
      {
        cables: [{ id: 'c1', from: 'p-n', out: 'text', to: 'p-a', in: 'text' }],
        notes: [
          {
            id: 'note1',
            title: 'Rain',
            body: '![x](https://example.com/seen.png)',
            tags: ['wet'],
            version: 4,
            updated: '2026-12-01T00:00:00Z',
          },
          { id: 'note2', title: 'Old', body: '', version: 1, binned: 5 },
        ],
        cards: { 'p-a': { ask: 'Write a haiku', answer: 'Drops', answeredAt: 1000, by: 'Claude', at: 1 } },
      },
    );
  const r = await home.take(at);
  assert.equal(r.error, undefined);
  const s = await state(),
    b = s.boards.find((x) => x.id === r.board);
  assert.equal(s.boards.length, 2);
  assert.notEqual(b.id, 'desk');
  assert.deepEqual(b.layout.panes.map((p) => p.app).sort(), ['ai', 'button', 'note']);
  assert.ok(b.layout.panes.every((p) => !p.on && !p.folded));
  assert.equal(b.layout.cables.length, 1);
  assert.match(s.home.trouble[0], /4 cards/);
  const note = b.layout.panes.find((p) => p.app === 'note'),
    ai = b.layout.panes.find((p) => p.app === 'ai');
  assert.equal((await call(`/desk/api/notes/${note.piece}`)).j.note.title, 'Rain');
  assert.equal((await call('/desk/api/notes')).j.notes.length, 1, 'not what was in the bin');
  const card = (await call(`/desk/api/ai?board=${b.id}`)).j.cards.find((c) => c.card === ai.id);
  assert.equal(card.ask, 'Write a haiku');
  assert.equal(card.answer, 'Drops');
  assert.equal(card.fresh, true, 'its prompt shows first');
  // The mark stays on copies, on another board too.
  const c = await call('/desk/api/copy', 'POST', { board: b.id, cards: [ai.id], to: 'desk' });
  assert.equal(c.status, 200, c.j.error);
  const db = new (await import('node:sqlite')).DatabaseSync(path.join(folder, 'home.db'), { readOnly: true }),
    marked = new Set(
      db
        .prepare('SELECT id FROM desk_given')
        .all()
        .map((x) => x.id),
    );
  db.close();
  for (const id of [b.id, ai.id, note.id, c.j.panes[0].id]) assert.ok(marked.has(id), id);
  // Twice the same file is two boards, and nothing is replaced.
  assert.notEqual((await home.take(at)).board, r.board);
  assert.equal((await state()).boards.length, 3);
});

test('of custom cards only Hetu’s own come in, with this program’s code and what they had saved', async (t) => {
  const { home, state, call } = await atMine(t),
    ours = OURS.find((x) => x.start),
    [name] = ours.cards,
    id = idOf(ours.key, name);
  const at = file(t, [pane('p-x', 'made', { made: id, title: name })], {
    made: { 'p-x': { state: { a: 1 }, code: 'alert(1)' } },
  });
  const r = await home.take(at);
  assert.equal(r.error, undefined);
  const s = await state(),
    p = s.boards.find((x) => x.id === r.board).layout.panes[0];
  assert.deepEqual(
    s.made.map((m) => m.name),
    [name],
  );
  assert.equal(p.made, s.made[0].id);
  assert.deepEqual((await call(`/desk/api/made/cards/${p.id}`)).j.state, { a: 1 });
});

test('a file that isn’t a visitor’s board is refused in words, and leaves nothing behind', async (t) => {
  const { home, state, call } = await atMine(t),
    dir = room(t),
    put = (text) => {
      fs.writeFileSync(path.join(dir, 'x.json'), text);
      return path.join(dir, 'x.json');
    };
  for (const at of [path.join(dir, 'none.json'), dir, put('nonsense'), put('null'), put('{"hetu":1,"boards":[]}')])
    assert.match((await home.take(at)).error, /^That /);
  assert.match((await home.take(put('{"format":"hetu-board","version":15}'))).error, /someone’s Hetu/);
  const long = file(t, [pane('p-n', 'note', { piece: 'note1' }), pane('p-o', 'note', { piece: 'note2' })], {
    notes: [
      { id: 'note1', title: 'Short', body: 'x' },
      { id: 'note2', title: 'Long', body: 'x'.repeat(200_001) },
    ],
  });
  assert.match((await home.take(long)).error, /200000 characters/);
  assert.equal((await state()).boards.length, 1);
  assert.equal((await call('/desk/api/notes')).j.notes.length, 0);
});

test('the kinds a file may have are all ones that a visitor can make', () => {
  for (const app of ['send', 'job', 'hook', 'key', 'browser', 'timer', 'arrival', 'file', 'made', 'homelight', 'chain'])
    assert.ok(!OPEN_KINDS.has(app), app);
});

test('it doesn’t let in who has the cookie of the copies, nor other pages, and the two run side by side', async (t) => {
  const dir = room(t),
    { home, cookie, call } = await atMine(t),
    copies = await start({ folder: path.join(dir, 'home'), port: 0 });
  t.after(() => copies.close().catch(() => {}));
  const other = await fetch(copies.ticket());
  assert.match(other.headers.getSetCookie()[0], /^hetu_home=/);
  const as = (c) => fetch(`${home.base}/desk/api/state`, { headers: { cookie: c } });
  assert.equal((await as(other.headers.getSetCookie()[0].split(';')[0])).status, 401);
  assert.equal((await as(cookie)).status, 401, 'the cookie alone isn’t enough');
  assert.equal((await call('/desk/api/state', 'GET', undefined, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal(copies.take, undefined);
});

test('the app asks over the program’s input, and each answer has the number of its question', async (t) => {
  const dir = room(t),
    at = file(t, [pane('p-a', 'ai')], { cards: { 'p-a': { ask: 'Hi' } } }),
    p = spawn(
      process.execPath,
      [
        '--disable-warning=ExperimentalWarning',
        path.join(import.meta.dirname, '../../home/index.js'),
        path.join(dir, 'mine'),
        '--mine',
      ],
      {
        stdio: ['pipe', 'pipe', 'inherit'],
      },
    );
  const over = new Promise((ok) => p.on('close', ok)),
    lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator](),
    next = async () => JSON.parse((await lines.next()).value);
  p.stdin.write('open\nnonsense\n{"n":7,"file":"/none/there.json"}\n');
  assert.match((await next()).open, /^http:\/\/127\.0\.0\.1:\d+\/open\/[a-f0-9]{48}$/);
  assert.deepEqual(await next(), { n: 7, error: 'That file can’t be read.' });
  p.stdin.write(`${JSON.stringify({ n: 8, file: at })}\n`);
  const r = await next();
  assert.equal(r.n, 8);
  const page = await (await fetch(r.open)).text();
  assert.match(page, /'hetu-home:last', 'b-[a-z0-9]+'/);
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'mine', 'line.json'), 'utf8'));
  assert.equal(line.name, 'this computer');
  p.stdin.end();
  assert.equal(await over, 0);
  assert.ok(!fs.existsSync(path.join(dir, 'mine', 'line.json')));
});
