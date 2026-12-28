import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../../src/boards/desk.js';
import { makeThoughts } from '../../src/cards/tasks.js';
import { cleanThought } from '../../desk/cards/clean-thought.js';
import {
  LOOSE,
  aboutItem,
  countOf,
  edited,
  found,
  gardenOf,
  moved,
  pathOf,
  placesFor,
  plant,
  rewrite,
  rowsOf,
  subjectOf,
  textOf,
  viewOf,
  without,
} from '../../desk/cards/garden-rules.js';
import { LAYOUT_VERSION, keepLook } from '../../desk/boards/layout.js';
import { makeStore } from '../../desk/cards/tasks-store.js';
import { backOf } from '../../desk/cards/tasks-rules.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const NOW = Date.parse('2026-12-25T15:00:00Z'),
  dated = (d, by) => `<!-- dated 2026-12-${d}T10:00:00.000Z by ${by} -->`;
const t = (id, home = '', more = {}) =>
    cleanThought({
      id,
      home,
      title: id,
      body: `# ${id}\n\nWords on ${id}.`,
      by: 'me',
      created: 1,
      updated: 1,
      ...more,
    }),
  head = (id, home, more = {}) => t(id, home, { body: `# ${id}`, ...more });
const ALL = [
  head('bars', '', { order: 1 }),
  head('wire', 'bars', { order: 1 }),
  t('volt', 'wire', { by: 'source', about: [{ item: '31', name: 'LED strip' }] }),
  t('deep', 'volt', { by: 'claude', checked: 5, about: [{ item: '31', name: 'LED strip' }] }),
  t('note', 'bars', { order: 2 }),
  head('teas', '', { order: 2 }),
  t('pots', 'teas'),
  t('lone'),
];

test('a subject shows its own thoughts, then its groups, and counts what still needs a check', () => {
  const g = gardenOf(ALL);
  assert.deepEqual([g.subjects, g.loose], [['bars', 'teas'], ['lone']]);
  assert.deepEqual(
    rowsOf(g, 'bars').map((r) => [r.id, !!r.group, r.depth]),
    [
      ['note', false, 0],
      ['wire', true, 0],
      ['volt', false, 0],
      ['deep', false, 1],
    ],
  );
  assert.deepEqual(
    [countOf(g, 'bars'), countOf(g, LOOSE)],
    [
      { thoughts: 3, unchecked: 1 },
      { thoughts: 1, unchecked: 0 },
    ],
    'a view of their own needs no check',
  );
  assert.deepEqual(
    [
      viewOf('teas', g),
      viewOf('gone', g),
      viewOf(LOOSE, g),
      viewOf('x', gardenOf([])),
      subjectOf(g, 'deep'),
      subjectOf(g, 'lone'),
    ],
    ['teas', 'bars', LOOSE, LOOSE, 'bars', LOOSE],
  );
  assert.equal(pathOf(g, 'deep'), 'bars › wire › volt');
  assert.deepEqual(
    placesFor(g, 'wire').map((x) => x[0]),
    ['bars', 'note', 'teas', 'pots', 'lone'],
    'nowhere inside itself',
  );
  assert.deepEqual(
    aboutItem(ALL, '31').map((x) => x.id),
    ['deep', 'volt'],
    'checked ones first',
  );
  assert.deepEqual(aboutItem(ALL, '3'), []);
  assert.deepEqual(
    [found(ALL, 'words LED').map((x) => x.id), found(ALL, 'POT').map((x) => x.id), found(ALL, ' ')],
    [['volt', 'deep'], ['pots'], []],
  );
});
test('planting, moving and deleting keep the tree whole, and undo brings all of it back', () => {
  const a = cleanThought(plant('  Steep   #2 ', { thoughts: ALL, home: 'bars', name: 'fran', now: NOW }));
  assert.deepEqual(
    [a.title, a.home, a.order, a.by, a.history[0].by, textOf(a).text],
    ['Steep #2', 'bars', 3, 'me', 'fran', ''],
  );
  assert.equal(plant(' ', { thoughts: [], name: 'x' }), null);
  assert.deepEqual(
    [moved(ALL, 'lone', 'bars'), moved(ALL, 'volt', '')],
    [
      { id: 'lone', home: 'bars', order: 3 },
      { id: 'volt', home: '', order: null },
    ],
  );
  const docs = [
      ...ALL.filter((x) => x.id !== 'pots'),
      t('pots', 'teas', { links: ['wire', 'lone'], named: [{ to: 'wire', name: 'like' }] }),
    ],
    out = without(docs, 'wire');
  assert.deepEqual(out, [
    { id: 'wire', deleted: true },
    { id: 'volt', home: 'bars' },
    { id: 'pots', links: ['lone'], named: [] },
  ]);
  const s = makeStore({
    ask: async () => ({ status: 0 }),
    keep: { load: () => null, save() {} },
    changed() {},
    now: () => NOW,
    tidy: cleanThought,
    app: 'the garden',
  });
  s.put(docs);
  const before = s.all().map(({ updated, ...x }) => x),
    done = s.put(out);
  assert.equal(s.get('wire'), null);
  s.put(done.map((d) => backOf(d.before, d.after)).map(({ id, was }) => ({ id, deleted: null, ...was })));
  assert.deepEqual(
    s.all().map(({ updated, ...x }) => x),
    before,
  );
});
test('they see a thought’s text without its title and dates, and an edit leaves the dates of the rest', () => {
  const x = {
      id: 'abcd',
      title: 'T',
      created: 1,
      body: `# T\n\nOne.\n\n${dated(20, 'Claude')}\n\nTwo.\n\n- a\n- b\n\n${dated(21, 'fran')}`,
    },
    text = 'One.\n\nTwo.\n\n- a\n- b',
    to = (next) => rewrite(x, next, { name: 'fran', now: NOW });
  assert.equal(textOf(x).text, text);
  assert.equal(to(text), x.body);
  assert.equal(to(text.replace('One', 'Once')), x.body.replace('One', 'Once'));
  assert.equal(to(`${text} more`), x.body.replace('- b', '- b more'));
  assert.equal(
    to(`${text}\n\nThree`),
    `${x.body}\n\nThree\n\n<!-- dated ${new Date(NOW).toISOString()} by fran -->`,
    'what’s new at the end gets today’s',
  );
  assert.equal(to(''), '# T');
  for (const next of ['Zero.\n\n' + text, text.replace('Two.\n\n', ''), 'Two.', 'x', text.replace(/\n/g, '\r\n')])
    assert.equal(textOf({ ...x, body: to(next) }).text, next.replaceAll('\r', ''), JSON.stringify(next));
  const fence = { ...x, body: '# T\n\n```\n<!-- dated 2026-12-20T10:00:00.000Z -->\n```' };
  assert.match(textOf(fence).text, /dated/, 'a date in code is code');
  const e = edited(x, { title: 'New *one*' }, { name: 'fran', now: NOW });
  assert.deepEqual([e.title, e.body.split('\n')[0], e.history.length], ['New *one*', '# New \\*one\\*', 1]);
  assert.equal(textOf({ ...x, ...e }).text, text);
  assert.equal(edited(x, { title: ' T ', text }, { name: 'fran' }), null, 'nothing changed');
});
test('a board keeps which subject and which thought a card shows, also from a page that doesn’t know them', () => {
  const pane = (app, more = {}) => ({ id: `c-${app}`, app, x: 0, y: 0, w: 480, h: 360, ...more }),
    at = (panes, v = LAYOUT_VERSION) => migrate({ v, panes }).panes;
  const [a, b] = at([pane('thoughts', { shows: 'ab12' }), pane('thought', { thought: 'cd34', title: 'Warm' })]);
  assert.deepEqual([a.shows, b.thought, b.title], ['ab12', 'cd34', 'Warm']);
  assert.deepEqual(
    at([pane('thoughts', { shows: '../x' }), pane('thought', { thought: 7 })]).map((p) => [p.shows, p.thought]),
    [
      [undefined, undefined],
      [undefined, undefined],
    ],
  );
  const old = keepLook(
    { v: 50, panes: [pane('thoughts', { x: 48 }), pane('thought')] },
    { v: LAYOUT_VERSION, panes: [a, b] },
  ).panes;
  assert.deepEqual([old[0].x, old[0].shows, old[1].thought, old[1].title], [48, 'ab12', 'cd34', 'Warm']);
  assert.equal(
    keepLook({ v: 53, panes: [pane('thoughts')] }, { v: LAYOUT_VERSION, panes: [a] }).panes[0].shows,
    undefined,
  );
});
test('a friend gets no thoughts, even one who may open Hetu and the garden', async (t) => {
  const env = {
      ...POLICY_ENV,
      APP_HETU_EMAILS: '*',
      OWNER_EMAILS: 'fran@example.com',
      APP_GARDEN_EMAILS: '*',
      APP_GARDEN_HOSTS: 'garden.home.test',
    },
    thoughts = { since: async (at) => ({ status: 200, docs: [], at }), save: async (docs) => ({ status: 200, docs }) };
  for (const [dev, ok] of [
    ['fran@example.com', true],
    ['friend@example.com', false],
  ]) {
    const x = await bootAuth(t, { thoughts, env, dev });
    await x.call('/login');
    const state = await (await x.call('/desk/api/state')).json(),
      got = await x.call('/desk/api/garden?since=3'),
      put = await x.call('/desk/api/garden', {
        method: 'POST',
        headers: { origin: x.base },
        body: { docs: [{ id: 'abcd' }] },
      });
    assert.deepEqual([!!state.thoughts, got.status, put.status], [ok, ok ? 200 : 404, ok ? 200 : 404], dev);
  }
  const seen = [],
    th = makeThoughts({ ADMIN_TOKEN: 't'.repeat(40), GRAPH_URL: 'http://g' }, async (u) => {
      seen.push(u);
      return { ok: false, status: 404, json: async () => ({}) };
    });
  assert.match((await th.since(4)).error, /^The garden isn’t set up/);
  assert.deepEqual(seen, ['http://g/api/garden?since=4']);
});
