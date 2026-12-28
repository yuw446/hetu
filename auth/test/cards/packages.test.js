import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeItems } from '../../src/cards/items.js';
import { MAX_PACKAGES, OURS, fileOf, makePackages, readPackage } from '../../src/cards/packages.js';
import { makeUses } from '../../src/agents/uses.js';
import { inWords } from '../../desk/cards/things.js';
import { LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const ME = 'fran@example.com',
  [THINGS] = OURS;
const KIT = [
  {
    id: '1',
    name: 'Lantern',
    qty: 2,
    tags: ['light'],
    notes: 'Trim the wick',
    url: 'https://invento.example.test/#/item/1',
    box: '3',
    box_name: 'Camping kit',
    photo: 'aa.jpg',
    price: 40,
  },
  {
    id: '2',
    name: 'Mug',
    qty: 4,
    tags: [],
    notes: '',
    url: 'https://invento.example.test/#/item/2',
    box: '3',
    box_name: 'Camping kit',
  },
];
const jar = (more = {}) => ({
  id: 'jar',
  name: 'Jar',
  about: 'How full a jar is',
  icon: 'cup',
  colour: 'teal',
  size: [312, 312],
  inlets: [],
  outlets: [],
  item: true,
  facts: [
    { name: 'full', label: 'When full', kind: 'number', unit: 'g' },
    { name: 'open', label: 'Open', kind: 'yes' },
    { name: 'kind', label: 'Kind', kind: 'text' },
  ],
  fits: ['spices'],
  code: ['<main class="card-root"></main>'],
  ...more,
});
const doc = (more = {}) => ({
  format: 'hetu-package',
  version: 1,
  name: 'Kitchen',
  release: 1,
  types: [jar()],
  ...more,
});
const text = (d) => JSON.stringify(d),
  good = (r) => {
    assert.equal(r.status, 200, r.error);
    return r;
  };
function boot({ sent = {}, ours } = {}) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 24) },
    now = () => clock.at,
    says = { ok: true, items: KIT };
  let packages;
  const desk = makeDesk({ db, now }),
    made = makeMade({
      db,
      desk,
      now,
      handed: (...a) => packages.handed(...a),
      takesItem: (...a) => packages.takesItem(...a),
    });
  const items = makeItems({
    db,
    desk,
    now,
    log: {},
    read: async () => ({
      ok: says.ok,
      at: new Date(clock.at).toISOString(),
      boxes: [{ id: '3', code: 'F-002', name: 'Camping kit' }],
      items: says.items,
    }),
  });
  const files = { take: (email, id) => (sent[id] ? { status: 200, text: sent[id] } : { status: 404, error: 'gone' }) };
  packages = makePackages({ db, desk, made, items, files, now, ...(ours ? { ours } : {}) });
  const place = (...cards) => {
    const b = desk.list(ME)[0];
    good(
      desk.put(ME, 'desk', {
        name: 'Desk',
        version: b.version,
        layout: {
          v: LAYOUT_VERSION,
          cables: [],
          panes: cards.map(([id, a]) => ({
            id,
            app: 'made',
            made: a,
            title: 'x',
            ports: { in: [], out: [] },
            x: 0,
            y: 0,
            w: 312,
            h: 312,
          })),
        },
      }),
    );
  };
  const idOf = (r, type) => r.packages.at(-1).types.find((t) => t.id === type).made;
  return {
    db,
    desk,
    made,
    items,
    packages,
    place,
    idOf,
    says,
    clock,
    minute: () => {
      clock.at += 60_000;
    },
  };
}

test('a package is read strictly: what isn’t known is refused, not skipped', () => {
  assert.equal(readPackage(text(doc())).error, undefined);
  const bad = {
    'a board file': { ...doc(), format: 'hetu-board' },
    'a newer one': doc({ version: 2 }),
    'a field nobody knows': doc({ hosts: ['example.com'] }),
    'no release': doc({ release: 0 }),
    'no types': doc({ types: [] }),
    'sites': doc({ types: [jar({ hosts: ['example.com'] })] }),
    'a key': doc({ types: [jar({ keys: ['openai'] })] }),
    'the same id twice': doc({ types: [jar(), jar()] }),
    'an id from the prototype': doc({ types: [jar({ id: '__proto__' })] }),
    'a colour from the prototype': doc({ types: [jar({ colour: 'constructor' })] }),
    'an icon that isn’t one': doc({ types: [jar({ icon: 'unicorn' })] }),
    'too small': doc({ types: [jar({ size: [10, 312] })] }),
    'facts without an item': doc({ types: [jar({ item: undefined })] }),
    'a kind of fact nobody knows': doc({ types: [jar({ facts: [{ name: 'a', label: 'A', kind: 'photo' }] })] }),
    'the same fact twice': doc({
      types: [
        jar({
          facts: [
            { name: 'a', label: 'A', kind: 'yes' },
            { name: 'a', label: 'B', kind: 'yes' },
          ],
        }),
      ],
    }),
    'a unit on a text': doc({ types: [jar({ facts: [{ name: 'a', label: 'A', kind: 'text', unit: 'g' }] })] }),
    'a name in two lines': doc({ name: 'Kitchen\nHetu' }),
    'a name that reads backwards': doc({ name: 'Kitchen \u202Egnp' }),
    'code as one text': doc({ types: [jar({ code: '<main></main>' })] }),
    'too many types': doc({ types: Array.from({ length: 13 }, (_, i) => jar({ id: `j${i}` })) }),
    'a socket nobody knows': doc({ types: [jar({ inlets: [{ name: 'p', type: 'power', label: 'Power' }] })] }),
  };
  for (const [what, d] of Object.entries(bad)) assert.ok(readPackage(text(d)).error, what);
  for (const t of ['', 'null', '[]', '{', 'x'.repeat(2_000_001)]) assert.ok(readPackage(t).error);
});
test('a package is known by all that’s in it, whatever order it was written in', () => {
  const a = readPackage(text(doc())),
    turned = Object.fromEntries(Object.entries(doc()).reverse());
  assert.equal(readPackage(text(turned)).hash, a.hash);
  assert.equal(readPackage(fileOf(a.doc)).hash, a.hash);
  assert.notEqual(
    readPackage(text(doc({ types: [jar({ code: ['<main class="card-root"> </main>'] })] }))).hash,
    a.hash,
  );
});
test('Hetu’s own: added once, not held, and none of it can reach a site', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash }));
  assert.equal(r.packages.length, 1);
  assert.deepEqual(
    r.packages[0].types.map((t) => t.id),
    ['light-bar', 'supply', 'board', 'material', 'tool', 'anything'],
  );
  for (const t of r.packages[0].types) {
    const m = a.made.get(ME, t.made);
    assert.deepEqual([m.hosts, !!m.held], [[], false], t.name);
  }
  assert.deepEqual(a.packages.list(ME).ours, []);
  assert.equal(
    good(await a.packages.install(ME, { hash: THINGS.hash })).made.length,
    r.made.length,
    'twice makes no second set',
  );
});
test('a new release of Hetu’s own leaves the cards of the one before as they are', async () => {
  const old = structuredClone(THINGS.doc);
  old.release = 1;
  old.types[0].code.push('<!-- before -->');
  const ours = [readPackage(text(old))],
    a = boot({ ours }),
    r = good(await a.packages.install(ME, { hash: ours[0].hash })),
    bar = a.idOf(r, 'light-bar'),
    tool = a.idOf(r, 'tool');
  a.place(['c1', bar], ['c2', tool]);
  good(await a.packages.hand(ME, 'c1', { item: '1', facts: { volts: 24 } }));
  good(await a.packages.hand(ME, 'c2', { item: '1' }));
  ours[0] = THINGS; // Hetu was updated
  assert.deepEqual([a.packages.list(ME).installed.length, a.packages.list(ME).ours.length], [1, 1]);
  const same = async () => {
    const t = good(await a.packages.things(ME, ['c1', 'c2'])).things;
    assert.deepEqual(
      [t.c1.item.name, t.c1.item.facts.volts, t.c2.item.name, !!a.made.get(ME, bar).held],
      ['Lantern', 24, 'Lantern', false],
    );
  };
  await same();
  const next = good(await a.packages.install(ME, { hash: THINGS.hash })),
    now = next.packages.find((p) => p.hash === THINGS.hash).types;
  assert.notEqual(now.find((t) => t.id === 'light-bar').made, bar);
  assert.equal(now.find((t) => t.id === 'tool').made, tool, 'a type that didn’t change is the same one');
  assert.ok(!a.made.get(ME, now.find((t) => t.id === 'light-bar').made).held);
  await same();
  // The old one can go: only the card whose type went with it loses its item.
  good(a.packages.remove(ME, r.packages[0].hash));
  const left = good(await a.packages.things(ME, ['c1', 'c2'])).things;
  assert.ok(!left.c1);
  assert.equal(left.c2.item.name, 'Lantern');
  assert.ok(a.made.get(ME, bar));
});
test('one from a file waits to be let run, and only what was shown is added', async () => {
  const a = boot({ sent: { f1: text(doc()), f2: text(doc({ release: 2 })) } }),
    seen = good(await a.packages.open(ME, 'f1'));
  assert.equal((await a.packages.install(ME, { file: 'f2', seen: seen.hash })).status, 409);
  const r = good(await a.packages.install(ME, { file: 'f1', seen: seen.hash })),
    m = a.made.list(ME).find((x) => x.id === a.idOf(r, 'jar'));
  assert.ok(m.held && m.given);
  const next = good(await a.packages.open(ME, 'f2'));
  assert.equal(next.same, 1, 'the same name is said');
  const two = good(await a.packages.install(ME, { file: 'f2', seen: next.hash }));
  assert.equal(two.packages.length, 2, 'and replaces nothing');
});
test('there’s an end to how many', async () => {
  const sent = Object.fromEntries(
      Array.from({ length: MAX_PACKAGES + 1 }, (_, i) => [`f${i}`, text(doc({ release: i + 1 }))]),
    ),
    a = boot({ sent }),
    got = [];
  for (const f of Object.keys(sent))
    got.push((await a.packages.install(ME, { file: f, seen: good(await a.packages.open(ME, f)).hash })).status);
  assert.deepEqual([got.filter((s) => s === 200).length, got.at(-1)], [MAX_PACKAGES, 400]);
});
test('a card gets its one item, and nothing that isn’t for it', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash })),
    m = a.idOf(r, 'supply');
  a.place(['c1', m], ['c2', m]);
  assert.deepEqual((await a.packages.things(ME, ['c1', 'c2', 'nope', '../x'])).things, { c1: null, c2: null });
  const h = good(await a.packages.hand(ME, 'c1', { item: '1', facts: { volts: 12, plug: ' barrel ', photo: true } }))
    .things.c1;
  assert.deepEqual(h.item, {
    name: 'Lantern',
    qty: 2,
    box: 'Camping kit',
    tags: ['light'],
    notes: 'Trim the wick',
    photo: true,
    facts: { volts: 12, plug: 'barrel', photo: true },
  });
  assert.doesNotMatch(JSON.stringify(h.item), /40|invento\.example|Mug|"id"/);
  assert.equal(h.photo, 'https://invento.example.test/photos/aa.jpg');
  assert.equal((await a.packages.things(ME, ['c2'])).things.c2, null, 'the other card has none');
  // Two cards of one item know the same; another type gets only its own facts.
  assert.deepEqual(good(await a.packages.hand(ME, 'c2', { item: '1' })).things.c2.item.facts.volts, 12);
  a.place(['c1', m], ['c3', a.idOf(r, 'tool')]);
  assert.deepEqual(good(await a.packages.hand(ME, 'c3', { item: '1', facts: { lent: 'Mia' } })).things.c3.item.facts, {
    lent: 'Mia',
  });
});
test('a fact is what its kind says, and an empty one goes', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash }));
  a.place(['c1', a.idOf(r, 'supply')]);
  const facts = async (f) => {
    const x = await a.packages.hand(ME, 'c1', { item: '1', facts: f });
    return x.status === 200 ? x.things.c1.item.facts : x.status;
  };
  for (const f of [
    { volts: '12' },
    { volts: 1e12 },
    { volts: null, photo: 'yes' },
    { plug: 'a\nb' },
    { plug: 'x'.repeat(121) },
    { plug: 5 },
    { lent: 'Mia' },
    { ['__proto__x']: 1 },
  ])
    assert.equal(await facts(f), 400, JSON.stringify(f));
  assert.deepEqual(await facts({ volts: 12, plug: 'barrel' }), { volts: 12, plug: 'barrel' });
  assert.deepEqual(await facts({ volts: '' }), { plug: 'barrel' });
});
test('a card with an item is private for good: no agent reads it or changes its code, and it gets no site', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash })),
    m = a.idOf(r, 'tool');
  a.place(['c1', m]);
  assert.ok(!a.desk.rowCards(ME).has('c1'));
  good(await a.packages.hand(ME, 'c1', { item: '1' }));
  assert.ok(a.desk.rowCards(ME).has('c1'));
  assert.equal(a.packages.itemOn(ME, 'c1'), '1');
  const tool = async (args) => {
    try {
      return await a.made.tool(ME, 'artifact_update', {
        artifact: m,
        from_version: a.made.get(ME, m).version,
        ...args,
      });
    } catch (e) {
      return { error: e.message };
    }
  };
  const site = await tool({ hosts: ['example.com'] });
  assert.ok(site.error || site.status === 400, JSON.stringify(site));
  const was = a.made.get(ME, m),
    x = await tool({ code: '<main class="card-root">x</main>' });
  assert.equal(x.suggested, true, 'it waits for the person');
  assert.deepEqual(
    [a.made.get(ME, m).version, a.made.get(ME, m).code, a.made.get(ME, m).hosts],
    [was.version, was.code, []],
  );
  assert.match(a.made.offered(ME)[0].says.join(), /items from Invento/);
  good(await a.packages.hand(ME, 'c1', { item: '' }));
  assert.equal((await a.packages.things(ME, ['c1'])).things.c1, null);
  assert.ok(
    a.desk.rowCards(ME).has('c1') && a.packages.handed(ME, m),
    'also after the item is taken back: the code may have kept it',
  );
});
test('a yes for agents to use a card ends when it gets an item, and doesn’t come back with the next', async () => {
  const a = boot(),
    uses = makeUses({ db: a.db, desk: a.desk, made: a.made, itemOn: a.packages.itemOn, now: () => a.clock.at }),
    m = a.idOf(good(await a.packages.install(ME, { hash: THINGS.hash })), 'light-bar');
  const ports = a.made.get(ME, m).ports,
    b = a.desk.list(ME)[0];
  b.layout.panes = [{ id: 'c1', app: 'made', made: m, title: 'Bar', ports, x: 0, y: 0, w: 576, h: 312 }];
  b.layout.cables = [];
  good(a.desk.put(ME, 'desk', b));
  const s = uses.state(ME, 'desk').tools.c1,
    on = () =>
      uses.set(ME, 'c1', { on: true, name: s.name, about: s.about, seen: uses.state(ME, 'desk').tools.c1.stamp }),
    cards = async () => (await uses.tool(ME, 'card_tools')).cards.length;
  good(on());
  assert.equal(await cards(), 1);
  good(await a.packages.hand(ME, 'c1', { item: '1' }));
  good(await a.packages.hand(ME, 'c1', { item: '' }));
  assert.equal(await cards(), 0, 'also when nobody looked in between');
  // Said yes to with one item: another, and then the first again, is still a change.
  const hand = async (item) => good(await a.packages.hand(ME, 'c1', { item }));
  await hand('1');
  good(on());
  assert.equal(await cards(), 1);
  await hand('2');
  await hand('1');
  assert.equal(await cards(), 0, 'and with the first item back');
});
test('before it has an item too: an agent plugs no such card in, straight or by a detour, and leaves its code alone', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash })),
    bar = a.idOf(r, 'light-bar'),
    N = (name) => ({ name, type: 'number', label: name });
  const own = (
    await a.made.tool(ME, 'artifact_make', {
      name: 'Mine',
      about: 'x',
      code: '<main class="card-root"></main>',
      inlets: [N('in')],
      outlets: [N('out')],
      icon: 'cube',
      colour: 'teal',
      place: false,
    })
  ).artifact;
  const set = (cables) => {
    const b = a.desk.list(ME)[0],
      P = (id, m) => ({
        id,
        app: 'made',
        made: m,
        title: id,
        ports: a.made.get(ME, m).ports,
        x: 0,
        y: 0,
        w: 312,
        h: 312,
      });
    good(
      a.desk.put(ME, 'desk', {
        name: 'Desk',
        version: b.version,
        layout: { v: LAYOUT_VERSION, panes: [P('bar', bar), P('one', own), P('two', own)], cables },
      }),
    );
  };
  const plug = (from, out, to, into) =>
    a.made.tool(ME, 'board_cords', { board: 'desk', plug: [{ from, out, to, in: into }] });
  const cords = () => a.desk.list(ME)[0].layout.cables.length,
    refused = (x) => x.status === 400 && /Only Fran can plug/.test(x.message);
  set([]);
  assert.ok(refused(await plug('bar', 'place', 'one', 'in')), 'straight');
  assert.equal(cords(), 0);
  assert.ok(!refused(await plug('one', 'out', 'bar', 'level')));
  assert.equal(cords(), 1, 'something into it is fine');
  set([{ from: 'bar', out: 'place', to: 'one', in: 'in' }]);
  assert.ok(refused(await plug('one', 'out', 'two', 'in')), 'from a card the person plugged it into');
  assert.equal(cords(), 1);
  const m = a.made.get(ME, bar),
    change = (args) => a.made.tool(ME, 'artifact_update', { artifact: bar, from_version: m.version, ...args });
  for (const args of [
    { code: '<main class="card-root">x</main>' },
    { hosts: ['example.com'] },
    { outlets: [N('more')] },
  ]) {
    const x = await change(args);
    assert.ok(x.status === 400 || x.suggested, Object.keys(args)[0]);
  }
  assert.equal(a.made.get(ME, bar).version, m.version);
});
test('a card made or changed so that another port has its power port’s name is refused', async () => {
  const a = boot(),
    P = (name, type) => ({ name, type, label: name }),
    make = (more) =>
      a.made.tool(ME, 'artifact_make', {
        name: 'Mine',
        about: 'x',
        code: '<main class="card-root"></main>',
        icon: 'cube',
        colour: 'teal',
        place: false,
        ...more,
      });
  assert.match(
    (await make({ inlets: [P('power', 'power')], outlets: [P('power', 'trigger')] })).message,
    /no outlet can be called/,
  );
  const id = (await make({ inlets: [P('power', 'power')] })).artifact,
    m = a.made.get(ME, id);
  assert.match(
    (await a.made.tool(ME, 'artifact_update', { artifact: id, from_version: m.version, outlets: [P('power', 'text')] }))
      .message,
    /no outlet can be called/,
  );
});
test('an agent plugs no power into an item card either, since that cord carries back as well, and not behind one they plugged in', async () => {
  for (const given of [true, false]) {
    const a = boot(),
      r = good(await a.packages.install(ME, { hash: THINGS.hash })),
      what = given ? 'with an item' : 'before it has one';
    const own = (
      await a.made.tool(ME, 'artifact_make', {
        name: 'Mine',
        about: 'x',
        code: '<main class="card-root"></main>',
        inlets: [{ name: 'power', type: 'power', label: 'Power' }],
        outlets: [{ name: 'feeds', type: 'power', label: 'Power' }],
        icon: 'cube',
        colour: 'teal',
        place: false,
      })
    ).artifact;
    const P = (id, m) => ({
        id,
        app: 'made',
        made: m,
        title: id,
        ports: a.made.get(ME, m).ports,
        x: 0,
        y: 0,
        w: 312,
        h: 312,
      }),
      cord = (from, to) => ({ from, out: 'feeds', to, in: 'power' });
    const set = (cables) =>
      good(
        a.desk.put(ME, 'desk', {
          name: 'Desk',
          version: a.desk.list(ME)[0].version,
          layout: {
            v: LAYOUT_VERSION,
            panes: [
              P('bar', a.idOf(r, 'light-bar')),
              P('board', a.idOf(r, 'board')),
              P('supply', a.idOf(r, 'supply')),
              P('one', own),
              P('two', own),
            ],
            cables,
          },
        }),
      );
    set([]);
    if (given) for (const id of ['bar', 'board', 'supply']) good(await a.packages.hand(ME, id, { item: '1' }));
    const no = async (from, to) => {
      const got = await a.made.tool(ME, 'board_cords', { board: 'desk', plug: [cord(from, to)] });
      assert.equal(got.status, 400, `${what}: ${from} → ${to}`);
      assert.match(got.message, /Only Fran can plug/);
    };
    for (const id of ['bar', 'board']) await no('one', id);
    await no('supply', 'one');
    set([cord('one', 'bar')]);
    await no('two', 'one');
    await no('one', 'two');
    assert.equal(a.desk.list(ME)[0].layout.cables.length, 1);
  }
});
test('an agent’s new sockets are asked the same as a cord, since the cords that stay may carry something else then', async () => {
  for (const given of [true, false]) {
    const a = boot(),
      r = good(await a.packages.install(ME, { hash: THINGS.hash })),
      N = (name, type) => ({ name, type, label: name });
    const own = (
      await a.made.tool(ME, 'artifact_make', {
        name: 'Mine',
        about: 'x',
        code: '<main class="card-root"></main>',
        inlets: [N('in', 'number'), N('go', 'trigger')],
        outlets: [N('out', 'trigger')],
        icon: 'cube',
        colour: 'teal',
        place: false,
      })
    ).artifact;
    const P = (id, m) => ({
      id,
      app: 'made',
      made: m,
      title: id,
      ports: a.made.get(ME, m).ports,
      x: 0,
      y: 0,
      w: 312,
      h: 312,
    });
    good(
      a.desk.put(ME, 'desk', {
        name: 'Desk',
        version: a.desk.list(ME)[0].version,
        layout: {
          v: LAYOUT_VERSION,
          panes: [P('bar', a.idOf(r, 'light-bar')), P('one', own), P('two', own)],
          cables: [
            { from: 'bar', out: 'place', to: 'one', in: 'in' },
            { from: 'one', out: 'out', to: 'two', in: 'go' },
          ],
        },
      }),
    );
    if (given) good(await a.packages.hand(ME, 'bar', { item: '1' }));
    const change = (args) =>
        a.made.tool(ME, 'artifact_update', { artifact: own, from_version: a.made.get(ME, own).version, ...args }),
      was = JSON.stringify(a.desk.list(ME)[0].layout);
    const got = await change({ inlets: [N('in', 'number'), N('go', 'number')], outlets: [N('out', 'number')] });
    assert.equal(got.status, 400);
    assert.match(got.message, /Only Fran can plug/);
    assert.equal(a.made.get(ME, own).version, 1);
    assert.equal(JSON.stringify(a.desk.list(ME)[0].layout), was, 'nothing changed');
    const fine = await change({
      code: '<main class="card-root">new</main>',
      outlets: [N('out', 'trigger'), N('more', 'number')],
    });
    assert.equal(fine.status, 200, fine.message);
    assert.equal(a.desk.list(ME)[0].layout.cables.length, 2);
  }
});
test('nor can new sockets turn a cord around: text into power, at both ends at once', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash })),
    N = (name, type) => ({ name, type, label: name });
  const own = (
    await a.made.tool(ME, 'artifact_make', {
      name: 'Mine',
      about: 'x',
      code: '<main class="card-root"></main>',
      inlets: [N('in', 'number'), N('power', 'text')],
      outlets: [N('feeds', 'text')],
      icon: 'cube',
      colour: 'teal',
      place: false,
    })
  ).artifact;
  const P = (id, m) => ({
    id,
    app: 'made',
    made: m,
    title: id,
    ports: a.made.get(ME, m).ports,
    x: 0,
    y: 0,
    w: 312,
    h: 312,
  });
  good(
    a.desk.put(ME, 'desk', {
      name: 'Desk',
      version: a.desk.list(ME)[0].version,
      layout: {
        v: LAYOUT_VERSION,
        panes: [P('bar', a.idOf(r, 'light-bar')), P('one', own), P('two', own)],
        cables: [
          { from: 'bar', out: 'place', to: 'two', in: 'in' },
          { from: 'one', out: 'feeds', to: 'two', in: 'power' },
        ],
      },
    }),
  );
  assert.equal(a.desk.list(ME)[0].layout.cables.length, 2);
  const got = await a.made.tool(ME, 'artifact_update', {
    artifact: own,
    from_version: 1,
    inlets: [N('in', 'number'), N('power', 'power')],
    outlets: [N('feeds', 'power')],
  });
  assert.equal(got.status, 400);
  assert.match(got.message, /Only Fran can plug/);
  assert.equal(a.made.get(ME, own).version, 1);
});
test('a chain they started waits for Start again when an agent’s power cord can set it off, at either end', async () => {
  for (const [from, to] of [
    ['one', 'two'],
    ['two', 'one'],
  ]) {
    const a = boot(),
      N = (name, type) => ({ name, type, label: name });
    const own = (
      await a.made.tool(ME, 'artifact_make', {
        name: 'Mine',
        about: 'x',
        code: '<main class="card-root"></main>',
        inlets: [N('power', 'power')],
        outlets: [N('feeds', 'power'), N('go', 'trigger')],
        icon: 'cube',
        colour: 'teal',
        place: false,
      })
    ).artifact;
    const P = (id) => ({
        id,
        app: 'made',
        made: own,
        title: id,
        ports: a.made.get(ME, own).ports,
        x: 0,
        y: 0,
        w: 312,
        h: 312,
      }),
      ai = () => a.desk.list(ME)[0].layout.panes.find((p) => p.id === 'ai');
    good(
      a.desk.put(ME, 'desk', {
        name: 'Desk',
        version: a.desk.list(ME)[0].version,
        layout: {
          v: LAYOUT_VERSION,
          panes: [P('one'), P('two'), { id: 'ai', app: 'ai', x: 0, y: 0, w: 312, h: 312 }],
          cables: [{ from: 'one', out: 'go', to: 'ai', in: 'run' }],
        },
      }),
    );
    assert.ok(!ai().wait);
    const got = await a.made.tool(ME, 'board_cords', {
      board: 'desk',
      plug: [{ from, out: 'feeds', to, in: 'power' }],
    });
    assert.equal(got.status, 200, got.message);
    assert.ok(ai().wait, `${from} → ${to}`);
  }
});
test('one item card’s cords are no way out for another’s item, with items or before', async () => {
  for (const [what, given] of [
    ['the first has an item', true],
    ['neither has one yet', false],
  ]) {
    const a = boot(),
      r = good(await a.packages.install(ME, { hash: THINGS.hash })),
      bar = a.idOf(r, 'light-bar'),
      N = (name) => ({ name, type: 'number', label: name });
    const own = (
      await a.made.tool(ME, 'artifact_make', {
        name: 'Mine',
        about: 'x',
        code: '<main class="card-root"></main>',
        inlets: [N('in')],
        outlets: [N('out')],
        icon: 'cube',
        colour: 'teal',
        place: false,
      })
    ).artifact;
    const P = (id, m) => ({
      id,
      app: 'made',
      made: m,
      title: id,
      ports: a.made.get(ME, m).ports,
      x: 0,
      y: 0,
      w: 312,
      h: 312,
    });
    good(
      a.desk.put(ME, 'desk', {
        name: 'Desk',
        version: a.desk.list(ME)[0].version,
        layout: {
          v: LAYOUT_VERSION,
          panes: [P('bar1', bar), P('bar2', bar), P('x', own), P('other', own)],
          cables: [
            { from: 'bar1', out: 'place', to: 'x', in: 'in' },
            { from: 'bar2', out: 'place', to: 'other', in: 'in' },
          ],
        },
      }),
    );
    if (given) good(await a.packages.hand(ME, 'bar1', { item: '1' }));
    const got = await a.made.tool(ME, 'board_cords', {
      board: 'desk',
      plug: [{ from: 'x', out: 'out', to: 'bar2', in: 'level' }],
    });
    assert.equal(got.status, 400, what);
    assert.match(got.message, /Only Fran can plug/);
    assert.equal(a.desk.list(ME)[0].layout.cables.length, 2);
    assert.ok(!a.desk.rowCards(ME).has('other'));
  }
});
test('a card that’s closed for a moment keeps its type’s code from an agent, also once the package is gone', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash })),
    m = a.idOf(r, 'tool');
  a.place(['c1', m], ['c2', m]);
  good(await a.packages.hand(ME, 'c1', { item: '1' }));
  a.place(['c2', m]);
  good(a.packages.remove(ME, THINGS.hash));
  assert.ok(!a.packages.takesItem(ME, m) && a.packages.handed(ME, m));
});
test('only a type that takes an item gets one, and only one that Invento has', async () => {
  const a = boot();
  a.place(['c1', 'nothing']);
  const own = a.made.tool(ME, 'artifact_make', {
      name: 'Mine',
      about: 'x',
      code: '<main class="card-root"></main>',
      inlets: [],
      outlets: [],
      icon: 'cube',
      colour: 'teal',
      place: false,
    }),
    id = (await own).artifact ?? (await own).data?.artifact;
  a.place(['c1', id]);
  assert.equal((await a.packages.hand(ME, 'c1', { item: '1' })).status, 404);
  assert.deepEqual((await a.packages.things(ME, ['c1'])).things, {});
  const r = good(await a.packages.install(ME, { hash: THINGS.hash }));
  a.place(['c2', a.idOf(r, 'tool')]);
  assert.equal((await a.packages.hand(ME, 'c2', { item: '99' })).status, 404);
  assert.equal((await a.packages.hand(ME, 'gone', { item: '1' })).status, 404);
  assert.equal((await a.packages.hand('someone@example.com', 'c2', { item: '1' })).status, 404);
});
test('an item deleted in Invento is said to be gone; one Invento can’t tell of just now isn’t', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash }));
  a.place(['c1', a.idOf(r, 'tool')]);
  good(await a.packages.hand(ME, 'c1', { item: '1' }));
  a.minute();
  a.says.items = [KIT[1]];
  const x = (await a.packages.things(ME, ['c1'])).things.c1;
  assert.equal(x.item.gone, true);
  assert.equal(x.photo, '');
  a.minute();
  a.says.items = KIT;
  assert.equal((await a.packages.things(ME, ['c1'])).things.c1.item.gone, undefined);
});
test('removing a package leaves its cards without their items, and takes away types on no board', async () => {
  const a = boot(),
    r = good(await a.packages.install(ME, { hash: THINGS.hash })),
    m = a.idOf(r, 'tool');
  a.place(['c1', m]);
  good(await a.packages.hand(ME, 'c1', { item: '1', facts: { lent: 'Mia' } }));
  const left = good(a.packages.remove(ME, THINGS.hash));
  assert.deepEqual(
    [left.packages, r.packages[0].types.filter((t) => left.made.some((x) => x.id === t.made)).map((t) => t.id)],
    [[], ['tool']],
  );
  assert.deepEqual((await a.packages.things(ME, ['c1'])).things, {});
  assert.equal(a.packages.itemOn(ME, 'c1'), '');
  assert.ok(a.desk.rowCards(ME).has('c1'));
  const again = good(await a.packages.install(ME, { hash: THINGS.hash }));
  a.place(['c1', a.idOf(again, 'tool')]);
  assert.equal((await a.packages.things(ME, ['c1'])).things.c1, null, 'adding it again doesn’t give the item back');
  assert.equal(
    good(await a.packages.hand(ME, 'c1', { item: '1' })).things.c1.item.facts.lent,
    'Mia',
    'what was written about the item is kept',
  );
});
test('a number is suggested from the notes only when it’s clear', () => {
  assert.equal(inWords('12 V, 5A', 'V'), 12);
  assert.equal(inWords('12 V, 5A', 'A'), 5);
  assert.equal(inWords('5 V or 12 V', 'V'), null);
  assert.equal(inWords('5 Volts', 'V'), null);
  assert.equal(inWords('1.75mm', 'mm'), 1.75);
  assert.equal(inWords('12', ''), null);
});
test('over the web: owners only, from the desk itself', async (t) => {
  const make = async (dev) => {
    const w = await bootAuth(t, { dev, packages: true, env: { ...POLICY_ENV, OWNER_EMAILS: ME } });
    await w.call('/login');
    return {
      ...w,
      say: async (p, method, body, origin = w.base) => {
        const r = await w.call(`/desk/api/${p}`, { method, body, headers: { origin } });
        return { status: r.status, ...(await r.json()) };
      },
    };
  };
  const w = await make(ME);
  assert.equal((await w.say('packages')).ours[0].hash, THINGS.hash);
  assert.equal((await w.say(`packages/${THINGS.hash}`)).doc.types.length, 6);
  assert.equal((await w.say(`packages/${THINGS.hash}`, 'POST', {}, 'https://elsewhere.example')).status, 403);
  assert.equal((await w.say(`packages/${THINGS.hash}`, 'POST', {})).status, 200);
  assert.equal((await w.say('state')).packages[0].name, 'Real things');
  assert.equal((await w.say('packages/zz')).status, 404);
  assert.equal((await w.say('things/cards/c1', 'PUT', { item: '1' })).status, 404);
  assert.equal((await w.say(`packages/${THINGS.hash}`, 'DELETE')).packages.length, 0);
  const guest = await make('friend@example.com');
  for (const [p, m, b] of [['packages'], [`packages/${THINGS.hash}`, 'POST', {}], ['things?cards=c1']])
    assert.equal((await guest.say(p, m, b)).status, 404, p);
});
