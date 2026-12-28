// Frozen cards: a picture stays, and nothing in them runs (desk/cards/frozen-rules.js, desk/cards/frozen.js, src/cards/frozen.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeFrozen, MOST } from '../../src/cards/frozen.js';
import { FROZEN, awake, hangOn } from '../../desk/cards/frozen-rules.js';
import { dayOf, makeFrozen as makeFaces, safeStill } from '../../desk/cards/frozen.js';
import { flowing, idleIn } from '../../desk/boards/layers.js';
import { difference, inWords } from '../../desk/boards/undo.js';
import { keepLook, LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';

const me = 'fran@example.com',
  at = 1_790_000_000_000,
  pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 300, h: 240, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });
const ids = (l) => l.panes.map((p) => p.id);
const PNG = Buffer.concat([
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
  Buffer.alloc(80),
]); // a real one is never this small
/** A saved board with these cards. */
function begin(panes, cables = []) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db });
  desk.list(me);
  const put = (panes, cables = []) => {
    const b = desk.list(me)[0];
    b.layout.panes = panes;
    b.layout.deck = panes.map((p) => p.id);
    b.layout.cables = cables;
    const r = desk.put(me, b.id, b);
    assert.equal(r.status, 200, JSON.stringify(r));
  };
  put(panes, cables);
  return { db, desk, put, board: desk.list(me)[0].id, panes: () => desk.list(me)[0].layout.panes };
}

test('when it was frozen is kept, on a card and not on a stack, and only as a time', () => {
  const l = begin([
    pane('a', 'wave', { frozen: at }),
    pane('b', 'wave', { frozen: 'yes' }),
    pane('c', 'wave', { frozen: -4 }),
    pane('f', 'folder', { frozen: at }),
    pane('in', 'wave', { folder: 'f' }),
  ]).panes();
  assert.deepEqual(
    l.map((p) => p.frozen),
    [at, undefined, undefined, undefined, undefined],
  );
  assert.equal(
    migrate({
      v: LAYOUT_VERSION,
      camera: { x: 0, y: 0, scale: 1 },
      panes: [pane('a', 'wave', { frozen: at })],
      cables: [],
    }).panes[0].frozen,
    at,
  );
});

test('a page from before frozen cards doesn’t start one by saving the board', () => {
  const stored = { v: LAYOUT_VERSION, panes: [pane('a', 'wave', { frozen: at }), pane('b', 'wave')], cables: [] },
    sent = (v) => ({ v, panes: [pane('a', 'wave', { x: 40 }), pane('b', 'wave')], cables: [] });
  assert.deepEqual(
    keepLook(sent(59), stored).panes.map((p) => p.frozen),
    [at, undefined],
  );
  assert.equal(keepLook(sent(60), stored).panes[0].frozen, undefined, 'a newer page left it out on purpose');
});

test('its cords carry nothing, and the others go on', () => {
  const l = {
    panes: [pane('a', 'wave'), pane('b', 'range', { frozen: at }), pane('c', 'scope'), pane('d', 'scope')],
    cables: [cord('a', 'level', 'b', 'level'), cord('b', 'level', 'c', 'level'), cord('a', 'level', 'd', 'level')],
  };
  assert.deepEqual(ids(flowing(l)), ['a', 'c', 'd']);
  assert.deepEqual(flowing(l).cables, [l.cables[2]]);
  assert.deepEqual([...idleIn(l)], l.cables.slice(0, 2));
  delete l.panes[1].frozen;
  assert.deepEqual([flowing(l).cables.length, idleIn(l).size], [3, 0], 'the same layout, unfrozen');
});

test('who gets nothing is named: those plugged in after it, and none that are frozen too', () => {
  const l = {
    panes: [pane('a', 'wave'), pane('b', 'range'), pane('c', 'scope'), pane('d', 'scope', { frozen: at })],
    cables: [cord('a', 'level', 'b', 'level'), cord('b', 'level', 'c', 'level'), cord('a', 'level', 'd', 'level')],
  };
  assert.deepEqual(hangOn(l, ['a']), ['b']);
  assert.deepEqual(hangOn(l, ['a', 'b']), ['c']);
  assert.deepEqual(hangOn(l, ['c']), []);
});

test('on the server a frozen card is off and unplugged, and what’s saved isn’t touched', () => {
  const l = {
      panes: [pane('t', 'timer', { on: true, frozen: at }), pane('a', 'ai')],
      cables: [cord('t', 'trigger', 'a', 'run')],
    },
    r = awake(l);
  assert.deepEqual([r.panes[0].on, r.cables.length, l.panes[0].on, l.cables.length], [undefined, 0, true, 1]);
  const plain = { panes: [pane('a', 'ai')], cables: [] };
  assert.equal(awake(plain), plain);
});

test('a frozen AI card asks nobody, and a frozen timer starts nothing until it’s unfrozen', async () => {
  const asked = [],
    clock = { at: Date.parse('2026-12-25T12:00:00Z') },
    cables = [cord('t', 'trigger', 'a', 'run')],
    cards = (t, a) => [pane('t', 'timer', { on: true, every: 5, ...t }), pane('a', 'ai', a)];
  const b = begin(cards({ frozen: at }, {}), cables),
    ai = makeAi({
      db: b.db,
      desk: b.desk,
      keyFor: () => 'k',
      readNote: async () => null,
      now: () => clock.at,
      fetchImpl: async () => {
        asked.push(1);
        return new Response('{}', { status: 400 });
      },
      pause: async () => {},
    });
  const wait = () => new Promise((go) => setTimeout(go, 20)),
    pass = async () => {
      for (let i = 0; i < 3; i++) {
        clock.at += 6 * 60_000;
        await ai.tick();
        await wait();
      }
    };
  ai.save(me, 'a', { ask: 'Say hello' });
  await pass();
  assert.equal(asked.length, 0, 'the timer is frozen');
  b.put(cards({}, { frozen: at }), cables);
  await pass();
  assert.equal(asked.length, 0, 'the AI card is frozen');
  const r = await ai.run(me, b.board, 'a');
  assert.deepEqual([r.status, r.error], [409, FROZEN]);
  b.put(cards({}, {}), cables);
  await pass();
  assert.ok(asked.length > 0, 'both run again');
});

test('an agent sees that a card is frozen, and can’t use it', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count }),
    uses = makeUses({ db, desk, made, records, limits: { hold: 60, answer: 150 } });
  desk.list(me);
  const text = (name) => ({ name, type: 'text', label: name }),
    { card } = made.tool(me, 'artifact_make', {
      name: 'Tides',
      code: '<p></p>',
      inlets: [text('place')],
      outlets: [text('tide')],
      board: 'desk',
    });
  const s = uses.state(me, 'desk').tools[card];
  uses.set(me, card, { on: true, name: s.name, about: s.about, seen: s.stamp });
  const b = desk.list(me).find((x) => x.layout.panes.some((p) => p.id === card));
  b.layout.panes.find((p) => p.id === card).frozen = at;
  assert.equal(desk.put(me, b.id, b).status, 200);
  const [tool] = (await uses.tool(me, 'card_tools')).cards;
  assert.match(tool.frozen, /froze/);
  assert.match(
    JSON.stringify(
      await uses.tool(me, 'card_use', { card, inputs: { place: 'Lima' } }).catch((e) => ({ error: e.message })),
    ),
    /froze this card/,
  );
  assert.match(JSON.stringify(made.tool(me, 'board_get', { board: b.id })), /Fran froze this card/);
});

test('its picture is kept in pieces, for its owner and that freezing only', () => {
  const b = begin([pane('a', 'wave', { frozen: at })]),
    f = makeFrozen({ db: b.db, desk: b.desk }),
    half = 40;
  assert.equal(f.put(me, 'a', at, 0, PNG.length, PNG.subarray(0, half)).status, 200);
  assert.equal(f.get(me, 'a', at), null, 'not before it’s whole');
  assert.equal(f.put(me, 'a', at, half, PNG.length, PNG.subarray(half)).done, true);
  assert.deepEqual([f.get(me, 'a', at).kind, f.get(me, 'a', at).bytes.equals(PNG)], ['image/png', true]);
  assert.equal(f.get(me, 'a', at + 1), null);
  assert.equal(f.get('someone@example.com', 'a', at), null);
  f.copy(me, 'a', 'twin');
  assert.ok(f.get(me, 'twin', at));
  assert.equal(f.put(me, 'gone', at, 0, PNG.length, PNG).status, 404, 'a card that isn’t hers');
  assert.equal(f.put(me, 'a', at, 0, MOST + 1, PNG).status, 413);
  assert.equal(f.put(me, 'a', at, 9, PNG.length, PNG.subarray(9)).status, 409, 'a piece out of turn');
  const page = Buffer.from(`<html><script>alert(1)</script>${' '.repeat(200)}</html>`);
  assert.equal(f.put(me, 'a', at, 0, page.length, page).status, 400);
  assert.equal(
    makeFrozen({ db: b.db, desk: b.desk, noRoom: () => 'Full.' }).put(me, 'a', at, 0, PNG.length, PNG).status,
    409,
  );
});

test('a drawing never goes out as an SVG, which could run a script', () => {
  const b = begin([pane('a', 'wave', { frozen: at })]),
    f = makeFrozen({ db: b.db, desk: b.desk }),
    svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(120)}<script>alert(1)</script></svg>`);
  assert.equal(f.put(me, 'a', at, 0, svg.length, svg).done, true);
  assert.equal(f.get(me, 'a', at).kind, 'text/plain; charset=utf-8');
});

test('a drawing isn’t kept for a custom card', () => {
  const b = begin([]),
    made = makeMade({ db: b.db, desk: b.desk }),
    { card } = made.tool(me, 'artifact_make', {
      name: 'Tides',
      code: '<p></p>',
      inlets: [],
      outlets: [],
      board: 'desk',
    });
  const f = makeFrozen({ db: b.db, desk: b.desk }),
    svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(120)}</svg>`);
  assert.equal(f.put(me, card, at, 0, svg.length, svg).status, 400);
  assert.equal(f.get(me, card, at), null);
  assert.equal(f.put(me, card, at, 0, PNG.length, PNG).done, true);
  const wide = Buffer.from(PNG);
  wide.writeUInt32BE(4097, 16);
  assert.equal(f.put(me, card, at, 0, wide.length, wide).status, 400, 'wider than the desk makes one');
});

/** A frozen card's face, against a stand-in for the page: what's fetched, and the picture it shows. */
async function face(p, { type = 'text/plain; charset=utf-8', text = '', plain = false, wide = 300 } = {}) {
  const asked = [],
    made = [],
    el = (tag, props, ...kids) => {
      const n = {
        tag,
        ...props,
        kids,
        src: '',
        naturalWidth: wide,
        naturalHeight: 200,
        replaceWith(x) {
          this.now = x;
        },
      };
      made.push(n);
      return n;
    };
  const ask = async (a) => {
    asked.push(a);
    return { ok: true, headers: new Headers({ 'content-type': type }), text: async () => text, body: null };
  };
  const root = makeFaces(
    { el, icon: (name) => ({ name }) },
    { iconFor: () => 'wave', sealed: () => '', kept: () => true, unfreeze: () => {}, plain: () => plain, ask },
  ).view(p);
  await new Promise((go) => setTimeout(go, 10));
  const img = made.find((n) => n.tag === 'img');
  img?.onload();
  return { asked: asked.length, src: img?.src || '', shown: !!root.kids[0].now };
}
test('in safe mode a frozen card shows its icon and fetches nothing', async () => {
  const p = pane('a', 'wave', { frozen: at });
  assert.deepEqual(await face(p, { type: 'image/png', plain: true }), { asked: 0, src: '', shown: false });
  assert.deepEqual(await face(p, { type: 'image/png' }), { asked: 1, src: `/desk/api/frozen/a?at=${at}`, shown: true });
  assert.equal((await face(p, { type: 'image/png', wide: 5000 })).shown, false, 'too wide to show');
});
test('a drawing that’s kept all the same is shown for the desk’s own card, and not for a custom one', async () => {
  const text = '<svg xmlns="x"></svg>';
  assert.match((await face(pane('a', 'wave', { frozen: at }), { text })).src, /^data:image\/svg/);
  assert.equal((await face(pane('a', 'made', { frozen: at }), { text })).src, '');
});

test('the picture goes once the card runs again or is gone', () => {
  const b = begin([pane('a', 'wave', { frozen: at }), pane('b', 'wave', { frozen: at })]),
    f = makeFrozen({ db: b.db, desk: b.desk });
  for (const id of ['a', 'b']) f.put(me, id, at, 0, PNG.length, PNG);
  f.tidyAll();
  assert.ok(f.get(me, 'a', at) && f.get(me, 'b', at));
  b.put([pane('a', 'wave'), pane('b', 'wave', { frozen: at })]);
  f.tidyAll();
  assert.equal(f.get(me, 'a', at), null);
  assert.ok(f.get(me, 'b', at));
});

test('what a custom card answers is taken only as a picture', () => {
  const ok = 'data:image/webp;base64,UklGRt4=';
  assert.equal(safeStill(ok), ok);
  const svg = '<svg xmlns="x"></svg>';
  assert.equal(safeStill(svg), '', 'a short drawing can take for ever to show');
  assert.equal(safeStill(svg, true), svg, 'the desk’s own');
  for (const x of [
    'https://example.com/x.png',
    'data:text/html,<p>',
    'data:image/svg+xml,<svg>',
    `${ok}" onerror="x`,
    '<svg x></svg><script>',
    7,
    null,
    { toString: () => ok },
    `data:image/png;base64,${'A'.repeat(3e6)}`,
  ])
    assert.equal(safeStill(x), '');
});

test('the words: the day it was frozen, and the step in the history', () => {
  const now = new Date(2026, 11, 25, 15);
  assert.equal(dayOf(new Date(2026, 11, 25, 9).getTime(), now), 'today');
  assert.match(dayOf(new Date(2026, 10, 3).getTime(), now), /3/);
  assert.match(dayOf(new Date(2025, 10, 3).getTime(), now), /2025/);
  const l = (more) => ({
    layout: {
      v: LAYOUT_VERSION,
      camera: { x: 0, y: 0, scale: 1 },
      deck: ['a'],
      panes: [pane('a', 'wave', more)],
      cables: [],
    },
  });
  assert.match(
    inWords(difference(l({}), l({ frozen: at })), () => 'Wave'),
    /^froze /,
  );
  assert.match(
    inWords(difference(l({ frozen: at }), l({})), () => 'Wave'),
    /^unfroze /,
  );
});
