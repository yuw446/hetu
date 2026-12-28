// "Copy to Work…" (src/boards/work-copy.js): what goes from a board of Personal to Work, and above all what doesn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { migrate } from '../../desk/boards/layout.js';
import { GOES } from '../../src/boards/work-copy.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { isSpace } from '../../src/people/profiles.js';
import { FRAN, WORD, open, stateOf, whole } from '../people/whole.js';

const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
const SAVES = '<main class="card-root"><p>plan</p></main>';

/** Kinds that stay, each looked at: Work has no such card, or it holds or reaches what's Personal's. */
const STAYS =
  'lights homelight pd paint send job source arrival hook repo ais shot style file records inventory browser site places api apppage'.split(
    ' ',
  );

async function world(t, more) {
  const w = await whole(t, more),
    { call, desk, db } = w;
  const put = async (id, name, panes, cables = [], layout = {}) => {
    const r = desk.put(FRAN, id, { name, version: 0, layout: { ...migrate({}), ...layout, panes, cables } });
    assert.equal(r.status, 200, r.error);
  };
  const post = (p, body, method = 'POST') => call(p, { method, body });
  const paste = async (name, code) => {
    const r = await call(`/desk/api/made/paste?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      raw: gzipSync(code),
    });
    return (await r.json()).made.id;
  };
  const look = async (id) => (await call(`/desk/api/boards/${id}/work`)).json();
  const copy = async (id, body = {}) => {
    const r = await post(`/desk/api/boards/${id}/work`, { stamp: (await look(id)).stamp, ...body });
    return { status: r.status, ...(await r.json()) };
  };
  /** Everything that's kept in the database under Work's id. */
  const inWork = () =>
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%email%'")
      .all()
      .map(({ name }) => {
        const cols = db
          .prepare(`PRAGMA table_info(${name})`)
          .all()
          .map((c) => c.name);
        return cols.includes('email')
          ? [
              name,
              db
                .prepare(`SELECT * FROM ${name}`)
                .all()
                .filter((r) => isSpace(r.email)),
            ]
          : [name, []];
      })
      .filter(([, rows]) => rows.length);
  await open(call, 'work');
  await open(call, 'personal');
  return { ...w, put, post, paste, look, copy, inWork };
}
const ask = (w, card, text) => w.post(`/desk/api/ai/cards/${card}`, { ask: text }, 'PUT');

test('every kind of card is decided on: it goes to Work, or stays', () => {
  assert.deepEqual([...GOES, ...STAYS].sort(), Object.keys(KINDS).sort());
});

test('a board goes to Work with its cards, cords and prompts, and nothing of Personal’s ids, answers or schedule', async (t) => {
  const w = await world(t),
    made = await w.paste('Planner', SAVES);
  await w.put(
    'diary',
    'Weekly plan',
    [
      pane('ai1', 'ai', { who: 'openai', model: 'gpt-5' }),
      pane('n1', 'note', { piece: 'abcd1234', title: `${WORD} title` }),
      pane('tm', 'timer', { every: 15, daily: '07:35', tz: 'America/New_York', on: true }),
      pane('m1', 'made', { made, title: 'Planner' }),
      pane('s1', 'slider', { value: 0.3 }),
      pane('rec', 'records', { title: `${WORD} rows` }),
    ],
    [cord('tm', 'trigger', 'ai1', 'run')],
  );
  assert.equal((await ask(w, 'ai1', 'Sort my week.')).status, 200);
  w.db.prepare("UPDATE desk_ai SET answer = ? WHERE card = 'ai1'").run(`${WORD} answer`);
  assert.equal(
    (await w.post('/desk/api/made/cards/m1', { state: JSON.stringify({ said: `${WORD} saved` }) }, 'PUT')).status,
    200,
  );

  // Hetu's own boards have some of these.
  const kept = () => ['desk_origins', 'desk_tags'].map((x) => w.db.prepare(`SELECT count(*) AS n FROM ${x}`).get().n),
    before = kept();
  const seen = await w.look('diary');
  assert.deepEqual(seen.stays, [{ card: 'rec', app: 'records', why: 'Work doesn’t have this kind of card yet.' }]);
  assert.equal(Object.keys(seen.saves).length, 1, 'what a card saved is offered');
  assert.ok(!JSON.stringify(seen.doc).includes(WORD));
  const r = await w.copy('diary');
  assert.deepEqual(r, { status: 200, name: 'Weekly plan', count: 5 });

  const all = JSON.stringify(w.inWork());
  for (const no of [WORD, '07:35', 'New_York', 'gpt-5', 'abcd1234', made, 'diary', FRAN, '"ai1"', '"tm"'])
    assert.ok(!all.includes(no), no);
  await open(w.call, 'work');
  const s = await stateOf(w.call),
    [b] = s.boards.filter((x) => x.name === 'Weekly plan'),
    by = (app) => b.layout.panes.find((p) => p.app === app);
  assert.equal(b.layout.panes.length, 5);
  assert.equal(b.layout.cables.length, 1);
  assert.ok(by('note').empty && !by('note').piece);
  assert.ok(!by('timer').on && !by('timer').daily && by('timer').every === 60);
  assert.ok(!by('ai').who && !by('ai').model);
  assert.equal(by('slider').value, 0.3);
  assert.deepEqual(
    s.made.map((a) => [a.name, !!a.given, !!a.held]),
    [['Planner', false, false]],
  );
  // Personal's is as it was, and says nothing of a copy.
  await open(w.call, 'personal');
  assert.equal((await stateOf(w.call)).boards.find((x) => x.id === 'diary').layout.panes.length, 6);
  assert.deepEqual(kept(), before, 'no tags, and no word of where it came from');
});

test('what a card saved goes only when it’s ticked, as it was when they saw it', async (t) => {
  const w = await world(t),
    made = await w.paste('Planner', SAVES);
  await w.put('diary', 'Plan', [pane('m1', 'made', { made, title: 'Planner' }), pane('s1', 'slider')]);
  const save = (said) => w.post('/desk/api/made/cards/m1', { state: JSON.stringify({ said }) }, 'PUT');
  await save('first');
  const { saves } = await w.look('diary'),
    [[card, { stamp }]] = Object.entries(saves);
  await save('second');
  assert.equal((await w.copy('diary', { saved: { [card]: stamp } })).status, 409);
  const now = (await w.look('diary')).saves[card].stamp;
  assert.equal((await w.copy('diary', { saved: { [card]: now }, leave: ['c2'], name: 'Job plan' })).count, 1);
  const all = JSON.stringify(w.inWork());
  assert.ok(all.includes('second') && !all.includes('first') && all.includes('Job plan'));
});

test('a sensitive card, a private one and what it reached stay, whatever the page asks for', async (t) => {
  const w = await world(t),
    made = await w.paste('Planner', SAVES);
  await w.put(
    'diary',
    'Plan',
    [
      pane('lock', 'ai'),
      pane('priv', 'ai'),
      pane('fed', 'made', { made, title: 'Planner' }),
      pane('live', 'slider'),
      pane('free', 'slider'),
      pane('next', 'ai'),
    ],
    [cord('priv', 'answer', 'next', 'text')],
  );
  for (const id of ['lock', 'priv']) assert.equal((await ask(w, id, `${WORD} ${id}`)).status, 200);
  w.desk.locks.set(FRAN, ['lock'], 'locked');
  w.desk.locks.set(FRAN, ['priv'], 'private');
  w.desk.locks.setLive(FRAN, ['live'], true);
  const seen = await w.look('diary');
  assert.deepEqual(seen.stays.map((x) => x.card).sort(), ['live', 'lock', 'next', 'priv']);
  assert.ok(!JSON.stringify(seen).includes(WORD));
  assert.equal((await w.copy('diary', { leave: [], private: ['c1', 'c2'], ticked: ['c1', 'c2'] })).count, 2);
  assert.ok(!JSON.stringify(w.inWork()).includes(WORD));
  // Nothing but such cards: there's nothing to copy.
  await w.put('shut', 'Shut', [pane('p9', 'ai')]);
  w.desk.locks.set(FRAN, ['p9'], 'private');
  const none = await w.look('shut');
  assert.deepEqual([none.doc, none.stays.length], [null, 1]);
  assert.equal((await w.copy('shut')).status, 409);
});

test('a card with a private card’s code stays too', async (t) => {
  const w = await world(t),
    made = await w.paste('Planner', SAVES);
  await w.put('diary', 'Plan', [
    pane('a', 'made', { made, title: 'Planner' }),
    pane('b', 'made', { made, title: 'Planner' }),
    pane('s', 'slider'),
  ]);
  w.desk.locks.set(FRAN, ['a'], 'private');
  assert.deepEqual((await w.look('diary')).stays.map((x) => x.card).sort(), ['a', 'b']);
});

test('the board that a chain card runs goes along, without its private cards', async (t) => {
  const w = await world(t);
  await w.put('inner', 'Steps', [pane('i1', 'ai'), pane('i2', 'ai')]);
  await w.put('diary', 'Plan', [pane('ch', 'chain', { board: 'inner', title: 'Steps' }), pane('s1', 'slider')]);
  await ask(w, 'i1', `${WORD} inside`);
  await ask(w, 'i2', 'Sum it up.');
  w.desk.locks.set(FRAN, ['i1'], 'private');
  assert.deepEqual(
    (await w.look('diary')).stays.map((x) => x.card),
    ['i1'],
  );
  assert.equal((await w.copy('diary')).count, 3);
  const all = JSON.stringify(w.inWork());
  assert.ok(all.includes('Sum it up.') && !all.includes(WORD) && !all.includes('"inner"'));
});

test('a secret in a prompt stops it, and another board’s name in one is pointed out', async (t) => {
  const w = await world(t);
  await w.put('home', 'Garden party', []);
  await w.put('diary', 'Plan', [pane('ai1', 'ai'), pane('s1', 'slider')]);
  await ask(w, 'ai1', 'Read the board garden party first.');
  const { notes } = await w.look('diary');
  assert.deepEqual(notes.c1.looks, [{ what: 'the name of another board', where: 'Its prompt', at: 'Garden party' }]);
  await ask(w, 'ai1', `Use sk-ant-${'a'.repeat(30)}`);
  assert.match((await w.copy('diary')).error, /API key/);
  assert.equal((await w.copy('diary', { leave: ['c1'] })).status, 200);
});

test('another board’s name in what a Router asks, or in one of its ways, is pointed out too', async (t) => {
  const w = await world(t),
    where = 'What it looks for',
    what = 'the name of another board';
  await w.put('home', 'Garden party', []);
  await w.put('away', 'Summer trip', []);
  await w.put('diary', 'Plan', [
    pane('r1', 'route', { question: 'Is it about the garden party?', ways: ['yes', 'It’s the SUMMER TRIP'] }),
    pane('r2', 'route', { ways: ['one', 'two'] }),
  ]);
  const { doc, notes } = await w.look('diary'),
    [asks, plain] = doc.boards[0].cards;
  assert.equal(asks.question, 'Is it about the garden party?');
  assert.deepEqual(notes[asks.id].looks, [
    { what, where, at: 'Garden party' },
    { what, where, at: 'Summer trip' },
  ]);
  assert.equal(notes[plain.id]?.looks.length || 0, 0);
});

test('a stranger’s code is a stranger’s in Work, and still waits to be let run', async (t) => {
  const w = await world(t),
    theirs = await w.paste('From afar', SAVES),
    hers = await w.paste('Mine', '<p>mine</p>');
  w.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(theirs);
  w.db.prepare('UPDATE desk_made_versions SET held = 1 WHERE id = ?').run(theirs);
  await w.put('diary', 'Plan', [
    pane('a', 'made', { made: theirs, title: 'From afar' }),
    pane('b', 'made', { made: hers, title: 'Mine' }),
  ]);
  assert.equal((await w.copy('diary')).status, 200);
  await open(w.call, 'work');
  const s = await stateOf(w.call),
    b = s.boards.find((x) => x.name === 'Plan'),
    of = (name) => s.made.find((a) => a.name === name);
  assert.deepEqual([!!of('From afar').given, !!of('From afar').held], [true, true]);
  assert.deepEqual([!!of('Mine').given, !!of('Mine').held], [false, false]);
  const space = s.email,
    marked = w.db
      .prepare('SELECT id FROM desk_given WHERE email = ?')
      .all(space)
      .map((r) => r.id);
  assert.deepEqual(marked, [b.layout.panes.find((p) => p.made === of('From afar').id).id]);
});

test('only the person can, from Personal, once Work is there', async (t) => {
  const w = await world(t);
  await w.put('diary', 'Plan', [pane('s1', 'slider')]);
  await open(w.call, 'work');
  assert.equal((await w.call('/desk/api/boards/diary/work')).status, 404);
  assert.equal((await w.post('/desk/api/boards/diary/work', { stamp: 'x' })).status, 404);
  await open(w.call, 'personal');
  assert.equal((await w.copy('diary', { stamp: 'x' })).status, 409);
  assert.equal((await w.call('/desk/api/boards/none/work')).status, 404);
  assert.equal(
    (
      await w.call('/desk/api/boards/diary/work', {
        method: 'POST',
        body: {},
        headers: { origin: 'https://x.example' },
      })
    ).status,
    403,
  );
  w.db.prepare('DELETE FROM profiles').run();
  assert.equal((await w.call('/desk/api/boards/diary/work')).status, 404);
});
