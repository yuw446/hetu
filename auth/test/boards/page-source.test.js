// Where each part of a website's page comes from (src/boards/page-source.js): through cards that join texts, and never a guess.
import test from 'node:test';
import assert from 'node:assert/strict';
import { has, makePageSource } from '../../src/boards/page-source.js';

const E = 'fran@example.com',
  T = (name, takes) => ({ name, type: 'text', label: name, ...(takes ? { takes } : {}) }),
  V = { name: 'video', type: 'video', label: 'Picture' };
const cord = (from, out, to, inlet) => ({ from, out, to, in: inlet });
const card = (id, ins, outs, more = {}) => ({
  id,
  app: 'made',
  made: `m-${id}`,
  ports: { in: ins, out: outs },
  x: 0,
  y: 0,
  ...more,
});
const screen = (name, url) => JSON.stringify({ kind: 'screen', name, line: 'A line.', url });
const page = (label, ...links) =>
  JSON.stringify({ kind: 'page', label, links: links.map(([text, url]) => ({ text, url })) });

/** The board as Neotype Lab has it: two screens and a page card into Channels, whose text the website shows. saves, outs, codes: by card. */
function boot({
  panes = [],
  cables = [],
  outs = {},
  saves = {},
  codes = {},
  notes = {},
  shut = [],
  strange = [],
} = {}) {
  const layout = {
    panes: [
      card('hetu', [V], [T('screen')]),
      card('tree', [V], [T('screen')]),
      card('foot', [], [T('page')]),
      card('words', [], [V]),
      card(
        'channels',
        [V, T('screens', 'many'), T('foot'), { name: 'click', type: 'trigger', label: 'Click' }],
        [V, T('page')],
      ),
      card('glass', [V], [V]),
      { id: 'web', app: 'site', x: 0, y: 0 },
      ...panes,
    ],
    cables: [
      cord('hetu', 'screen', 'channels', 'screens'),
      cord('tree', 'screen', 'channels', 'screens'),
      cord('foot', 'page', 'channels', 'foot'),
      cord('words', 'video', 'channels', 'video'),
      cord('channels', 'video', 'glass', 'video'),
      cord('glass', 'video', 'web', 'video'),
      cord('channels', 'page', 'web', 'page'),
      cord('web', 'click', 'channels', 'click'),
      ...cables,
    ].filter((c) => !c.gone),
  };
  const all = {
      hetu: { screen: screen('Hetu', 'https://hetu.home.test') },
      tree: { screen: screen('The blessing tree', 'https://theblessingtree.live/') },
      foot: { page: page('neotype lab, by fran', ['source', 'https://example.com/code']) },
      channels: {
        page: page(
          'neotype lab, by fran',
          ['Hetu', 'https://hetu.home.test/'],
          ['The blessing tree', 'https://theblessingtree.live/'],
          ['source', 'https://example.com/code'],
        ),
      },
      ...outs,
    },
    saved = {
      tree: { name: 'The blessing tree', url: 'https://theblessingtree.live' },
      foot: { label: 'neotype lab, by fran', links: 'source https://example.com/code' },
      channels: { on: 'The blessing tree' },
      ...saves,
    },
    code = { hetu: `const START = { name: 'Hetu', url: 'https://hetu.home.test' };`, ...codes };
  const source = makePageSource({
    desk: { list: () => [{ id: 'b', layout }] },
    made: {
      card: (_, id) => ({ state: saved[id] ?? null, outs: all[id] || {} }),
      get: (_, id) => ({ code: code[id.slice(2)] || '' }),
      foreign: (_, { p }) => strange.includes(p.id),
    },
    readNote: async (_, id) => (id in notes ? { body: notes[id] } : null),
    isOwner: (e) => e === E,
    closedTo: () => (p) => shut.includes(p.id),
  });
  const look = async () => {
    const r = await source.look(E, 'b', 'web');
    assert.equal(r.status, 200);
    return {
      ...r,
      of: (text) => r.parts.find((x) => x.text === text),
      picture: r.parts.find((x) => x.part === 'picture'),
    };
  };
  return { layout, source, look, agent: () => source.forAgent(E, 'b', 'web') };
}

test('a link is followed through the card that joins the texts, to the card that has it', async () => {
  const r = await boot().look();
  assert.deepEqual(r.of('Hetu').from, { card: 'hetu', how: 'code' });
  assert.deepEqual(r.of('Hetu').way, ['hetu', 'channels', 'web']);
  assert.deepEqual(r.of('Hetu').cords, [
    cord('hetu', 'screen', 'channels', 'screens'),
    cord('channels', 'page', 'web', 'page'),
  ]);
  assert.deepEqual(
    r.of('The blessing tree').from,
    { card: 'tree', how: 'saved' },
    'though Channels keeps that name too, for the channel that’s on',
  );
  assert.deepEqual(r.of('source').from, { card: 'foot', how: 'saved' });
  assert.deepEqual(r.of('neotype lab, by fran').from, { card: 'foot', how: 'saved' });
  assert.deepEqual(r.picture.way, ['words', 'channels', 'glass', 'web']);
});

test('when two places have it, it says so and names them both', async () => {
  const twice = await boot({
    outs: { foot: { page: page('neotype lab, by fran', ['Hetu', 'https://hetu.home.test/']) } },
  }).look();
  const { from, unsure } = twice.of('Hetu');
  assert.equal(from, undefined);
  assert.deepEqual(unsure, { at: 'channels', why: 'several', among: ['hetu', 'foot'] });
  const own = await boot({ saves: { channels: { label: 'neotype lab, by fran' } } }).look();
  assert.deepEqual(own.of('neotype lab, by fran').unsure, {
    at: 'channels',
    why: 'several',
    among: ['channels', 'foot'],
  });
});

test('a card that changes what it gets isn’t looked past', async () => {
  const w = boot({ outs: { channels: { page: page('NEOTYPE LAB', ['Hetu desk', 'https://hetu.home.test/']) } } }),
    r = await w.look();
  assert.deepEqual(r.of('NEOTYPE LAB').unsure, { at: 'channels', why: 'changed', among: ['hetu', 'tree', 'foot'] });
  const link = r.of('Hetu desk');
  assert.equal(link.unsure.why, 'changed', 'its words');
  assert.deepEqual(link.address.from, { card: 'hetu', how: 'code' }, 'its address');
});

test('a text that can’t be read is said, also beside one that has the part', async () => {
  const ai = { id: 'ai', app: 'ai', x: 0, y: 0 },
    r = await boot({ panes: [ai], cables: [cord('ai', 'text', 'channels', 'screens')] }).look();
  assert.deepEqual(r.of('Hetu').unsure, { at: 'channels', why: 'unread', among: ['hetu', 'ai'] });
  const straight = boot({ panes: [ai] });
  straight.layout.cables.find((c) => c.in === 'page').from = 'ai';
  const s = await straight.look();
  assert.equal(s.unread, 'ai');
  assert.deepEqual(
    s.parts.map((x) => x.part),
    ['picture'],
  );
});

test('a note, and a note that takes in another', async () => {
  const note = (id) => ({ id, app: 'note', piece: `n-${id}`, x: 0, y: 0 });
  const w = boot({
    panes: [note('a'), note('b')],
    cables: [cord('a', 'text', 'foot2', 'words'), cord('b', 'text', 'a', 'text')],
    notes: { 'n-a': 'Labels', 'n-b': 'Under the picture: neotype lab, by fran.' },
  });
  w.layout.panes.push(card('foot2', [T('words')], [T('page')]));
  w.layout.cables.find((c) => c.in === 'page').from = 'foot2';
  const src = makePageSourceWith(w, { foot2: { page: page('neotype lab, by fran') } });
  const r = await src.look(E, 'b', 'web');
  assert.deepEqual(r.parts[0].from, { card: 'b', how: 'note' });
  assert.deepEqual(r.parts[0].way, ['b', 'a', 'foot2', 'web']);
});
const makePageSourceWith = (w, outs) =>
  makePageSource({
    desk: { list: () => [{ id: 'b', layout: w.layout }] },
    made: { card: (_, id) => ({ state: null, outs: outs[id] || {} }), get: () => ({ code: '' }), foreign: () => false },
    readNote: async (_, id) => ({ body: { 'n-a': 'Labels', 'n-b': 'Under the picture: neotype lab, by fran.' }[id] }),
    isOwner: () => true,
    closedTo: () => () => false,
  });

test('an agent hears the same by ids, nothing of what a closed card has, and no words of a stranger’s', async () => {
  const open = await boot().agent();
  assert.deepEqual(
    open.parts.map((x) => [x.part, x.set_on || x.drawn_by]),
    [
      ['label', 'foot'],
      ['link 1', 'hetu'],
      ['link 2', 'tree'],
      ['link 3', 'foot'],
      ['picture', ['words', 'channels', 'glass']],
    ],
  );
  const shut = await boot({ shut: ['tree'] }).agent(),
    tree = shut.parts.find((x) => x.part === 'link 2'),
    hetu = shut.parts.find((x) => x.part === 'link 1');
  assert.match(tree.cant_tell, /closed/);
  assert.deepEqual(tree.among, ['tree']);
  assert.match(hetu.cant_tell, /closed/, 'the closed one may have it too');
  const theirs = await boot({ strange: ['hetu'] }).agent(),
    part = theirs.parts.find((x) => x.part === 'link 1');
  assert.equal(part.from_someone_else, true);
  assert.ok(!('text' in part) && !('url' in part));
  assert.equal(
    await boot({ shut: ['channels'] })
      .agent()
      .then((r) => r.parts.length),
    1,
    'only the picture',
  );
});

test('only for its owner, and only a website', async () => {
  const { source } = boot();
  assert.equal((await source.look('x@example.com', 'b', 'web')).status, 403);
  assert.equal((await source.look(E, 'b', 'hetu')).status, 400);
  assert.equal((await source.look(E, 'b', 'nope')).status, 404);
});

test('words count only whole, and a link only with both at one place', () => {
  assert.ok(
    has({ a: [{ text: 'Notes', url: 'https://x.example' }] }, [{ text: 'Notes' }, { url: 'https://x.example/' }]),
  );
  assert.ok(
    !has({ a: [{ text: 'Notes', url: 'https://y.example' }, { url: 'https://x.example' }] }, [
      { text: 'Notes' },
      { url: 'https://x.example' },
    ]),
  );
  assert.ok(!has({ about: 'My Notes are here' }, [{ text: 'Notes' }]));
  assert.ok(has('- [Notes](https://x.example)\n- other', [{ text: 'Notes' }, { url: 'https://x.example' }]));
  assert.ok(!has('- [Footnotes](https://x.example)', [{ text: 'notes' }, { url: 'https://x.example' }]));
});

test('a stranger’s card that only may have it, or only has the address, leaves the words out too', async () => {
  const link = (r) => r.parts.find((x) => x.part === 'link 1');
  // Channels changes the name, and the address comes from the screen: that card is on the address's way alone.
  const outs = { channels: { page: page('', ['HETU!', 'https://hetu.home.test']) } };
  const mine = link(await boot({ outs }).agent());
  assert.equal(mine.text, 'HETU!');
  assert.equal(mine.its_address.set_on, 'hetu');
  const theirs = link(await boot({ outs, strange: ['hetu'] }).agent());
  assert.equal(theirs.from_someone_else, true);
  assert.ok(!('text' in theirs) && !('url' in theirs));
  // It may come from the tree's screen, which is only among those that go in.
  const maybe = link(await boot({ outs, strange: ['tree'] }).agent());
  assert.ok(maybe.among.includes('tree'));
  assert.equal(maybe.from_someone_else, true);
  assert.ok(!('text' in maybe) && !('url' in maybe));
});

test('a text of 200,000 characters is looked through quickly, whatever is in it', () => {
  const quick = (what, go) => {
    const from = performance.now();
    go();
    const took = performance.now() - from;
    assert.ok(took < 1500, `${what}: ${Math.round(took)} ms`);
  };
  const link = [{ text: 'Notes' }, { url: 'https://x.example' }],
    dots = `Notes https://x.example/${'.'.repeat(200_000)}a`,
    same = 'a'.repeat(200_000);
  quick('full stops in an address', () => assert.equal(has(dots, link), false));
  quick('many addresses', () => has(`Notes ${'https://x.example/a. '.repeat(10_000)}`, link));
  quick('a long label', () =>
    has(`${same} ${same}`, [{ text: `${same.slice(0, 100_000)}b` }, { url: 'https://x.example' }]),
  );
  quick('the longest label that is looked for', () =>
    has(`${same} https://x.example`, [{ text: `${'a'.repeat(299)}b` }, { url: 'https://x.example' }]),
  );
  assert.ok(has('Notes: https://x.example/...', link), 'full stops after it are the sentence’s');
});
