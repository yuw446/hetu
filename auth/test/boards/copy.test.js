import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeCopies } from '../../src/boards/copies.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { KEEPS, LEFT, copyOf, noPlace } from '../../desk/boards/copy.js';
import { facesOf } from '../../desk/boards/folder.js';
import { migrate } from '../../desk/boards/layout.js';
import { TYPE_ICONS } from '../../desk/cards/dress.js';
import { makeLocal } from '../../desk/boards/local.js';

const E = 'fran@example.com',
  CODE =
    '<main class="card-root"><p id="out"></p></main>\n<script>document.querySelector("#out").textContent = "hi";</script>';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });
let n = 0;
const newId = () => `new-${++n}`;
function boot() {
  const db = new DatabaseSync(':memory:'),
    now = () => Date.UTC(2026, 11, 24),
    desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now }),
    patches = makePatches({ db, desk, now }),
    records = makeRecords({ db, desk, now });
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
  const put = (fn) => {
    const b = desk.list(E).find((x) => x.id === 'desk');
    fn(b.layout);
    const r = desk.put(E, 'desk', b);
    assert.equal(r.status, 200, r.error);
    return r.board;
  };
  return { db, desk, made, patches, records, ai, put, copies: makeCopies({ db, desk, made, patches, records, ai }) };
}
const good = (r) => {
    assert.equal(r.status, 200, r.error);
    return r;
  },
  newOf = (r, id) => Object.entries(r.from).find(([, old]) => old === id)?.[0];

test('what a copy has of each kind of card is decided', () => {
  for (const [app, fields] of Object.entries(KINDS)) {
    if (fields.length) assert.ok(KEEPS[app] || LEFT[app], `${app}: add it to KEEPS or LEFT in desk/copy.js`);
    for (const k of fields)
      assert.ok(
        KEEPS[app]?.includes(k) || LEFT[app]?.includes(k),
        `${app}: is ${k} copied? Add it to KEEPS or to LEFT in desk/copy.js`,
      );
  }
  for (const k of Object.keys(KEEPS)) assert.ok(TYPE_ICONS[k], `${k} isn't a kind of card`);
  for (const [app, fields] of Object.entries(LEFT))
    for (const k of fields) assert.ok(!KEEPS[app]?.includes(k), `${app}: ${k} is both copied and not`);
});

test('a copy has the settings and is off: nothing runs by itself, and nothing it was allowed comes along', () => {
  const l = migrate({
    v: 42,
    camera: { x: 0, y: 0, scale: 1 },
    cables: [],
    deck: [],
    panes: [
      pane('t', 'timer', { every: 5, on: true, colour: 'gold', edge: 'id' }),
      pane('a', 'ai', {
        who: 'openai',
        model: 'm',
        alone: true,
        rounds: 90,
        pinned: true,
        wait: true,
        title: 'Say it',
      }),
      pane('k', 'key', { service: 'openai', key: 'key-1' }),
      pane('h', 'hook', { on: true }),
      pane('w', 'slider', { value: 0.3 }),
    ],
  });
  const c = copyOf(l, ['t', 'a', 'k', 'h', 'w'], newId),
    by = Object.fromEntries(c.panes.map((p) => [c.from.get(p.id).id, p]));
  assert.deepEqual([by.t.every, by.t.on, by.t.colour, by.t.edge], [5, undefined, 'gold', 'id']);
  assert.deepEqual(
    [by.a.who, by.a.model, by.a.title, by.a.wait, by.a.alone, by.a.rounds, by.a.pinned],
    ['openai', 'm', 'Say it', true, undefined, undefined, undefined],
  );
  assert.deepEqual([by.k.service, by.k.key, by.h.on, by.w.value], ['openai', undefined, undefined, 0.3]);
  assert.equal(new Set([...c.panes, ...l.panes].map((p) => p.id)).size, 10);
  assert.equal(copyOf(l, ['gone'], newId), null);
});

test('cords between the cards come along, and cords to others don’t', () => {
  const l = migrate({
    v: 42,
    camera: { x: 0, y: 0, scale: 1 },
    deck: [],
    panes: [pane('a', 'ai'), pane('b', 'ai'), pane('c', 'ai')],
    cables: [cord('a', 'answer', 'b', 'text'), cord('b', 'answer', 'c', 'text')],
  });
  const c = copyOf(l, ['a', 'b'], newId),
    was = (id) => c.from.get(id).id;
  assert.deepEqual(
    c.cables.map((x) => [was(x.from), x.out, was(x.to), x.in]),
    [['a', 'answer', 'b', 'text']],
  );
  assert.equal(l.cables.length, 2);
});

test('a stack comes with all in it, one in another too, and shows the same ports', () => {
  const l = migrate({
    v: 42,
    camera: { x: 0, y: 0, scale: 1 },
    deck: [],
    panes: [
      pane('f', 'folder', { title: 'Mine' }),
      pane('g', 'folder', { folder: 'f' }),
      pane('a', 'ai', { folder: 'f' }),
      pane('b', 'ai', { folder: 'g' }),
      pane('c', 'ai', { folder: 'g' }),
      pane('z', 'ai'),
    ],
    cables: [cord('a', 'answer', 'b', 'text'), cord('b', 'answer', 'c', 'text'), cord('a', 'answer', 'z', 'text')],
  });
  const c = copyOf(l, ['f'], newId),
    id = (old) => [...c.from].find(([, p]) => p.id === old)[0],
    of = (old) => c.panes.find((p) => p.id === id(old));
  assert.equal(c.panes.length, 5);
  assert.deepEqual(c.tops, [id('f')]);
  assert.deepEqual([of('g').folder, of('b').folder, of('f').title], [id('f'), id('g'), 'Mine']);
  assert.equal(c.cables.length, 2);
  const out = (layout, f) => facesOf(layout, f).out.filter((x) => x.shown).length;
  assert.equal(out({ panes: c.panes, cables: c.cables }, id('f')), out(l, 'f'));
  // A card in a stack, copied by itself, isn't in one until the page says so.
  assert.equal(copyOf(l, ['a'], newId).panes[0].folder, undefined);
});

test('a prompt, a patch and rows are copied; answers and runs stay', () => {
  const a = boot();
  a.put((l) =>
    l.panes.push(
      pane('ask', 'ai', { title: 'Say it' }),
      pane('t', 'records', { title: 'Seeds' }),
      pane('e', 'records'),
    ),
  );
  a.ai.save(E, 'ask', { ask: 'Say it short' });
  a.db.prepare("UPDATE desk_ai SET answer = 'OLD ANSWER' WHERE card = 'ask'").run();
  const col = a.records.read(E, 't').columns[0].id,
    row = (card, id, text) => {
      const r = good(a.records.change(E, card, { changes: [{ put: id, vals: { [col]: text }, fresh: true }] }));
      assert.deepEqual(r.no, []);
    };
  row('t', 'r-basil00', 'Basil');
  row('t', 'r-dill000', 'Dill');
  const r = good(a.copies.copy(E, { board: 'desk', cards: ['ask', 't', 'e'] })),
    ask = newOf(r, 'ask'),
    t = newOf(r, 't');
  assert.equal(a.ai.asks(E).get(ask), 'Say it short');
  assert.equal(a.db.prepare('SELECT answer FROM desk_ai WHERE card = ?').get(ask).answer || '', '');
  a.put((l) => l.panes.push(...r.panes));
  assert.deepEqual(
    a.records.read(E, t).rows.map((x) => x.vals[col]),
    ['Basil', 'Dill'],
  );
  // Two tables from here on.
  row(t, 'r-mint000', 'Mint');
  assert.deepEqual([a.records.read(E, 't').rows.length, a.records.read(E, t).rows.length], [2, 3]);
});

test('a custom card’s copy has what it saved, and is as private as the card is', () => {
  const a = boot(),
    art = a.made.tool(E, 'artifact_make', {
      name: 'Count',
      about: 'Counts',
      code: CODE,
      inlets: [{ name: 'text', type: 'text', label: 'Text' }],
      outlets: [],
      icon: 'chart',
      colour: 'gold',
      place: false,
    }).artifact;
  a.put((l) =>
    l.panes.push(
      pane('m', 'made', {
        made: art,
        title: 'Count',
        ports: { in: [{ name: 'text', type: 'text', label: 'Text' }], out: [] },
      }),
      pane('f', 'feedback'),
      pane('o', 'made', {
        made: art,
        title: 'Count',
        ports: { in: [{ name: 'text', type: 'text', label: 'Text' }], out: [] },
      }),
    ),
  );
  a.db.prepare("INSERT INTO desk_private (email, card) VALUES (?, 'm')").run(E);
  good(a.made.keep(E, 'm', { state: '{"n":7}' }));
  const r = good(a.copies.copy(E, { board: 'desk', cards: ['m', 'o'] })),
    m = newOf(r, 'm');
  assert.deepEqual(a.made.card(E, m).state, { n: 7 });
  a.put((l) => l.panes.push(...r.panes));
  const kept = a.desk.privateCards(E);
  assert.ok(kept.has(m), 'the copy is kept from agents too');
  assert.ok(!kept.has(newOf(r, 'o')));
});

test('a copy of a sensitive card is sensitive too, and locked', () => {
  const a = boot();
  a.put((l) => l.panes.push(pane('s', 'ai', { title: 'Mine' }), pane('o', 'ai')));
  a.ai.save(E, 's', { ask: 'Mine' });
  a.desk.locks.set(E, ['s'], true);
  a.desk.locks.setLive(E, ['s'], true);
  const r = good(a.copies.copy(E, { board: 'desk', cards: ['s', 'o'] })),
    s = newOf(r, 's');
  assert.deepEqual([r.marked, a.desk.locks.list(E).sort()], [[s], ['s', s].sort()]);
  assert.ok(a.desk.locks.marked(E).has(s), 'and Live');
  a.put((l) => l.panes.push(...r.panes)); // it may be placed without a check
  assert.equal(a.ai.asks(E).get(s), 'Mine');
  const b = a.desk.list(E).find((x) => x.id === 'desk');
  b.layout.panes.find((p) => p.id === s).who = 'openai';
  assert.equal(a.desk.put(E, 'desk', b).status, 423, 'changing it is refused without one');
});

test('pasted on another board, a card keeps its AI and leads to nothing that stays', () => {
  const a = boot();
  a.put((l) => {
    l.panes.push(pane('q', 'ai'), pane('go', 'act', { does: 'card', goes: 'q' }), pane('own', 'ai', { who: 'openai' }));
  });
  const other = good(a.desk.put(E, 'other', { name: 'Other', position: 2, layout: { v: 42, panes: [], cables: [] } })),
    b = a.desk.list(E).find((x) => x.id === 'desk');
  good(a.desk.setAi(E, 'desk', { ...b, ai: { words: { who: 'client', model: 'mac/qwen' } } }, 'usual-1'));
  const of = (r, id) => r.panes.find((p) => p.id === newOf(r, id)),
    ask = (cards, to) => a.copies.copy(E, { board: 'desk', cards, to });
  const far = good(ask(['q', 'go', 'own'], 'other'));
  assert.deepEqual([of(far, 'q').who, of(far, 'q').model, of(far, 'own').who], ['client', 'mac/qwen', 'openai']);
  assert.equal(of(far, 'go').goes, newOf(far, 'q'), 'the card it goes to came along');
  assert.equal(of(good(ask(['go'], 'other')), 'go').goes, undefined);
  const near = good(ask(['q', 'go'], 'desk'));
  assert.equal(of(near, 'q').who, undefined, 'on its own board it goes on following');
  assert.equal(of(good(ask(['go'], 'desk')), 'go').goes, 'q');
  assert.equal(ask(['q'], 'nope').status, 404);
  assert.equal(other.board.id, 'other');
});

test('what can’t be put on another board', () => {
  const boards = [
      { id: 'a', layout: { panes: [pane('f', 'folder', { board: 'b' })] } },
      { id: 'b', layout: { panes: [] } },
    ],
    trust = pane('t', 'system', { shows: 'trust' });
  assert.match(noPlace(boards, 'b', [pane('f', 'folder', { board: 'a' })]), /inside/);
  assert.match(noPlace(boards, 'b', [pane('f', 'folder', { board: 'b' })]), /that board/);
  assert.match(noPlace(boards, 'b', [trust]), /System board/);
  assert.equal(noPlace(boards, 'system', [trust]), '');
  assert.equal(noPlace(boards, 'b', [pane('n', 'note')]), '');
});

test('only cards of that board, and of that person', () => {
  const a = boot();
  a.put((l) => l.panes.push(pane('s', 'slider')));
  assert.equal(a.copies.copy('friend@example.com', { board: 'desk', cards: ['s'] }).status, 404);
  assert.equal(a.copies.copy(E, { board: 'nope', cards: ['s'] }).status, 404);
  assert.equal(a.copies.copy(E, { board: 'desk', cards: [] }).status, 404);
  assert.equal(a.copies.copy(E, { board: 'desk', cards: 's' }).status, 404);
  assert.equal(a.copies.copy(E, null).status, 404);
  assert.equal(
    a.desk
      .list(E)
      .find((b) => b.id === 'desk')
      .layout.panes.filter((p) => p.app === 'slider').length,
    1,
    'the page places them',
  );
});

test('the open board copies cards in the browser, with their prompts', async () => {
  const kept = new Map(),
    local = makeLocal({
      storage: {
        getItem: (k) => kept.get(k) ?? null,
        setItem: (k, v) => kept.set(k, v),
        removeItem: (k) => kept.delete(k),
      },
    });
  const state = await (await local('/desk/api/state')).json(),
    b = state.boards[0];
  b.layout.panes.push(pane('q', 'ai', { title: 'Hm', pinned: true }));
  assert.equal(
    (
      await local(`/desk/api/boards/${b.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: b.name, position: b.position, version: b.version, layout: b.layout }),
      })
    ).status,
    200,
  );
  const r = await (
    await local('/desk/api/copy', { method: 'POST', body: JSON.stringify({ board: b.id, cards: ['q'] }) })
  ).json();
  assert.equal(r.panes.length, 1);
  assert.notEqual(r.panes[0].id, 'q');
  assert.equal(r.from[r.panes[0].id], 'q');
  assert.equal(r.panes[0].pinned, undefined);
});

test('the server and the page both know the rules', () => {
  assert.match(
    fs.readFileSync(new URL('../../src/boards/copies.js', import.meta.url), 'utf8'),
    /desk\/boards\/copy\.js'/,
  );
});
