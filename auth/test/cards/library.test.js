import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeAi } from '../../src/agents/ai.js';
import { MAX_SAVED, makeLibrary } from '../../src/cards/library.js';
import { facesOf } from '../../desk/boards/folder.js';
import { migrate } from '../../desk/boards/layout.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  CODE =
    '<main class="card-root"><p id="out"></p></main>\n<script>document.querySelector("#out").textContent = "hi";</script>';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });
function boot() {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    now = () => clock.at;
  const desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now }),
    patches = makePatches({ db, desk, now });
  const keys = makeKeys({
    db,
    secret: crypto.randomBytes(32),
    send: async () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') }),
    now,
  });
  const ai = makeAi({
    db,
    desk,
    keyFor: (e, s) => keys.keyFor(e, s),
    hasKey: (e, s) => keys.has(e, s),
    routers: { list: keys.routers, get: keys.router },
    now,
    readNote: async () => null,
  });
  const outside = new Set(),
    uses = { outside: (_, id) => outside.has(id), mark: (_, id) => outside.add(id) };
  const library = makeLibrary({ db, desk, made, patches, ai, uses, now });
  const put = (fn, id = 'desk') => {
    const b = desk.list(E).find((x) => x.id === id) || { name: 'Other', position: 5, version: 0, layout: migrate({}) };
    fn(b.layout);
    const r = desk.put(E, id, b);
    assert.equal(r.status, 200, r.error);
    return r.board;
  };
  const place = (r, id = 'other') =>
    put((l) => {
      l.panes.push(...r.panes);
      l.cables.push(...r.cables);
    }, id);
  const artifact = () =>
    made.tool(E, 'artifact_make', {
      name: 'Word count',
      about: 'Counts words',
      code: CODE,
      inlets: [{ name: 'text', type: 'text', label: 'Text' }],
      outlets: [],
      icon: 'chart',
      colour: 'gold',
      place: false,
    }).artifact;
  const wc = (id, a, more = {}) =>
    pane(id, 'made', {
      made: a,
      title: 'Word count',
      ports: { in: [{ name: 'text', type: 'text', label: 'Text' }], out: [] },
      ...more,
    });
  return { db, desk, made, patches, ai, library, put, place, artifact, wc, clock, outside };
}
const good = (r) => {
  assert.equal(r.status, 200, r.error);
  return r;
};

test('a card is kept as a copy: its settings and prompt, none of what it holds', async () => {
  const a = boot();
  a.put((l) =>
    l.panes.push(
      pane('ask', 'ai', { title: 'Say it short', who: 'openai', model: 'gpt-6-luna', pinned: true, colour: 'gold' }),
      pane('time', 'timer', { daily: '08:00', tz: 'America/New_York', on: true }),
    ),
  );
  a.ai.save(E, 'ask', { ask: 'Say it short' });
  a.db.prepare("UPDATE desk_ai SET answer = 'PRIVATE ANSWER' WHERE card = 'ask'").run();
  const kept = good(a.library.save(E, { board: 'desk', cards: ['ask'], name: '  Shorten\nit ' }));
  assert.deepEqual(
    kept.library.map(({ name, app, count, colour }) => ({ name, app, count, colour })),
    [{ name: 'Shorten it', app: 'ai', count: 1, colour: 'gold' }],
  );
  const doc = a.db.prepare('SELECT doc FROM desk_library').get().doc;
  assert.doesNotMatch(doc, /PRIVATE|pinned/);
  a.ai.save(E, 'ask', { ask: 'Something else' });
  const r = good(await a.library.take(E, kept.id));
  assert.notEqual(r.panes[0].id, 'ask');
  assert.deepEqual([r.panes[0].who, r.panes[0].model, r.panes[0].pinned], ['openai', 'gpt-6-luna', undefined]);
  assert.equal(a.ai.asks(E).get(r.panes[0].id), 'Say it short');
  // Twice gives two cards, each with a prompt of its own.
  assert.notEqual(good(await a.library.take(E, kept.id)).panes[0].id, r.panes[0].id);
  const t = good(
    await a.library.take(E, good(a.library.save(E, { board: 'desk', cards: ['time'], name: 'Mornings' })).id),
  ).panes[0];
  assert.deepEqual([t.daily, t.tz, t.on], ['08:00', 'America/New_York', undefined]);
});

test('a Picture card keeps its words and settings, and none of its pictures', async () => {
  const a = boot();
  a.put((l) => l.panes.push(pane('p', 'paint', { title: 'A fox', frame: 'wide' })));
  a.ai.save(E, 'p', { ask: 'A fox in snow' });
  a.db.prepare("UPDATE desk_ai SET answer = 'pic-private' WHERE card = 'p'").run();
  const r = good(await a.library.take(E, good(a.library.save(E, { board: 'desk', cards: ['p'], name: 'Fox' })).id));
  assert.doesNotMatch(a.db.prepare('SELECT doc FROM desk_library').get().doc, /pic-private/);
  assert.deepEqual(
    [r.panes[0].app, r.panes[0].frame, a.ai.asks(E).get(r.panes[0].id)],
    ['paint', 'wide', 'A fox in snow'],
  );
});

test('several cards keep their cords and their folder; a note keeps its place', async () => {
  const a = boot(),
    art = a.artifact();
  a.put((l) => {
    l.panes.push(
      pane('n', 'note', { piece: 'secretpiece1', title: 'Private title' }),
      pane('ask', 'ai', { x: 500, folder: 'f', title: 'Count' }),
      a.wc('wc', art, { x: 1000, folder: 'f' }),
      pane('f', 'folder', { title: 'Counter', view: 'wc', x: 500 }),
      pane('far', 'slider', { y: 900 }),
    );
    l.cables.push(cord('n', 'text', 'ask', 'text'), cord('ask', 'text', 'wc', 'text'));
  });
  a.made.keep(E, 'wc', { state: '{"saved":"PRIVATE STATE"}' });
  const { id, library } = good(a.library.save(E, { board: 'desk', cards: ['n', 'f'], name: 'Counter' }));
  assert.deepEqual([library[0].app, library[0].count], ['folder', 3]);
  assert.doesNotMatch(a.db.prepare('SELECT doc FROM desk_library').get().doc, /PRIVATE|secretpiece|Private title/);
  const r = good(await a.library.take(E, id)),
    by = (app) => r.panes.find((p) => p.app === app);
  assert.equal(r.panes.length, 4);
  assert.equal(r.cables.length, 2);
  assert.equal(by('ai').folder, by('folder').id);
  assert.equal(by('folder').view, by('made').id);
  assert.equal(by('note').empty, true);
  assert.equal(by('note').piece, undefined);
  assert.equal(by('made').made, art, 'the same code needs no second artifact');
  const b = a.place(r);
  assert.deepEqual(b.layout.cables.length, 2);
  assert.deepEqual(a.made.card(E, by('made').id).state, null);
});

test('a custom card stays as it was saved, also when its artifact is changed or deleted', async () => {
  const a = boot(),
    art = a.artifact();
  a.put((l) => l.panes.push(a.wc('wc', art)));
  good(a.made.setHowto(E, art, { text: 'Plug text in.', was: '' }));
  const { id, library } = good(a.library.save(E, { board: 'desk', cards: ['wc'], name: 'Count' }));
  assert.deepEqual([library[0].icon, library[0].colour], ['chart', 'gold']);
  assert.deepEqual(
    library[0].ports.in.map((p) => p.type),
    ['text'],
    'the list says what goes in and out',
  );
  a.db.exec("UPDATE desk_library SET look = json_remove(look, '$.ports')");
  assert.deepEqual(a.library.list(E)[0].ports, library[0].ports, 'also of one saved before it did');
  assert.match(a.db.prepare('SELECT look FROM desk_library').get().look, /"ports"/);
  assert.equal(
    a.made.tool(E, 'artifact_update', {
      artifact: art,
      from_version: a.made.get(E, art).version,
      code: CODE.replace('hi', 'changed'),
    }).status,
    200,
  );
  const copy = good(await a.library.take(E, id)).panes[0].made;
  assert.notEqual(copy, art);
  assert.equal(a.made.get(E, copy).code, CODE);
  assert.deepEqual([a.made.howto(E, copy).text, a.made.howto(E, copy).by], ['Plug text in.', 'you']);
  assert.equal(good(await a.library.take(E, id)).panes[0].made, copy, 'one copy is enough');
  a.made.remove(E, copy);
  a.made.remove(E, art);
  assert.equal(a.made.get(E, good(await a.library.take(E, id)).panes[0].made).code, CODE);
});

test('a stranger’s code still asks before it runs, and stays known as theirs', async () => {
  const a = boot(),
    art = a.made.takeIn(E, { name: 'Theirs', code: CODE, inlets: [], outlets: [], hosts: [] }).artifact;
  a.put((l) =>
    l.panes.push(
      pane('x', 'made', { made: art, title: 'Theirs', ports: { in: [], out: [] } }),
      pane('ask', 'ai', { x: 900 }),
    ),
  );
  a.desk.markGiven(E, ['ask']);
  a.ai.save(E, 'ask', { ask: 'A stranger wrote this' });
  const x = good(a.library.save(E, { board: 'desk', cards: ['x'], name: 'Theirs' })),
    y = good(a.library.save(E, { board: 'desk', cards: ['ask'], name: 'Their prompt' }));
  a.made.remove(E, art);
  const got = a.made.get(E, good(await a.library.take(E, x.id)).panes[0].made);
  assert.equal(got.held, true);
  assert.equal(got.given, true);
  const r = good(await a.library.take(E, y.id)),
    b = a.place(r);
  assert.equal(a.desk.given(E).card(b.layout.panes[0], b), true);
  // Once they let it run, a copy runs too, and is still known as theirs.
  good(await a.made.letRun(E, got.id, got.stamp));
  a.put((l) => l.panes.push(pane('z', 'made', { made: got.id, title: 'Theirs', ports: { in: [], out: [] } })));
  const z = good(a.library.save(E, { board: 'desk', cards: ['z'], name: 'Let run' }));
  a.made.remove(E, got.id);
  const again = a.made.get(E, good(await a.library.take(E, z.id)).panes[0].made);
  assert.equal(!!again.held, false);
  assert.equal(again.given, true);
});

test('saving again offers to change the one it came from, whole', async () => {
  const a = boot();
  a.put((l) => l.panes.push(pane('s', 'slider', { value: 0.2 }), pane('w', 'wave', { x: 500 })));
  const look = (cards, board = 'desk') => good(a.library.look(E, { board, cards })).item;
  assert.equal(look(['s']), null);
  const one = good(a.library.save(E, { board: 'desk', cards: ['s'], name: 'Low' }));
  assert.deepEqual(look(['s']), { id: one.id, name: 'Low' });
  assert.equal(look(['s', 'w']), null);
  const r = good(await a.library.take(E, one.id));
  a.place(r);
  assert.deepEqual(look([r.panes[0].id], 'other'), { id: one.id, name: 'Low' });
  a.put((l) => {
    l.panes[0].value = 0.9;
  }, 'other');
  assert.equal(
    good(a.library.save(E, { board: 'other', cards: [r.panes[0].id], name: 'High', item: one.id })).library.length,
    1,
  );
  assert.equal(good(await a.library.take(E, one.id)).panes[0].value, 0.9);
  // One card out of a pair isn't the pair.
  good(a.library.save(E, { board: 'desk', cards: ['s', 'w'], name: 'Pair' }));
  assert.equal(look(['s', 'w']).name, 'Pair');
  assert.equal(look(['w']), null);
  assert.equal(a.library.remove(E, one.id).library.length, 1);
  assert.equal(a.library.save(E, { board: 'desk', cards: ['s'], name: 'x', item: one.id }).status, 404);
  assert.equal((await a.library.take(E, one.id)).status, 404);
});

test('what can’t be saved says why, and the library is each person’s own', async () => {
  const a = boot(),
    other = 'friend@example.com';
  a.put((l) =>
    l.panes.push(
      pane('n', 'note', { piece: 'abcd1234' }),
      pane('s', 'slider'),
      pane('gone', 'made', { made: 'deleted1', ports: { in: [], out: [] } }),
    ),
  );
  assert.match(a.library.look(E, { board: 'desk', cards: ['n'] }).error, /nothing to save/);
  assert.equal(a.library.look(E, { board: 'desk', cards: [] }).status, 400);
  assert.equal(a.library.look(E, { board: 'nope', cards: ['s'] }).status, 404);
  assert.equal(a.library.save(E, { board: 'desk', cards: ['s'], name: '  ' }).status, 400);
  assert.match(a.library.save(E, { board: 'desk', cards: ['gone'], name: 'x' }).error, /deleted/);
  const { id } = good(a.library.save(E, { board: 'desk', cards: ['s'], name: 'Mine' }));
  assert.deepEqual(a.library.list(other), []);
  assert.equal((await a.library.take(other, id)).status, 404);
  assert.equal(a.library.rename(other, id, 'x').status, 404);
  a.library.remove(other, id);
  assert.equal(good(a.library.rename(E, id, 'Ours')).library[0].name, 'Ours');
  for (let i = 1; i < MAX_SAVED; i++) good(a.library.save(E, { board: 'desk', cards: ['s'], name: `n${i}` }));
  assert.equal(a.library.save(E, { board: 'desk', cards: ['s'], name: 'one too many' }).status, 400);
});

test('over the web it’s for the owner, and only from the desk’s own page', async (t) => {
  const make = async (dev) => {
    const w = await bootAuth(t, { dev, library: true, env: { ...POLICY_ENV, OWNER_EMAILS: E } });
    await w.call('/login');
    return {
      ...w,
      say: async (p, method, body, origin = w.base) => {
        const r = await w.call(`/desk/api/library${p}`, { method, body, headers: { origin } });
        return { status: r.status, ...(await r.json()) };
      },
    };
  };
  const w = await make(E),
    b = w.desk.list(E)[0];
  b.layout.panes.push(pane('s', 'slider'));
  w.desk.put(E, 'desk', b);
  assert.equal(
    (await w.say('', 'POST', { board: 'desk', cards: ['s'], name: 'Low' }, 'https://evil.example')).status,
    403,
  );
  const { id } = good(await w.say('', 'POST', { board: 'desk', cards: ['s'], name: 'Low' }));
  assert.equal((await (await w.call('/desk/api/state')).json()).library[0].name, 'Low');
  assert.equal(good(await w.say('/look', 'POST', { board: 'desk', cards: ['s'] })).item.id, id);
  assert.equal(good(await w.say(`/${id}/add`, 'POST')).panes.length, 1);
  assert.equal(good(await w.say(`/${id}`, 'PUT', { name: 'High' })).library[0].name, 'High');
  assert.deepEqual(good(await w.say(`/${id}`, 'DELETE')).library, []);
  const f = await make('friend@example.com');
  assert.equal((await (await f.call('/desk/api/state')).json()).library, null);
  assert.equal((await f.say('', 'POST', { board: 'desk', cards: ['s'], name: 'x' })).status, 404);
});

test('a folder’s copy shows the ports whose cords stayed behind', async () => {
  const a = boot();
  a.put((l) => {
    l.panes.push(
      pane('src', 'ai'),
      pane('one', 'ai', { x: 500, folder: 'f' }),
      pane('two', 'ai', { x: 1000, folder: 'f' }),
      pane('f', 'folder', { title: 'Pair', x: 500 }),
      pane('end', 'ai', { x: 1500 }),
    );
    l.cables.push(
      cord('src', 'text', 'one', 'text'),
      cord('one', 'text', 'two', 'text'),
      cord('one', 'text', 'end', 'text'),
    );
  });
  a.ai.save(E, 'one', { ask: 'One' });
  const { id } = good(a.library.save(E, { board: 'desk', cards: ['f'], name: 'Pair' })),
    r = good(await a.library.take(E, id));
  const f = r.panes.find((p) => p.app === 'folder'),
    first = r.cables[0].from,
    shown = (s) =>
      facesOf({ panes: r.panes, cables: r.cables }, f.id)
        [s].filter((x) => x.shown)
        .map((x) => `${x.card === first ? 'one' : 'two'} ${x.port.name}`);
  assert.equal(r.cables.length, 1);
  assert.ok(shown('in').includes('one text'));
  assert.ok(shown('out').includes('one text'), 'though a card inside uses it too');
  assert.ok(shown('out').includes('two text'));
});

test('a board’s card doesn’t go in the library, nor a folder with one in it', () => {
  const a = boot();
  a.put(() => {});
  a.put((l) =>
    l.panes.push(
      pane('f', 'folder'),
      pane('bc', 'folder', { board: 'other', folder: 'f' }),
      pane('s', 'slider', { folder: 'f' }),
    ),
  );
  for (const card of ['f', 'bc'])
    assert.match(a.library.save(E, { board: 'desk', cards: [card], name: 'X' }).error, /can’t go in the library/);
  assert.equal(a.library.list(E).length, 0);
});

test('cards kept with a cord into a control come back plugged in', async () => {
  const a = boot(),
    at = { name: 'at-attack', type: 'number', label: 'Attack' };
  a.put((l) => {
    l.panes.push(
      pane('f', 'folder', { title: 'Mover' }),
      pane('s', 'slider', { folder: 'f' }),
      pane('e', 'env', { y: 400, folder: 'f', controls: [at], sockets: true }),
    );
    l.cables.push(cord('s', 'level', 'e', 'at-attack'));
  });
  const r = good(await a.library.take(E, good(a.library.save(E, { board: 'desk', cards: ['f'], name: 'Mover' })).id)),
    env = r.panes.find((p) => p.app === 'env');
  assert.deepEqual(env.controls, [at]);
  assert.deepEqual(
    r.cables.map((c) => [c.in, c.to]),
    [['at-attack', env.id]],
  );
  const alone = good(
    await a.library.take(E, good(a.library.save(E, { board: 'desk', cards: ['e'], name: 'Alone' })).id),
  );
  assert.equal(alone.panes[0].controls, undefined);
});

test('what a custom card saved comes along as it was ticked, and nothing else of it', async () => {
  const a = boot(),
    art = a.artifact();
  a.put((l) =>
    l.panes.push(a.wc('wc', art), pane('w', 'wave', { y: 500, value: 0.8 }), pane('t', 'timer', { every: 60 })),
  );
  const state = { radius: 0.9, id: 'mine1234', apiToken: 'sk-PRIVATE', note: 'x'.repeat(300) };
  a.made.keep(E, 'wc', { state: JSON.stringify(state) });
  const what = { board: 'desk', cards: ['wc'], name: 'Mine' },
    { rows } = good(a.library.look(E, what));
  assert.deepEqual(
    rows.map((r) => [r.card, r.name, r.why]),
    [
      ['wc', 'radius', ''],
      ['wc', 'id', 'own'],
      ['wc', 'apiToken', 'secret'],
      ['wc', 'note', 'long'],
    ],
  );
  const { id } = good(a.library.save(E, { ...what, keep: [['wc', 'radius'], ['wc', 'nope'], ['other', 'x'], 'odd'] }));
  assert.doesNotMatch(a.db.prepare('SELECT doc FROM desk_library').get().doc, /PRIVATE|mine1234|xxx/);
  a.made.keep(E, 'wc', { state: '{"radius":0.1}' });
  const [p] = good(await a.library.take(E, id)).panes;
  assert.deepEqual(a.made.card(E, p.id).state, { radius: 0.9 }, 'as it was when it was saved');
  good(a.library.save(E, { ...what, item: id, keep: [] }));
  assert.equal(
    a.made.card(E, good(await a.library.take(E, id)).panes[0].id).state,
    null,
    'without ticks it begins as new',
  );
  assert.deepEqual(
    good(a.library.look(E, { board: 'desk', cards: ['t'] })).rows,
    [],
    'a new card has nothing to ask about',
  );
});

test('one of Hetu’s own cards goes in as set, or as new when that’s unticked', async () => {
  const a = boot();
  a.put((l) =>
    l.panes.push(
      pane('w', 'wave', { value: 0.8, shape: 'square', colour: 'gold' }),
      pane('t', 'timer', { y: 500, daily: '08:00', tz: 'Europe/Paris' }),
    ),
  );
  const what = { board: 'desk', cards: ['w', 't'], name: 'Two' };
  assert.deepEqual(
    good(a.library.look(E, what)).rows.map((r) => [r.card, r.text]),
    [
      ['w', 'speed 0.8, shape “square”'],
      ['t', 'daily “08:00”, time zone “Europe/Paris”'],
    ],
  );
  const of = async (keep) => {
    const { panes } = good(await a.library.take(E, good(a.library.save(E, { ...what, keep })).id));
    return [panes[0].value, panes[0].shape, panes[0].colour, panes[1].daily, panes[1].every];
  };
  assert.deepEqual(
    await of([
      ['w', ''],
      ['t', ''],
    ]),
    [0.8, 'square', 'gold', '08:00', 60],
  );
  assert.deepEqual(await of([]), [undefined, undefined, 'gold', undefined, 60]);
  assert.deepEqual(await of(undefined), [0.8, 'square', 'gold', '08:00', 60], 'a page from before it was asked');
});

test('a sensitive card’s data stays in it, and the marks of what a card holds go along', async () => {
  const a = boot(),
    art = a.artifact();
  a.put((l) => l.panes.push(a.wc('wc', art), a.wc('two', art, { y: 500 })));
  for (const id of ['wc', 'two']) a.made.keep(E, id, { state: '{"radius":0.9}' });
  a.desk.reached(E, 'wc');
  a.outside.add('wc');
  const what = { board: 'desk', cards: ['wc'], name: 'Mine', keep: [['wc', 'radius']] };
  assert.equal(good(a.library.look(E, what)).rows[0].why, 'private', 'it isn’t ticked by itself');
  const { id } = good(a.library.save(E, what));
  a.put((l) => l.panes.shift());
  const r = good(await a.library.take(E, id));
  a.place(r);
  assert.ok(a.desk.rowCards(E).has(r.panes[0].id), 'agents don’t read it there either');
  assert.ok(a.outside.has(r.panes[0].id));
  a.desk.locks.set(E, ['two'], true);
  const two = { board: 'desk', cards: ['two'], name: 'Two', keep: [['two', 'radius']] };
  assert.deepEqual(good(a.library.look(E, two)).rows, []);
  assert.equal(a.made.card(E, good(await a.library.take(E, good(a.library.save(E, two)).id)).panes[0].id).state, null);
});

test('ticks that leave out what a card’s code needs are refused', () => {
  const a = boot(),
    schema = {
      type: 'object',
      properties: { radius: { type: 'number' }, id: { type: 'string' } },
      required: ['radius', 'id'],
    },
    art = a.made.tool(E, 'artifact_make', {
      name: 'Ripple',
      about: 'Ripples',
      code: `<script type="hetu/saves">${JSON.stringify({ kind: 'ripple', schema })}</script>${CODE}`,
      inlets: [],
      outlets: [],
      place: false,
    }).artifact;
  a.put((l) => l.panes.push(pane('r', 'made', { made: art, title: 'Ripple', ports: { in: [], out: [] } })));
  a.made.keep(E, 'r', { state: '{"radius":0.9,"id":"abc"}' });
  const what = { board: 'desk', cards: ['r'], name: 'Ripple' };
  assert.match(
    a.library.save(E, { ...what, keep: [['r', 'radius']] }).error,
    /can’t begin with only these: .*id.* missing/,
  );
  good(
    a.library.save(E, {
      ...what,
      keep: [
        ['r', 'radius'],
        ['r', 'id'],
      ],
    }),
  );
  good(a.library.save(E, { ...what, keep: [] }));
});

test('what a private card’s words reached stays closed on a new card from the library', async () => {
  const a = boot(),
    art = a.artifact(),
    save = (cards, keep) => good(a.library.save(E, { board: 'desk', cards, name: 'Mine', keep })).id,
    shut = (p) => a.desk.rowCards(E).has(p.id);
  a.put((l) => {
    l.panes.push(pane('n', 'note', { piece: 'aaaa1111' }), a.wc('wc', art, { x: 500 }), a.wc('far', art, { x: 1000 }));
    l.cables.push(cord('n', 'text', 'wc', 'text'));
  });
  a.desk.locks.set(E, ['n'], 'private');
  for (const id of ['wc', 'far']) a.made.keep(E, id, { state: '{"words":"PRIVATE WORDS"}' });
  const why = (card) => good(a.library.look(E, { board: 'desk', cards: [card] })).rows[0].why;
  assert.deepEqual([why('wc'), why('far')], ['private', ''], 'it isn’t ticked by itself');
  const reached = save(['wc'], [['wc', 'words']]),
    other = save(['far'], [['far', 'words']]);
  const pulled = () =>
    a.put((l) => {
      l.panes = l.panes.filter((p) => p.id !== 'wc');
      l.cables = [];
    });
  a.desk.locks.during(() => {}, pulled); // after the check that it's their
  const r = good(await a.library.take(E, reached)),
    o = good(await a.library.take(E, other));
  a.place(r);
  a.place(o);
  assert.deepEqual(a.made.card(E, r.panes[0].id).state, { words: 'PRIVATE WORDS' });
  assert.equal(shut(r.panes[0]), true);
  assert.equal(shut(o.panes[0]), false);
  // Only taking that one mark off opens it, also for one that comes from the library later.
  a.desk.locks.set(E, ['n'], '');
  assert.equal(shut(r.panes[0]), false);
  const later = good(await a.library.take(E, reached));
  a.place(later);
  assert.equal(shut(later.panes[0]), false);
});

test('what a card saved is private too when a private card has the same code', () => {
  const a = boot(),
    art = a.artifact();
  a.put((l) => l.panes.push(a.wc('one', art), a.wc('two', art, { x: 500 })));
  a.made.keep(E, 'two', { state: '{"words":"hers"}' });
  a.desk.locks.set(E, ['one'], 'private');
  assert.equal(good(a.library.look(E, { board: 'desk', cards: ['two'] })).rows[0].why, 'private');
});
