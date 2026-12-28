import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeCopies } from '../../src/boards/copies.js';
import { makeLibrary } from '../../src/cards/library.js';
import { makeAllowance } from '../../src/people/allowance.js';
import { bootAuth } from '../helpers.js';
import { makePatches } from '../../src/cards/patches.js';
import { KEEP } from '../../src/custom/card-saves.js';
import { grouped } from '../../desk/custom/card-versions.js';

const E = 'fran@example.com',
  MIN = 60_000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
function boot(more = {}) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 25) },
    now = () => clock.at,
    desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now, ...more });
  const a = made.tool(E, 'artifact_make', {
    name: 'Pad',
    code: '<p>1</p>',
    outlets: [{ name: 'words', type: 'text' }],
  });
  assert.equal(a.status, 200, a.message);
  const version = () => made.get(E, a.artifact).version,
    wait = (ms) => {
      clock.at += ms;
    };
  const save = (value, by = 'you', o = {}) => {
    const r = made.keep(E, o.card || a.card, {
      state: JSON.stringify(value),
      by,
      version: version(),
      turn: made.turnOf(E, o.card || a.card),
      ...o.body,
    });
    assert.equal(r.status, 200, r.error);
  };
  const rows = (card = a.card) =>
    db
      .prepare('SELECT * FROM desk_made_data WHERE card = ? ORDER BY n')
      .all(card)
      .map((r) => ({ ...r, value: JSON.parse(gunzipSync(r.doc)) }));
  const kept = (card) => rows(card).map((r) => [r.by, r.value]);
  return {
    db,
    desk,
    made,
    a,
    clock,
    wait,
    save,
    rows,
    kept,
    code: (code) => {
      const r = made.tool(E, 'artifact_update', { artifact: a.artifact, code, from_version: version() });
      assert.equal(r.status, 200, r.message);
      return r;
    },
  };
}

test('saves after a press within two minutes are one, and what was there before them is kept', () => {
  const b = boot();
  b.save('good');
  b.wait(MIN);
  b.save('better');
  b.wait(MIN + 1);
  assert.deepEqual(b.kept(), [['you', 'better']]);
  b.save('bad');
  b.wait(30_000);
  b.save('worse');
  assert.deepEqual(b.kept(), [
    ['you', 'better'],
    ['you', 'worse'],
  ]);
  b.save('by itself', 'itself');
  b.wait(2 * MIN);
  b.save('mine');
  assert.deepEqual(b.kept().slice(-2), [
    ['itself', 'by itself'],
    ['you', 'mine'],
  ]);
  assert.deepEqual(b.rows().at(-1).code, 1);
  b.wait(HOUR);
  b.save('mine');
  assert.equal(b.rows().length, 4, 'the same again is no version');
});

test('a card that saves by itself gets one version an hour, and never pushes out what someone did', () => {
  const b = boot();
  b.save('mine');
  b.wait(3 * MIN);
  for (let i = 0; i < 12 * 60; i++) {
    b.save(i, 'itself');
    b.wait(MIN);
  }
  const by = (k) =>
    b
      .kept()
      .filter(([x]) => x === k)
      .map(([, v]) => v);
  assert.deepEqual(by('you'), ['mine']);
  assert.deepEqual(by('itself'), [420, 480, 540, 600, 660]);
  for (let i = 0; i < 60; i++) {
    b.save(`p${i}`);
    b.wait(3 * MIN);
  }
  assert.equal(by('you').length, 45);
  assert.equal(by('you').at(-1), 'p59');
  assert.equal(by('itself').length, 5);
});

test('new code keeps what every card with it has, before the code can save over it', () => {
  const b = boot(),
    other = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card;
  b.save('one', 'itself');
  b.wait(MIN);
  b.save('one now', 'itself');
  // Saved before anything older was kept: by a page that says no more than what.
  b.made.keep(E, other, { state: '"two"' });
  assert.deepEqual(b.kept(other), []);
  b.code('<p>2</p>');
  assert.deepEqual(b.kept(), [
    ['itself', 'one'],
    ['before', 'one now'],
  ]);
  assert.deepEqual(b.kept(other), [['before', 'two']]);
  assert.equal(b.rows(other)[0].code, 1);
  b.save({ shape: 'new' }, 'itself');
  assert.deepEqual(
    [b.rows().at(-1).by, b.rows().at(-1).code],
    ['itself', 2],
    'the first save of new code is kept, also within the hour',
  );
  const v = b.made.get(E, b.a.artifact).version;
  assert.equal(
    b.made.tool(E, 'artifact_update', { artifact: b.a.artifact, from_version: v, restore_version: 1 }).status,
    200,
  );
  b.save('one again', 'itself');
  assert.deepEqual(b.kept().slice(-2), [
    ['itself', { shape: 'new' }],
    ['itself', 'one again'],
  ]);
  assert.equal(b.rows().at(-1).code, 3);
});

test('new code that doesn’t go in leaves no version of the data behind', () => {
  const b = boot();
  b.made.keep(E, b.a.card, { state: '"x"' });
  b.db.exec("CREATE TRIGGER no BEFORE UPDATE ON desk_made BEGIN SELECT RAISE(ABORT, 'no'); END");
  try {
    b.made.tool(E, 'artifact_update', { artifact: b.a.artifact, code: '<p>2</p>', from_version: 1 });
  } catch {
    /* as it should */
  }
  assert.equal(b.made.get(E, b.a.artifact).version, 1);
  assert.deepEqual(b.kept(), []);
});

test('what was saved before there were versions is kept at the first save', () => {
  const b = boot();
  b.made.keep(E, b.a.card, { state: '"long ago"' });
  b.wait(HOUR);
  b.save('new', 'itself');
  assert.deepEqual(b.kept(), [
    ['before', 'long ago'],
    ['itself', 'new'],
  ]);
});

test('a card’s code that saves nothing deletes nothing; emptying and deleting do', () => {
  const b = boot();
  b.save('a');
  b.wait(5 * MIN);
  b.save('b');
  b.wait(5 * MIN);
  b.save(null);
  assert.equal(b.made.card(E, b.a.card).state, null);
  assert.deepEqual(b.kept(), [
    ['you', 'a'],
    ['you', 'b'],
  ]);
  b.wait(5 * MIN);
  b.save('c');
  assert.deepEqual(b.made.forget(E, b.a.card, false), { status: 200, older: 3 });
  assert.deepEqual(b.kept(), []);
  assert.equal(b.made.card(E, b.a.card).state, 'c');
  b.wait(5 * MIN);
  b.save('d');
  b.made.keep(E, b.a.card, { out: { name: 'words', text: 'hi' } });
  assert.equal(b.made.forget(E, b.a.card, true).status, 200);
  assert.deepEqual(b.kept(), []);
  assert.equal(b.made.card(E, b.a.card).state, null);
  assert.equal(b.made.card(E, b.a.card).outs.words, 'hi');
  assert.equal(b.made.forget('friend@example.com', b.a.card, true).status, 200);
  b.save('e');
  assert.deepEqual(b.kept(), [['you', 'e']]);
  b.made.forget('friend@example.com', b.a.card, true);
  assert.deepEqual(b.kept(), [['you', 'e']], 'only their own');
});

test('a sensitive card’s saves are deleted only after the check', () => {
  const b = boot();
  b.save('a');
  b.db.prepare('INSERT INTO desk_sensitive (email, card, at) VALUES (?, ?, 1)').run(E, b.a.card);
  assert.equal(b.made.forget(E, b.a.card, false).status, 423);
  assert.equal(b.made.forget(E, b.a.card, true).status, 423);
  assert.deepEqual(b.kept(), [['you', 'a']]);
  assert.equal(b.made.card(E, b.a.card).state, 'a');
});

test('so are going back to one and deleting one, and its code asks for every copy', async () => {
  const b = boot(),
    other = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card,
    lock = b.db.prepare('INSERT INTO desk_sensitive (email, card, at) VALUES (?, ?, 1)');
  b.save('a');
  b.wait(5 * MIN);
  b.code('<p>2</p>');
  b.save('b');
  lock.run(E, other);
  assert.equal((await b.made.goBack(E, b.a.card, 1, { from: 2, code: 1 })).status, 423);
  assert.equal(b.made.get(E, b.a.artifact).version, 2);
  lock.run(E, b.a.card);
  assert.equal((await b.made.goBack(E, b.a.card, 1, { from: 2 })).status, 423);
  assert.equal(b.made.forgetOne(E, b.a.card, 1).status, 423);
  assert.equal(b.kept().length, 2);
  assert.equal(b.made.card(E, b.a.card).state, 'b');
});

test('versions go with the card and with the artifact', () => {
  const b = boot(),
    other = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card;
  b.save('a');
  b.save('b', 'you', { card: other });
  assert.equal(b.made.tool(E, 'board_remove_card', { card: other }).status, 200);
  b.wait(2 * DAY);
  b.made.keep(E, 'p-new', { state: '1' });
  assert.deepEqual(b.kept(other), [['you', 'b']], 'a closed card waits on its board with them');
  assert.deepEqual(b.desk.closed.forget(E, 'elsewhere', [other]), []);
  assert.deepEqual(b.desk.closed.forget(E, 'desk', [other, b.a.card]), [other]);
  b.wait(2 * DAY);
  b.made.keep(E, 'p-newer', { state: '1' });
  assert.deepEqual([b.kept(other), b.kept().length], [[], 1]);
  b.made.remove(E, b.a.artifact);
  assert.deepEqual(b.kept(), []);
});

test('a chat’s card gets none, and a made-up code version is left blank', () => {
  const b = boot(),
    v = 'v-0123456789abcdef';
  b.save('a', 'you', { card: v });
  assert.deepEqual(b.kept(v), []);
  b.save('a', 'you', { body: { version: 99 } });
  assert.equal(b.rows()[0].code, 0);
  b.save('b', 'someone');
  b.save('c', 'before');
  assert.equal(b.rows().length, 1, 'only the two words the page may say');
});

test('without room the card still saves, and new code still goes in', () => {
  let full = '';
  const b = boot({ full: () => full });
  b.save('a');
  full = 'No room.';
  b.wait(5 * MIN);
  b.save('b');
  b.code('<p>2</p>');
  assert.deepEqual(b.kept(), [['you', 'a']]);
  assert.equal(b.made.card(E, b.a.card).state, 'b');
});

test('no tool, copy or board file has anything of an older save, from an open or a closed card', () => {
  const b = boot(),
    S = 'OLDSECRET',
    now = b.desk.list(E)[0];
  b.save(S);
  b.wait(5 * MIN);
  b.save('fine');
  b.code('<p>2</p>');
  assert.ok(b.kept().some(([, v]) => v === S));
  const tools = () =>
    [
      ['board_get', {}],
      ['artifact_list', {}],
      ['artifact_get', { artifact: b.a.artifact }],
      ['artifact_get', { artifact: b.a.artifact, version: 1 }],
      ['artifact_show', { card: b.a.card }],
      ['card_howto', { card: b.a.card }],
      [
        'artifact_update',
        { artifact: b.a.artifact, code: `<p>${Math.random()}</p>`, from_version: b.made.get(E, b.a.artifact).version },
      ],
    ]
      .map(([name, args]) => {
        const text = JSON.stringify(b.made.tool(E, name, args));
        assert.ok(!text.includes(S), name);
        return text;
      })
      .join('');
  assert.match(tools(), /fine/, 'an open card shows what it has now');
  // Its copies, a file and the library.
  const patches = makePatches({ db: b.db, desk: b.desk }),
    copied = makeCopies({ db: b.db, desk: b.desk, made: b.made }).copy(E, { board: now.id, cards: [b.a.card] });
  assert.equal(copied.status, 200, copied.error);
  assert.deepEqual(b.kept(copied.panes[0].id), []);
  assert.equal(b.made.card(E, copied.panes[0].id).state, 'fine');
  const file = JSON.stringify(makeBoardFiles({ db: b.db, desk: b.desk, made: b.made, patches }).look(E, now.id));
  assert.match(file, /fine/);
  assert.ok(!file.includes(S));
  const lib = makeLibrary({ db: b.db, desk: b.desk, made: b.made, patches }),
    item = lib.save(E, { board: now.id, cards: [b.a.card], name: 'Pad' });
  assert.equal(item.status, 200, item.error);
  for (const t of b.db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('desk_made_data', 'desk_made_cards')",
    )
    .all())
    for (const r of b.db.prepare(`SELECT * FROM "${t.name}"`).all())
      for (const x of Object.values(r))
        assert.ok(
          !(
            x instanceof Uint8Array
              ? (x[0] === 0x1f && x[1] === 0x8b ? gunzipSync(x) : Buffer.from(x)).toString()
              : String(x)
          ).includes(S),
          t.name,
        );
  // Closed: people's feedback reaches it.
  b.db.prepare('INSERT OR IGNORE INTO desk_private (email, card) VALUES (?, ?)').run(E, b.a.card);
  assert.ok(b.made.isClosed(E, b.a.card));
  assert.ok(!tools().includes('fine'), 'a closed card shows nothing at all');
});

test('over the web: deleting is a call of its own, from the desk only, and its size counts', async (t) => {
  const w = await bootAuth(t, {
      env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E },
      allowance: ({ db }) => makeAllowance({ db, dir: '.' }),
    }),
    at = '/desk/api/made/cards/p-1',
    from = { origin: w.base };
  await w.call('/login?rd=/');
  const put = async (body) => assert.equal((await w.call(at, { method: 'PUT', body, headers: from })).status, 200);
  await put({ state: '"a"', by: 'you', version: 1 });
  await put({ state: 'null', by: 'you', version: 1 });
  const saves = async () =>
    (await (await w.call('/desk/api/storage')).json()).kinds.find((k) => k.id === 'card-saves')?.n || 0;
  assert.equal(await saves(), 1);
  assert.equal((await w.call(`${at}/saved/all`, { method: 'DELETE' })).status, 403);
  await put({ state: '"b"', by: 'itself' });
  assert.deepEqual(await (await w.call(`${at}/saved/older`, { method: 'DELETE', headers: from })).json(), { older: 2 });
  assert.equal(await saves(), 0);
  assert.equal((await (await w.call(at)).json()).state, 'b');
  assert.equal((await w.call(`${at}/saved/all`, { method: 'DELETE', headers: from })).status, 200);
  assert.equal((await (await w.call(at)).json()).state, null);
});

test('a save that joins the one before it asks for room only for what it adds', () => {
  const asked = [],
    b = boot({
      full: (_, n) => {
        asked.push(n);
        return '';
      },
    });
  b.save('a');
  b.save('a');
  assert.equal(asked.length, 1);
  const [first] = asked;
  b.save(Array.from({ length: 50 }, (_, i) => i * i));
  b.save('b');
  const [, more, less] = asked;
  assert.ok(more > 0 && less < 0);
  assert.equal(first + more + less, b.rows()[0].size);
});

test('over the web: "Delete it for good" deletes a closed card’s older saves at once, and only its own', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E } }),
    headers = { origin: w.base };
  await w.call('/login?rd=/');
  const at = (id) => ({ id, app: 'made', made: 'm0123456789', x: 0, y: 0, w: 300, h: 300 });
  const put = async (ids) => {
    const b = (await (await w.call('/desk/api/state')).json()).boards.find((x) => x.id === 'desk');
    b.layout.panes = ids.map(at);
    assert.equal((await w.call('/desk/api/boards/desk', { method: 'PUT', body: b, headers })).status, 200);
  };
  await put(['p-1', 'p-2']);
  for (const c of ['p-1', 'p-2'])
    for (const state of ['"a"', 'null'])
      assert.equal(
        (await w.call(`/desk/api/made/cards/${c}`, { method: 'PUT', body: { state, by: 'you' }, headers })).status,
        200,
      );
  await put(['p-2']);
  const older = async (id) =>
    (await (await w.call(`/desk/api/made/cards/${id}/saved/older`, { method: 'DELETE', headers })).json()).older;
  const r = await w.call('/desk/api/boards/desk/closed/forget', {
    method: 'POST',
    body: { cards: ['p-1', 'p-2'] },
    headers,
  });
  assert.equal(r.status, 200);
  assert.deepEqual([await older('p-1'), await older('p-2')], [0, 1]);
});

test('once a day what a deleted card saved goes, for everyone, though nobody adds a card', () => {
  const b = boot(),
    F = 'friend@example.com',
    gone = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card,
    waits = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card;
  b.save('stays');
  b.save('goes', 'you', { card: gone });
  b.save('waits', 'you', { card: waits });
  b.made.keep(F, 'p-f', { state: '"theirs"', by: 'you' });
  for (const card of [gone, waits]) b.made.tool(E, 'board_remove_card', { card });
  b.desk.closed.forget(E, 'desk', [gone]);
  const left = () =>
    b.db
      .prepare('SELECT state FROM desk_made_cards ORDER BY state')
      .all()
      .map((r) => JSON.parse(r.state));
  b.made.tidyAll();
  assert.deepEqual(left(), ['goes', 'stays', 'theirs', 'waits'], 'closing can still be undone');
  b.wait(DAY + MIN);
  b.made.tidyAll();
  assert.deepEqual(left(), ['stays', 'waits']);
  assert.deepEqual([b.kept(gone), b.kept(waits).length, b.kept('p-f')], [[], 1, []]);
});

// ---------- the card's Versions window ----------
const shown = (r) => r.saves.map((x) => [x.n, x.by, x.code, !!x.now]);
test('the window lists what a card saved without what is in it, and marks what it has now', () => {
  const b = boot();
  b.save('one');
  b.wait(5 * MIN);
  b.code('<p>2</p>');
  b.save('two');
  const r = b.made.savesOf(E, b.a.card);
  assert.deepEqual([r.status, r.version, r.empty, r.others, r.boards], [200, 2, false, 0, []]);
  assert.deepEqual(
    r.codes.map((c) => c.n),
    [1, 2],
  );
  assert.deepEqual(shown(r), [
    [2, 'you', 2, true],
    [1, 'you', 1, false],
  ]);
  assert.doesNotMatch(JSON.stringify(r), /"one"|"two"|hash/);
  assert.equal(b.made.saveOf(E, b.a.card, 1).state, 'one');
  assert.equal(b.made.saveOf(E, b.a.card, 9).status, 404);
  assert.equal(b.made.saveOf('friend@example.com', b.a.card, 1).status, 404);
  assert.equal(b.made.savesOf(E, 'p-none').status, 404);
});

test('going back keeps what was there, can be undone, and the next change doesn’t eat either', async () => {
  const b = boot();
  b.save('good');
  b.wait(5 * MIN);
  b.save('bad');
  b.wait(5 * MIN);
  b.save('worse', 'itself');
  const r = await b.made.goBack(E, b.a.card, 1, { from: 1 });
  assert.equal(r.status, 200, r.error);
  assert.equal(r.version, 1);
  assert.equal(b.made.card(E, b.a.card).state, 'good');
  assert.deepEqual(b.rows().find((x) => x.n === r.undo.n).value, 'worse');
  const turn = b.made.turnOf(E, b.a.card);
  assert.equal(turn, 1);
  b.save('better');
  for (const x of ['good', 'bad', 'worse', 'better'])
    assert.ok(
      b.kept().some(([, v]) => v === x),
      x,
    );
  const u = await b.made.goBack(E, b.a.card, r.undo.n, { from: 1, code: r.undo.code });
  assert.equal(u.status, 200, u.error);
  assert.equal(b.made.card(E, b.a.card).state, 'worse');
});

test('a page that has what was there before can’t save over it, also after the card was emptied', async () => {
  const b = boot();
  b.save('good');
  b.wait(5 * MIN);
  b.save('bad');
  await b.made.goBack(E, b.a.card, 1, { from: 1 });
  for (const turn of [undefined, 0]) {
    const r = b.made.keep(E, b.a.card, { state: '"from the other page"', by: 'you', version: 1, turn });
    assert.deepEqual([r.status, r.turned], [409, true]);
  }
  assert.equal(b.made.card(E, b.a.card).state, 'good');
  assert.deepEqual(b.made.turns(E), { [b.a.card]: 1 });
  assert.equal(
    b.made.keep(E, b.a.card, { out: { name: 'words', text: 'still' } }).status,
    200,
    'what it gives out isn’t what it saved',
  );
  b.made.forget(E, b.a.card, true);
  assert.equal(b.made.keep(E, b.a.card, { state: '"old"', by: 'you', version: 1, turn: 1 }).status, 409);
  assert.equal(b.made.card(E, b.a.card).state, null);
});

test('its code can come along, for every copy, and undoing brings the newer code back', async () => {
  const b = boot(),
    other = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card;
  b.save('one');
  b.wait(5 * MIN);
  b.save('theirs', 'you', { card: other });
  b.code('<p>2</p>'); // nothing saved by version 2 yet
  assert.equal((await b.made.goBack(E, b.a.card, 1, { from: 1, code: 1 })).status, 409, 'the code they saw is older');
  assert.equal(b.made.savesOf(E, b.a.card).others, 1);
  b.save('two');
  b.wait(5 * MIN);
  const r = await b.made.goBack(E, b.a.card, 1, { from: 2, code: 1 });
  assert.equal(r.status, 200, r.error);
  assert.equal(r.version, 3);
  assert.equal(b.made.get(E, b.a.artifact).code, '<p>1</p>');
  assert.equal(r.undo.code, 2);
  assert.equal(b.made.card(E, b.a.card).state, 'one');
  assert.equal(b.made.card(E, other).state, 'theirs');
  const u = await b.made.goBack(E, b.a.card, r.undo.n, { from: 3, code: r.undo.code });
  assert.equal(u.status, 200, u.error);
  assert.equal(b.made.get(E, b.a.artifact).code, '<p>2</p>');
  assert.equal(b.made.card(E, b.a.card).state, 'two');
  assert.equal((await b.made.goBack(E, b.a.card, 1, { from: 4, code: 99 })).status, 409);
});

test('no code comes back that may not run, nor over what isn’t saved in the editor', async () => {
  const b = boot();
  b.save('one');
  b.wait(5 * MIN);
  b.code('<p>2</p>');
  b.save('two');
  const e = b.made.edit(E, b.a.artifact);
  await b.made.draft(E, b.a.artifact, { rev: e.draft?.rev || 0, code: '<p>mine</p>' });
  assert.match((await b.made.goBack(E, b.a.card, 1, { from: 2, code: 1 })).error, /editor/);
  assert.equal((await b.made.goBack(E, b.a.card, 1, { from: 2 })).status, 200, 'the data alone can');
  const c = boot();
  c.save('one');
  c.wait(5 * MIN);
  c.code('<p>2</p>');
  c.save('two');
  c.db.prepare('UPDATE desk_made_versions SET held = 1 WHERE n = 1').run();
  assert.match((await c.made.goBack(E, c.a.card, 1, { from: 2, code: 1 })).error, /someone else/);
  assert.equal(c.made.get(E, c.a.artifact).version, 2);
  assert.equal(c.made.card(E, c.a.card).state, 'two');
});

test('without room to keep what’s there, nothing goes back', async () => {
  let no = false;
  const b = boot({ full: () => (no ? 'full' : '') });
  b.save('one');
  b.wait(5 * MIN);
  no = true;
  b.save('two');
  const r = await b.made.goBack(E, b.a.card, 1, { from: 1 });
  assert.equal(r.status, 409);
  assert.match(r.error, /no room/);
  assert.equal(b.made.card(E, b.a.card).state, 'two');
  assert.equal(b.made.turnOf(E, b.a.card), 0);
});

test('one can be deleted, with any that holds the same', async () => {
  const b = boot();
  for (const x of ['a', 'b', 'a', 'c']) {
    b.save(x);
    b.wait(5 * MIN);
  }
  assert.deepEqual(b.made.forgetOne(E, b.a.card, 1), { status: 200, older: 2 });
  assert.deepEqual(
    b.kept().map(([, v]) => v),
    ['b', 'c'],
  );
  assert.equal(b.made.forgetOne(E, b.a.card, 1).status, 404);
  assert.equal(b.made.card(E, b.a.card).state, 'c');
});

test('no tool and no answer to an agent tells of older saves', async () => {
  const b = boot();
  b.save('SECRET-OLD');
  b.wait(5 * MIN);
  b.save('new');
  assert.doesNotMatch(
    JSON.stringify([b.made.tool(E, 'artifact_get', { artifact: b.a.artifact }), b.made.tool(E, 'artifact_list', {})]),
    /SECRET-OLD|"turn"/,
  );
});

test('over the web: the window’s calls take only the desk’s own page, and other people have none of it', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E } }),
    headers = { origin: w.base },
    at = '/desk/api/made/cards/p-1/saved';
  assert.equal((await w.call(at)).status, 401);
  await w.call('/login?rd=/');
  assert.equal((await w.call(at)).status, 404, 'on no board');
  for (const [p, method] of [
    [`${at}/1/back`, 'POST'],
    [`${at}/1`, 'DELETE'],
  ]) {
    assert.equal(
      (await w.call(p, { method, body: method === 'POST' ? { from: 1 } : undefined })).status,
      403,
      `${method} without the page`,
    );
    assert.equal((await w.call(p, { method, body: method === 'POST' ? { from: 1 } : undefined, headers })).status, 404);
  }
  for (const [p, method] of [
    [`${at}/1/back`, 'GET'],
    [at, 'DELETE'],
    [`${at}/1`, 'POST'],
  ])
    assert.equal((await w.call(p, { method, headers })).status, 404, `${method} ${p}`);
});

test('the list goes by what the code is, not only by its number', async () => {
  const b = boot();
  b.save('one');
  b.wait(5 * MIN);
  b.code('<p>2</p>');
  b.save('two');
  b.wait(5 * MIN);
  await b.made.goBack(E, b.a.card, 1, { from: 2, code: 1 });
  const r = b.made.savesOf(E, b.a.card);
  assert.deepEqual(
    r.codes.map((c) => !!c.same),
    [true, false, true],
  );
  // What the card has now isn't kept as an older one while it saves by itself within the hour: then it comes first by itself.
  assert.deepEqual(
    grouped({
      version: 2,
      at: 5,
      empty: false,
      saves: [
        { n: 2, code: 2 },
        { n: 1, code: 1 },
      ],
    }).map((g) => [g.code, g.saves.map((s) => s.n)]),
    [
      [2, [0, 2]],
      [1, [1]],
    ],
  );
  assert.deepEqual(grouped({ version: 2, at: 5, empty: true, saves: [] }), []);
});

test('going back to code an agent had a hand in doesn’t make it only hers', async () => {
  const b = boot();
  b.save('one');
  b.wait(5 * MIN);
  const hers = async (code, helped = '[]') => {
      // saved in the editor
      const x = b.made.edit(E, b.a.artifact),
        r = await b.made.save(E, b.a.artifact, { rev: x.draft?.rev || 0, code });
      assert.equal(r.status, 200, r.error);
      b.db
        .prepare('UPDATE desk_made_versions SET helped = ? WHERE id = ? AND n = ?')
        .run(helped, b.a.artifact, version());
    },
    version = () => b.made.get(E, b.a.artifact).version;
  await hers('<p>with help</p>', '["c1"]');
  b.save('two');
  b.wait(5 * MIN);
  await hers('<p>all hers</p>');
  b.save('three');
  b.wait(5 * MIN);
  await hers('<p>hers again</p>');
  b.db.prepare('UPDATE desk_made_drafts SET seen_at = 0').run(); // the editor is closed
  assert.ok(b.made.onlyHers(E, b.a.artifact, 3));
  const back = async (n, code) => {
    const r = await b.made.goBack(E, b.a.card, n, { from: version(), code });
    assert.equal(r.status, 200, r.error);
    return JSON.parse(
      b.db.prepare('SELECT helped FROM desk_made_versions WHERE id = ? AND n = ?').get(b.a.artifact, r.version).helped,
    );
  };
  const n = (code) => b.rows().find((x) => x.code === code).n;
  assert.deepEqual(await back(n(3), 3), []);
  assert.ok(b.made.onlyHers(E, b.a.artifact, 3), 'what’s all hers stays that');
  assert.deepEqual(await back(n(2), 2), ['c1']);
  assert.ok(!b.made.onlyHers(E, b.a.artifact, 3));
  assert.deepEqual(await back(n(1), 1), [''], 'an agent’s own, of a connection that isn’t known');
});

test('no more are kept for a card than the privacy notice says', () => {
  const most = Object.values(KEEP).reduce((a, n) => a + n, 0),
    says = fs.readFileSync(new URL('../../src/terms/privacy.md', import.meta.url), 'utf8');
  assert.equal(most, 60);
  assert.match(says, /Up to 60 a card/);
});

test('the oldest code still kept can come back, though the change pushes it out', async () => {
  const b = boot();
  b.save('one');
  b.wait(5 * MIN);
  for (let i = 2; i <= 50; i++) {
    b.code(`<p>${i}</p>`);
    b.made.saving.save(E, b.a.artifact, i); // each one saved, so the oldest has to go
  }
  const has = () => b.db.prepare('SELECT MIN(n) AS n FROM desk_made_versions WHERE id = ?').get(b.a.artifact).n;
  assert.equal(has(), 1);
  const r = await b.made.goBack(E, b.a.card, 1, { from: 50, code: 1 });
  assert.equal(r.status, 200, r.error);
  assert.equal(r.version, 51);
  assert.equal(has(), 2);
  assert.equal(b.made.get(E, b.a.artifact).code, '<p>1</p>');
  assert.equal(b.made.card(E, b.a.card).state, 'one');
});

test('an older save says what of it may not fit the code of now', () => {
  const { made, a, wait, save, rows } = boot(),
    change = (code) => {
      const r = made.tool(E, 'artifact_update', {
        artifact: a.artifact,
        code,
        from_version: made.get(E, a.artifact).version,
      });
      assert.equal(r.status, 200, r.message);
    };
  save({ bloom: 1, stack: 'a secret', films: 'all' });
  const n = rows().at(-1).n,
    fit = () => made.saveOf(E, a.card, n).fit;
  assert.equal(fit(), undefined, 'its own code');
  wait(HOUR);
  change('<p>2</p>');
  assert.equal(fit(), undefined, 'the new code has saved nothing yet, so nobody knows');
  assert.deepEqual(made.changedOf(E, a.card), { status: 200 });
  save({ bloom: 2, stack: ['x'], late: true });
  const want = { kinds: [{ name: 'stack', was: ['list'], now: ['text'] }], gone: ['late'], more: ['films'] };
  assert.deepEqual(fit(), want);
  // For a card that broke, the other way round: what it has now, against what it had before.
  const c = made.changedOf(E, a.card);
  assert.deepEqual(c.fit, {
    kinds: [{ name: 'stack', was: ['text'], now: ['list'] }],
    gone: ['films'],
    more: ['late'],
  });
  assert.equal(c.code, 1);
  assert.doesNotMatch(JSON.stringify([fit(), c]), /secret/);
  assert.equal(made.saveOf('other@example.com', a.card, n).status, 404);
  assert.deepEqual(made.changedOf('other@example.com', a.card), { status: 200 });
});

test('what came in through a cord is kept as a shape, only for a card on a board, and goes with what the card saved', () => {
  const { made, a, db } = boot(),
    shapes = { 'text p-1 0': { s: { k: ['group'], n: { width: { k: ['number'] } } }, n: 3, v: 2 } },
    put = (card, version = 1) => made.keep(E, card, { shapes, version }).status;
  assert.equal(put(a.card), 200);
  assert.deepEqual(JSON.parse(JSON.stringify(made.shapesOf(E, a.card))), shapes);
  put(a.card === 'nope' ? 'x' : 'nope');
  assert.deepEqual(made.shapesOf(E, 'nope'), {});
  assert.deepEqual(made.shapesOf('other@example.com', a.card), {});
  assert.doesNotMatch(JSON.stringify(made.tool(E, 'artifact_get', { artifact: a.artifact })), /width/);
  made.forget(E, a.card, true);
  assert.equal(db.prepare('SELECT count(*) AS n FROM desk_made_shapes').get().n, 0);
});
