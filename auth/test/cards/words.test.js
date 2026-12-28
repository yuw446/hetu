import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWords } from '../../src/cards/words.js';
import { THING_ID, cardAt, cardUrl, lookUp, makeFinder } from '../../desk/notes/words-rules.js';
import { makeFinder as graphs } from '../../../src/names.js';
import { migrate, keepLook, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { copyOf } from '../../desk/boards/copy.js';
import { keepAddress, keepLinks, linkIn } from '../../desk/notes/note-lines.js';
import { graphView } from '../../src/boards/graph.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';
import { DatabaseSync } from 'node:sqlite';

test('the desk marks the names that the graph finds: both have the same finder', () =>
  assert.equal(makeFinder.toString(), graphs.toString()));
test('the longest name wins, hanzi match inside text, other letters as whole words', () => {
  const find = makeFinder([
    { id: 'gz', names: ['桂枝', 'Cinnamon Twig'] },
    { id: 'gzt', names: ['桂枝汤'] },
    { id: 'jar', names: ['桂枝'] },
    { id: 'gun', names: ['Hot glue gun'] },
  ]);
  const of = (t) => find(t).map((f) => [t.slice(f.start, f.end), f.ids]);
  assert.deepEqual(of('喝桂枝汤，加桂枝。'), [
    ['桂枝汤', ['gzt']],
    ['桂枝', ['gz', 'jar']],
  ]);
  assert.deepEqual(of('Two cinnamon twigs, a HOT GLUE GUN'), [['HOT GLUE GUN', ['gun']]]);
  assert.deepEqual(of('用hot glue gun粘'), [['hot glue gun', ['gun']]]);
});
test('looking a thing up by a word of its name', () => {
  const all = [
    { id: 'a', label: 'Triplett 2030-C multimeter', names: [] },
    { id: 'b', label: '桂枝 Cassia Twig', names: ['桂枝', 'guì zhī'] },
  ];
  assert.deepEqual(
    ['multimeter', 'gui zhi', '桂', 'x'].map((q) =>
      lookUp(all, q)
        .map((x) => x.id)
        .join(),
    ),
    ['a', 'b', 'b', ''],
  );
});
test('names are kept a minute, and stay when the graph is down', async () => {
  let at = 0,
    asked = 0,
    down = false;
  const w = makeWords({
    now: () => at,
    log: {},
    read: async () => {
      asked++;
      if (down) throw new Error('no');
      return { status: 200, body: { things: [1] } };
    },
  });
  await Promise.all([w.all(), w.all()]);
  assert.equal(asked, 1);
  down = true;
  at = 60_000;
  assert.deepEqual((await w.all()).things, [1]);
  assert.equal(asked, 2);
  assert.equal((await w.one('../secret')).status, 400);
  assert.equal((await w.one('erb:herb:gui-zhi')).status, 502);
  assert.ok(!THING_ID.test('erb:herb:a/../b'));
});
test('an Entry card keeps its thing, and the graph hears which', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    pane = (id, app, more) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
  const layout = {
    v: LAYOUT_VERSION,
    panes: [
      pane('e', 'entry', { of: 'erb:herb:gui-zhi', title: '桂枝' }),
      pane('i', 'item', { from: 'invento', item: '4' }),
      pane('n', 'entry', { of: 'https://x' }),
    ],
  };
  assert.deepEqual(
    migrate(layout).panes.map((p) => p.of),
    ['erb:herb:gui-zhi', undefined, undefined],
  );
  assert.equal(desk.put('fran@example.com', 'desk', { name: 'D', layout }).status, 200);
  assert.deepEqual(
    graphView({ email: 'fran@example.com', desk })
      .boards.find((b) => b.id === 'desk')
      .cards.map((c) => c.stands_for),
    ['erb:herb:gui-zhi', 'invento:item:4', undefined],
  );
});
test('only an owner is given the names, and never on the open board', async (t) => {
  const env = { ...POLICY_ENV, OWNER_EMAILS: 'fran@example.com' },
    words = {
      all: async () => ({ status: 200, things: [] }),
      one: async (id) => ({ status: 200, thing: { id }, mentions: [] }),
    };
  for (const [x, ok] of [
    [await bootAuth(t, { words, env }), true],
    [await bootAuth(t, { words, env, dev: 'friend@example.com' }), false],
  ]) {
    assert.notEqual((await x.call('/desk/api/words')).status, 200);
    await x.call('/login');
    const s = await (await x.call('/desk/api/state')).json();
    assert.equal(s.words, ok);
    for (const q of ['', '/thing?id=erb:herb:gui-zhi'])
      assert.equal((await x.call(`/desk/api/words${q}`)).status, ok ? 200 : 404);
  }
});
test('a page opened before Entry cards keeps what one stands for', () => {
  const stored = migrate({
      v: LAYOUT_VERSION,
      panes: [{ id: 'e', app: 'entry', of: 'erb:herb:gui-zhi', title: '桂枝', x: 0, y: 0, w: 360, h: 360 }],
    }),
    old = { v: 50, panes: [{ id: 'e', app: 'entry', x: 50, y: 0, w: 360, h: 360 }] };
  assert.deepEqual(
    keepLook(old, stored).panes.map((p) => [p.x, p.of, p.title]),
    [[50, 'erb:herb:gui-zhi', '桂枝']],
  );
  assert.equal(keepLook({ ...old, v: 52 }, stored).panes[0].of, undefined);
});
test('a duplicated Entry card stands for the same thing', () => {
  const { panes } = copyOf(
    migrate({
      v: LAYOUT_VERSION,
      panes: [{ id: 'e', app: 'entry', of: 'erb:herb:gui-zhi', title: '桂枝', x: 0, y: 0, w: 360, h: 360 }],
    }),
    ['e'],
    () => 'p-1',
  );
  assert.deepEqual(
    panes.map((p) => [p.id, p.of, p.title]),
    [['p-1', 'erb:herb:gui-zhi', '桂枝']],
  );
});
test('a link to a note can be kept on a version, in its text and nowhere in code', () => {
  assert.deepEqual(
    [linkIn('Tea@v3'), linkIn('me@v'), linkIn('@v3'), linkIn('Tea')],
    [
      { title: 'Tea', v: 3 },
      { title: 'me@v', v: 0 },
      { title: '@v3', v: 0 },
      { title: 'Tea', v: 0 },
    ],
  );
  const text = 'a [[Tea]], `[[Tea]]` and [[tea ]]\n```\n[[Tea]]\n```\n[[Tea@v2]]',
    kept = keepLinks(text, 'Tea', 0, 3);
  assert.equal(kept, 'a [[Tea@v3]], `[[Tea]]` and [[tea@v3]]\n```\n[[Tea]]\n```\n[[Tea@v2]]');
  assert.equal(keepLinks(kept, 'Tea', 2, 0), kept.replace('Tea@v2', 'Tea'));
  assert.equal(keepLinks(text, 'Coffee', 0, 3), text);
});
test('a card on a board has an address, which can name a version', () => {
  const here = 'https://hetu.example.test',
    url = cardUrl('p-12', here, 3);
  assert.deepEqual(
    [
      cardAt(url, here),
      cardAt(cardUrl('p-12', here), here),
      cardAt(url, 'https://other.example.test'),
      cardAt(`${here}/?card=../x`, here),
      cardAt('/x', here),
    ],
    [{ card: 'p-12', v: 3 }, { card: 'p-12', v: 0 }, null, null, null],
  );
  const text = `[it](${cardUrl('p-12', here)}) \`[it](${cardUrl('p-12', here)})\``;
  assert.equal(keepAddress(text, cardUrl('p-12', here), url), text.replace(')', `&v=3)`));
  assert.deepEqual(
    lookUp(
      [
        { id: 'a', label: 'Fader', names: [] },
        { id: 'b', label: 'Fader', names: [], first: true },
      ],
      'fader',
    ).map((x) => x.id),
    ['b', 'a'],
  );
});
test('a link to a custom card tells which version of its code it was made at', () => {
  let at = 1_000;
  const db = new DatabaseSync(':memory:'),
    E = 'fran@example.com',
    made = makeMade({ db, desk: makeDesk({ db }), now: () => at });
  const a = made.tool(E, 'artifact_make', { name: 'Fader', about: '', code: 'one' }).artifact,
    change = (code) => {
      at += 1_000;
      const r = made.tool(E, 'artifact_update', { artifact: a, from_version: made.get(E, a).version, code });
      assert.equal(r.status, 200, r.message);
    };
  assert.deepEqual(made.linked(E, a, at + 1), { linked: { n: 1 }, now: { n: 1 }, changed: false });
  change('two');
  change('three');
  assert.deepEqual(made.linked(E, a, 2_500), { linked: { n: 2 }, now: { n: 3 }, changed: true });
  assert.equal(made.linked(E, a, 0, 1).linked.n, 1);
  assert.equal(made.linked(E, a, 0, 9).gone, true);
  change('two');
  assert.equal(made.linked(E, a, 2_500).changed, false);
  assert.equal(made.linked('friend@example.com', a, at), null);
});
