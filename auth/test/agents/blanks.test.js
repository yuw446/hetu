import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blanksIn, blanksFor, filledIn, safeBlanks, MAX_BLANKS } from '../../desk/agents/blanks.js';
import { moved, gap } from '../../desk/agents/prompt.js';
import { portsOf, shortOf, nextInLine, refusal, foldChain } from '../../desk/cords/patch.js';
import { migrate, keepLook, LAYOUT_VERSION } from '../../desk/boards/layout.js';

const names = (t) => blanksIn(t).map((b) => (b.otherwise === undefined ? b.name : [b.name, b.otherwise]));
test('placeholders are read from the text of a prompt', () => {
  assert.deepEqual(names('A {{topic}} and { {{ my mood : calm, or not }} } {{诗}} {{topic}}'), [
    'topic',
    ['my mood', 'calm, or not'],
    '诗',
    'topic',
  ]);
  assert.deepEqual(names('{{}} {{ }} {a} {{a\nb}} {{x{y}}} {{: b}}'), []);
  assert.deepEqual(names('{{a:}}'), [['a', '']], 'nothing is something to use instead');
  assert.equal(new Set(names(Array.from({ length: 9 }, (_, i) => `{{n${i}}}`).join(' '))).size, MAX_BLANKS);
});
test('what fills a placeholder is never read for placeholders, nor for $&', () => {
  assert.equal(
    filledIn('Hi {{a}}, {{b}}.', (n) => (n === 'a' ? '{{b}} $&' : 'you')),
    'Hi {{b}} $&, you.',
  );
});
test('a name keeps its inlet, also when it’s renamed or others come and go', () => {
  const was = blanksFor('{{a}} {{b}}');
  assert.deepEqual(was, [
    { port: 'b1', name: 'a' },
    { port: 'b2', name: 'b' },
  ]);
  assert.deepEqual(blanksFor('{{b}} {{a}}', was), was);
  assert.deepEqual(blanksFor('{{cat}} {{b}}', was), [
    { port: 'b1', name: 'cat' },
    { port: 'b2', name: 'b' },
  ]);
  assert.deepEqual(blanksFor('{{b}}', was), [{ port: 'b2', name: 'b' }]);
  assert.deepEqual(blanksFor('{{b}} {{c}} {{d}}', [was[1]]), [
    { port: 'b1', name: 'c' },
    was[1],
    { port: 'b3', name: 'd' },
  ]);
  assert.deepEqual(
    safeBlanks([
      { port: 'b9', name: 'x' },
      { port: 'b1', name: ' x' },
      { port: 'b2', name: 'x' },
      { port: 'b2', name: 'y' },
      null,
      { port: 'b1', name: '<b>' },
    ]),
    [
      { port: 'b1', name: '<b>' },
      { port: 'b2', name: 'x' },
    ],
  );
});
test('a block moves with its spaces', () => {
  const go = (t, at) => {
    const from = t.indexOf('{{'),
      to = t.indexOf('}}') + 2,
      m = moved(t, from, to, at < 0 ? t.length : at);
    if (!m) return null;
    const out = t.slice(0, m.start) + m.text + t.slice(m.end);
    assert.equal(out.slice(m.block, m.block + to - from), t.slice(from, to));
    return out;
  };
  assert.equal(go('A {{x}} by the sea', -1), 'A by the sea {{x}}');
  assert.equal(go('A {{x}} by the sea', 0), '{{x}} A by the sea');
  assert.equal(go('A cat, {{x}}.', 2), 'A {{x}} cat,.');
  assert.equal(go('写{{x}}一首诗', 7), '写一{{x}}首诗');
  assert.equal(go('A {{x}} b', 3), null);
  assert.deepEqual(
    [gap('a haiku b', 3), gap('a haiku b', 6), gap('a haiku b', 2), gap('写一首诗', 2)],
    [2, 7, 2, 2],
    'not into the middle of a word',
  );
});
const pane = (id, more = {}) => ({ id, app: 'ai', x: 0, y: 0, w: 480, h: 360, ...more }),
  blanks = [{ port: 'b1', name: 'topic' }];
test('each placeholder is an inlet that sets the card off, and stays on the board', () => {
  const b = pane('b', { blanks }),
    layout = { panes: [pane('a'), b], cables: [{ from: 'a', out: 'text', to: 'b', in: 'b1' }] };
  assert.deepEqual(
    portsOf(b)
      .in.map((p) => shortOf(p, b))
      .slice(-1),
    ['topic'],
  );
  assert.deepEqual(nextInLine(layout, 'a'), ['b']);
  assert.deepEqual(nextInLine({ ...layout, cables: [{ from: 'a', out: 'text', to: 'b', in: 'prompt' }] }, 'a'), []);
  assert.equal(refusal({ ...layout, cables: [] }, layout.cables[0]), '');
  assert.match(refusal({ panes: [pane('a'), pane('b')], cables: [] }, layout.cables[0]), /nothing to plug/);
  const kept = migrate({ v: LAYOUT_VERSION, panes: layout.panes, cables: layout.cables });
  assert.deepEqual([kept.panes[1].blanks, kept.cables], [blanks, layout.cables]);
  assert.deepEqual(
    migrate(keepLook({ v: 15, panes: [pane('a'), pane('b')], cables: layout.cables }, kept)).panes[1].blanks,
    blanks,
    'an older page doesn’t lose them',
  );
  const note = {
    id: 'n',
    app: 'made',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    ports: { in: [], out: [{ name: 'text', type: 'text', label: 'x' }] },
  };
  assert.match(
    foldChain(
      { panes: [note, ...layout.panes], cables: [{ from: 'n', out: 'text', to: 'b', in: 'b1' }] },
      'b',
      () => 'z',
    ).problem || '',
    /in part/,
  );
});

test('a page from before sockets said what they are for does not take that off a card', () => {
  const port = { name: 'a', type: 'text', label: 'A' },
    card = (ports, made = 'a000000000001') => ({
      v: LAYOUT_VERSION,
      cables: [],
      panes: [{ id: 'm', app: 'made', made, x: 0, y: 0, w: 312, h: 312, ports: { in: [ports], out: [] } }],
    });
  const stored = card({ ...port, about: 'What it is for' }),
    of = (l) => l.panes[0].ports.in[0].about;
  assert.equal(of(keepLook(card(port), stored)), 'What it is for');
  assert.equal(of(keepLook(card({ ...port, about: 'New' }), stored)), 'New');
  assert.equal(of(keepLook(card(port, 'a000000000002'), stored)), undefined, 'another card');
});
