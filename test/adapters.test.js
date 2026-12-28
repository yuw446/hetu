import test from 'node:test';
import assert from 'node:assert/strict';
import { toGraph as invento, shelf } from '../src/adapters/invento.js';
import { toGraph as garden } from '../src/adapters/garden.js';
import { fixture } from './helpers.js';

test('Invento: inventories, boxes, items, tags and places become nodes and edges', () => {
  const g = invento(fixture('invento'));
  const ids = new Set(g.nodes.map((n) => n.id));
  assert.ok(ids.has('invento:inventory:2') && ids.has('invento:box:10') && ids.has('invento:item:1'));
  const portal = g.nodes.find((n) => n.id === 'invento:item:1');
  assert.equal(portal.url, 'https://invento.example.test/#/item/1');
  assert.equal(g.nodes.find((n) => n.id === 'invento:box:10').url, 'https://invento.example.test/b/P-001');
  assert.ok(g.edges.some((e) => e.src === 'invento:item:1' && e.rel === 'IN_BOX' && e.dst === 'invento:box:11'));
  // "light bars" and "Light Bars" are one tag; "Closet shelf" and "closet  shelf" one place.
  assert.equal(g.shared.filter((s) => s.id === 'tag:light bars').length, 1);
  assert.equal(g.shared.filter((s) => s.type === 'place').length, 1);
  assert.equal(g.edges.filter((e) => e.dst === 'place:closet shelf').length, 2);
});

test('Invento: an unnamed item is labelled by its tags, and links to boxes or inventories it was not given are left out', () => {
  const g = invento(fixture('invento'));
  assert.equal(g.nodes.find((n) => n.id === 'invento:item:3').label, 'jumpers');
  assert.ok(!g.edges.some((e) => e.src === 'invento:item:4' && (e.rel === 'IN_BOX' || e.rel === 'IN_INVENTORY')));
});

test('Invento: what the desk’s item cards show comes back out of the graph', () => {
  const all = shelf(
    invento(fixture('invento')).nodes.map((n) => ({ ...n, source: 'invento', props: JSON.stringify(n.props) })),
  );
  assert.deepEqual(all.items[0], {
    id: '1',
    name: 'Matrix Portal S3',
    qty: 1,
    tags: ['light bars', 'microcontroller'],
    notes: 'For [[Lamplight]] touch tests',
    url: 'https://invento.example.test/#/item/1',
    box: '11',
    box_name: all.boxes.find((b) => b.id === '11').name || 'P-002',
    photo: 'a1b2.jpg',
  });
  assert.deepEqual([all.items[2].name, all.items[2].box, all.items[2].photo], ['jumpers', '', undefined]);
  assert.ok(all.boxes.every((b) => b.id && b.code));
});

test('Garden: thoughts, links (by id and by [[title]]), tags and cited pages; deleted thoughts and dangling links skipped', () => {
  const g = garden(fixture('garden'));
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), [
    'garden:thought:aaaa1111',
    'garden:thought:bbbb2222',
    'garden:thought:cccc3333',
  ]);
  assert.ok(
    g.edges.some(
      (e) => e.src === 'garden:thought:aaaa1111' && e.rel === 'LINKS_TO' && e.dst === 'garden:thought:bbbb2222',
    ),
  );
  assert.ok(
    g.edges.some(
      (e) => e.src === 'garden:thought:bbbb2222' && e.rel === 'LINKS_TO' && e.dst === 'garden:thought:cccc3333',
    ),
    '[[Touch sensing]] becomes a link',
  );
  assert.ok(!g.edges.some((e) => e.dst === 'garden:thought:nothere0'));
  const cite = g.edges.find((e) => e.rel === 'CITES');
  assert.equal(cite.dst, 'url:https://kno.wled.ge');
  assert.match(
    g.nodes.find((n) => n.id === 'garden:thought:aaaa1111').text,
    /Matrix Portal S3/,
    'growth rings are part of the text',
  );
  assert.match(
    g.nodes.find((n) => n.id === 'garden:thought:aaaa1111').url,
    /\/#\/t\/aaaa1111$/,
    'each thought links to itself in the garden',
  );
});

test('erb: herbs, formulas, patterns and symptoms, with what each formula contains and is indicated for', async () => {
  const { toGraph: erb } = await import('../src/adapters/erb.js');
  const g = erb(fixture('erb'));
  const xch = g.nodes.find((n) => n.id === 'erb:formula:xiao-chai-hu-tang');
  assert.equal(xch.type, 'formula');
  assert.match(xch.label, /^小柴胡汤 /);
  assert.equal(xch.url, 'https://erb.example.test/#/formula/xiao-chai-hu-tang');
  const chaiHu = g.edges.find((e) => e.src === xch.id && e.rel === 'CONTAINS' && e.dst === 'erb:herb:chai-hu');
  assert.equal(chaiHu.props.role, 'monarch');
  assert.ok(
    g.edges.some((e) => e.src === xch.id && e.rel === 'INDICATED_FOR' && /^erb:(pattern|symptom):/.test(e.dst)),
  );
  assert.ok(
    g.edges.some((e) => e.rel === 'HAS_SIGN' && e.src.startsWith('erb:pattern:') && e.dst.startsWith('erb:symptom:')),
  );
  assert.deepEqual(g.nodes.find((n) => n.id === 'erb:herb:ren-shen').props.names.slice(0, 5), [
    '人参',
    '人參',
    'rén shēn',
    'ren shen',
    'Ginseng',
  ]);
  assert.equal(g.shared.length, 0, "erb's vocabulary stays its own, not Invento-style tags");
});

test('Pieces: notes, their [[links]] and tags; binned and dangling ones left out', async () => {
  const { toGraph } = await import('../src/adapters/pieces.js');
  const g = toGraph({
    app: 'pieces',
    pieces: [
      {
        id: 'n1',
        type: 'note',
        title: 'Lamplight',
        content: '# Lamplight\n\nSee [[Soldering practice]] and [[Nowhere]].',
        tags: ['Light bars'],
        version: 3,
        updated: '2026-12-22T00:00:00.000Z',
      },
      { id: 'n2', type: 'note', title: 'Soldering practice', content: 'Soldering practice\nFlux first.', tags: [] },
      { id: 'n3', type: 'note', title: 'Gone', content: '# Gone', tags: [], binned: '2026-12-21T00:00:00.000Z' },
    ],
  });
  assert.deepEqual(
    g.nodes.map((n) => n.id),
    ['pieces:note:n1', 'pieces:note:n2'],
  );
  assert.equal(
    g.nodes[0].text,
    'See [[Soldering practice]] and [[Nowhere]].',
    'the title line is not part of the text',
  );
  assert.deepEqual(
    g.edges.filter((e) => e.rel === 'LINKS_TO').map((e) => e.dst),
    ['pieces:note:n2'],
  );
  assert.ok(g.edges.some((e) => e.rel === 'TAGGED' && e.dst === 'tag:light bars'));
});

test('Linker: a note links like a thought', async () => {
  const { link } = await import('../src/linker.js');
  const edges = link([
    { id: 'pieces:note:n1', type: 'note', label: 'Lamplight', text: 'Parts are in B-004.' },
    { id: 'tag:lamplight', type: 'tag', label: 'Lamplight' },
    { id: 'invento:box:4', type: 'box', label: 'Box', props: { code: 'B-004' } },
    { id: 'invento:item:9', type: 'item', label: 'Strip', props: { named: true, notes: 'for [[Lamplight]]' } },
  ]);
  const has = (src, rel, dst) => edges.some((e) => e.src === src && e.rel === rel && e.dst === dst);
  assert.ok(has('pieces:note:n1', 'ABOUT', 'tag:lamplight'));
  assert.ok(has('pieces:note:n1', 'MENTIONS', 'invento:box:4'));
  assert.ok(has('invento:item:9', 'MENTIONS', 'pieces:note:n1'));
});

test('Linker: [[Title]] links to both a thought and a note of that title', async () => {
  const { link } = await import('../src/linker.js');
  const edges = link([
    { id: 'garden:thought:t1', type: 'thought', label: 'Lamplight', text: '' },
    { id: 'pieces:note:n1', type: 'note', label: 'Lamplight', text: '' },
    { id: 'invento:item:9', type: 'item', label: 'Strip', props: { named: true, notes: 'for [[Lamplight]]' } },
    { id: 'todo:task:a1', type: 'task', label: 'Wire up [[Lamplight]]', props: {} },
  ]);
  const has = (src, dst) =>
    edges.some((e) => e.src === src && e.rel === 'MENTIONS' && e.dst === dst && !e.props?.inferred);
  for (const src of ['invento:item:9', 'todo:task:a1'])
    for (const dst of ['garden:thought:t1', 'pieces:note:n1']) assert.ok(has(src, dst), `${src} -> ${dst}`);
});

test('Garden: a thought links to the one it sits under, and is ABOUT the items it names by number', async () => {
  const { link } = await import('../src/linker.js');
  const g = garden({
    base_url: 'https://g.test',
    thoughts: [
      { id: 'aaaa', title: 'Light bars' },
      { id: 'bbbb', title: 'Eighty blocks', home: 'aaaa', about: [{ item: '1', name: 'Strip' }, { item: '99' }] },
      { id: 'cccc', title: 'Lost', home: 'gone' },
    ],
  });
  assert.deepEqual(
    g.edges.map((e) => [e.src, e.rel, e.dst]),
    [['garden:thought:bbbb', 'LINKS_TO', 'garden:thought:aaaa']],
  );
  assert.deepEqual(
    link([...g.nodes, { id: 'invento:item:1', type: 'item', label: 'Strip', props: {} }]).map((e) => [
      e.src,
      e.rel,
      e.dst,
    ]),
    [['garden:thought:bbbb', 'ABOUT', 'invento:item:1']],
  );
});

test('Linker: a note mentions a thing by its name, by the first part of a long one, or by a link to its address', async () => {
  const { link } = await import('../src/linker.js'),
    { mentionsOf, around } = await import('../src/names.js');
  const nodes = [
    {
      id: 'pieces:note:n1',
      type: 'note',
      label: 'Shelf',
      text: '- [ ] The hot glue gun is empty.\nBring [the meter](https://invento.example.test/#/item/31) and the Spare parts box. 喝桂枝汤。',
    },
    { id: 'invento:item:45', type: 'item', label: 'Hot glue gun, orange', props: { named: true } },
    {
      id: 'invento:item:31',
      type: 'item',
      label: 'Triplett multimeter',
      url: 'https://invento.example.test/#/item/31',
      props: { named: true },
    },
    { id: 'invento:item:7', type: 'item', label: 'Photo of hot glue gun', props: { named: false } },
    { id: 'invento:box:4', type: 'box', label: 'B-004 Spare parts', props: { code: 'B-004', name: 'Spare parts' } },
    { id: 'erb:herb:gz', type: 'herb', label: '桂枝', props: { names: ['桂枝'] } },
    { id: 'erb:formula:gzt', type: 'formula', label: '桂枝汤', props: { names: ['桂枝汤'] } },
  ];
  const from = link(nodes).filter((e) => e.src === 'pieces:note:n1' && e.rel === 'MENTIONS'),
    guessed = (id) => {
      const e = from.find((x) => x.dst === id);
      return e && !!e.props?.inferred;
    };
  assert.deepEqual(
    ['invento:item:45', 'invento:item:31', 'invento:box:4', 'erb:formula:gzt', 'erb:herb:gz', 'invento:item:7'].map(
      guessed,
    ),
    [true, false, true, true, undefined, undefined],
  );
  const said = (id) =>
    mentionsOf(
      nodes.find((n) => n.id === id),
      [{ rel: 'MENTIONS', node: nodes[0], edge: {} }],
      () => nodes[0],
    )[0].says;
  assert.deepEqual(said('invento:item:45'), { before: 'The ', word: 'hot glue gun', after: ' is empty.' });
  assert.deepEqual(said('invento:item:31'), {
    before: 'Bring ',
    word: 'the meter',
    after: ' and the Spare parts box. 喝桂枝汤。',
  });
  // A link kept on a version is still one to its title.
  const kept = { ...nodes[0], text: 'As in [[Spare parts@v3]] then.' },
    { wikiLinks } = await import('../src/text.js');
  assert.ok(wikiLinks(kept.text).includes('Spare parts'));
  assert.deepEqual(wikiLinks('[[A]] [[me@v]]'), ['A', 'me@v']);
  assert.deepEqual(
    mentionsOf(
      { id: 'pieces:note:n9', type: 'note', label: 'Spare parts' },
      [{ rel: 'LINKS_TO', node: kept, edge: {} }],
      () => kept,
    )[0].says,
    { before: 'As in ', word: 'Spare parts', after: ' then.' },
  );
  // A word linked to a card on a board, by the card's address.
  const card = { id: 'desk:card:p-12', type: 'card', label: 'Fader', text: '', props: {} },
    asks = { ...nodes[0], text: 'Set [the fader](https://hetu.example.test/?card=p-12&v=3) to half.' };
  assert.deepEqual(
    link([asks, card]).map((e) => [e.src, e.rel, e.dst, e.props?.inferred]),
    [[asks.id, 'MENTIONS', card.id, undefined]],
  );
  assert.deepEqual(mentionsOf(card, [{ rel: 'MENTIONS', node: asks, edge: {} }], () => asks)[0].says, {
    before: 'Set ',
    word: 'the fader',
    after: ' to half.',
  });
  assert.ok(
    !/https/.test(
      JSON.stringify(around(nodes[0].text, nodes[0].text.indexOf('Spare'), nodes[0].text.indexOf('Spare') + 11)),
    ),
  );
});
