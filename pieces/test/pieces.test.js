import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, splitNote, joinNote, NotFound, Invalid } from '../src/store.js';
import { pieceTools } from '../src/tools.js';

const FRAN = 'fran@example.com';
let clock = 1_700_000_000_000;
const tick = () => (clock += 1000);
const fresh = () => openStore(':memory:', { now: tick });

test("a note's first line is its title", () => {
  assert.deepEqual(splitNote('\n# Lamplight\n\nTouch bars.\n'), { title: 'Lamplight', body: 'Touch bars.\n' });
  assert.deepEqual(splitNote('Plain title\nbody'), { title: 'Plain title', body: 'body' });
  assert.equal(joinNote('Lamplight', 'Touch bars.'), '# Lamplight\n\nTouch bars.\n');
});

test('every save is a version, kept whole; nothing changed, no version', () => {
  const s = fresh();
  const a = s.createNote(FRAN, {
    text: '# Lamplight\n\nFirst idea.',
    tags: ['light bars', 'light bars', ' '],
    by: 'Claude',
  });
  assert.equal(a.version, 1);
  assert.deepEqual(a.tags, ['light bars']);
  const b = s.saveNote(FRAN, a.id, { text: '# Lamplight\n\nSecond idea.', by: FRAN });
  assert.equal(b.version, 2);
  assert.equal(s.saveNote(FRAN, a.id, { text: '# Lamplight\n\nSecond idea.' }).unchanged, true);
  const h = s.history(FRAN, a.id);
  assert.deepEqual(
    h.versions.map((v) => [v.n, v.by]),
    [
      [2, FRAN],
      [1, 'Claude'],
    ],
  );
  assert.match(s.version(FRAN, a.id, 1).content, /First idea/);
});

test('going back adds a version; naming one marks it', () => {
  const s = fresh();
  const a = s.createNote(FRAN, { text: '# Plan\n\nA' });
  s.saveNote(FRAN, a.id, { text: '# Plan\n\nB' });
  const r = s.restore(FRAN, a.id, 1, 'Claude');
  assert.equal(r.version, 3);
  assert.match(r.content, /A/);
  assert.equal(s.history(FRAN, a.id).versions[0].note, 'restored version 1');
  assert.throws(() => s.restore(FRAN, a.id, 3), Invalid);
  assert.throws(() => s.version(FRAN, a.id, 9), NotFound);
  s.nameVersion(FRAN, a.id, 2, 'before the rewrite');
  assert.equal(s.history(FRAN, a.id).versions.find((v) => v.n === 2).name, 'before the rewrite');
});

test('a draft is a version kept on purpose, with a number of its own and a line on why', () => {
  const s = fresh(),
    id = s.createNote(FRAN, { text: '# Storm\n\nA' }).id,
    save = (x) => s.saveNote(FRAN, id, { text: `# Storm\n\n${x}` }),
    kept = () =>
      s
        .history(FRAN, id)
        .versions.filter((v) => v.draft)
        .map((v) => [v.n, v.draft, v.why]);
  save('B');
  assert.deepEqual(s.draftNow(s.get(FRAN, id)), {});
  const d = s.keepDraft(FRAN, id, 2, '  Shorter,\n like a breath ');
  assert.deepEqual([d.draft, d.why], [1, 'Shorter, like a breath']);
  assert.equal(s.get(FRAN, id).version, 2, 'keeping one is no new version');
  assert.deepEqual(s.draftNow(s.get(FRAN, id)), { draft: 1, why: 'Shorter, like a breath' });
  save('C');
  assert.deepEqual(s.draftNow(s.get(FRAN, id)), {}, 'what is written after it is no draft yet');
  s.keepDraft(FRAN, id, 3, '');
  s.keepDraft(FRAN, id, 2, 'Calmer');
  s.keepDraft(FRAN, id, 1); // an older save, kept later
  assert.deepEqual(kept(), [
    [3, 2, undefined],
    [2, 1, 'Calmer'],
    [1, 3, undefined],
  ]);
  assert.equal(s.restore(FRAN, id, 2).version, 4);
  assert.equal(s.history(FRAN, id).versions[0].note, 'went back to draft 1');
  s.dropDraft(FRAN, id, 2);
  assert.deepEqual(
    kept().map((x) => x[1]),
    [2, 3],
  );
  assert.match(s.version(FRAN, id, 2).content, /B/, 'its text stays');
  assert.throws(() => s.keepDraft(FRAN, id, 9), NotFound);
  assert.throws(() => s.keepDraft(FRAN, id, 1, 'x'.repeat(201)), Invalid);
  s.toBin(FRAN, id);
  assert.throws(() => s.keepDraft(FRAN, id, 1), NotFound);
});

test('a draft stays when a program saves many times, and in a store from before there were drafts', () => {
  const s = fresh(),
    id = s.createNote(FRAN, { text: '# A\n\n0' }).id;
  s.saveNote(FRAN, id, { text: '# A\n\nfirst', run: 'r' });
  s.keepDraft(FRAN, id, 2);
  for (let i = 0; i < 40; i++) s.saveNote(FRAN, id, { text: `# A\n\n${i}`, run: 'r' });
  const left = s.history(FRAN, id).versions;
  assert.ok(left.length < 40);
  assert.ok(left.some((v) => v.n === 2 && v.draft === 1));
  const dir = mkdtempSync(join(tmpdir(), 'pieces-old-')),
    file = join(dir, 'p.db');
  const old = openStore(file);
  const was = old.createNote(FRAN, { text: '# Old\n\nx' }).id;
  old.db.exec('ALTER TABLE versions DROP COLUMN draft; ALTER TABLE versions DROP COLUMN why');
  old.db.close();
  const now = openStore(file);
  assert.equal(now.keepDraft(FRAN, was, 1, 'kept').draft, 1);
  now.db.close();
  openStore(file).db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('newest first: the note turns round, saved texts stay whole, and new ones go on top', () => {
  const s = fresh(),
    n = s.createNote(FRAN, { text: joinNote('Quotes', ''), by: 'Fran' }),
    body = () => splitNote(s.get(FRAN, n.id).content).body.trim();
  const add = (text) => s.addText(FRAN, n.id, text, 'Fran'),
    turn = (newest) => s.setOrder(FRAN, n.id, newest, 'Fran');
  for (const t of ['One.\n— A', 'Two.\n\nIts second paragraph.', 'Three.']) add(t);
  assert.equal(body(), 'One.\n— A\n\nTwo.\n\nIts second paragraph.\n\nThree.');
  assert.equal(add('Three.').unchanged, true);
  const r = turn(true);
  assert.equal(body(), 'Three.\n\nTwo.\n\nIts second paragraph.\n\nOne.\n— A');
  assert.equal(r.meta.newest, true);
  assert.equal(s.history(FRAN, n.id).versions[0].note, 'newest first');
  assert.equal(turn(true).unchanged, true, 'pressed on two pages, it turns once');
  add('Four.');
  assert.match(body(), /^Four\.\n\nThree\./);
  s.saveNote(FRAN, n.id, { text: joinNote('Quotes', `${body()}\n\nBy hand.`), by: 'Claude' });
  assert.equal(s.get(FRAN, n.id).meta.newest, true, 'an edit leaves the order alone');
  turn(false);
  assert.equal(body(), 'By hand.\n\nOne.\n— A\n\nTwo.\n\nIts second paragraph.\n\nThree.\n\nFour.');
  assert.equal(s.get(FRAN, n.id).meta.newest, undefined);
});

test('which dated entries show on top is kept beside the note: no new version, and its text stays', () => {
  const s = fresh(),
    n = s.createNote(FRAN, { text: joinNote('Journal', '## Dec 1\n\na\n\n## Dec 2\n\nb'), by: 'Fran' });
  const r = s.showEntries(FRAN, n.id, true);
  assert.deepEqual([r.entries, r.version, r.content, r.updated], ['newest', n.version, n.content, n.updated]);
  assert.equal(s.saveNote(FRAN, n.id, { tags: ['x'], by: 'Claude' }).entries, 'newest', 'an edit leaves it');
  assert.equal(s.showEntries(FRAN, n.id, false).entries, 'oldest');
  assert.throws(() => s.showEntries(FRAN, 'nosuchnote', true), NotFound);
});

test('newest first in a note written by hand: headings keep what is under them, fences stay whole, and back is to the letter', () => {
  const s = fresh(),
    order = (text) => {
      const n = s.createNote(FRAN, { text: joinNote('Log', text), by: 'Fran' }),
        was = s.get(FRAN, n.id).content;
      const out = splitNote(s.setOrder(FRAN, n.id, true, 'Fran').content).body.trim();
      assert.equal(s.setOrder(FRAN, n.id, false, 'Fran').content, was);
      return out;
    };
  assert.equal(order('Intro\n\n## Mon\n\na\n\nb\n\n\n## Tue\n\nc'), '## Tue\n\nc\n\n## Mon\n\na\n\nb\n\nIntro');
  assert.equal(order('# All\n\na\n\nb'), '# All\n\nb\n\na');
  assert.equal(
    order('a\n\n```\nx\n\ny\n```\n\n- one\n\n  more of one'),
    '- one\n\n  more of one\n\n```\nx\n\ny\n```\n\na',
  );
  assert.equal(order(''), '');
  const n = s.createNote(FRAN, { text: joinNote('Kept', '# All\n\na'), by: 'Fran' });
  s.setOrder(FRAN, n.id, true, 'Fran');
  assert.equal(splitNote(s.addText(FRAN, n.id, 'b', 'Fran').content).body.trim(), '# All\n\nb\n\na');
  // An answer with a heading of its own isn't the heading over the note.
  const m = s.createNote(FRAN, { text: joinNote('Answers', ''), by: 'Fran' });
  s.setOrder(FRAN, m.id, true, 'Fran');
  s.addText(FRAN, m.id, '## First\n\nx', 'Fran');
  s.addText(FRAN, m.id, 'Second', 'Fran');
  assert.equal(splitNote(s.get(FRAN, m.id).content).body.trim(), 'Second\n\n## First\n\nx');
});

test('small things: a lone tag, a title on one line, naming in the bin', () => {
  const s = fresh();
  const a = s.createNote(FRAN, { text: joinNote('Plan\nDraft', 'x'), tags: 'light bars' });
  assert.equal(a.title, 'Plan Draft');
  assert.deepEqual(a.tags, ['light bars']);
  s.toBin(FRAN, a.id);
  assert.throws(() => s.nameVersion(FRAN, a.id, 1, 'x'), NotFound);
});

test('the bin keeps a piece 30 days, then it goes with its versions', () => {
  const s = fresh();
  const a = s.createNote(FRAN, { text: '# Old\n\nx' });
  s.toBin(FRAN, a.id);
  assert.throws(() => s.saveNote(FRAN, a.id, { text: '# Old\n\ny' }), /in the bin/);
  assert.equal(s.search(FRAN).length, 0);
  assert.equal(s.search(FRAN, { binned: true }).length, 1);
  assert.equal(s.all(FRAN).length, 0);
  s.fromBin(FRAN, a.id);
  assert.equal(s.search(FRAN).length, 1);
  s.toBin(FRAN, a.id);
  assert.equal(s.purge(), 0);
  clock += 31 * 864e5;
  assert.equal(s.purge(), 1);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM versions').get().n, 0);
});

test("search needs every word; pieces are each owner's own; ids and sizes are checked", () => {
  const s = fresh();
  s.createNote(FRAN, { text: '# Soldering practice\n\nFlux pen first.', tags: ['light bars'] });
  s.createNote(FRAN, { text: '# Dinner\n\nDumplings.' });
  s.createNote('someone@example.com', { text: "# Soldering\n\nNot Fran's." });
  assert.deepEqual(
    s.search(FRAN, { query: 'solder flux' }).map((p) => p.title),
    ['Soldering practice'],
  );
  assert.deepEqual(
    s.search(FRAN, { query: 'light' }).map((p) => p.title),
    ['Soldering practice'],
  );
  assert.equal(s.search(FRAN).length, 2);
  const other = s.search('someone@example.com')[0];
  assert.throws(() => s.get(FRAN, other.id), NotFound);
  assert.throws(() => s.createNote(FRAN, { text: '' }), Invalid);
  assert.throws(() => s.createNote(FRAN, { text: '# x', id: 'bad id!' }), Invalid);
  const kept = s.createNote(FRAN, { text: '# Moved over', id: 'aaaa1111' });
  assert.equal(kept.id, 'aaaa1111');
  assert.throws(() => s.createNote(FRAN, { text: '# Again', id: 'aaaa1111' }), Invalid);
});

test("Claude's tools write notes as versions marked as Claude's", async () => {
  const s = fresh();
  const t = pieceTools(s, FRAN);
  const call = async (name, args) =>
    (await t.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
  const made = (await call('write_note', { title: 'Lamplight', body: 'Touch bars that glow.', tags: ['light bars'] }))
    .structuredContent;
  assert.equal(made.title, 'Lamplight');
  const again = (await call('write_note', { id: made.id, body: 'Touch bars that glow, then fade.' })).structuredContent;
  assert.equal(again.version, 2);
  assert.equal(again.title, 'Lamplight', 'the title stays when only the body changes');
  const h = (await call('history', { id: made.id })).structuredContent;
  assert.equal(h.versions[0].by, 'Claude');
  assert.deepEqual((await call('history', { id: made.id, drafts: true })).structuredContent.versions, []);
  s.keepDraft(FRAN, made.id, 2, 'It fades');
  const [kept, ...rest] = (await call('history', { id: made.id, drafts: true })).structuredContent.versions;
  assert.deepEqual([kept.n, kept.draft, kept.why, rest.length], [2, 1, 'It fades', 0]);
  assert.equal((await call('get', { id: made.id })).structuredContent.draft, 1);
  const v1 = (await call('get_version', { id: made.id, version: 1 })).structuredContent;
  assert.equal(v1.body, 'Touch bars that glow.\n');
  const missing = await call('get', { id: 'nothere1' });
  assert.equal(missing.isError, true);
  assert.equal(missing.content[0].text, 'No piece with that id.');
  assert.equal((await call('write_note', { body: 'no title' })).isError, true);
  const list = (await t.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools;
  assert.ok(list.find((x) => x.name === 'move_to_bin').annotations.destructiveHint);
  assert.ok(
    list
      .filter((x) => x.annotations.readOnlyHint)
      .map((x) => x.name)
      .includes('search'),
  );
});

const EXP = 'e'.repeat(40),
  REL = 'r'.repeat(40);
let port = 18960;
async function start(t, env) {
  const dir = mkdtempSync(join(tmpdir(), 'pieces-test-'));
  const p = ++port;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
    env: { ...process.env, PORT: String(p), DATA_DIR: dir, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  t.after(() => {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${p}/healthz`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  return (path, { headers = {}, body } = {}) =>
    fetch(`http://127.0.0.1:${p}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
}

test("a note on a sensitive card is held: Claude's tools neither read nor change it, nor find it, and the desk still does", async (t) => {
  const DESK = 'd'.repeat(40),
    call = await start(t, { PIECES_OWNER: FRAN, GRAPH_EXPORT_TOKEN: EXP, GRAPH_RELAY_TOKEN: REL, DESK_TOKEN: DESK });
  const at = (await call('/healthz')).url.replace('/healthz', ''),
    headers = { 'content-type': 'application/json', authorization: `Bearer ${DESK}`, 'x-pieces-email': FRAN };
  const desk = async (path, method, body, h = headers) => {
    const r = await fetch(at + path, { method, headers: h, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const tool = async (name, args) =>
    (
      await (
        await call('/mcp', {
          body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
          headers: { authorization: `Bearer ${REL}` },
        })
      ).json()
    ).result;
  const {
      note: { id },
    } = await desk('/desk/notes', 'POST', { title: 'Codes', body: 'one' }),
    { note: other } = await desk('/desk/notes', 'POST', { title: 'Shopping', body: 'milk' });
  assert.equal(
    (await desk('/desk/held', 'PUT', { ids: [id] }, { ...headers, authorization: `Bearer ${REL}` })).status,
    401,
  );
  assert.equal((await desk('/desk/held', 'PUT', { ids: ['../x'] })).status, 400);
  assert.equal((await desk('/desk/held', 'PUT', { ids: [id] })).held, 1);
  for (const [name, args] of [
    ['get', { id }],
    ['history', { id }],
    ['get_version', { id, version: 1 }],
    ['write_note', { id, body: 'two' }],
    ['edit_note', { id, edits: [{ add: 'two' }] }],
    ['restore_version', { id, version: 1 }],
    ['name_version', { id, version: 1, name: 'x' }],
    ['move_to_bin', { id }],
    ['take_from_bin', { id }],
  ]) {
    const r = await tool(name, args);
    assert.equal(r.isError, true, name);
    assert.match(r.content[0].text, /marked as private/);
  }
  const known = async () => ({
    found: JSON.stringify(await tool('search', { query: 'Codes' })).includes(id),
    listed: JSON.stringify(await tool('search', {})).includes(id),
    graph: (await (await call('/export/graph', { headers: { authorization: `Bearer ${EXP}` } })).json()).pieces.some(
      (x) => x.id === id,
    ),
  });
  assert.deepEqual(await known(), { found: false, listed: false, graph: false });
  assert.ok(!(await tool('write_note', { id: other.id, body: 'bread' })).isError);
  assert.equal((await desk(`/desk/notes/${id}`, 'PUT', { body: 'two', version: 1 })).note.version, 2);
  await desk('/desk/held', 'PUT', { ids: [], locked: [id] });
  assert.deepEqual(await known(), { found: true, listed: true, graph: true });
  assert.ok(!(await tool('get', { id })).isError, 'a locked one is read');
  assert.match((await tool('write_note', { id, body: 'three' })).content[0].text, /locked/);
  assert.equal((await tool('move_to_bin', { id })).isError, true);
  assert.equal((await desk(`/desk/notes/${id}/edit`, 'POST', { edits: [{ add: 'x' }] })).status, 423);
  await desk('/desk/held', 'PUT', { ids: [] });
  assert.ok(!(await tool('write_note', { id, body: 'three' })).isError);
  assert.deepEqual(await known(), { found: true, listed: true, graph: true });
});

test("the graph's two doors: each takes only its own token, never through nginx, and both are off without an owner", async (t) => {
  const call = await start(t, { PIECES_OWNER: FRAN, GRAPH_EXPORT_TOKEN: EXP, GRAPH_RELAY_TOKEN: REL });
  const write = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'write_note',
      arguments: { title: 'Lamplight', body: 'See [[Soldering practice]].', tags: ['light bars'] },
    },
  };
  assert.equal((await call('/mcp', { body: write, headers: { authorization: `Bearer ${EXP}` } })).status, 401);
  assert.equal(
    (await call('/mcp', { body: write, headers: { authorization: `Bearer ${REL}`, 'x-forwarded-for': '1.2.3.4' } }))
      .status,
    404,
  );
  assert.equal((await call('/mcp', { body: write, headers: { authorization: `Bearer ${REL}` } })).status, 200);
  const exp = await (await call('/export/graph', { headers: { authorization: `Bearer ${EXP}` } })).json();
  assert.equal(exp.app, 'pieces');
  assert.deepEqual(
    exp.pieces.map((x) => x.title),
    ['Lamplight'],
  );
  assert.equal((await call('/export/graph', { headers: { authorization: `Bearer ${REL}` } })).status, 401);
  assert.equal((await call('/anything')).status, 404);

  const off = await start(t, { GRAPH_EXPORT_TOKEN: EXP, GRAPH_RELAY_TOKEN: REL });
  assert.equal((await off('/export/graph', { headers: { authorization: `Bearer ${EXP}` } })).status, 404);
});

test("the desk's door: its own token, only for Fran, every save a version of hers, and a stale save is refused", async (t) => {
  const DESK = 'd'.repeat(40);
  const call = await start(t, {
    PIECES_OWNER: FRAN,
    GRAPH_EXPORT_TOKEN: EXP,
    GRAPH_RELAY_TOKEN: REL,
    DESK_TOKEN: DESK,
  });
  const base = { authorization: `Bearer ${DESK}`, 'x-pieces-email': FRAN };
  const port = (await call('/healthz')).url.match(/:(\d+)\//)[1];
  async function fetchWith(path, method = 'GET', body = null, headers = base) {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  }
  assert.equal(
    (await fetchWith('/desk/notes', 'GET', null, { authorization: `Bearer ${REL}`, 'x-pieces-email': FRAN })).status,
    401,
    'not the relay token',
  );
  assert.equal(
    (await fetchWith('/desk/notes', 'GET', null, { ...base, 'x-forwarded-for': '1.2.3.4' })).status,
    404,
    'never through nginx',
  );
  assert.equal(
    (await fetchWith('/desk/notes', 'GET', null, { ...base, 'x-pieces-email': 'friend@example.com' })).status,
    403,
    'only Fran',
  );
  const made = await fetchWith('/desk/notes', 'POST', {
    title: 'Lamplight parts',
    body: 'Copper tape',
    tags: ['light bars'],
  });
  assert.equal(made.status, 201);
  const id = made.note.id;
  assert.equal(made.note.version, 1);
  const saved = await fetchWith(`/desk/notes/${id}`, 'PUT', {
    title: 'Lamplight parts',
    body: 'Copper tape, MPR121',
    tags: ['light bars'],
    version: 1,
  });
  assert.equal(saved.note.version, 2);
  const stale = await fetchWith(`/desk/notes/${id}`, 'PUT', { body: 'old tab', version: 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.note.body.trim(), 'Copper tape, MPR121', 'the note as it is now comes back');
  const hist = await fetchWith(`/desk/notes/${id}/history`);
  assert.deepEqual(
    hist.versions.map((v) => v.by),
    ['Fran', 'Fran'],
  );
  const ticks = (await fetchWith('/desk/notes', 'POST', { title: 'Steps', body: '- [ ] one' })).note;
  await fetchWith(`/desk/notes/${ticks.id}`, 'PUT', {
    body: '- [x] one',
    version: 1,
    card: ` ${'Slide book '.repeat(9)}`,
  });
  assert.equal(
    (await fetchWith(`/desk/notes/${ticks.id}/history`)).versions[0].note,
    `ticked in the card “${'Slide book '.repeat(9).slice(0, 60)}”`,
    'a tick from a custom card names it',
  );
  const list = await fetchWith('/desk/notes?q=mpr121');
  assert.deepEqual(
    list.notes.map((n) => n.id),
    [id],
  );
  assert.equal((await fetchWith(`/desk/notes/${id}/restore`, 'POST', { version: 1 })).note.version, 3);
  const kept = await fetchWith(`/desk/notes/${id}/draft`, 'POST', { version: 2, why: 'With the chip' });
  assert.deepEqual([kept.version.draft, kept.version.why, kept.version.content], [1, 'With the chip', undefined]);
  assert.equal((await fetchWith(`/desk/notes/${id}`)).note.draft, undefined, 'the note is past it');
  await fetchWith(`/desk/notes/${id}/draft`, 'POST', { version: 3 });
  assert.equal((await fetchWith(`/desk/notes/${id}`)).note.draft, 2);
  assert.equal(
    (await fetchWith(`/desk/notes/${id}/draft`, 'POST', { version: 3, off: true })).version.draft,
    undefined,
  );
  assert.equal((await fetchWith(`/desk/notes/${id}/draft`, 'POST', { version: 77 })).status, 404);
  assert.equal((await fetchWith(`/desk/notes/${id}/draft`)).status, 405);
  assert.equal((await fetchWith(`/desk/notes/${id}/bin`, 'POST')).binned, true);
  assert.equal(
    (await fetchWith(`/desk/notes/${id}`, 'PUT', { body: 'x' })).status,
    404,
    'a note in the bin is not edited',
  );
  assert.equal((await fetchWith(`/desk/notes/${id}/unbin`, 'POST')).note.binned, undefined);
  assert.equal((await fetchWith('/desk/notes/../export/graph')).status, 404);

  const off = await start(t, { PIECES_OWNER: FRAN, GRAPH_EXPORT_TOKEN: EXP, GRAPH_RELAY_TOKEN: REL });
  const offPort = (await off('/healthz')).url.match(/:(\d+)\//)[1];
  assert.equal(
    (await fetch(`http://127.0.0.1:${offPort}/desk/notes`, { headers: base })).status,
    404,
    'off without DESK_TOKEN',
  );
});

test('Work has notes and files of its own, which no tool, no export and no other space gets', async (t) => {
  const DESK = 'd'.repeat(40),
    WORK = `space:${'ab'.repeat(16)}`,
    call = await start(t, { PIECES_OWNER: FRAN, GRAPH_EXPORT_TOKEN: EXP, GRAPH_RELAY_TOKEN: REL, DESK_TOKEN: DESK }),
    at = (await call('/healthz')).url.replace('/healthz', ''),
    as =
      (whose) =>
      async (path, method, body, more = {}) => {
        const r = await fetch(at + path, {
            method,
            headers: { authorization: `Bearer ${DESK}`, 'x-pieces-email': whose, ...more },
            body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
          }),
          text = await r.text();
        return { status: r.status, text, ...(text.startsWith('{') ? JSON.parse(text) : {}) };
      },
    fran = as(FRAN),
    work = as(WORK),
    other = as(`space:${'cd'.repeat(16)}`);
  for (const who of ['', 'space:', `space:${'g'.repeat(32)}`, `${WORK}0`, `x${WORK}`])
    assert.equal((await as(who)('/desk/notes', 'GET')).status, 403, who);
  const { note: plan } = await work('/desk/notes', 'POST', { title: 'Plan', body: 'otter' }),
    { note: diary } = await fran('/desk/notes', 'POST', { title: 'Diary', body: 'heron' }),
    { id: up } = await work('/desk/files', 'POST', { name: 'otter.txt', size: 5 }, { 'x-room': '1000' });
  await work(`/desk/files/uploads/${up}?at=0`, 'PUT', Buffer.from('otter'), { 'x-part-size': '5' });
  const { file } = await work(`/desk/files/uploads/${up}`, 'GET');
  assert.ok(file?.id, 'the file is there');
  assert.match((await work(`/desk/files/${file.id}`, 'GET')).text, /otter/);
  // Each address, asked by whoever it isn't for, answers what it does for an id of nobody's.
  const nobodys = 'f'.repeat(16);
  for (const [ask, id] of [
    [fran, plan.id],
    [other, plan.id],
    [work, diary.id],
  ])
    for (const [end, method, body] of [
      ['', 'GET'],
      ['', 'PUT', { title: 'Taken' }],
      ...['/history', '/versions/1', '/check', '/link?card=x'].map((x) => [x, 'GET']),
      ['/restore', 'POST', { version: 1 }],
      ['/keep', 'POST', { text: 'x' }],
      ['/order', 'PUT', { newest: true }],
      ['/entries', 'PUT', { newest: true }],
      ['/bin', 'POST', {}],
      ['/unbin', 'POST', {}],
    ]) {
      const said = await ask(`/desk/notes/${id}${end}`, method, body),
        none = await ask(`/desk/notes/${nobodys}${end}`, method, body);
      assert.deepEqual([said.status, said.text], [none.status, none.text], `${method} ${end}`);
      if (end !== '/check') assert.equal(said.status, 404, `${method} ${end}`); // that one says it knows of no versions
    }
  for (const ask of [fran, other]) {
    assert.ok(!(await ask('/desk/notes', 'GET')).text.includes('Plan'));
    assert.equal((await ask(`/desk/files/${file.id}`, 'GET')).status, 404);
    assert.equal((await ask(`/desk/files/uploads/${up}`, 'GET')).status, 404);
  }
  assert.ok(!(await work('/desk/notes', 'GET')).text.includes('Diary'));
  assert.equal((await work('/desk/sizes', 'GET')).all, undefined, 'how much everything takes is Personal’s');
  assert.ok((await fran('/desk/sizes', 'GET')).all > 0);
  const graph = { headers: { authorization: `Bearer ${EXP}` } },
    out = await (await call('/export/graph', graph)).text();
  assert.ok(out.includes('Diary') && !out.includes('Plan') && !out.includes('space:'));
  for (const [name, args] of [
    ['search', { query: 'otter' }],
    ['get', { id: plan.id }],
    ['write_note', { id: plan.id, body: 'taken' }],
  ]) {
    const r = await call('/mcp', {
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      headers: { authorization: `Bearer ${REL}` },
    });
    assert.ok(!(await r.text()).includes('Plan'), name);
  }
  assert.match((await work(`/desk/notes/${plan.id}`, 'GET')).text, /otter/);
});

test('what a Work chat suggests: looked at first, saved as Claude’s, and undone only while nothing came after', async (t) => {
  const DESK = 'd'.repeat(40),
    call = await start(t, { PIECES_OWNER: FRAN, GRAPH_EXPORT_TOKEN: EXP, GRAPH_RELAY_TOKEN: REL, DESK_TOKEN: DESK }),
    headers = { authorization: `Bearer ${DESK}`, 'x-pieces-email': FRAN },
    post = async (path, body) => {
      const r = await call(path, { headers, body });
      return { status: r.status, ...(await r.json()) };
    };
  const { note } = await post('/desk/notes', { title: 'Shopping', body: 'Milk.\n\nEggs.' }),
    at = `/desk/notes/${note.id}`,
    edits = [{ old: 'Eggs', new: 'Six eggs' }];
  const seen = await post(`${at}/edit`, { edits, try: true });
  assert.deepEqual([seen.note.version, seen.parts], [1, [{ do: 'change', was: 'Eggs.', now: 'Six eggs.' }]]);
  const done = await post(`${at}/edit`, { edits });
  assert.deepEqual([done.note.version, done.note.body, done.before], [2, 'Milk.\n\nSix eggs.\n', 1]);
  assert.equal((await post(`${at}/edit`, { edits: [{ old: 'Tea', new: 'x' }] })).status, 400);
  const { versions } = await (await call(`${at}/history`, { headers })).json();
  assert.deepEqual([versions[0].by, versions[1].by], ['Claude', 'Fran']);
  assert.equal((await post(`${at}/restore`, { version: 1, only: 1 })).status, 409);
  assert.equal((await post(`${at}/restore`, { version: 1, only: 2 })).note.body, 'Milk.\n\nEggs.\n');
  assert.equal((await post(`${at}/restore`, { version: 2, only: 2 })).status, 409);
});

test('an agent hears that a visitor wrote in a note, and never an id for them', async () => {
  const s = fresh(),
    n = s.createNote(FRAN, { text: '# Alicia\n\nHello', by: FRAN });
  s.visit(FRAN, n.id, { only: 1, body: 'Hi there', by: 'visitor:0123456789ab', run: 'a'.repeat(24) });
  const t = pieceTools(s, FRAN);
  for (const [name, args] of [
    ['get', { id: n.id }],
    ['history', { id: n.id }],
    ['get_version', { id: n.id, version: 2 }],
    ['search', { query: 'Alicia' }],
  ]) {
    const { result } = await t.handle({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
      said = JSON.stringify(result.structuredContent);
    assert.match(said, /A visitor wrote part/, name);
    assert.ok(!said.includes('0123456789ab'), name);
  }
});
