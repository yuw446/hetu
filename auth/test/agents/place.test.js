import test from 'node:test';
import assert from 'node:assert/strict';
import { NAMED, makeSeen, placeOf, placeOfThing } from '../../src/agents/place.js';
import { TOOLS as OWN } from '../../src/agents/own.js';
import { BOARD_TOOLS } from '../../../src/boards.js';
import { ANSWER_TOOLS } from '../../../src/answers.js';

const me = 'fran@example.com';
const boards = [
  { id: 'desk', name: 'Desk', layout: { panes: [{ id: 'p-0', made: 'a2' }] } },
  {
    id: 'b-1',
    name: 'Lamplight',
    layout: {
      panes: [
        { id: 'p-1', made: 'a1' },
        { id: 'p-2', made: 'a2' },
        { id: 'p-3', piece: '5c1' },
        { id: 'p-4', thought: 't9' },
      ],
    },
  },
  { id: 'judge', name: 'Decisions', layout: { panes: [{ id: 'p-9', made: 'a9', piece: '5c9' }] } },
];
const desk = { look: () => [...boards], isLocked: (_, id) => id === 'judge' },
  how = { wishAt: (id) => (id === 'w1' ? { board: 'b-1', card: 'p-1' } : null) },
  at = (args, result, more) => placeOf(desk, me, args, result, { ...how, ...more });
const cord = { from: 'p-2', out: 'x', to: 'p-1', in: 'y' };
/** What a call would hold that's about card p-1 of board b-1. */
const GIVES = {
  board: 'Lamplight',
  card: 'p-1',
  cards: ['p-1'],
  stack: 'p-1',
  artifact: 'a1',
  wish: 'w1',
  message: 'w1',
  note: '5c1',
  cords: [cord],
  plug: [cord],
  unplug: [cord],
};
/** Tools that say where they are only in their answer, with one such answer. */
const BY_ANSWER = {
  board_selected: { board: { id: 'b-1' } },
  board_view: { board: { id: 'b-1' } },
  board_make: { board: { id: 'b-1' } },
  messages_take: { messages: [{ message: 'm', board: 'b-1', card: 'p-1' }] },
};
/** Tools that are about no board. A new one goes here only if that's so. */
const NOWHERE = [
  'artifact_guide',
  'desk_docs',
  'artifact_list',
  'card_find',
  'artifact_page', // the page of a card shown in a chat
  'artifact_keep',
  'access_ask',
  'note_add_files', // files for the notes, before they're in one
  'board_send', // a board that isn't there yet
  'card_tools',
  'computer_performance',
  'plan_usage',
  'computer_tools',
  'computer_use',
  'app_tools',
  'app_use',
  'feedback_send',
  'feedback_list',
  'feedback_get',
  'start_here',
  'privacy_notice',
];

test('every tool of Hetu’s MCPs shows where the AI is, or is known to be about no board', () => {
  assert.deepEqual(Object.keys(GIVES).sort(), [...NAMED].sort());
  for (const t of [...BOARD_TOOLS, ...ANSWER_TOOLS, ...OWN]) {
    if (NOWHERE.includes(t.name)) continue;
    if (BY_ANSWER[t.name]) {
      assert.equal(at({}, BY_ANSWER[t.name])?.board, 'b-1', t.name);
      continue;
    }
    const has = Object.keys(t.inputSchema.properties || {}).filter((k) => NAMED.includes(k));
    assert.ok(
      has.length,
      `${t.name} names no board or card that place.js knows, so nobody would see an AI at work with it. Name its argument like the others (${NAMED.join(', ')}), or add what its answer says to BY_ANSWER.`,
    );
    for (const k of has) assert.equal(at({ [k]: GIVES[k] })?.board, 'b-1', `${t.name}, by ${k}`);
  }
});
test('a board goes by its id or its name, and what came back is surer', () => {
  assert.deepEqual(at({ board: ' lamplight ' }), { board: 'b-1', card: '' });
  assert.deepEqual(at({ board: 'Desk' }, { board: { id: 'b-1' } }), { board: 'b-1', card: '' });
  assert.deepEqual(at({}, { board: 'b-1', where: { card: 'p-2' } }), { board: 'b-1', card: 'p-2' });
  assert.deepEqual(at({ cards: ['gone', 'p-2'] }), { board: 'b-1', card: 'p-2' });
  for (const a of [{}, null, 'x', [], { board: 7 }, { board: '' }, { card: {} }, { cords: 'x' }, { cords: [null] }])
    assert.equal(at(a), null);
});
test('a card on several boards counts on the one in front of the person', () => {
  assert.equal(at({ artifact: 'a2' }).board, 'desk');
  assert.deepEqual(at({ artifact: 'a2' }, null, { open: 'b-1' }), { board: 'b-1', card: 'p-2' });
  assert.equal(at({ card: 'p-0' }, null, { open: 'b-1' }).board, 'desk');
});
test('a list of made-up ids can’t hold the server up: only its first 40 are looked for', () => {
  let looks = 0;
  const pane = {
      get id() {
        looks++;
        return 'p-x';
      },
    },
    many = { look: () => [{ id: 'b', name: 'B', layout: { panes: [pane] } }], isLocked: () => false },
    ids = Array.from({ length: 20_000 }, (_, i) => `no-${i}`),
    ends = ids.map((id) => ({ from: id, to: id }));
  assert.equal(placeOf(many, me, { cards: ids, cords: ends, plug: ends, unplug: ends }, { card: ids }), null);
  assert.ok(looks <= 100, `${looks} looks at one card`);
  assert.equal(at({ cards: [...ids.slice(0, 39), 'p-1'] })?.card, 'p-1');
  assert.equal(at({ cards: [...ids.slice(0, 40), 'p-1'] }), null);
});
test('an app’s own tool counts at the card that shows the thing', () => {
  const thing = (tool, ids) => placeOfThing(desk, me, tool, ids);
  assert.deepEqual(thing('pieces_write_note', ['5c1']), { board: 'b-1', card: 'p-3' });
  assert.deepEqual(thing('pieces_edit_note', ['5c1']), { board: 'b-1', card: 'p-3' });
  assert.deepEqual(thing('pieces_get', ['pieces:note:5c1']), { board: 'b-1', card: 'p-3' });
  assert.deepEqual(thing('garden_update_thought', ['t9']), { board: 'b-1', card: 'p-4' });
  for (const [tool, ids] of [
    ['invento_get_box', ['5c1']],
    ['constructor_x', ['5c1']],
    ['pieces_get', []],
    ['pieces_get', undefined],
    ['pieces_get', [null]],
  ])
    assert.equal(thing(tool, ids), null);
});
test('the board that decides is never told, by whatever name', () => {
  for (const a of [{ board: 'judge' }, { board: 'Decisions' }, { card: 'p-9' }, { artifact: 'a9' }, { note: '5c9' }])
    assert.equal(at(a), null);
  assert.equal(at({}, { board: { id: 'judge' } }), null);
  assert.equal(at({ wish: 'w2' }, null, { wishAt: () => ({ board: 'judge', card: 'p-9' }) }), null);
  assert.equal(placeOfThing(desk, me, 'pieces_get', ['5c9']), null);
});
test('it’s told only for a connection, and what goes wrong in it never reaches the call', (t) => {
  t.mock.method(console, 'error', () => {});
  const told = [],
    seen = makeSeen({ desk, live: { touched: (...x) => told.push(x) } });
  seen.call(me, undefined, { board: 'b-1' });
  assert.equal(told.length, 0);
  seen.call(me, 'c-1', { board: 'b-1' });
  assert.deepEqual(told, [[me, 'c-1', { board: 'b-1', card: '' }]]);
  makeSeen({
    desk: {
      look: () => {
        throw new Error('no');
      },
    },
    live: {},
  }).call(me, 'c-1', { board: 'b-1' });
});
