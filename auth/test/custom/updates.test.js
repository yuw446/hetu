// What "Update all" lists, and what's ticked beforehand (desk/custom/update-rules.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardsIn, makeTicks, plainOf, takeable, updatesOf } from '../../desk/custom/update-rules.js';

const pane = (id, made) => ({ id, app: 'made', made }),
  board = (id, ...panes) => ({ id, name: id, layout: { panes } }),
  change = (id, more = {}) => ({
    id,
    offer: `o-${id}`,
    reach: '',
    says: [],
    mind: '',
    care: '',
    whole: true,
    open: false,
    ...more,
  }),
  list = (offered, more = {}) =>
    updatesOf({
      offered,
      stacks: [],
      boards: [board('a', pane('p1', 'x'), pane('p2', 'y')), board('b', pane('p3', 'z'), pane('p4', 'x'))],
      marked: () => false,
      current: 'a',
      ...more,
    });

test('plain updates are ticked, the open board’s first, and a card that’s gone isn’t listed', () => {
  const rows = list([change('z'), change('x'), change('gone')]);
  assert.deepEqual(rows.map((r) => [r.x.id, r.board.id, r.more, r.ticked]), [['x', 'a', 1, true], ['z', 'b', 0, true]]); // prettier-ignore
  assert.equal(takeable(rows), 2);
});

test('what asks for a look first is listed without a tick', () => {
  for (const more of [
    { mind: 'site' },
    { mind: 'cords' },
    { care: undefined },
    { care: 'This card’s code came from someone else.' },
    { care: 'The AI read text from outside Hetu, or another board.' },
    { read: ['p9'] },
    { from: ['Other'] },
    { tests: { is: 'failed', of: 3, failed: [{ say: 'no' }] } },
    { tests: { is: 'waiting' } },
  ]) {
    const [r] = list([change('x', more)]);
    assert.equal(r.ticked, false, JSON.stringify(more));
    assert.equal(r.alone, '');
    if (!more.mind) assert.ok(r.mind, JSON.stringify(more));
  }
  assert.equal(
    list([change('x', { says: ['It can change the rows in “A” on B. A copy of them is kept first.'] })])[0].ticked,
    true,
  );
  assert.equal(list([change('x', { tests: { is: 'passed' } })])[0].ticked, true);
  assert.deepEqual(list([change('x', { tests: { is: 'passed', only: true } })]), [], 'it goes in by itself');
});

test('“All” ticks only the plain ones, whatever the reason beside the others', () => {
  const others = [
      { mind: 'site' },
      { mind: 'cords' },
      { care: 'This card’s code came from someone else.' },
      { care: 'The AI read text from outside Hetu, or another board.' },
      { care: 'This work began without a message from you.' },
      { care: 'It asks a site, and knows things of yours.' },
      { care: undefined },
      { read: ['p9'] },
      { from: ['Other'] },
      { tests: { is: 'failed', of: 3, failed: [{ say: 'no' }] } },
      { tests: { is: 'waiting' } },
      { whole: false },
    ],
    names = ['plain', ...others.map((_, i) => `r${i}`)],
    rows = list([change('plain'), ...others.map((more, i) => change(`r${i}`, more))], {
      boards: [board('a', ...names.map((n) => pane(`p-${n}`, n)))],
    });
  assert.equal(rows.length, names.length);
  assert.deepEqual(plainOf(rows).map((r) => r.x.id), ['plain']); // prettier-ignore
});

test('what can’t be taken here has no tick at all', () => {
  const rows = [
    ...list([change('x', { whole: false })]),
    ...list([change('x', { whole: false, joins: true, why: '' })]),
    ...list([change('x', { whole: false, open: true })]),
    ...list([change('x')], { marked: (id) => id === 'p4' }),
  ];
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.alone && !r.ticked));
  assert.equal(takeable(rows), 0);
});

test('a linked stack whose original changed is one of them', () => {
  const stacks = [{ stack: 'p2', board: 'a', sum: 's', says: '2 changes', ai: true }, { stack: 'gone', board: 'a', sum: 's', says: '' }]; // prettier-ignore
  const rows = list([change('z')], { stacks });
  assert.deepEqual(rows.map((r) => [!!r.stack, r.says]), [[true, ['By an AI: 2 changes.']], [false, []]]); // prettier-ignore
});

test('a tick goes when the row gets another reason to look first, and unticked stays so', () => {
  const { on, tick } = makeTicks(new Map()),
    row = (more = {}) => ({ key: 'k', alone: '', mind: '', says: [], ticked: true, ...more }),
    fails = row({ mind: 'It fails 1 of 2 tests.', ticked: false });
  assert.equal(on(row()), true);
  tick(row(), true);
  assert.equal(on(fails), false, 'they ticked it before it failed');
  tick(fails, true);
  assert.equal(on(fails), true);
  assert.equal(on({ ...fails, mind: 'It fails 2 of 2 tests.' }), false);
  assert.equal(on({ ...fails, alone: 'It’s sensitive.' }), false);
  tick(row(), false);
  assert.equal(on(row()), false);
  assert.equal(on(row({ says: ['It has a new socket.'] })), false);
});

test('cards that are used as one are one row, which is ticked only when each of them is plain', () => {
  const goes = (more = {}) => ({
      with: [{ card: 'p', name: 'B', is: 'ready' }],
      all: { id: 'g', stamp: 's', card: 'c', ...more },
    }),
    pair = (all, one = {}) =>
      list([change('x', { goes: goes(all), ...one }), change('y', { goes: goes(all) }), change('z')]),
    rows = pair();
  assert.deepEqual(rows.map((r) => [r.parts?.length || 1, r.ticked, r.alone]), [[2, true, ''], [1, true, '']]); // prettier-ignore
  assert.deepEqual([takeable(rows), cardsIn(rows)], [2, 3]);
  const asked = pair({}, { care: 'This card’s code came from someone else.' })[0];
  assert.deepEqual([asked.ticked, asked.mind], [false, 'This card’s code came from someone else.']);
  // One that the board changes with, or that waits for a look at one of them first, isn't taken from the list; nor is one with a sensitive card.
  assert.match(pair({ more: true })[0].alone, /The board changes with them/);
  assert.match(pair({ stamp: undefined })[0].alone, /a press of its own first/);
  assert.match(pair({}, { open: true })[0].alone, /open in the editor/);
  assert.deepEqual([takeable(pair({ more: true })), cardsIn(pair({ more: true }))], [1, 1]);
});

test('half of a change isn’t ticked while the other half isn’t ready', () => {
  const half = (is, more = {}) => list([change('x', { goes: { with: [{ card: 'p', name: 'B', is }], ...more } })])[0];
  for (const is of ['making', 'failed', 'left']) assert.deepEqual([half(is).ticked, half(is).alone], [false, ''], is);
  assert.equal(half('ready', { look: true }).ticked, false);
  assert.deepEqual([half('ready').ticked, half('used').ticked], [true, true]);
});
