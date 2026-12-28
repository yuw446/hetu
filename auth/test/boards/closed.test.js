import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { MOST_CLOSED } from '../../src/boards/closed.js';
import { asShown } from '../../desk/boards/closed.js';
import { takeBack } from '../../desk/boards/undo.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  DAY = 86_400_000;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const cord = (from, to) => ({ from, out: 'level', to, in: 'level' });
function boot() {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 25) },
    now = () => clock.at;
  const desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now }),
    ai = makeAi({ db, desk, keyFor: () => 'k', now, readNote: async () => null });
  desk.list(E);
  const put = (fn, id = 'desk', by) => {
    const b = structuredClone(
      desk.list(E).find((x) => x.id === id) || { id, name: id, layout: { panes: [], cables: [], deck: [] } },
    );
    fn(b.layout);
    clock.at += 1000;
    const r = desk.put(E, id, b, by);
    assert.equal(r.status, 200);
    return r.board;
  };
  const close = (...ids) =>
    put((l) => {
      l.panes = l.panes.filter((p) => !ids.includes(p.id));
      l.cables = l.cables.filter((c) => !ids.some((id) => [c.from, c.to].includes(id)));
    });
  const shut = (id = 'desk') => desk.closed.list(E, id);
  /** As the page puts one back. */
  const back = (...ids) =>
    put((l) => {
      const rows = shut().filter((r) => ids.includes(r.pane.id)),
        d = {
          added: [],
          gone: rows.map((r) => r.pane),
          set: [],
          plugged: [],
          pulled: rows.flatMap((r) => r.cords),
          hidden: [],
          look: [],
        };
      Object.assign(l, takeBack(d, { name: 'x', layout: l }).doc.layout);
    });
  return { db, desk, made, ai, put, close, shut, back, clock };
}

test('a closed card waits on its own board, where it stood, off, and leaves the list once it’s back', () => {
  const b = boot();
  b.put((l) => {
    l.panes.push(pane('w', 'wave', { x: 240, y: 96 }), pane('s', 'scope'), pane('t', 'timer', { every: 60, on: true }));
    l.cables.push(cord('w', 's'));
  });
  b.put((l) => l.panes.push(pane('z', 'wave')), 'other');
  b.close('w');
  const [r] = b.shut();
  assert.deepEqual([b.shut().length, r.pane.id, r.pane.x, r.pane.y, r.by, r.cords.length], [1, 'w', 240, 96, 'you', 1]);
  b.close('t');
  assert.deepEqual([b.shut()[0].pane.on, b.shut()[0].pane.was], [undefined, true]);
  assert.equal(b.back('t').layout.panes.find((p) => p.id === 't').on, undefined);
  assert.deepEqual(b.shut('other'), []);
  const now = b.back('w');
  assert.deepEqual([b.shut(), now.layout.cables.length], [[], 1]);
});

test('cords between two closed cards come back in either order', () => {
  for (const order of [
    ['a', 'b'],
    ['b', 'a'],
  ])
    for (const shut of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const b = boot();
      b.put((l) => {
        l.panes.push(pane('a', 'wave'), pane('b', 'scope'));
        l.cables.push(cord('a', 'b'));
      });
      for (const id of shut) b.close(id);
      b.back(order[0]);
      assert.equal(b.back(order[1]).layout.cables.length, 1, `${shut} ${order}`);
    }
});

test('a card moved to another board isn’t closed, and one that turns up on another leaves the list', () => {
  const b = boot();
  b.put((l) => l.panes.push(pane('a', 'wave'), pane('c', 'wave')));
  b.put((l) => l.panes.push(pane('a', 'wave')), 'other');
  b.close('a');
  assert.deepEqual(b.shut(), []);
  b.close('c');
  assert.equal(b.shut().length, 1);
  b.put((l) => l.panes.push(pane('c', 'wave')), 'other');
  assert.deepEqual(b.shut(), []);
});

test('what a closed card kept stays for as long as it’s in the list, and goes after that', () => {
  const b = boot();
  b.put((l) => l.panes.push(pane('a', 'ai')));
  b.ai.save(E, 'a', { ask: 'A haiku' });
  b.close('a');
  b.clock.at += 40 * DAY;
  assert.ok(b.desk.near(E).has('a'));
  assert.ok(!b.desk.cardsOn(E).has('a'), 'a yes it had still ends');
  b.put((l) => l.panes.push(pane('q', 'ai')));
  b.ai.save(E, 'q', { ask: 'Another' }); // the first save of a card is when what's left over goes
  assert.equal(b.db.prepare("SELECT ask FROM desk_ai WHERE card = 'a'").get()?.ask, 'A haiku');
  b.desk.closed.forget(E, 'other', ['a']);
  assert.equal(b.shut().length, 1, 'only from its own board');
  b.desk.closed.forget(E, 'desk', ['a']);
  assert.ok(!b.desk.near(E).has('a'));
});

test('a stack comes back whole, one taken apart isn’t kept, and one closed earlier stands alone', () => {
  const b = boot();
  b.put((l) =>
    l.panes.push(
      pane('f', 'folder'),
      pane('a', 'wave', { folder: 'f' }),
      pane('b', 'wave', { folder: 'f' }),
      pane('c', 'wave', { folder: 'f' }),
    ),
  );
  b.close('a');
  b.close('f', 'b', 'c');
  assert.deepEqual(
    asShown(b.shut()).map((c) => [c.id, c.rows.length]),
    [
      ['f', 3],
      ['a', 1],
    ],
  );
  const g = boot();
  g.put((l) =>
    l.panes.push(pane('f', 'folder'), pane('a', 'wave', { folder: 'f' }), pane('b', 'wave', { folder: 'f' })),
  );
  g.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'f');
    for (const p of l.panes) delete p.folder;
  });
  assert.deepEqual(g.shut(), []);
});

test('a deleted board takes its closed cards along, and a board keeps the newest', () => {
  const b = boot();
  b.put((l) => l.panes.push(pane('z', 'wave'), pane('y', 'wave')), 'other');
  b.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'z');
  }, 'other');
  assert.equal(b.shut('other').length, 1);
  b.desk.remove(E, 'other');
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_closed').get().n, 0);
  for (let i = 0; i < MOST_CLOSED + 3; i++) {
    b.put((l) => l.panes.push(pane(`n${i}`, 'wave')));
    b.close(`n${i}`);
  }
  assert.deepEqual(
    [b.shut().length, b.shut()[0].pane.id, b.shut().at(-1).pane.id],
    [MOST_CLOSED, `n${MOST_CLOSED + 2}`, 'n3'],
  );
});

test('an agent that closes many cards pushes none of hers out, and a sensitive one is never pushed out', () => {
  const b = boot(),
    many = (k, by) => {
      const ids = Array.from({ length: MOST_CLOSED / 2 + 1 }, (_, i) => `${k}${i}`);
      b.put((l) => l.panes.push(...ids.map((id) => pane(id, 'wave'))), 'desk', by);
      b.put(
        (l) => {
          l.panes = l.panes.filter((p) => !ids.includes(p.id));
        },
        'desk',
        by,
      );
    };
  b.put((l) => l.panes.push(pane('hers', 'wave'), pane('dear', 'wave')));
  b.close('hers', 'dear');
  b.put((l) => (l.most = 80));
  for (const k of ['a', 'b', 'c']) many(k, 'claude');
  assert.equal(b.shut().filter((r) => r.by === 'claude').length, MOST_CLOSED);
  assert.deepEqual(
    b
      .shut()
      .filter((r) => r.by === 'you')
      .map((r) => r.pane.id),
    ['dear', 'hers'],
  );
  b.desk.locks.set(E, ['dear'], true);
  for (const k of ['d', 'e', 'f']) many(k, 'you');
  const left = b.shut().map((r) => r.pane.id);
  assert.ok(left.includes('dear'));
  assert.ok(!left.includes('hers'));
});

test('going back to a version that hadn’t a card closes it, and one Claude closed says so', () => {
  const b = boot();
  b.clock.at += DAY;
  b.put((l) => l.panes.push(pane('a', 'wave')));
  b.clock.at += DAY;
  assert.equal(b.desk.goBack(E, 'desk', 1).status, 200);
  assert.deepEqual(
    b.shut().map((r) => [r.pane.id, r.by]),
    [['a', 'you']],
  );
  b.put((l) => l.panes.push(pane('k', 'wave')));
  assert.equal(
    b.desk.change(E, 'desk', (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'k');
    }).status,
    200,
  );
  assert.deepEqual(b.shut().find((r) => r.pane.id === 'k').by, 'claude');
});

test('blanking a version says when a closed card still holds its text', () => {
  const b = boot();
  b.clock.at += DAY;
  b.put((l) => l.panes.push(pane('a', 'wave', { name: 'Secret plan' })));
  b.clock.at += DAY;
  b.close('a');
  const n = b.desk.history.list(E, 'desk').versions.find((v) => v.what.some((c) => c.kind === 'added')).n;
  const r = b.desk.history.blank(E, 'desk', n);
  assert.deepEqual([r.still, r.closed], [false, true]);
});

test('a custom card whose code changed while it was closed comes back with the ports of now', () => {
  const b = boot(),
    tool = (name, args) => {
      const r = b.made.tool(E, name, args);
      assert.equal(r.status, 200, r.message);
      return r;
    },
    level = { name: 'level', type: 'number', label: 'Level' };
  const { artifact } = tool('artifact_make', {
    name: 'Dial',
    code: '<main class="card-root"></main>',
    inlets: [],
    outlets: [level],
  });
  b.put((l) =>
    l.panes.push(pane('d', 'made', { made: artifact, title: 'Dial', ports: b.made.get(E, artifact).ports })),
  );
  b.close('d');
  tool('artifact_update', {
    artifact,
    from_version: 1,
    name: 'Big dial',
    code: '<main class="card-root">2</main>',
    inlets: [],
    outlets: [{ ...level, name: 'loud' }],
  });
  const [{ pane: now }] = b.desk.closed.shown(E, 'desk');
  assert.deepEqual([now.title, now.ports.out.map((p) => p.name)], ['Big dial', ['loud']]);
  assert.equal(b.shut()[0].pane.title, 'Dial', 'what’s stored is as it was, so blanking a version still finds it');
});

test('over the web: your own board only, and deleting only from the desk', async (t) => {
  const w = await bootAuth(t),
    at = '/desk/api/boards/desk/closed';
  assert.equal((await w.call(at)).status, 401);
  await w.call('/login?rd=/');
  await w.call('/desk/api/state');
  const own = { origin: w.base },
    save = async (panes) => {
      const b = (await (await w.call('/desk/api/state')).json()).boards[0];
      assert.equal(
        (
          await w.call('/desk/api/boards/desk', {
            method: 'PUT',
            body: { ...b, layout: { ...b.layout, panes } },
            headers: own,
          })
        ).status,
        200,
      );
    };
  await save([pane('a', 'wave'), pane('b', 'wave')]);
  await save([]);
  assert.equal((await (await w.call(at)).json()).cards.length, 2);
  assert.equal((await w.call('/desk/api/boards/nowhere/closed')).status, 404);
  assert.equal((await w.call(`${at}/forget`, { method: 'POST', body: { cards: ['a'] } })).status, 403);
  assert.equal((await w.call(`${at}/forget`, { method: 'POST', body: { cards: 'a' }, headers: own })).status, 400);
  assert.deepEqual(
    (await (await w.call(`${at}/forget`, { method: 'POST', body: { cards: ['a'] }, headers: own })).json()).cards.map(
      (r) => r.pane.id,
    ),
    ['b'],
  );
});
