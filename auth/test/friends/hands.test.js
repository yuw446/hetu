// Where people point while cards are shown to friends (src/friends/hands.js, desk/friends/pointers.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { EVERY, STILL, makeHands, nameIn, placeOn } from '../../src/friends/hands.js';
import { makeStreams } from '../../src/friends/streams.js';
import { placeAmong } from '../../desk/friends/pointers.js';
import { COLOURS } from '../../desk/cards/dress.js';

const OWNER = 'fran@example.com';
/** Something shown, with two friends whose pages are open. */
function shown(t, more = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = { at: 1e6 },
    now = () => clock.at,
    shows = new Map(),
    hands = makeHands({ shows, now }),
    page = () =>
      Object.assign(new EventEmitter(), {
        raw: '',
        write(x) {
          this.raw += x;
          return true;
        },
        end() {
          this.closed = true;
        },
        destroy() {
          this.closed = true;
        },
      });
  const s = {
    email: OWNER,
    what: {},
    cards: [
      { id: 'c1', real: 'realrealreal' },
      { id: 'c2', real: 'otherother' },
    ],
    streams: makeStreams({ whole: () => ({ all: {} }), now }),
    ...more,
  };
  hands.begin(s);
  shows.set(OWNER, s);
  const open = (who, owner = false) => {
    const guest = { who, owner },
      res = page();
    s.streams.add(res, guest, () => hands.left(s, who));
    res.raw = '';
    return { guest, res, says: (m) => hands.point({ s, guest }, m) };
  };
  const owns = page();
  assert.equal(
    hands.look(
      OWNER,
      owns,
      () => clock.still !== false,
      () => {},
    ),
    null,
  );
  owns.raw = '';
  return { clock, hands, s, shows, open, owns, pass: () => t.mock.timers.tick(EVERY) };
}

test('friends see each other by the name they typed, never by an address, and the owner sees all', (t) => {
  const w = shown(t),
    mira = w.open('mira@example.com'),
    theo = w.open('theo@example.com');
  assert.deepEqual(mira.says({ card: 'c1', x: 0.5, y: 0.25, down: true, secret: 'SMUGGLED' }), {
    status: 200,
    on: true,
    you: 1,
    name: '',
  });
  theo.says({ card: 'c2', x: 0.1, y: 0.1, name: ' The\u202eo\n<b> ' });
  assert.equal(theo.res.raw, '', 'what several do goes together');
  w.pass();
  assert.deepEqual(JSON.parse(theo.res.raw.slice(6)), {
    hands: {
      1: { card: 'c1', x: 0.5, y: 0.25, down: true, name: 'Friend 1' },
      2: { card: 'c2', x: 0.1, y: 0.1, down: false, name: 'The o b' },
    },
  });
  assert.ok(!/example|SMUGGLED|realreal/.test(mira.res.raw + theo.res.raw));
  assert.match(w.owns.raw, /"card":"realrealreal".*"name":"mira"/);
});

test('who came by the key is a guest for everyone, and those who left don’t pile up', (t) => {
  const w = shown(t),
    mira = w.open('mira@example.com'),
    guest = w.open('link ab12cd34');
  guest.says({ card: 'c1', x: 0.5, y: 0.5 });
  w.pass();
  assert.match(mira.res.raw, /"name":"Guest 1"/);
  assert.match(w.owns.raw, /"name":"Guest 1"/);
  assert.ok(!/ab12cd34/.test(mira.res.raw + w.owns.raw));
  guest.says({ card: 'c1', x: 0.5, y: 0.5, name: 'Fran' });
  w.pass();
  assert.match(mira.res.raw, /"name":"Guest Fran"/, 'nobody can pass for another');
  assert.match(w.owns.raw, /"name":"Guest Fran"/);
  guest.says({ card: 'c1', x: 0.5, y: 0.5, name: '' });
  w.pass();
  for (let i = 0; i < 200; i++) {
    const g = w.open(`link ${i}`);
    g.says({ card: 'c2', x: 0.5, y: 0.5 });
    g.res.emit('close');
    w.pass();
  }
  assert.ok(w.s.folk.size <= 61, String(w.s.folk.size));
  mira.res.raw = '';
  guest.says({ card: 'c1', x: 0.1, y: 0.1 });
  w.pass();
  assert.match(mira.res.raw, /"1":\{"card":"c1".*"name":"Guest 1"/, 'who is still here keeps their number');
});

test('only a place on or beside a shown card is one', () => {
  const c = { id: 'c1' };
  assert.equal(placeOn(null, { x: 0, y: 0 }), null);
  for (const [x, y] of [
    [NaN, 0],
    [3, 0],
    [0, -1.1],
    ['0', 0],
    [undefined, 0],
  ])
    assert.equal(placeOn(c, { x, y }).x, null);
  assert.deepEqual(placeOn(c, { x: 1.5, y: -0.5, touch: true }), {
    card: 'c1',
    x: 1.5,
    y: -0.5,
    down: false,
    touch: true,
  });
  const boxes = [
    { id: 'a', x: 0, y: 0, w: 100, h: 100 },
    { id: 'b', x: 200, y: 0, w: 100, h: 100 },
  ];
  assert.deepEqual(placeAmong(boxes, 50, 25), { card: 'a', x: 0.5, y: 0.25 });
  assert.deepEqual(placeAmong(boxes, 180, 50), { card: 'b', x: -0.2, y: 0.5 });
  assert.equal(placeAmong(boxes, 50, 900), null);
  assert.equal(nameIn('x'.repeat(99)).length, 24);
});

test('a place goes when they leave, rest, or the card is taken away, and when it’s switched off', (t) => {
  const w = shown(t),
    mira = w.open('mira@example.com'),
    theo = w.open('theo@example.com'),
    there = () => (w.pass(), Object.keys(w.hands.ofAll(w.s)).length),
    points = () => mira.says({ card: 'c1', x: 0.5, y: 0.5 });
  points();
  assert.equal(there(), 1);
  mira.says({ name: 'Mira' });
  assert.equal(there(), 0, 'they try a copy');
  points();
  w.clock.at += STILL + 1;
  w.hands.tick(w.s);
  assert.equal(there(), 0, 'they rest');
  points();
  w.s.cards.shift();
  assert.equal(there(), 0, 'the card is gone');
  points();
  assert.equal(there(), 0, 'and takes no place any more');
  mira.says({ card: 'c2', x: 0.5, y: 0.5 });
  assert.equal(there(), 1);
  w.hands.pointers(OWNER, false);
  assert.equal(there(), 0);
  assert.match(theo.res.raw, /"pointers":false/);
  assert.equal(mira.says({ card: 'c2', x: 0.5, y: 0.5 }).on, false);
  assert.equal(there(), 0, 'off is off, whatever a page sends');
  w.hands.pointers(OWNER, true);
  mira.says({ card: 'c2', x: 0.5, y: 0.5 });
  assert.equal(there(), 1);
  mira.res.emit('close');
  assert.equal(there(), 0, 'their page closed');
  assert.equal(mira.says({ card: 'c2', x: 0.5, y: 0.5 }).status, 409, 'nothing counts from a page that isn’t open');
});

test('so many a second, the owner’s look counts only in a preview, and a sign-out ends hers', (t) => {
  const w = shown(t),
    mira = w.open('mira@example.com');
  const all = Array.from({ length: 40 }, () => mira.says({ card: 'c1', x: 0.5, y: 0.5 }).status);
  assert.equal(all.filter((x) => x === 200).length, 14);
  assert.equal(all.at(-1), 429);
  w.clock.at += 1000;
  assert.equal(mira.says({ card: 'c1', x: 0.5, y: 0.5 }).status, 200);
  const own = w.open('you', true);
  assert.deepEqual(own.says({ card: 'c1', x: 0, y: 0 }), { status: 200, on: false });
  w.s.preview = true;
  assert.equal(own.says({ card: 'c1', x: 0, y: 0 }).you, 2);
  w.clock.still = false;
  w.hands.tick(w.s);
  assert.ok(w.owns.closed);
});

test('the colours are the desk’s own, and nobody has the agents’', () => {
  const read = (at) => fs.readFileSync(new URL(`../../desk/${at}`, import.meta.url), 'utf8'),
    used = [
      ...read('friends/pointers.css').matchAll(/\[data-look="(\w+)"\] \{\s*--by: light-dark\((#\w+), (#\w+)\)/g),
    ].map((m) => [m[1], `${m[2]} ${m[3]}`]),
    friends = used.filter(([who]) => who !== 'owner').map(([, c]) => c),
    ours = Object.values(COLOURS).map((c) => c.join(' ')),
    owner = used.find(([who]) => who === 'owner')[1],
    agents = /--agent: light-dark\((#\w+), (#\w+)\)/.exec(read('cards/card-bar.css'));
  assert.equal(new Set(friends).size, 8);
  assert.ok(friends.every((c) => ours.includes(c)));
  for (const c of owner.split(' ')) assert.ok(read('guide/card.css').includes(`--theme: ${c};`), 'Hetu’s orange');
  assert.ok(![...friends, owner].includes(`${agents[1]} ${agents[2]}`));
});

test('nobody points while they work together', (t) => {
  const w = shown(t),
    guest = w.open('link 1a2b3c4d');
  guest.says({ card: 'c1', x: 0.5, y: 0.5 });
  assert.equal(Object.keys(w.hands.ofAll(w.s, true)).length, 1);
  w.s.what.together = true;
  assert.equal(guest.says({ card: 'c1', x: 0.5, y: 0.5 }).on, false);
  assert.deepEqual(w.hands.ofAll(w.s), {});
});
