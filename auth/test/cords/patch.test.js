import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byNearest, nearSpot } from '../../desk/boards/space.js';
import {
  portsOf,
  madePorts,
  shortOf,
  wordOf,
  useOf,
  portsSaid,
  MAX_WORD,
  MAX_FOR,
  isLive,
  wideOf,
  refusal,
  plugged,
  sources,
  upstream,
  flow,
  hasPart,
  withPart,
  MAX_TEXT,
  foldChain,
  between,
} from '../../desk/cords/patch.js';

const note = (id, x = 0, y = 0) => ({ id, app: 'note', piece: `piece${id}`, x, y });
const cord = (from, to) => ({ from, out: 'text', to, in: 'text' });
const run = (layout, texts) =>
  Object.fromEntries([...flow(layout, (p) => texts[p.id])].map(([id, parts]) => [id, parts.map((x) => x.text)]));

test("a webcam gives video, a filter takes one and gives one, and types don't mix", () => {
  const pane = (id, app) => ({ id, app, x: 0, y: 0 }),
    v = (from, to) => ({ from, out: 'video', to, in: 'video' });
  const layout = {
    panes: [pane('c', 'camera'), pane('d', 'camera'), pane('f', 'filter'), pane('g', 'filter'), note('n')],
    cables: [v('c', 'f')],
  };
  assert.equal(refusal(layout, v('f', 'g')), '');
  assert.match(refusal(layout, v('g', 'c')), /nothing to plug/);
  assert.match(refusal(layout, { ...v('c', 'n'), in: 'text' }), /takes text, not video/);
  assert.equal(
    refusal({ ...layout, panes: [...layout.panes, pane('r', 'capture')] }, v('f', 'r')),
    '',
    'a capture card takes video',
  );
  assert.deepEqual(plugged(layout, v('d', 'f')), [v('d', 'f')], 'a video inlet holds one cord');
  assert.equal(
    plugged({ panes: [note('a'), note('b'), note('c')], cables: [cord('a', 'c')] }, cord('b', 'c')).length,
    2,
    'a text inlet holds many',
  );
});

test('a note card has an inlet and an outlet, an app only gives out events, and other panes have none', () => {
  assert.equal(portsOf(note('a')).in.length, 1);
  assert.equal(portsOf(note('a')).out.length, 1);
  assert.deepEqual(
    [portsOf({ id: 'i', app: 'invento' }).in, portsOf({ id: 'i', app: 'invento' }).out.map((p) => p.type)],
    [[], ['event']],
  );
  for (const app of ['erb', 'hetu', 'invento_staging'])
    assert.deepEqual(portsOf({ id: 'i', app }), { in: [], out: [] });
  assert.deepEqual(portsOf({ id: 'n', app: 'note' }), { in: [], out: [] }, 'a card that lost its note');
  assert.deepEqual(portsOf(undefined), { in: [], out: [] });
});

test('a cord is refused twice over, to itself, into a loop, or where there is no port', () => {
  const layout = {
    panes: [note('a'), note('b'), note('c'), { id: 'i', app: 'invento' }],
    cables: [cord('a', 'b'), cord('b', 'c')],
  };
  assert.equal(refusal(layout, cord('a', 'c')), '');
  assert.match(refusal(layout, cord('a', 'b')), /already/);
  assert.match(refusal(layout, cord('a', 'a')), /loop/);
  assert.match(refusal(layout, cord('c', 'a')), /loop/);
  assert.match(refusal(layout, cord('i', 'a')), /nothing to plug/);
  assert.match(refusal(layout, cord('a', 'gone')), /nothing to plug/);
});

test('text flows down a chain, each card adding its own', () => {
  const layout = { panes: [note('a'), note('b'), note('c')], cables: [cord('a', 'b'), cord('b', 'c')] };
  assert.deepEqual(run(layout, { a: 'one\n', b: 'two', c: 'three' }), { b: ['one'], c: ['two\n\none'] });
  assert.deepEqual(
    run(layout, { a: 'one', b: '', c: '' }),
    { b: ['one'], c: ['one'] },
    'an empty card passes on what it gets',
  );
});

test('several cords arrive left to right as the cards sit', () => {
  const layout = {
    panes: [note('d'), note('b', 500, 0), note('a', 0, 90), note('c', 500, 300)],
    cables: [cord('c', 'd'), cord('b', 'd'), cord('a', 'd')],
  };
  assert.deepEqual(
    sources(layout, 'd').map((p) => p.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(run(layout, { a: 'A', b: 'B', c: 'C' }), { d: ['A', 'B', 'C'] });
});

test("a note still loading, or one that can't be read, is told apart from an empty one", () => {
  const layout = {
    panes: [note('a', 0), note('b', 1), note('c', 2), note('d')],
    cables: [cord('a', 'd'), cord('b', 'd'), cord('c', 'd')],
  };
  assert.deepEqual(run(layout, { b: null, c: '' }), { d: [undefined, null, ''] });
});

test('upstream finds every card that feeds one, near or far', () => {
  const layout = {
    panes: [note('a'), note('b'), note('c'), note('d')],
    cables: [cord('a', 'b'), cord('b', 'c'), cord('c', 'd')],
  };
  assert.deepEqual(
    upstream(layout, 'c').map((p) => p.id),
    ['a', 'b'],
  );
});

test("a stored loop ends, and cards that fan out and in again can't grow without end", () => {
  const loop = { panes: [note('a'), note('b')], cables: [cord('a', 'b'), cord('b', 'a')] };
  assert.ok(flow(loop, () => 'x').size);
  assert.equal(upstream(loop, 'a').length, 1);
  const panes = [note('n0')],
    cables = [];
  for (let i = 1; i < 14; i++) {
    panes.push(note(`l${i}`), note(`r${i}`), note(`n${i}`));
    for (const s of ['l', 'r']) cables.push(cord(`n${i - 1}`, `${s}${i}`), cord(`${s}${i}`, `n${i}`));
  }
  for (const parts of flow({ panes, cables }, () => 'x'.repeat(1000)).values())
    for (const x of parts) assert.ok(x.text.length <= MAX_TEXT);
});

test('folding a chain: its steps move to a board of their own, and the cords in and out move to the card', () => {
  const p = (id, app, x = 0, more = {}) => ({ id, app, x, y: 0, w: 360, h: 288, ...more }),
    c = (from, out, to, into) => ({ from, out, to, in: into });
  let n = 0;
  const id = () => `new${++n}`;
  const layout = {
    panes: [
      p('ev', 'arrival'),
      p('go', 'button'),
      p('guide', 'note', 0, { piece: 'n1' }),
      p('a', 'ai', 400),
      p('sw', 'route', 800, { ways: ['x'] }),
      p('b', 'ai', 1200),
      p('res', 'note', 1600, { piece: 'n2' }),
      p('oops', 'note', 1600, { piece: 'n3' }),
      p('far', 'ai', 3000),
    ],
    cables: [
      c('ev', 'text', 'a', 'text'),
      c('go', 'trigger', 'a', 'run'),
      c('guide', 'text', 'b', 'text'),
      c('a', 'text', 'sw', 'text'),
      c('sw', 'r1', 'b', 'text'),
      c('b', 'text', 'res', 'text'),
      c('a', 'failed', 'oops', 'text'),
    ],
  };
  for (const from of ['a', 'sw', 'b']) {
    n = 0;
    const f = foldChain(layout, from, id),
      [enter, leave, card] = ['new1', 'new2', 'new3'];
    assert.deepEqual([...f.ids].sort(), ['a', 'b', 'guide', 'sw']);
    assert.deepEqual(
      f.outer.panes.map((x) => x.id),
      ['ev', 'go', 'res', 'oops', 'far', card],
    );
    assert.deepEqual(f.outer.cables, [
      c('ev', 'text', card, 'text'),
      c('go', 'trigger', card, 'run'),
      c(card, 'text', 'res', 'text'),
      c(card, 'failed', 'oops', 'text'),
    ]);
    assert.deepEqual(f.inner.cables, [
      c(enter, 'text', 'a', 'text'),
      c(enter, 'trigger', 'a', 'run'),
      c('guide', 'text', 'b', 'text'),
      c('a', 'text', 'sw', 'text'),
      c('sw', 'r1', 'b', 'text'),
      c('b', 'text', leave, 'text'),
    ]);
    for (const [l, cs] of [
      [f.inner, f.inner.cables],
      [f.outer, f.outer.cables],
    ])
      for (const x of cs)
        assert.equal(refusal({ panes: l.panes, cables: cs.filter((y) => y !== x) }, x), '', JSON.stringify(x));
  }
  n = 0;
  const alone = foldChain(layout, 'far', id);
  assert.deepEqual(
    alone.inner.cables,
    [c('new1', 'trigger', 'far', 'run'), c('far', 'text', 'new2', 'text')],
    'a lone card is started, and gives out its answer',
  );
  assert.match(foldChain(layout, 'ev', id).problem, /isn’t part/);
  const between = {
    panes: [
      p('a', 'ai'),
      p('m', 'made', 0, { ports: { in: [{ name: 'text', type: 'text' }], out: [{ name: 'done', type: 'trigger' }] } }),
      p('b', 'ai'),
    ],
    cables: [c('a', 'text', 'b', 'text'), c('a', 'text', 'm', 'text'), c('m', 'done', 'b', 'run')],
  };
  assert.match(foldChain(between, 'a', id).problem, /sits between/);
  const pn = (i, app) => ({ id: i, app, x: 0, y: 0, w: 300, h: 200 }),
    cd = (from, to, into) => ({ from, out: 'text', to, in: into });
  const two = (second) => ({
    panes: [pn('a', 'ai'), pn('b', 'ai'), pn('n', 'note'), pn('m', 'note')],
    cables: [{ from: 'a', out: 'text', to: 'b', in: 'run' }, cd('a', 'n', 'text'), cd('b', second, 'text')],
  });
  assert.match(foldChain(two('m'), 'a', id).problem, /one way out/);
  assert.equal(foldChain(two('n'), 'a', id).problem, undefined);
});

test('video, sound and numbers stream; text, pictures and triggers come one at a time', () => {
  const out = (app, name) => portsOf({ id: 'x', app }).out.find((p) => p.name === name);
  for (const [app, name] of [
    ['camera', 'video'],
    ['mic', 'sound'],
    ['mic', 'level'],
    ['mouse', 'x'],
  ])
    assert.equal(isLive(out(app, name)), true, `${app} ${name}`);
  for (const [app, name] of [
    ['ai', 'text'],
    ['capture', 'image'],
    ['button', 'trigger'],
    ['todo', 'events'],
  ])
    assert.equal(isLive(out(app, name)), false, `${app} ${name}`);
  assert.equal(isLive(undefined), false);
});

test('a cord is as thick as what it carries is much: video the most, a trigger the least', () => {
  const wide = (type) => wideOf({ type });
  for (const [more, less] of [
    ['video', 'sound'],
    ['sound', 'number'],
    ['number', 'text'],
    ['text', 'trigger'],
  ])
    assert.ok(wide(more) > wide(less), `${more} and ${less}`);
  for (const type of ['midi', 'touch', 'light']) assert.equal(wide(type), wide('number'));
  assert.equal(wide('image'), wide('text'));
  assert.equal(wideOf(undefined), wide('trigger'));
});

test('every port has a name short enough for its row', () => {
  for (const app of [
    'note',
    'camera',
    'screen',
    'media',
    'filter',
    'capture',
    'lights',
    'mic',
    'mouse',
    'slider',
    'wave',
    'midi',
    'ai',
    'ask',
    'chain',
    'enter',
    'leave',
    'button',
    'timer',
    'arrival',
    'hook',
    'spot',
    'invento',
    'route',
  ]) {
    const { in: ins, out } = portsOf({ id: 'x', app, piece: 'p' });
    for (const side of [ins, out]) {
      for (const p of side) assert.match(shortOf(p), /^\S.{0,7}$/, `${app} ${p.name}: ${shortOf(p)}`);
      assert.equal(new Set(side.map(shortOf)).size, side.length, `${app}: two ports share a name`);
    }
  }
  assert.deepEqual(portsOf({ app: 'route', ways: ['book', 'film'] }).out.map(shortOf), ['1', '2', 'Else']);
  const made = {
    app: 'made',
    ports: {
      in: madePorts(
        [
          { name: 'a', type: 'number', label: 'Fade in' },
          { name: 'b', type: 'number', label: 'Fade out' },
        ],
        'in',
      ).ports,
      out: [],
    },
  };
  assert.deepEqual(
    portsOf(made).in.map((x) => shortOf(x, made)),
    ['Fade in', 'Fade out'],
  );
});

test('a chain whose prompt comes from outside isn’t folded, but a note that serves only it goes along', () => {
  const card = (id, app) => ({ id, app, x: 0, y: 0, w: 1, h: 1 }),
    cord = (from, to, into) => ({ from, out: 'text', to, in: into });
  const at = (more) =>
    foldChain(
      { panes: [card('a', 'ai'), card('n', 'note'), card('far', 'note')], cables: [cord('n', 'a', 'prompt'), ...more] },
      'a',
      () => 'x',
    );
  assert.ok(at([]).ids.has('n'));
  assert.match(at([cord('n', 'far', 'text')]).problem, /prompts comes from/);
});

test('a folded card fed only a prompt by another still gets the chain’s trigger', () => {
  let n = 0;
  const card = (id, app) => ({ id, app, x: 0, y: 0, w: 1, h: 1 }),
    cord = (from, to, into = 'text') => ({ from, out: 'text', to, in: into });
  const layout = {
    panes: [card('w', 'ai'), card('a', 'ai'), card('x', 'ai'), card('n', 'note')],
    cables: [cord('w', 'a', 'prompt'), cord('w', 'x'), cord('a', 'x'), cord('n', 'a')],
  };
  const { inner } = foldChain(layout, 'x', () => `new${++n}`),
    started = inner.cables
      .filter((c) => c.in === 'run')
      .map((c) => c.to)
      .sort();
  assert.deepEqual(started, ['a', 'w']);
});

test('a text that came in is saved under the note’s own, and then given out once', () => {
  assert.equal(withPart('', 'One.\n'), 'One.');
  assert.equal(withPart('Mine\n\n', '\nOne.\r\nTwo.'), 'Mine\n\nOne.\nTwo.');
  assert.ok(hasPart('Mine\n\nOne.\n\nMore', 'One.\n'));
  assert.ok(!hasPart('Mine, One.', 'One.'), 'words inside a line are not a part');
  assert.ok(!hasPart('One.\nTwo.', 'One.'));
  const panes = [
    { id: 'a', app: 'note' },
    { id: 'b', app: 'note' },
    { id: 'c', app: 'note' },
  ];
  const cables = [
    { from: 'a', out: 'text', to: 'b', in: 'text' },
    { from: 'b', out: 'text', to: 'c', in: 'text' },
  ];
  assert.deepEqual(run({ panes, cables }, { a: 'One.', b: 'Mine', c: '' }).c, ['Mine\n\nOne.']);
  assert.deepEqual(run({ panes, cables }, { a: 'One.', b: 'Mine\n\nOne.', c: '' }).c, ['Mine\n\nOne.']);
});

test('a card goes in the middle of a cord when it takes in what the cord carries and gives the same on', () => {
  const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, ...more }),
    c = (from, out, to, into) => ({ from, out, to, in: into });
  const layout = {
    panes: [
      note('a'),
      pane('s', 'ai'),
      pane('cam', 'camera'),
      pane('cap', 'capture'),
      pane('m', 'made', {
        ports: { in: [{ name: 'q', type: 'text', label: 'Q' }], out: [{ name: 'rows', type: 'text', label: 'Rows' }] },
      }),
    ],
    cables: [c('a', 'text', 's', 'prompt'), c('cam', 'video', 'cap', 'video'), c('m', 'rows', 'a', 'text')],
  };
  const [words, video, rows] = layout.cables,
    fits = (cord, p) => between(layout, cord, { x: 0, y: 0, id: 'new', ...p });
  assert.deepEqual(fits(words, { app: 'note', piece: 'x' }), [
    c('a', 'text', 'new', 'text'),
    c('new', 'text', 's', 'prompt'),
  ]);
  assert.deepEqual(
    fits(video, { app: 'filter' }),
    [c('cam', 'video', 'new', 'video'), c('new', 'video', 'cap', 'video')],
    'though its inlets hold one cord each',
  );
  assert.equal(fits(words, { app: 'loop' })[1].out, 'done');
  assert.equal(fits(words, { app: 'route', ways: [''] })[1].out, 'r1');
  assert.equal(
    fits(rows, {
      app: 'made',
      ports: {
        in: [
          { name: 'n', type: 'number', label: 'N' },
          { name: 't', type: 'text', label: 'T' },
        ],
        out: [{ name: 'o', type: 'text', label: 'O' }],
      },
    })[0].in,
    't',
  );
  for (const [cord, p, why] of [
    [words, { app: 'filter' }, 'another type'],
    [words, { app: 'slider' }, 'nothing goes in'],
    [words, { app: 'capture' }, 'nothing like it comes out'],
    [words, { app: 'paint' }, 'only what went wrong comes out as text'],
    [words, { app: 'records' }, 'it only takes rows'],
    [video, { app: 'spot' }, 'text comes out'],
  ])
    assert.equal(fits(cord, p), null, why);
  assert.equal(fits(rows, { app: 'records' })[1].out, 'table');
  assert.deepEqual(
    between(
      { ...layout, cables: [{ ...words, wireless: true }] },
      { ...words, wireless: true },
      { ...note('new') },
    ).map((x) => x.wireless),
    [true, true],
  );
  assert.equal(layout.cables.length, 3, 'it only says which');
});

test('in the middle of a cord, sockets with the cord’s own names come before the first that fits', () => {
  const made = (id, ins, outs) => {
    const all = (names) => names.map((name) => ({ name, type: 'text', label: name }));
    return { id, app: 'made', x: 0, y: 0, ports: { in: all(ins), out: all(outs) } };
  };
  const put = (out, into, ins, outs) => {
    const cord = { from: 'a', out, to: 'b', in: into },
      two = between(
        { panes: [made('a', [], [out]), made('b', [into], [])], cables: [cord] },
        cord,
        made('new', ins, outs),
      );
    return [two[0].in, two[1].out];
  };
  assert.deepEqual(put('envelope', 'envelope', ['weather', 'envelope'], ['log', 'envelope']), ['envelope', 'envelope']);
  assert.deepEqual(
    put('curve', 'envelope', ['weather', 'envelope', 'curve'], ['log', 'curve', 'envelope']),
    ['curve', 'envelope'],
    'the nearer end’s name first',
  );
  assert.deepEqual(
    put('curve', 'envelope', ['weather', 'envelope'], ['log', 'curve']),
    ['envelope', 'curve'],
    'then the other end’s',
  );
  assert.deepEqual(
    put('curve', 'envelope', ['weather', 'rain'], ['log', 'more']),
    ['weather', 'log'],
    'then the first',
  );
});

test("nothing goes in the middle of a key's cord or a tool's", () => {
  const layout = {
    panes: [
      { id: 'k', app: 'key' },
      { id: 'l', app: 'slider' },
      { id: 's', app: 'ai' },
    ],
    cables: [
      { from: 'k', out: 'key-out', to: 's', in: 'key-in' },
      { from: 'l', out: 'agent', to: 's', in: 'tools' },
    ],
  };
  for (const cord of layout.cables) assert.equal(between(layout, cord, note('new')), null);
});

test('a card can go in the middle of the way back to a loop', () => {
  const back = { from: 'b', out: 'text', to: 'l', in: 'back' },
    layout = {
      panes: [{ id: 'l', app: 'loop' }, note('b')],
      cables: [{ from: 'l', out: 'round', to: 'b', in: 'text' }, back],
    };
  assert.equal(between(layout, back, note('new')).length, 2);
});

test('it lands as near the cord’s middle as leaves the other cards clear', () => {
  const card = (x, y, w = 408, h = 360) => ({ x, y, w, h }),
    clear = (p, all) =>
      all.every(
        (r) => p.x >= r.x + r.w + 48 || p.x + 360 + 48 <= r.x || p.y >= r.y + r.h + 48 || p.y + 288 + 48 <= r.y,
      );
  assert.deepEqual(
    nearSpot([card(0, 0), card(960, 0)], 684, 180, 360, 288),
    { x: 504, y: 48 },
    'in the middle, where there’s room',
  );
  const tight = [card(0, 0), card(0, 432), card(480, 0)],
    p = nearSpot(tight, 24, 396, 360, 288);
  assert.ok(clear(p, tight));
  assert.deepEqual(p, { x: -408, y: 264 }, 'or right beside them');
  assert.deepEqual(nearSpot([], 0, 0, 240, 240), { x: -120, y: -120 });
});

test('every socket has a word that fits in it, and a line on what it is for', () => {
  const made = (...list) => {
    const p = { app: 'made', ports: { in: madePorts(list, 'in').ports, out: [] } };
    return portsOf(p).in.map((x) => [wordOf(x, p), useOf(x, p)]);
  };
  assert.deepEqual(made({ name: 'curve', type: 'text', label: 'Fade', about: '  How long a touch\n takes to fade ' }), [
    ['Fade', 'How long a touch takes to fade'],
  ]);
  // Cards from before a port had its about: their labels were sentences.
  assert.deepEqual(
    made(
      { name: 'presence', type: 'number', label: 'Presence: 1 holds the lamplight' },
      { name: 'light', type: 'light', label: 'The bars’ light, for light cards' },
      { name: 'midi', type: 'midi', label: 'Notes from the keyboard' },
      { name: 'text', type: 'text', label: 'Text' },
    ),
    [
      ['Presence', '1 holds the lamplight'],
      ['Light', 'The bars’ light, for light cards'],
      ['MIDI', 'Notes from the keyboard'],
      ['Text', ''],
    ],
  );
  assert.equal(
    madePorts([{ name: 'a', type: 'text', label: 'A', about: 'x'.repeat(200) }], 'in').ports[0].about.length,
    MAX_FOR,
  );
  assert.equal(
    madePorts([{ name: 'a', type: 'text', label: 'A', about: 'safe\u202Eevil' }], 'in').ports[0].about,
    'safe evil',
  );
  const label = (l) => madePorts([{ name: 'curve', type: 'text', label: l }], 'in').ports[0].label;
  assert.equal(label('Fa\u202Ede'), 'Fa de');
  assert.equal(label('\u200B'), 'curve', 'nothing to read, so its name');
  assert.equal(
    portsSaid([
      { type: 'text', label: 'Fade', about: 'How long it takes' },
      { type: 'light', label: 'Light' },
    ]),
    'Fade (text): How long it takes; Light (light)',
  );
  for (const label of ['Something far too long to fit', '長'.repeat(30)])
    assert.ok([...made({ name: 'a_very_long_port_nam', type: 'text', label })[0][0]].length <= MAX_WORD);
});

test('from a phone, a new card goes by the card nearest the view, however far off that view is', () => {
  const cards = [
    { id: 'a', x: 0, y: 0, w: 600, h: 720 },
    { id: 'b', x: 864, y: 216, w: 288, h: 168 },
  ];
  assert.deepEqual(byNearest(cards, 12456, 8364), { x: 1008, y: 300 });
  assert.deepEqual(byNearest([], 5, 6), { x: 5, y: 6 });
});
