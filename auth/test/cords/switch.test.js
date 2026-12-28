import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portsOf } from '../../desk/cords/patch.js';
import { MAX_WAYS, askedOf, cordsLost, gaveBy, listed, wayNumber } from '../../desk/cords/switch-rules.js';
import { decidedOf } from '../../desk/agents/decided.js';
import { makeSwitchCords } from '../../desk/cords/switch-cords.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';

const outs = (more) => portsOf({ id: 's', app: 'route', ...more }).out.map((x) => x.name);
const six = ['a', 'b', 'c', 'd', 'e', 'f'];

test('a Switch by words has the outlets it always had, and one an AI decides has more', () => {
  assert.deepEqual(outs({ ways: ['a'] }), ['r1', 'else']);
  assert.deepEqual(outs({ ways: ['a', 'b'] }), ['r1', 'r2', 'else']);
  assert.deepEqual(outs({ ways: ['a'], by: 'claude' }), ['r1', 'else']);
  assert.deepEqual(outs({ ways: ['a', 'b'], by: 'claude' }), ['r1', 'r2', 'else', 'choice']);
  assert.deepEqual(outs({ ways: ['a'], by: 'model' }), ['r1', 'else', 'unsure', 'sure']);
  assert.deepEqual(outs({ ways: six, by: 'model' }), [
    'r1',
    'r2',
    'r3',
    'r4',
    'r5',
    'else',
    'unsure',
    'choice',
    'sure',
  ]);
  assert.equal(outs({ ways: six }).at(-1), 'choice');
});

test('Choice is the option in its own words, and says nothing when it wasn’t sure', () => {
  const p = { app: 'route', by: 'model', ways: six },
    gave = (way, outlet) => gaveBy(p, { way, answer: 'text' }, outlet);
  assert.deepEqual([gave('r6', 'choice'), gave('r2', 'r2'), gave('r2', 'r1')], ['f', 'text', '']);
  assert.deepEqual([gave('else', 'choice'), gave('else', 'else')], ['Otherwise', 'text']);
  assert.deepEqual([gave('unsure', 'choice'), gave('unsure', 'unsure'), gave('unsure', 'else')], ['', 'text', '']);
  assert.deepEqual([gave('', 'choice'), gave('r9', 'choice')], ['', '']);
  assert.deepEqual(['r1', 'r24', 'r0', 'else', 'run'].map(wayNumber), [1, 24, 0, 0, 0]);
});

test('a question alone is a yes or no, but only for an AI', () => {
  assert.deepEqual(askedOf({ app: 'route', by: 'model', ways: [''], question: 'Is it late?' }), ['Yes']);
  assert.deepEqual(askedOf({ app: 'route', ways: [''], question: 'Is it late?' }), ['']);
  assert.deepEqual(askedOf({ app: 'route', by: 'model', ways: ['', ''], question: 'Is it late?' }), ['', '']);
});

const at = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
test('a board keeps the question and 24 options, and an older page takes none of it away', () => {
  const ways = Array.from({ length: 30 }, (_, i) => `way ${i + 1}`),
    stored = migrate({
      v: LAYOUT_VERSION,
      panes: [at('s', 'route', { by: 'model', ways, question: 'Which?'.padEnd(300, 'x') }), at('b', 'ai')],
      cables: [
        { from: 's', out: 'choice', to: 'b', in: 'text' },
        { from: 's', out: 'r1', to: 'b', in: 'text' },
      ],
    }),
    [s] = stored.panes;
  assert.deepEqual([s.ways.length, s.question.length], [MAX_WAYS, 200]);
  const old = structuredClone(stored);
  old.v = 69;
  old.panes[0].ways = old.panes[0].ways.slice(0, 5);
  old.panes[0].ways[0] = 'changed there';
  delete old.panes[0].question;
  old.cables = old.cables.filter((c) => c.out === 'r1');
  const now = migrate(keepLook(old, stored));
  assert.equal(now.panes[0].ways.length, MAX_WAYS);
  assert.equal(now.panes[0].ways[0], 'changed there');
  assert.equal(now.panes[0].question, s.question);
  assert.deepEqual(now.cables.map((c) => c.out).sort(), ['choice', 'r1']);
  // A page of today that takes them off is heard.
  assert.equal(migrate(keepLook({ ...old, v: LAYOUT_VERSION }, stored)).panes[0].question, undefined);
});

test('a change to a Switch says which cords it would leave without a socket', () => {
  const p = { id: 's', app: 'route', by: 'model', ways: ['a', 'b', 'c'] },
    cables = ['r3', 'else', 'unsure', 'choice', 'sure'].map((out) => ({ from: 's', out, to: 'b', in: 'text' })),
    lost = (change) => cordsLost(p, change, cables).map((c) => c.out);
  assert.deepEqual(lost({ ways: ['a', 'b'] }), ['r3']);
  assert.deepEqual(lost({ by: 'claude' }), ['unsure', 'sure']);
  assert.deepEqual(lost({ by: 'words' }), ['unsure', 'choice', 'sure']);
  assert.deepEqual(lost({ question: 'Which?' }), []);
});

test('deciding another way takes the cords of sockets that go, and going back puts them back', () => {
  const sorted = makeSwitchCords(),
    p = at('s', 'route', { by: 'model', ways: ['a', 'b'] }),
    l = {
      panes: [p, at('b', 'ask'), at('r', 'range'), at('w', 'slider')],
      cables: [
        { from: 's', out: 'r1', to: 'b', in: 'text' },
        { from: 's', out: 'unsure', to: 'b', in: 'text' },
        { from: 's', out: 'sure', to: 'r', in: 'level' },
      ],
    },
    change = (by) => {
      p.by = by;
      l.cables = sorted(l, p);
      return l.cables.map((c) => c.out).sort();
    };
  assert.deepEqual(change('claude'), ['r1']);
  assert.deepEqual(change('words'), ['r1']);
  assert.deepEqual(change('model'), ['r1', 'sure', 'unsure']);
  // A Key card's cord is a yes to use that key, so it isn't given again by itself.
  l.panes.push(at('k', 'key'));
  l.cables.push({ from: 'k', out: 'key', to: 's', in: 'key-in' });
  assert.ok(!change('words').includes('key'));
  assert.deepEqual(change('model'), ['r1', 'sure', 'unsure']);
  // What was plugged in meanwhile, where one cord goes, stays.
  change('claude');
  l.cables.push({ from: 'w', out: 'level', to: 'r', in: 'level' });
  assert.deepEqual(change('model'), ['level', 'r1', 'unsure']);
});

test('what it decided is said in words, for the card and for an agent', () => {
  const p = { app: 'route', by: 'model', ways: ['Today', 'Later'] };
  const d = (way, by, pane = p) => decidedOf(pane, { way, by });
  assert.equal(decidedOf(p, { way: '' }), null);
  assert.deepEqual(d('r1', 'My, router, 97% sure'), {
    way: 'r1',
    picked: 1,
    says: 'Today',
    sure: 0.97,
    who: 'My, router',
    lean: '',
    changed: false,
  });
  const no = d('unsure', 'OpenRouter, 55% sure of way 2, too little');
  assert.deepEqual([no.picked, no.says, no.sure, no.who, no.lean], [0, 'Not sure', 0.55, 'OpenRouter', 'Later']);
  assert.deepEqual([d('else', 'Claude').says, d('else', 'Claude').sure], ['Otherwise', null]);
  const one = { app: 'route', by: 'model', ways: [''], question: 'Is it late?' };
  assert.deepEqual([d('r1', 'X, 90% sure', one).says, d('else', 'X, 80% sure', one).says], ['Yes', 'No']);
});

test('options that changed since don’t pass for what it chose', () => {
  const p = { app: 'route', by: 'model', question: '1. How urgent?', ways: ['Today', 'Later'] },
    c = { way: 'r1', by: 'X, 91% sure', chose: listed(p) };
  assert.equal(decidedOf(p, c).changed, false);
  const now = decidedOf({ ...p, ways: ['Jumbo juice', 'Later'] }, c);
  assert.deepEqual([now.says, now.changed], ['Today', true]);
  assert.equal(decidedOf({ ...p, ways: ['Today'] }, c).says, 'Today');
  assert.equal(decidedOf({ ...p, question: 'How long?' }, c).changed, true);
});
