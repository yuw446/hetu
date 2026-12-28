// The Picture boxes card (desk/cards/places-rules.js, src/agents/ai-places.js): what's kept of its boxes, and what a picture maker is told of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { makePictures } from '../../src/cards/pictures.js';
import { setsOf } from '../../src/custom/kinds.js';
import { copyOf } from '../../desk/boards/copy.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { refusal } from '../../desk/cords/patch.js';
import { MOST_BOXES, boxOf, doing, forMaker, inWords, placesOf } from '../../desk/cards/places-rules.js';
import { isCrowded } from '../../desk/cards/places-rules.js';
import { tagPlaces } from '../../desk/cards/places-tags.js';

const E = 'fran@example.com';
const jpeg = (n = 0) => {
  const b = Buffer.alloc(200, n);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 4, 0, 4, 0]);
  return b;
};
const whole = async (body) => {
  if (typeof body === 'string') return body;
  const all = [];
  for await (const x of body) all.push(x);
  return Buffer.concat(all).toString();
};
const gemini = (b) =>
  Response.json({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'image', data: b.toString('base64') }] }],
    usage: { total_input_tokens: 1, total_output_tokens: 1 },
  });
const cord = (from, to) => ({ from, out: 'image', to, in: 'image' });
const BOXES = [
  { box: [100, 100, 300, 300], name: 'Moon', what: 'stays', was: [100, 700, 300, 900] },
  { box: [400, 500, 900, 700], name: 'Tree', what: 'goes' },
  { box: [100, 400, 500, 600], name: 'Umbrella', words: 'Open', what: 'from', from: 'two' },
  { box: [800, 0, 950, 400], words: 'Small white letters' },
];

/** Two pictures into a Picture boxes card, and that into a Picture card by this maker. jobs: what the person's own computer was asked, sent: what Google was. */
function boot(t, made, boxes = BOXES, more = {}) {
  const db = new DatabaseSync(':memory:'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'places-')),
    desk = makeDesk({ db }),
    pictures = makePictures({ db, dir }),
    sent = [],
    jobs = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const panes = [
    { id: 'one', app: 'paint', title: 'Night', frame: 'wide' },
    { id: 'two', app: 'paint', title: 'Umbrella' },
    { id: 'bx', app: 'places', boxes, behind: 'one', ...more },
    { id: 'new', app: 'paint', ...made },
  ];
  const put = (change = (p) => p) => {
    const [b] = desk.list(E),
      r = desk.put(E, 'desk', {
        name: 'Desk',
        version: b.version,
        layout: {
          v: LAYOUT_VERSION,
          panes: panes.map((p, i) => ({ x: i * 700, y: 0, w: 624, h: 432, ...change(p) })),
          cables: [cord('one', 'bx'), cord('two', 'bx'), cord('bx', 'new')],
        },
      });
    assert.equal(r.status, 200, r.error);
  };
  put();
  const ai = makeAi({
    db,
    desk,
    pictures,
    keyFor: (_, s) => `${s}-key`,
    pause: async () => {},
    waitPicture: 20,
    readNote: async () => null,
    clients: {
      list: (_, engine) =>
        engine === 'picture' ? [{ id: 'pc/f3', name: 'FLUX.3', sees: true, on: true, joins: 6, boxes: true }] : [],
      waitsFor: () => '',
      ask: async (_, id, request) => {
        jobs.push(request);
        return { text: jpeg(5).toString('base64'), tokens: { in: 0, out: 0 }, by: 'FLUX.3' };
      },
    },
    fetchImpl: async (url, o) => {
      sent.push(await whole(o.body));
      return gemini(jpeg(9));
    },
  });
  for (const [i, id] of ['one', 'two'].entries()) {
    const picture = pictures.add(E, id, jpeg(i + 1));
    ai.save(E, id, { ask: 'x' });
    db.prepare('UPDATE desk_ai SET answer = ?, answered_at = ? WHERE card = ?').run(picture, Date.now(), id);
  }
  const go = async (again = null) => {
    const s = ai.run(E, 'desk', 'new', 'you', '', again);
    assert.equal(s.status, 200, s.error);
    for (let i = 0; i < 400; i++) {
      await new Promise((x) => setTimeout(x, 2));
      const { cards } = ai.state(E, 'desk');
      if (cards.every((c) => c.state === 'idle')) return cards.find((c) => c.card === 'new');
    }
    throw new Error('never settled');
  };
  return { ai, desk, go, jobs, put, sent };
}

test('a board keeps boxes as they are drawn, and nothing that isn’t one', () => {
  assert.deepEqual(boxOf([-5, 10.4, 500, 2000]), [0, 10, 500, 1000]);
  for (const bad of [[0, 0, 5, 500], [500, 0, 100, 500], [0, 0, 500], ['0', 0, 500, 500], null])
    assert.equal(boxOf(bad), null);
  const at = [0, 0, 500, 500];
  assert.deepEqual(
    placesOf({
      app: 'places',
      frame: 'round',
      behind: '../x',
      boxes: [{ box: at, name: 'A<b>', what: 'eats', from: 'one', was: at, extra: 1 }, { box: 'no' }, null],
    }),
    { boxes: [{ box: at, name: 'A b ' }] },
  );
  assert.equal(placesOf({ app: 'places', boxes: Array(20).fill({ box: at }) }).boxes.length, MOST_BOXES);
  assert.deepEqual(placesOf({ app: 'paint', boxes: [{ box: at }] }), {});
  const pane = { id: 'bx', app: 'places', x: 0, y: 0, w: 624, h: 432, boxes: BOXES, behind: 'one', frame: 'tall' },
    kept = migrate({ v: LAYOUT_VERSION, panes: [pane], deck: ['bx'], cables: [] }).panes[0];
  assert.deepEqual([kept.boxes, kept.behind, kept.frame], [BOXES, 'one', 'tall']);
});

test('a page from before it can’t lose the card’s boxes or cords', () => {
  const panes = [
      { id: 'one', app: 'paint' },
      { id: 'bx', app: 'places', boxes: BOXES, behind: 'one' },
    ].map((p) => ({ x: 0, y: 0, w: 336, h: 336, ...p })),
    stored = migrate({ v: LAYOUT_VERSION, panes, cables: [{ ...cord('one', 'bx'), as: 'Sky' }] }),
    old = { v: 73, panes: panes.map(({ boxes: _b, behind: _h, ...p }) => p), cables: [] },
    now = migrate(keepLook(old, stored));
  assert.deepEqual(now.panes[1].boxes, BOXES);
  assert.equal(now.cables[0].as, 'Sky');
  const closed = migrate(keepLook({ ...old, panes: [old.panes[0]] }, stored));
  assert.deepEqual([closed.panes.length, closed.cables.length], [1, 0], 'a card closed there stays closed');
});

test('a copy with its pictures points to the new ones, and one by itself to those it had', () => {
  const layout = migrate({
    v: LAYOUT_VERSION,
    panes: [
      { id: 'one', app: 'paint', x: 0, y: 0, w: 336, h: 336 },
      { id: 'two', app: 'paint', x: 400, y: 0, w: 336, h: 336 },
      { id: 'bx', app: 'places', x: 800, y: 0, w: 624, h: 432, boxes: BOXES, behind: 'one' },
    ],
    cables: [cord('one', 'bx'), cord('two', 'bx')],
  });
  let n = 0;
  const { panes } = copyOf(layout, ['one', 'two', 'bx'], () => `n-${++n}`),
    of = (app) => panes.filter((p) => p.app === app),
    [bx] = of('places');
  assert.equal(bx.behind, of('paint')[0].id);
  assert.equal(bx.boxes[2].from, of('paint')[1].id);
});

test('its pictures and boxes go only into a Picture card, one boxes card for each', () => {
  const panes = [
      ['bx', 'places'],
      ['b2', 'places'],
      ['p', 'paint'],
      ['s', 'ai'],
      ['n', 'note'],
      ['st', 'style'],
    ].map(([id, app]) => ({ id, app, x: 0, y: 0, w: 336, h: 336 })),
    no = (c, cables = []) => refusal({ panes, cables }, c);
  assert.equal(no(cord('bx', 'p')), '');
  assert.ok(no(cord('bx', 's')), 'not to a card that would only look at it');
  assert.ok(no(cord('b2', 'p'), [cord('bx', 'p')]), 'not a second one');
  assert.ok(no(cord('bx', 'b2')), 'not one into another');
  assert.match(no(cord('st', 'bx')), /straight into the Picture card/, 'a Style card gives several by one cord');
  assert.equal(no(cord('st', 'p'), [cord('bx', 'p')]), '', 'and may stand beside the boxes');
  assert.equal(no({ from: 'bx', out: 'text', to: 's', in: 'text' }), '');
});

test('in words it says where each thing is, by the picture it’s on', () => {
  const p = { app: 'places', boxes: BOXES, behind: 'one' },
    said = inWords(p, ['one', 'two'], (id) => ({ two: 'Umbrella' })[id]).split('\n');
  assert.deepEqual(said.slice(1), [
    '- Move Moon, now from 70% to 90% across and 10% to 30% down, to from 10% to 30% across and 10% to 30% down.',
    '- Take out Tree, now from 50% to 70% across and 40% to 90% down.',
    '- Umbrella: Open (from the picture “Umbrella”), from 40% to 60% across and 10% to 50% down.',
    '- Small white letters, from 0% to 40% across and 80% to 95% down.',
  ]);
  assert.doesNotMatch(
    inWords({ ...p, behind: 'none' }, ['one', 'two']),
    /Move|Take out/,
    'on an empty frame all of it is new',
  );
  assert.equal(inWords({ app: 'places' }), '');
  assert.deepEqual(BOXES.map(doing), ['moves', 'goes', 'from', 'new']);
});

test('a maker that takes boxes gets them as numbers, with which picture each is in, and its words stay as they were', async (t) => {
  const b = boot(t, { who: 'client', model: 'pc/f3' });
  b.ai.save(E, 'new', { ask: 'A calm night' });
  const c = await b.go();
  assert.equal(c.problem, '');
  const [job] = b.jobs;
  assert.deepEqual(job.boxes, [
    { name: 'Moon', what: 'moves', box: [100, 100, 300, 300], was: [100, 700, 300, 900], from: 1, words: '' },
    { name: 'Tree', what: 'goes', box: [400, 500, 900, 700], from: 1, words: '' },
    { name: 'Umbrella', what: 'from', box: [100, 400, 500, 600], from: 2, words: 'Open' },
    { name: 'Small white letters', what: 'new', box: [800, 0, 950, 400], words: '' },
  ]);
  assert.equal(job.images.length, 2);
  assert.ok(job.width > job.height, 'the shape is that of the picture they were drawn on');
  assert.match(job.prompt, /A calm night/);
  assert.doesNotMatch(job.prompt, /across/);
});

test('any other maker gets them in words, and boxes alone are enough to go by', async (t) => {
  const b = boot(t, {});
  assert.equal((await b.go()).problem, '');
  assert.match(b.sent[0], /Take out Tree, now from 50% to 70% across/);
  assert.doesNotMatch(b.sent[0], /"boxes"/);
  const none = boot(t, {}, []);
  assert.match(none.ai.run(E, 'desk', 'new', 'you').error || (await none.go()).problem, /Write what to show/);
});

test('a run done over keeps the boxes it had', async (t) => {
  const b = boot(t, { who: 'client', model: 'pc/f3' });
  b.ai.save(E, 'new', { ask: 'A calm night' });
  await b.go();
  const [run] = b.ai.history(E, 'new');
  b.put((p) => (p.id === 'bx' ? { ...p, boxes: [BOXES[3]] } : p));
  await b.go(run.id);
  assert.deepEqual(b.jobs[1].boxes, b.jobs[0].boxes);
  await b.go();
  assert.equal(b.jobs[2].boxes.length, 1);
});

test('without the picture a thing was in, its box is a place for something new', () => {
  const p = { app: 'places', boxes: BOXES, behind: 'one' };
  assert.deepEqual(
    forMaker(p, ['two'], []).map((x) => [x.what, x.from]),
    [
      ['new', undefined],
      ['new', undefined],
      ['from', 1],
      ['new', undefined],
    ],
  );
});

test('a box without a name goes by the start of its words, never by its number', () => {
  const box = [0, 0, 500, 500];
  assert.deepEqual(
    forMaker({ app: 'places', boxes: [{ box, words: 'x'.repeat(50) }, { box }] }, []).map((x) => x.name),
    ['x'.repeat(40), 'something'],
  );
});

test('an agent may draw boxes, and is told what one is when it gets one wrong', () => {
  const boxes = [{ box: [0, 0, 500, 500], name: 'Moon' }];
  assert.deepEqual(setsOf('places', { boxes, frame: 'wide' }), { set: { boxes, frame: 'wide' } });
  for (const bad of [[{ box: [0, 0, 5, 5] }], [{ box: [0, 0, 500, 500], what: 'eats' }], {}, 'x'])
    assert.match(setsOf('places', { boxes: bad }).why, /top, left, bottom, right/);
});

test('an agent reads the boxes, but not on a card that a Records card’s rows reach', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    [b] = desk.list(E),
    pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 336, h: 336, ...more });
  const r = desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: {
      v: LAYOUT_VERSION,
      panes: [
        pane('rows', 'records'),
        pane('one', 'paint'),
        pane('shut', 'places', { boxes: BOXES }),
        pane('open', 'places', { boxes: BOXES }),
      ],
      cables: [{ from: 'rows', out: 'text', to: 'one', in: 'text' }, cord('one', 'shut')],
    },
  });
  assert.equal(r.status, 200, r.error);
  const { cards } = made.tool(E, 'board_get', { board: 'desk' }).board,
    of = (id) => cards.find((c) => c.id === id);
  assert.deepEqual(of('open').settings.boxes, BOXES);
  assert.ok(desk.rowCards(E).has('shut'));
  assert.equal(of('shut').settings, undefined);
});

test('the names of boxes don’t lie on each other, and the chosen one is by its own box', () => {
  const tag = { w: 40, h: 18 },
    box = (x, y, w = 80, h = 80) => ({ x, y, w, h, tag }),
    size = { w: 400, h: 300 };
  const apart = (places) =>
    places.every((a, i) =>
      places.every((b, j) => i === j || Math.abs(a.x - b.x) >= tag.w || Math.abs(a.y - b.y) >= tag.h),
    );
  assert.deepEqual(tagPlaces([box(100, 100)], size), [{ x: 100, y: 82 }]);
  assert.ok(apart(tagPlaces([box(100, 100), box(105, 104), box(110, 96)], size)));
  assert.deepEqual(tagPlaces([box(100, 100), box(100, 100)], size, 1)[1], { x: 100, y: 82 });
  // No room above it: in it, or under a box that its name would hide.
  assert.deepEqual(tagPlaces([box(100, 0)], size), [{ x: 100, y: 0 }]);
  assert.deepEqual(tagPlaces([box(100, 0, 30, 30)], size), [{ x: 100, y: 30 }]);
  for (const { x, y } of tagPlaces([box(390, 0, 10, 10), box(390, 290, 10, 10)], size))
    assert.ok(x >= 0 && x + tag.w <= size.w && y >= -9 && y + tag.h <= size.h + 9);
});

test('something that stays is said to shift only when other boxes lie on it', () => {
  const cat = { box: [300, 200, 800, 500], what: 'stays' },
    on = { box: [100, 300, 500, 600] },
    beside = { box: [100, 480, 330, 700] };
  assert.equal(isCrowded(cat, [cat, on]), true);
  assert.equal(isCrowded(cat, [cat, beside]), false);
  assert.equal(isCrowded(on, [cat, on]), false, 'a new thing');
});
