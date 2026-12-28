// Private cards and board files (src/boards/boardfile-marks.js): left out unless ticked, and still private where they're installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { MOST_SENSITIVE } from '../../src/boards/locks.js';
import { unread } from '../../src/boards/unread.js';
import { migrate } from '../../desk/boards/layout.js';

const E = 'marigold@example.com',
  WORD = 'quokka',
  CODE = '<main class="card-root"><p id="out"></p></main>';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });

function world() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    patches = makePatches({ db, desk }),
    ai = makeAi({ db, desk, keyFor: () => null, hasKey: () => false, readNote: async () => null }),
    files = makeBoardFiles({ db, desk, made, patches, ai, sources: () => ['notes'] });
  desk.list(E);
  const put = async (panes, cables = [], id = 'desk', name = 'Morning') => {
    const b = desk.list(E).find((x) => x.id === id) || { position: 5, version: 0, layout: migrate({}) };
    b.name = name;
    b.layout.panes.push(...panes);
    b.layout.cables.push(...cables);
    const r = await desk.locks.during(
      () => {},
      () => desk.put(E, id, b),
    );
    assert.equal(r.status, 200, r.error);
  };
  const make = (more = {}) => files.make(E, 'desk', { stamp: files.look(E, 'desk').stamp, ...more });
  const install = async (text) => {
    const id = crypto.randomBytes(16).toString('hex');
    assert.equal(files.piece(E, id, 0, 1, gzipSync(text)).status, 200);
    return files.install(E, id, {});
  };
  const mark = (...ids) => desk.locks.set(E, ids, 'private');
  return { db, desk, made, ai, files, put, make, install, mark };
}
const cardsOf = (text) => JSON.parse(text).boards.flatMap((b) => b.cards);
/** An open card and a private one, joined. */
async function pair() {
  const w = world();
  await w.put(
    [pane('open', 'ai'), pane('shut', 'ai', { name: `The ${WORD}`, x: 600 })],
    [cord('open', 'text', 'shut', 'text')],
  );
  w.ai.save(E, 'open', { ask: 'Say hello' });
  w.ai.save(E, 'shut', { ask: `About my ${WORD}` });
  w.mark('shut');
  return w;
}

test('a private card is left out unless it’s ticked, also by a page from before', async () => {
  const w = await pair(),
    seen = w.files.look(E, 'desk');
  assert.deepEqual(
    seen.doc.boards[0].cards.map((c) => !!c.private),
    [false, true],
    'its owner is shown it',
  );
  for (const body of [
    {},
    { private: [] },
    { private: ['c1', 'c9', 'shut'] },
    { private: 'c2' },
    { leave: ['c1'], private: ['c2'], stamp: 'x' },
  ]) {
    const r = w.make(body);
    if (body.stamp) assert.equal(r.status, 409);
    else {
      assert.equal(r.status, 200, r.error);
      assert.equal(cardsOf(r.file).length, 1);
      assert.ok(!r.file.includes(WORD));
    }
  }
  const r = w.make({ private: ['c2'] });
  assert.deepEqual(
    cardsOf(r.file).map((c) => c.private),
    [undefined, true],
  );
  assert.ok(r.file.includes(WORD));
  assert.equal(w.make({ private: ['c2'], leave: ['c2'] }).file.includes(WORD), false, 'left out wins');
});

test('marking a card after the window was opened makes their look again', async () => {
  const w = await pair(),
    { stamp } = w.files.look(E, 'desk');
  w.mark('open');
  assert.equal(w.files.make(E, 'desk', { stamp, private: ['c2'] }).status, 409);
});

test('a ticked one is private where it’s installed, and what it feeds is closed there', async () => {
  const w = await pair();
  await w.put([pane('next', 'ai', { x: 1200 })], [cord('shut', 'text', 'next', 'text')]);
  const before = w.desk.locks.kinds(E),
    r = await w.install(w.make({ private: ['c2'] }).file);
  assert.equal(r.status, 200, r.error);
  assert.equal(r.marked.length, 1);
  assert.equal(w.desk.locks.kinds(E).get(r.marked[0]), 'private');
  assert.ok(unread(w.desk, E).cards.has(r.marked[0]));
  const b = w.desk.list(E).find((x) => x.id === r.board),
    fed = b.layout.cables.find((c) => c.from === r.marked[0]).to;
  assert.ok(w.desk.rowCards(E).has(fed));
  for (const [id, kind] of before)
    assert.equal(w.desk.locks.kinds(E).get(id), kind, 'the ones that were there stay as they were');
});

test('a file can only close: no other value, no older version, and no more than there’s room for', async () => {
  const w = await pair(),
    doc = JSON.parse(w.make({ private: ['c2'] }).file),
    as = (fn) => {
      const d = structuredClone(doc);
      fn(d, d.boards[0].cards[1]);
      return JSON.stringify(d);
    };
  for (const v of [false, null, 'locked', '', 1, ['shut']])
    assert.equal((await w.install(as((d, c) => (c.private = v)))).status, 400, String(v));
  assert.equal((await w.install(as((d) => (d.version = 12)))).status, 400);
  assert.equal((await w.install(as((d) => (d.version = 13)))).status, 400);
  const boards = w.desk.list(E).length;
  w.desk.locks.set(
    E,
    Array.from({ length: MOST_SENSITIVE - 1 }, (_, i) => `x${i}`),
    'locked',
  );
  const full = await w.install(as(() => {}));
  assert.equal(full.status, 400);
  assert.match(full.error, /500/);
  assert.equal(w.desk.list(E).length, boards, 'nothing of it is there');
  assert.equal((await w.install(as((d, c) => delete c.private))).status, 200);
});

test('an agent’s file can’t mark a card', async () => {
  const w = await pair(),
    text = w.make({ private: ['c2'] }).file,
    r = await w.files.check(E, text);
  assert.equal(r.status, 400);
  assert.match(r.error, /Only Fran marks/);
});

test('a card with a private card’s code stays out too', async () => {
  const w = world(),
    { artifact } = w.made.tool(E, 'artifact_make', {
      name: WORD,
      about: '',
      code: CODE,
      inlets: [],
      outlets: [],
      place: false,
    });
  await w.put([
    pane('one', 'made', { made: artifact }),
    pane('two', 'made', { made: artifact, x: 600 }),
    pane('s', 'slider'),
  ]);
  w.mark('one');
  const r = w.make();
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(
    cardsOf(r.file).map((c) => c.kind),
    ['slider'],
  );
  assert.ok(!r.file.includes(WORD));
});

test('a chain’s board isn’t named after a private card, and a tick stays on its card when another board is left out', async () => {
  const w = world();
  await w.put([pane('i1', 'ai', { title: 'x' }), pane('i2', 'ai', { x: 600 })], [], 'in1', `Chain: my ${WORD}`);
  await w.put([pane('j1', 'ai', { title: 'y' }), pane('j2', 'ai', { x: 600 })], [], 'in2', 'Second');
  await w.put([pane('k1', 'chain', { board: 'in1' }), pane('k2', 'chain', { board: 'in2', x: 600 })]);
  for (const [id, ask] of [
    ['i1', `my ${WORD}`],
    ['i2', 'open words'],
    ['j1', 'wanted words'],
    ['j2', 'unwanted words'],
  ])
    w.ai.save(E, id, { ask });
  w.mark('i1', 'j1', 'j2');
  const plain = w.make();
  assert.equal(plain.status, 200, plain.error);
  assert.ok(!plain.file.includes(WORD));
  assert.equal(JSON.parse(plain.file).boards[1].name, 'Chain');
  // Without the first chain its board isn't in the file, so the second one's cards are counted from another number.
  const ids = new Map(
    w.files
      .look(E, 'desk')
      .doc.boards.flatMap((b) => b.cards)
      .map((c) => [c.prompt?.[0] || c.board, c.id]),
  );
  const r = w.make({ leave: [ids.get('b2')], private: [ids.get('wanted words')] });
  assert.equal(r.status, 200, r.error);
  assert.ok(r.file.includes('wanted words'));
  assert.ok(!r.file.includes('unwanted words'));
});
