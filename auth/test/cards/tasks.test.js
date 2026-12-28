import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { migrate } from '../../src/boards/desk.js';
import { makeTasks } from '../../src/cards/tasks.js';
import { compose, partsOf } from '../../desk/boards/nest.js';
import { LAYOUT_VERSION, keepLook } from '../../desk/boards/layout.js';
import { backOf, countOf, groupsOf, listsOf, quickAdd, viewOf, withTicked } from '../../desk/cards/tasks-rules.js';
import { batchOf, makeStore } from '../../desk/cards/tasks-store.js';
import { clean, complete } from '../../desk/cards/todo-model.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const DAY = '2026-12-23',
  AT = Date.parse('2026-12-23T17:00:00Z');
const task = (id, more = {}) => clean({ id, kind: 'task', title: id, created: 1, updated: 1, order: 0, ...more }),
  list = (id, name, more = {}) => clean({ id, kind: 'list', name, order: 0, updated: 1, ...more });
const due = (date, time = null) => ({ due: { date, time } }),
  names = (groups) => groups.map((g) => [g.name, g.tasks.map((t) => t.id)]);

test('a view has the tasks the to-do app would show there, in its order', () => {
  const docs = [
    list('home', 'Home', { sections: [{ id: 's1', name: 'Kitchen', order: 0 }] }),
    list('old', 'Old', { archived: true }),
    task('late', due('2026-12-20')),
    task('noon', due(DAY, '12:00')),
    task('early', due(DAY, '08:00')),
    task('any', { ...due(DAY), priority: 1 }),
    task('away', { ...due(DAY), list: 'old' }),
    task('soon', due('2026-12-24')),
    task('far', due('2027-02-01')),
    task('loose'),
    task('home1', { list: 'home' }),
    task('home2', { list: 'home', section: 's1' }),
    task('kid', { list: 'home', parent: 'home1' }),
    task('did', { ...due(DAY), done: true, doneAt: AT }),
    task('gone', { ...due(DAY), deleted: true }),
  ];
  assert.deepEqual(names(groupsOf(docs, 'today', DAY)), [
    ['Overdue', ['late']],
    ['Today', ['early', 'noon', 'any']],
  ]);
  assert.deepEqual(names(groupsOf(docs, 'today', DAY, { done: true })).at(-1), ['Done', ['did']]);
  assert.deepEqual(
    names(groupsOf(docs, 'upcoming', DAY))
      .map(([n, t]) => [n, t.length])
      .slice(-1),
    [['Later', 1]],
  );
  assert.deepEqual(names(groupsOf(docs, 'inbox', DAY)), [
    ['', ['any', 'late', 'early', 'noon', 'soon', 'far', 'loose']],
  ]);
  assert.deepEqual(
    names(groupsOf(docs, 'list:home', DAY)),
    [
      ['', ['home1']],
      ['Kitchen', ['home2']],
    ],
    'a subtask is under its task',
  );
  assert.deepEqual([countOf(docs, 'today', DAY), countOf(docs, 'list:home', DAY)], [4, 3]);
  assert.deepEqual(
    listsOf(docs).map((l) => l.id),
    ['home'],
  );
  assert.deepEqual(
    [viewOf('list:home', listsOf(docs)), viewOf('list:old', listsOf(docs)), viewOf('x', [])],
    ['list:home', 'today', 'today'],
  );
});
test('a line makes a task with its details, and a list when it names a new one', () => {
  const docs = [list('home', 'Home')],
    add = (text, more = {}) => quickAdd(text, { docs, view: 'inbox', today: DAY, ...more });
  const a = add('Wash the car sat 3pm #home @errand p2').task;
  assert.deepEqual(
    [a.title, a.due, a.list, a.tags, a.priority, a.remind],
    ['Wash the car', { date: '2026-12-26', time: '15:00' }, 'home', ['errand'], 2, 0],
  );
  const b = add('Buy seeds #Garden');
  assert.equal(b.made.name, 'Garden');
  assert.equal(b.task.list, b.made.id);
  assert.deepEqual(add('Milk', { view: 'today' }).task.due, { date: DAY, time: null });
  assert.equal(add('Milk', { view: 'list:home' }).task.list, 'home');
  const p = task('p', { list: 'home' });
  assert.equal(add('Fix issue #12', { parent: p }).task.title, 'Fix issue #12');
  assert.equal(add('#12 tomorrow', { parent: p }).task.title, '#12');
  const old = quickAdd('Adapter #trip', {
    docs: [list('trip', 'Trip', { archived: true })],
    view: 'inbox',
    today: DAY,
  });
  assert.deepEqual(
    [old.task.list, old.made.id, old.made.archived],
    ['trip', 'trip', false],
    'an archived list comes back',
  );
  assert.equal(add('Kid', { parent: task('p', { list: 'home' }) }).task.parent, 'p');
  assert.equal(add('  '), null);
});
test('Undo takes back what the change did and nothing else', () => {
  const t = task('w', { ...due(DAY), repeat: { every: 1, unit: 'week' } }),
    after = clean(complete(t, { now: AT, today: DAY, by: 'Fran' })),
    back = backOf(t, after);
  assert.equal(after.due.date, '2026-12-30');
  assert.deepEqual(clean({ ...after, notes: 'later', ...back.was }), { ...t, notes: 'later', updated: after.updated });
  assert.deepEqual(backOf(null, t), { id: 'w', was: { deleted: true } });
});

/** A to-do app that keeps what it's offered as the real one does (server/db.js there). */
function app(docs = []) {
  const kept = new Map(docs.map((d) => [d.id, d])),
    A = { kept, down: 0, asked: [], during: null };
  A.ask = async (sent, since) => {
    A.asked.push(sent ? sent.length : 'get');
    await A.during?.(sent);
    if (A.down) return { status: A.down === true ? 0 : A.down };
    if (!sent)
      return {
        status: 200,
        docs: [...kept.values()].filter((d) => d.updated >= since),
        now: 1,
        tz: 'America/New_York',
        base_url: 'https://todo.example.test',
      };
    if (sent.some((d) => d.notes === 'too long')) return { status: 413 };
    return {
      status: 200,
      docs: sent.map(({ base, ...d }) => {
        const was = kept.get(d.id);
        if (was && base < was.updated && was.updated > d.updated) return was;
        const c = clean({ ...d, updated: Math.max(d.updated, (was?.updated || 0) + 1) });
        kept.set(c.id, c);
        return c;
      }),
    };
  };
  return A;
}
function store(a, kept = { now: {} }, now = () => AT) {
  return makeStore({
    ask: a.ask,
    keep: {
      load: () => structuredClone(kept.now),
      save: (w) => {
        kept.now = structuredClone(w);
      },
    },
    changed() {},
    now,
  });
}

test('a task just ticked off keeps its place until it goes, and not when it has changed since', () => {
  const t = clean({
    id: 'fern',
    kind: 'task',
    title: 'Ferns',
    due: { date: '2026-12-25', time: null },
    repeat: { unit: 'day', every: 1 },
    created: 1,
    order: 1,
    updated: 1,
  });
  const other = clean({
    id: 'milk',
    kind: 'task',
    title: 'Milk',
    due: { date: '2026-12-25', time: null },
    created: 2,
    order: 2,
    updated: 1,
  });
  for (const before of [t, other]) {
    const after = clean(complete(before, { now: 5, today: '2026-12-25', by: 'Fran' })),
      { was } = backOf(before, after),
      is = Object.fromEntries(Object.keys(was).map((k) => [k, after[k]]));
    const rest = before === t ? other : t,
      docs = [after, rest],
      ticked = new Map([[before.id, { was, is }]]);
    assert.deepEqual(
      groupsOf(docs, 'today', '2026-12-25').flatMap((g) => g.tasks.map((x) => x.id)),
      [rest.id],
    );
    assert.deepEqual(
      groupsOf(withTicked(docs, ticked), 'today', '2026-12-25').flatMap((g) => g.tasks.map((x) => x.id)),
      ['fern', 'milk'],
    );
    assert.equal(withTicked([{ ...after, title: 'New words' }, rest], ticked)[0].title, 'New words');
    assert.equal(ticked.size, 1);
    const moved = { ...after, due: { date: '2027-01-09', time: null }, done: false };
    assert.equal(withTicked([moved, rest], ticked)[0].due.date, '2027-01-09');
    assert.equal(ticked.size, 0);
  }
});
test('a change shows at once, and waits through a lost connection and a closed page', async () => {
  const a = app([task('a')]),
    kept = { now: {} },
    s = store(a, kept);
  await s.sync();
  a.down = true;
  s.put([{ id: 'a', title: 'new' }]);
  assert.equal(s.get('a').title, 'new');
  assert.equal(await s.sync(), false);
  assert.match(s.state().trouble, /reached/);
  assert.equal(a.kept.get('a').title, 'a');
  a.down = false;
  const again = store(a, kept);
  assert.equal(again.get('a').title, 'new');
  assert.equal(await again.sync(), true);
  assert.equal(a.kept.get('a').title, 'new');
  assert.deepEqual(kept.now, {});
  assert.equal(again.waiting(), 0);
});
test('when two changes cross, the later is kept, here too', async () => {
  const a = app([task('a')]),
    s = store(a);
  await s.sync();
  s.put([{ id: 'a', title: 'mine' }]);
  a.kept.set('a', task('a', { title: 'theirs', updated: AT + 5000 }));
  await s.sync();
  assert.equal(s.get('a').title, 'theirs');
  assert.equal(s.waiting(), 0);
});
test('a change made while another is on its way isn’t lost', async () => {
  const a = app([task('a')]),
    s = store(a);
  await s.sync();
  s.put([{ id: 'a', title: 'one' }]);
  a.during = (sent) => {
    if (sent) {
      a.during = null;
      s.put([{ id: 'a', notes: 'two' }]);
    }
  };
  await s.sync();
  assert.deepEqual([a.kept.get('a').title, a.kept.get('a').notes, s.waiting()], ['one', 'two', 0]);
});
test('a change made while the page asks what’s new goes out right after', async () => {
  const a = app([task('a')]),
    s = store(a);
  await s.sync();
  a.during = (sent) => {
    if (!sent) {
      a.during = null;
      s.put([{ id: 'a', title: 'late' }]);
    }
  };
  await s.sync();
  assert.equal(a.kept.get('a').title, 'late');
  assert.equal(s.waiting(), 0);
});
test('an answer that isn’t the to-do app’s throws no change away', async () => {
  const a = app([task('a')]),
    s = store(a);
  await s.sync();
  s.put([{ id: 'a', title: 'new' }]);
  const t = store({ ask: async () => ({ status: 200 }) }, { now: { a: { doc: s.get('a'), base: 1 } } });
  assert.equal(await t.sync(), false);
  assert.equal(t.waiting(), 1);
});
test('one task that can’t be saved doesn’t hold up the others, and comes back as it was', async () => {
  const a = app([task('a'), task('b')]),
    s = store(a);
  await s.sync();
  s.put([
    { id: 'a', notes: 'too long' },
    { id: 'b', title: 'fine' },
  ]);
  assert.equal(await s.sync(), true);
  assert.equal(a.kept.get('b').title, 'fine');
  assert.equal(s.get('a').notes, '');
  assert.match(s.state().lost, /“a” couldn’t be saved/);
  assert.equal(s.waiting(), 0);
  await s.sync();
  assert.equal(s.state().lost, '');
});
test('what waits is sent in parts that fit a request', () => {
  const big = Array.from({ length: 9 }, (_, i) => task(`t${i}`, { notes: '字'.repeat(5000) })),
    first = batchOf(big);
  assert.equal(first.length, 4);
  assert.ok(Buffer.byteLength(JSON.stringify({ docs: first })) < 64 * 1024);
  assert.equal(batchOf([task('x', { title: '字'.repeat(500), notes: '字'.repeat(20000) }), task('y')]).length, 1);
});

test('a board keeps which view a card shows, also from a page that doesn’t know it', () => {
  const pane = (view, more = {}) => ({
      id: 'c-t',
      app: 'tasks',
      x: 0,
      y: 0,
      w: 744,
      h: 528,
      ...(view === undefined ? {} : { shows: view }),
      ...more,
    }),
    kept = (view) => migrate({ v: LAYOUT_VERSION, panes: [pane(view)] }).panes[0].shows;
  assert.deepEqual(['today', 'list:ab_1', 'list:', 'x', 7].map(kept), [
    'today',
    'list:ab_1',
    undefined,
    undefined,
    undefined,
  ]);
  const stored = migrate({ v: LAYOUT_VERSION, panes: [pane('upcoming')] });
  assert.equal(migrate(keepLook({ v: 35, panes: [pane(undefined, { x: 48 })] }, stored)).panes[0].shows, 'upcoming');
  assert.equal(migrate(keepLook({ v: 36, panes: [pane()] }, stored)).panes[0].shows, undefined);
});

test('the server passes tasks on for an owner only, and says when the to-do app can’t', async () => {
  const T = 't'.repeat(40),
    seen = [];
  let status = 200;
  const graph = http
    .createServer(async (q, r) => {
      let b = '';
      for await (const c of q) b += c;
      seen.push([q.method, q.url, q.headers.authorization, b]);
      r.writeHead(status, { 'content-type': 'application/json' });
      r.end(JSON.stringify({ docs: [], now: 9, tz: 'UTC' }));
    })
    .listen(0);
  await new Promise((go) => graph.on('listening', go));
  const tasks = makeTasks({ ADMIN_TOKEN: T, GRAPH_URL: `http://127.0.0.1:${graph.address().port}` });
  try {
    assert.equal((await tasks.since('5; x')).status, 200);
    assert.deepEqual(seen.at(-1).slice(0, 3), ['GET', '/api/tasks?since=0', `Bearer ${T}`]);
    assert.equal((await tasks.save([{ id: 'a' }])).status, 200);
    assert.equal(seen.at(-1)[3], '{"docs":[{"id":"a"}]}');
    for (const bad of [null, [], [1], 'x']) assert.equal((await tasks.save(bad)).status, 400);
    status = 413;
    assert.equal((await tasks.save([{ id: 'a' }])).status, 413, 'so that the card gives that one up');
    status = 404;
    assert.match((await tasks.since(0)).error, /isn’t set up/);
    status = 401;
    assert.equal((await tasks.since(0)).status, 502, 'a wrong token here isn’t Fran being signed out');
    assert.equal(makeTasks({}), null);
  } finally {
    graph.close();
  }
});
test('a friend gets no tasks, even one who may open Hetu', async (t) => {
  const env = {
      ...POLICY_ENV,
      APP_HETU_EMAILS: '*',
      OWNER_EMAILS: 'fran@example.com',
      APP_TODO_EMAILS: '*',
      APP_TODO_HOSTS: 'todo.home.test',
    },
    said = [];
  const tasks = {
    since: async (at) => ({ status: 200, docs: [], now: 5, at }),
    save: async (docs) => {
      said.push(docs);
      return { status: 200, docs };
    },
  };
  for (const [dev, ok] of [
    ['fran@example.com', true],
    ['friend@example.com', false],
  ]) {
    const x = await bootAuth(t, { tasks, env, dev });
    await x.call('/login');
    const state = await (await x.call('/desk/api/state')).json(),
      got = await x.call('/desk/api/tasks?since=3'),
      put = await x.call('/desk/api/tasks', {
        method: 'POST',
        headers: { origin: x.base },
        body: { docs: [{ id: 'a' }] },
      });
    assert.deepEqual([!!state.tasks, got.status, put.status], [ok, ok ? 200 : 404, ok ? 200 : 404], dev);
    if (ok) assert.deepEqual(await got.json(), { docs: [], now: 5, at: '3' });
  }
  assert.deepEqual(said, [[{ id: 'a' }]]);
});
test('a Tasks card on a board that’s on another board keeps its list', () => {
  const inner = migrate({
      v: LAYOUT_VERSION,
      panes: [{ id: 'c-t', app: 'tasks', x: 0, y: 0, w: 744, h: 528, shows: 'list:0123456789ab' }],
    }),
    outer = migrate({
      v: LAYOUT_VERSION,
      panes: [{ id: 'p-b', app: 'folder', board: 'b', x: 0, y: 0, w: 480, h: 360 }],
    });
  const c = compose(
      [
        { id: 'a', layout: outer },
        { id: 'b', layout: inner },
      ],
      'a',
    ),
    card = c.layout.panes.find((p) => p.app === 'tasks');
  assert.equal(card.shows, 'list:0123456789ab');
  card.shows = 'inbox';
  assert.equal(partsOf(c.layout, c.parts).get('p-b').panes[0].shows, 'inbox');
});
