import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { makePatches } from '../../src/cards/patches.js';
import { compare, headline } from '../../desk/boards/history.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  MIN = 60_000,
  DAY = 86_400_000;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
function boot() {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    now = () => clock.at;
  const desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now });
  const ai = makeAi({ db, desk, keyFor: () => 'k', now, readNote: async () => null });
  desk.list(E);
  const put = (fn, id = 'desk') => {
    const b = desk.list(E).find((x) => x.id === id);
    const next = structuredClone(b);
    fn(next.layout, next);
    return desk.put(E, id, next);
  };
  const later = (ms = 5 * MIN) => {
    clock.at += ms;
  };
  const versions = (id = 'desk') =>
    desk.history.list(E, id).versions.map((v) => [v.n, v.by, v.what.map((c) => c.kind).join(' ')]);
  return { db, desk, made, ai, put, later, versions, clock, now };
}

test('a real change makes a version; moving, resizing, folding and sliding don’t', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'), pane('s', 'slider', { value: 0.2 }));
  });
  b.later();
  b.put((l) => {
    l.camera.x = 90;
    Object.assign(l.panes[0], { x: 500, w: 720, collapsed: true, folded: true });
    l.panes[1].value = 0.9;
    l.deck.reverse();
  });
  assert.deepEqual(b.versions(), [
    [2, 'you', 'added added'],
    [1, 'you', ''],
  ]);
  b.put((l) => {
    l.panes.push(pane('n', 'note', { title: 'Mum’s birthday', piece: 'abcd1234' }));
    l.cables.push({ from: 'n', out: 'text', to: 'a', in: 'text' });
  });
  assert.equal(b.versions()[0][2], 'added plugged');
  b.later();
  b.put((l) => {
    l.panes.find((p) => p.id === 'n').title = 'Something else';
  });
  assert.equal(b.versions().length, 3, 'a note’s own title is the note’s');
  b.put((l, x) => {
    x.name = 'Haiku';
  });
  assert.equal(b.versions()[0][2], 'renamed');
});

test('a version with only a cord in it names both its cards in the list', () => {
  const b = boot();
  b.later();
  const cord = { from: 'w', out: 'level', to: 's', in: 'level' },
    name = (c) => c.id;
  b.put((l) => {
    l.panes.push(pane('w', 'wave'), pane('s', 'scope'));
  });
  b.later();
  b.put((l) => {
    l.cables.push(cord);
  });
  b.later();
  b.put((l) => {
    l.cables = [];
  });
  const [out, plugged] = b.desk.history.list(E, 'desk').versions;
  assert.deepEqual([headline(out.what, name).name, headline(out.what, name).said], ['w → s', 'Cord unplugged']);
  assert.deepEqual(
    [headline(plugged.what, name).name, headline(plugged.what, name).said],
    ['w → s', 'Cord plugged in'],
  );
});

test('prompts are part of the board, and changes close together are one version', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'));
  });
  b.later();
  b.ai.save(E, 'a', { ask: 'Write a haiku' });
  b.later(MIN);
  b.ai.save(E, 'a', { ask: 'Write a haiku about rain' });
  assert.deepEqual(
    b.versions().map((v) => v[0]),
    [3, 2, 1],
  );
  assert.deepEqual(
    b.desk.history.look(E, 'desk', 3).what.map((c) => [c.kind, c.card.id, c.was, c.now]),
    [['prompt', 'a', '', 'Write a haiku about rain']],
  );
  b.later();
  b.ai.save(E, 'a', { ask: 'Write a haiku about snow' });
  assert.deepEqual(b.versions()[0], [4, 'you', 'prompt']);
  b.ai.save(E, 'a', { ask: 'Write a haiku about rain' });
  assert.equal(b.versions().length, 3, 'taken back at once, it leaves no version');
  b.ai.save(E, 'a', { ask: 'Write a haiku about rain' });
  assert.equal(b.versions().length, 3);
});

test('each of Claude’s changes is a version of its own, a custom card’s new code too', () => {
  const b = boot();
  b.later();
  const tool = (name, args) => {
    const r = b.made.tool(E, name, args);
    assert.equal(r.status, 200, r.message);
    return r;
  };
  b.put((l) => {
    l.panes.push(pane('s', 'slider'));
  });
  const { artifact } = tool('artifact_make', {
    name: 'Dial',
    code: '<main class="card-root"></main>',
    inlets: [],
    outlets: [],
  });
  tool('board_add_card', { kind: 'wave' });
  tool('artifact_update', { artifact, from_version: 1, code: '<main class="card-root">2</main>' });
  assert.deepEqual(
    b
      .versions()
      .slice(0, 3)
      .map((v) => v.slice(1)),
    [
      ['claude', 'code'],
      ['claude', 'added'],
      ['claude', 'added'],
    ],
  );
  b.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== 's');
  });
  assert.deepEqual(b.versions()[0].slice(1), ['you', 'removed'], 'never joined to Claude’s');
});

test('blanking takes what a version held, and finds the text it brought in the others', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'));
  });
  b.later();
  b.ai.save(E, 'a', { ask: 'Log in.' });
  b.later();
  b.ai.save(E, 'a', { ask: 'Log in with hunter2.' });
  b.later();
  b.put((l) => {
    l.panes.push(pane('w', 'wave'));
  });
  b.later();
  const seen = b.desk.history.look(E, 'desk', 4);
  assert.deepEqual([seen.what[0].now, seen.also, seen.still], ['Log in with hunter2.', [5], true]);
  b.ai.save(E, 'a', { ask: 'Log in.' });
  assert.equal(b.desk.history.look(E, 'desk', 4).still, false);
  assert.deepEqual(b.desk.history.blank(E, 'desk', 4, true).blanked, [4, 5]);
  assert.deepEqual(
    b.desk.history.list(E, 'desk').versions.map((v) => v.blank),
    [false, true, true, false, false, false],
  );
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_history WHERE doc IS NULL').get().n, 2);
  assert.equal(b.desk.history.look(E, 'desk', 4).status, 400);
  assert.equal(b.desk.history.look(E, 'desk', 99).status, 404);
  assert.equal(b.desk.history.look('friend@example.com', 'desk', 1).status, 404);
  // The words around it were edited: it's found all the same. In Chinese too.
  const c = boot();
  c.later();
  c.put((l) => {
    l.panes.push(pane('a', 'ai'));
  });
  c.later();
  for (const ask of [
    'Greet Ann. The code is 7391, 密码是河图洛书',
    'Say hello to Ann! Code: 7391',
    '问好，密码是河图',
    'Say hi',
  ]) {
    c.ai.save(E, 'a', { ask });
    c.later();
  }
  assert.deepEqual([c.desk.history.look(E, 'desk', 3).also, c.desk.history.look(E, 'desk', 3).still], [[4, 5], false]);
  // The newest one blanked: a move still makes none, and the next change does.
  b.desk.history.blank(E, 'desk', 6);
  b.later();
  b.put((l) => {
    l.panes[0].x = 900;
  });
  assert.equal(b.versions().length, 6);
  b.put((l) => {
    l.panes.pop();
  });
  assert.deepEqual(b.versions()[0], [7, 'you', '']);
});

test('boards from before start with one version, and a deleted board’s go after 30 days', () => {
  const b = boot();
  b.later();
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  b.db.exec('DELETE FROM desk_history');
  const desk = makeDesk({ db: b.db, now: b.now });
  assert.deepEqual(
    desk.history.list(E, 'two').versions.map((v) => [v.n, v.by]),
    [[1, '']],
  );
  makeDesk({ db: b.db, now: b.now });
  const rows = () => b.db.prepare("SELECT COUNT(*) AS n FROM desk_history WHERE board = 'two'").get().n;
  assert.equal(rows(), 1, 'only once');
  desk.remove(E, 'two');
  assert.deepEqual(desk.history.list(E, 'two').versions, []);
  b.later(29 * DAY);
  b.put((l) => {
    l.panes.push(pane('x', 'wave'));
  });
  assert.equal(rows(), 1);
  b.later(2 * DAY);
  b.put((l) => {
    l.panes = [];
  });
  assert.equal(rows(), 0);
});

test('a board saves even when its history can’t', (t) => {
  const b = boot(),
    said = t.mock.method(console, 'error', () => {});
  b.db.exec('DROP TABLE desk_history');
  assert.equal(
    b.put((l) => {
      l.panes.push(pane('a', 'wave'));
    }).status,
    200,
  );
  assert.equal(said.mock.callCount(), 1);
});

test('over the web: your own versions only, and blanking only from the desk', async (t) => {
  const w = await bootAuth(t),
    at = '/desk/api/boards/desk/versions';
  assert.equal((await w.call(at)).status, 401);
  await w.call('/login?rd=/');
  await w.call('/desk/api/state');
  assert.equal((await (await w.call(at)).json()).versions.length, 1);
  assert.equal((await w.call(`${at}/1`)).status, 200);
  assert.equal((await w.call(`${at}/1/blank`, { method: 'POST', body: {} })).status, 403);
  assert.deepEqual(
    (await (await w.call(`${at}/1/blank`, { method: 'POST', body: {}, headers: { origin: w.base } })).json()).blanked,
    [1],
  );
  assert.equal((await w.call(`${at}/1/blank`)).status, 404);
  assert.equal((await w.call(`${at}/1/back`, { method: 'POST', body: {} })).status, 403);
  assert.equal(
    (await w.call(`${at}/1/back`, { method: 'POST', body: {}, headers: { origin: w.base } })).status,
    400,
    'a blank one can’t be gone back to',
  );
});

test('a cord into a slider is one change, showing a card’s sockets is none, and going back brings the cord back', () => {
  const b = boot(),
    cords = () =>
      b.desk
        .list(E)
        .find((x) => x.id === 'desk')
        .layout.cables.map((c) => c.in);
  b.later();
  b.put((l) => {
    l.panes.push(pane('s', 'slider'), pane('e', 'env'));
  });
  b.later();
  b.put((l) => {
    l.panes[1].sockets = true;
  });
  assert.equal(b.versions().length, 2);
  b.put((l) => {
    l.panes[1].controls = [{ name: 'at-attack', type: 'number', label: 'Attack' }];
    l.cables.push({ from: 's', out: 'level', to: 'e', in: 'at-attack' });
  });
  assert.equal(b.versions()[0][2], 'plugged');
  const n = b.versions()[0][0];
  b.later();
  b.put((l) => {
    l.cables = [];
  });
  assert.equal(b.versions()[0][2], 'unplugged');
  assert.deepEqual(cords(), []);
  b.later();
  const r = b.desk.goBack(E, 'desk', n);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(cords(), ['at-attack']);
});

test('an icon or a colour of its own is a change to a card', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('w', 'wave'));
  });
  for (const own of [{ icon: 'heart' }, { colour: 'teal' }]) {
    b.later();
    b.put((l) => {
      Object.assign(l.panes[0], own);
    });
    assert.equal(b.versions()[0][2], 'set', JSON.stringify(own));
  }
});

test('going back makes a new version, with prompts and cords as they were and triggers off, and can be undone', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'), pane('t', 'timer', { on: true, every: 5 }));
    l.cables.push({ from: 't', out: 'trigger', to: 'a', in: 'trigger' });
  });
  b.later();
  b.ai.save(E, 'a', { ask: 'Write a haiku' });
  b.later();
  b.ai.save(E, 'a', { ask: 'Write a limerick' });
  b.later();
  b.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== 't');
    l.cables = [];
  });
  b.later();
  b.put((l) => {
    l.panes[0].x = 700;
    l.camera.x = 33;
  });
  const seen = b.desk.history.look(E, 'desk', 3);
  assert.deepEqual(seen.back.map((c) => c.kind).sort(), ['added', 'plugged', 'prompt']);
  assert.deepEqual([seen.wont.map((w) => w.kind), seen.undo], [['off'], true]);
  const went = b.desk.goBack(E, 'desk', 3),
    now = b.desk.list(E)[0];
  assert.equal(went.status, 200, went.error);
  assert.deepEqual(
    [
      went.n,
      went.board.version,
      now.layout.panes.map((p) => [p.id, !!p.on]),
      now.layout.cables.length,
      now.layout.camera.x,
    ],
    [
      6,
      now.version,
      [
        ['a', false],
        ['t', false],
      ],
      1,
      33,
    ],
  );
  assert.equal(b.db.prepare("SELECT ask FROM desk_ai WHERE card = 'a'").get().ask, 'Write a haiku');
  assert.equal(b.desk.history.list(E, 'desk').versions[0].back, 3);
  // Its next change is a version of its own, and so is undoing it, which finds the card where it was moved to.
  b.put((l, x) => {
    x.name = 'Later';
  });
  assert.equal(b.versions()[0][0], 7);
  assert.equal(b.desk.goBack(E, 'desk', 5).status, 200);
  assert.deepEqual(
    b.desk.list(E)[0].layout.panes.map((p) => [p.id, p.x]),
    [['a', 700]],
  );
  assert.match(b.desk.goBack(E, 'desk', 5).error, /like that already/);
  assert.equal(b.desk.goBack(E, 'desk', 99).status, 404);
  assert.equal(b.desk.goBack('friend@example.com', 'desk', 1).status, 404);
  b.desk.history.blank(E, 'desk', 2);
  assert.equal(b.desk.goBack(E, 'desk', 2).status, 400);
});

test('a Pd card’s patch is part of the board, each kept once, and gone when its versions are blanked', () => {
  const b = boot(),
    patches = makePatches({ db: b.db, desk: b.desk, now: b.now });
  b.later();
  const draw = (body) => {
    const r = patches.put(E, 'p', { files: { 'main.pd': `#N canvas 0 0 450 300 12;\n${body}` }, main: 'main.pd' });
    assert.equal(r.status, 200, r.error);
    b.later();
  };
  const files = () => b.db.prepare('SELECT COUNT(*) AS n FROM desk_history_files').get().n,
    doc = () => b.db.prepare("SELECT doc FROM desk_patches WHERE card = 'p'").get().doc;
  b.put((l) => {
    l.panes.push(pane('p', 'pd'));
  });
  b.later();
  draw('#X text 10 10 sunrise;');
  draw('#X text 10 10 nightfall;');
  b.put((l) => {
    l.panes.push(pane('w', 'wave'));
  });
  assert.deepEqual(
    b.versions().map((v) => v[2]),
    ['added', 'patch', 'patch', 'added', ''],
  );
  assert.equal(files(), 2);
  assert.equal(b.desk.goBack(E, 'desk', 3).status, 200);
  assert.match(doc(), /sunrise/);
  b.later();
  b.desk.goBack(E, 'desk', 5);
  assert.match(doc(), /nightfall/);
  assert.deepEqual(b.desk.history.look(E, 'desk', 3).also, [6]);
  b.desk.history.blank(E, 'desk', 3, true);
  assert.equal(files(), 1);
});

test('a version from before patches were kept takes the patch in, and going back to it leaves the patch alone', () => {
  const b = boot(),
    patches = makePatches({ db: b.db, desk: b.desk, now: b.now });
  b.later();
  b.put((l) => {
    l.panes.push(pane('p', 'pd'));
  });
  patches.put(E, 'p', { files: { 'main.pd': '#N canvas 0 0 450 300 12;' }, main: 'main.pd' });
  const strip = (n) => {
    const r = b.db.prepare('SELECT doc FROM desk_history WHERE n = ?').get(n),
      d = JSON.parse(gunzipSync(r.doc));
    delete d.patches;
    b.db.prepare("UPDATE desk_history SET doc = ?, patches = '{}' WHERE n = ?").run(gzipSync(JSON.stringify(d)), n);
  };
  strip(1);
  strip(2);
  b.db.exec('DELETE FROM desk_history_files');
  makeDesk({ db: b.db, now: b.now });
  assert.equal(b.versions().length, 2, 'no version for it');
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_history_files').get().n, 1);
  b.later();
  b.put((l) => {
    l.panes.push(pane('w', 'wave'));
  });
  strip(2);
  assert.deepEqual(
    b.desk.history.look(E, 'desk', 2).wont.map((w) => w.kind),
    ['patch'],
  );
  b.desk.goBack(E, 'desk', 2);
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_patches').get().n, 1);
});

test('going back copies a card that lives on another board now, and leaves out one whose artifact is gone', () => {
  const b = boot();
  b.later();
  const { artifact } = b.made.tool(E, 'artifact_make', {
    name: 'Dial',
    code: '<main class="card-root"></main>',
    inlets: [],
    outlets: [],
  });
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'));
  });
  b.ai.save(E, 'a', { ask: 'Hello there' });
  b.later();
  const made = b.desk.list(E)[0].layout.panes.some((p) => p.made === artifact);
  b.put((l) => {
    l.panes = [];
    l.cables = [];
  });
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: { panes: [pane('a', 'ai')] } });
  b.db.prepare('DELETE FROM desk_made WHERE id = ?').run(artifact);
  const n = b.versions()[1][0],
    { wont } = b.desk.history.look(E, 'desk', n);
  assert.deepEqual(wont.map((w) => w.kind).sort(), [...(made ? ['deleted'] : []), 'answers', 'copy'].sort());
  assert.equal(b.desk.goBack(E, 'desk', n).status, 200);
  const [p, ...more] = b.desk.list(E).find((x) => x.id === 'desk').layout.panes;
  assert.equal(more.length, 0);
  assert.notEqual(p.id, 'a');
  assert.equal(b.db.prepare('SELECT ask FROM desk_ai WHERE card = ?').get(p.id).ask, 'Hello there');
});

test('the list pages, and the popup’s lines and wording say what changed', () => {
  const b = boot();
  for (let i = 0; i < 104; i++) {
    b.later();
    b.put((l, x) => {
      x.name = `Board ${i}`;
    });
  }
  const first = b.desk.history.list(E, 'desk'),
    rest = b.desk.history.list(E, 'desk', first.versions.at(-1).n);
  assert.deepEqual([first.versions.length, first.more, rest.versions.length, rest.more], [100, true, 5, false]);
  assert.deepEqual(
    first.versions.at(-1).what.map((c) => c.kind),
    ['renamed'],
  );
  const name = (p) => p.id;
  assert.equal(headline([{ kind: 'plugged', card: { id: 'a' }, to: { id: 'b' } }], name).name, 'a → b');
  assert.deepEqual(
    headline(
      [
        { kind: 'added', card: { id: 'a' } },
        { kind: 'plugged', card: { id: 'a' }, to: { id: 'b' } },
      ],
      name,
    ),
    { card: { id: 'a' }, name: 'a', said: 'Added, cord plugged in' },
  );
  assert.deepEqual(compare('Pick the best haiku.', 'Pick the calmest haiku.'), [
    [
      ['Pick the ', false],
      ['best', true],
      [' haiku.', false],
    ],
    [
      ['Pick the ', false],
      ['calmest', true],
      [' haiku.', false],
    ],
  ]);
  assert.deepEqual(compare('写一首俳句', '写两首俳句')[1], [
    ['写', false],
    ['两', true],
    ['首俳句', false],
  ]);
});

test('a board’s own icon and colour, and who answers a card, are part of its versions', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'));
  });
  b.later();
  b.put((l) => {
    l.colour = 'teal';
  });
  b.later();
  b.put((l) => {
    l.panes[0].who = 'gemini';
  });
  const { versions } = b.desk.history.list(E, 'desk');
  assert.deepEqual(
    versions.slice(0, 2).map((v) => v.what.map((c) => [c.card?.id, c.sets[0].key])),
    [[['a', 'who']], [[undefined, 'colour']]],
  );
  b.desk.goBack(E, 'desk', 2);
  const { layout } = b.desk.list(E)[0];
  assert.deepEqual([layout.colour, layout.panes[0].who], [undefined, undefined]);
});

test('the version the board is at stays the one it’s at while a timer runs', () => {
  const b = boot();
  b.later();
  b.put((l) => {
    l.panes.push(pane('t', 'timer', { on: true }));
  });
  assert.deepEqual(b.desk.history.look(E, 'desk', 2).back, []);
  assert.match(b.desk.goBack(E, 'desk', 2).error, /like that already/);
  assert.equal(b.desk.list(E)[0].layout.panes[0].on, true);
});

test('going back with a deleted artifact plugged into one that changed since', () => {
  const b = boot();
  b.later();
  const make = (name) =>
    b.made.tool(E, 'artifact_make', {
      name,
      code: '<main class="card-root"></main>',
      inlets: [{ name: 'a', type: 'text', label: 'A' }],
      outlets: [{ name: 'b', type: 'text', label: 'B' }],
    }).artifact;
  const one = make('One'),
    two = make('Two');
  const ports = { in: [{ name: 'a', type: 'text', label: 'A' }], out: [{ name: 'b', type: 'text', label: 'B' }] };
  b.later();
  b.put((l) => {
    l.panes = [
      pane('x', 'made', { made: one, ports }),
      pane('y', 'made', { made: two, ports }),
      pane('n', 'note', { piece: 'abcd1234' }),
    ];
    l.cables = [
      { from: 'x', out: 'b', to: 'y', in: 'a' },
      { from: 'y', out: 'b', to: 'n', in: 'text' },
    ];
  });
  const n = b.versions()[0][0];
  b.later();
  b.made.tool(E, 'artifact_update', {
    artifact: two,
    from_version: b.made.get(E, two).version,
    code: '<main class="card-root">2</main>',
  });
  b.db.prepare('DELETE FROM desk_made WHERE id = ?').run(one);
  b.later();
  b.put((l) => {
    l.panes = [];
  });
  const went = b.desk.goBack(E, 'desk', n);
  assert.equal(went.status, 200, went.error);
  assert.deepEqual(
    [went.board.layout.panes.map((p) => p.id), went.board.layout.cables.map((c) => c.from)],
    [['y', 'n'], ['y']],
  );
});

test('going back doesn’t bring back a circle that today’s sockets don’t allow', () => {
  const b = boot(),
    both = (type) => ({ inlets: [{ name: 'a', type }], outlets: [{ name: 'a', type }] });
  b.later();
  const echo = b.made.tool(E, 'artifact_make', { name: 'Echo', code: 'v1', ...both('touch') }).artifact;
  const { ports } = b.made.get(E, echo);
  b.later();
  b.put((l) => {
    l.panes = [pane('x', 'made', { made: echo, ports }), pane('y', 'made', { made: echo, ports })];
    l.cables = [
      { from: 'x', out: 'a', to: 'y', in: 'a' },
      { from: 'y', out: 'a', to: 'x', in: 'a' },
    ];
  });
  const n = b.versions()[0][0];
  b.later();
  b.put((l) => {
    l.panes = [];
    l.cables = [];
  });
  b.later();
  const back = b.desk.goBack(E, 'desk', n);
  assert.equal(back.board.layout.cables.length, 2, 'touch may go round');
  b.later();
  b.put((l) => {
    l.panes = [];
    l.cables = [];
  });
  b.made.tool(E, 'artifact_update', {
    artifact: echo,
    from_version: b.made.get(E, echo).version,
    code: 'v2',
    ...both('trigger'),
  });
  b.later();
  const went = b.desk.goBack(E, 'desk', n);
  assert.equal(went.status, 200, went.error);
  assert.deepEqual(
    went.board.layout.cables.map((c) => c.from),
    ['x'],
  );
});

test('any version of a board that changed at random comes back whole, and undoing it does too', () => {
  let seed = 7;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % n;
  };
  const b = boot(),
    patches = makePatches({ db: b.db, desk: b.desk, now: b.now }),
    kinds = ['ai', 'pd', 'timer', 'note', 'wave'];
  const board = () => b.desk.list(E).find((x) => x.id === 'desk');
  const state = () => {
    const { name, layout } = board(),
      get = (sql, id) => b.db.prepare(sql).get(id);
    return JSON.stringify([
      name,
      layout.colour,
      [...layout.panes]
        .sort((x, y) => (x.id < y.id ? -1 : 1))
        .map(({ on, ...p }) => [
          p,
          p.app === 'ai'
            ? get('SELECT ask FROM desk_ai WHERE card = ?', p.id)?.ask || ''
            : p.app === 'pd'
              ? get('SELECT doc FROM desk_patches WHERE card = ?', p.id)?.doc || ''
              : '',
        ]),
      layout.cables.map((c) => Object.values(c).join(' ')).sort(),
    ]);
  };
  const at = new Map();
  let next = 0,
    backs = 0;
  for (let i = 0; i < 400; i++) {
    b.later();
    const panes = board().layout.panes,
      any = (app) => panes.filter((p) => p.app === app),
      one = (l) => l[rnd(l.length)],
      act = rnd(8);
    if (act < 2 && panes.length < 12) {
      const app = kinds[rnd(5)];
      b.put((l) => {
        l.panes.push(pane(`c${next++}`, app, { x: rnd(900) }));
      });
    } else if (act === 2 && panes.length)
      b.put((l) => {
        l.panes.splice(rnd(l.panes.length), 1);
        l.cables = l.cables.filter((c) => [c.from, c.to].every((x) => l.panes.some((p) => p.id === x)));
      });
    else if (act === 3 && any('ai').length) b.ai.save(E, one(any('ai')).id, { ask: `Ask ${i}` });
    else if (act === 4 && any('pd').length)
      patches.put(E, one(any('pd')).id, {
        files: { 'main.pd': `#N canvas 0 0 450 300 12;\n#X text 1 1 v${i};` },
        main: 'main.pd',
      });
    else if (act === 5 && any('timer').length && any('ai').length) {
      const from = one(any('timer')).id,
        to = one(any('ai')).id;
      b.put((l) => {
        l.panes.find((p) => p.id === from).on = !!rnd(2);
        l.cables.push({ from, out: 'trigger', to, in: 'run' });
      });
    } else if (act === 6)
      b.put((l, x) => {
        x.name = `Board ${rnd(3)}`;
      });
    else if (act === 7 && at.size > 3) {
      const n = one([...at.keys()]),
        was = state(),
        last = b.versions()[0][0],
        went = b.desk.goBack(E, 'desk', n);
      if (went.status === 400) {
        assert.equal(state(), was);
        continue;
      }
      backs++;
      assert.equal(state(), at.get(n), `version ${n}, step ${i}`);
      assert.ok(board().layout.panes.every((p) => !p.on));
      if (rnd(2)) {
        const undo = b.desk.goBack(E, 'desk', last);
        assert.equal(undo.status, 200, undo.error);
        assert.equal(state(), was, `undo at step ${i}`);
      }
    }
    const n = b.versions()[0][0];
    if (!at.has(n)) at.set(n, state());
  }
  assert.ok(backs > 20, `${backs} times`);
});

test('going back says which custom cards return without what they had saved', () => {
  const b = boot();
  b.later();
  const a = b.made.tool(E, 'artifact_make', { name: 'Pad', code: '<p>1</p>' }),
    two = b.made.tool(E, 'board_add_card', { artifact: a.artifact }).card;
  for (const c of [a.card, two]) b.made.keep(E, c, { state: '"mine"' });
  b.later();
  const n = b.versions()[0][0],
    wont = () =>
      b.desk.history
        .look(E, 'desk', n)
        .wont.filter((w) => w.kind === 'saved')
        .flatMap((w) => w.cards.map((c) => c.id));
  b.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== a.card);
  });
  b.later(2 * DAY);
  b.made.keep(E, 'p-new', { state: '1' });
  assert.deepEqual(wont(), [], 'it’s still kept while it waits with the closed cards');
  b.desk.closed.forget(E, 'desk', [a.card]);
  b.later(2 * DAY);
  b.made.keep(E, 'p-newer', { state: '1' });
  assert.deepEqual(wont(), [a.card], 'and the one that’s still there keeps its own');
});

test('an agent hears which cords changed in the last day, and whether an agent did it', () => {
  const b = boot(),
    cord = { from: 's', out: 'level', to: 'w', in: 'speed' };
  b.later();
  b.put((l) => {
    l.panes.push(pane('s', 'slider'), pane('w', 'wave'));
  });
  b.later();
  assert.ok(b.made.tool(E, 'board_cords', { board: 'desk', plug: [cord] }).cords);
  b.later();
  b.put((l) => {
    l.cables = [];
  });
  const got = () => b.made.tool(E, 'board_get', { board: 'desk' }).board.cords_changed;
  assert.deepEqual(
    got().map((c) => [c.did, c.by, c.cord]),
    [
      ['unplugged', 'a person', cord],
      ['plugged', 'an agent', cord],
    ],
  );
  b.later(DAY);
  assert.deepEqual(got(), []);
});
