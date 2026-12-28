// What a step may lead to (src/agents/step-kinds.js), and that a line's kinds only ever take away (desk/agents/level-kinds.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RISKS } from '../../desk/agents/risks.js';
import {
  LEADS_TO,
  LEAD_KINDS,
  LEVEL_LEADS,
  heldBy,
  leadsOf,
  moreLeads,
  strictestLeads,
  withHeld,
} from '../../desk/agents/level-kinds.js';
import { LEVELS, RANK } from '../../desk/agents/user-levels.js';
import { APPS } from '../../src/agents/tool-kinds.js';
import { isEntered, makeStepKinds, saysNo } from '../../src/agents/step-kinds.js';
import * as mcp from './all-tools.js';

const ME = 'fran@example.com',
  NOTE = '0123456789abcdef';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 240, h: 240, ...more }),
  cord = (from, out, to, i) => ({ from, out, to, in: i }),
  board = (id, panes, cables = []) => ({ id, name: id, layout: { panes, cables } });
const HOSTS = { calm: [], posts: ['a.example'], pays: ['api.openai.com'] };
function world(boards, more = {}) {
  const kindsOf = makeStepKinds({
    desk: { list: () => boards },
    reach: (e, id) => (Object.hasOwn(HOSTS, id) ? { hosts: HOSTS[id] } : null),
    ...more,
  });
  return (tool, args) => kindsOf(ME, tool, args);
}
/** A slider and a note that lead to a custom card that posts, one more that nothing leads to, and a button that starts an AI. */
const ROOM = () =>
  board(
    'room',
    [
      pane('dial', 'slider'),
      pane('words', 'note', { piece: NOTE }),
      pane('post', 'made', { made: 'posts' }),
      pane('calm', 'made', { made: 'calm' }),
      pane('go', 'button'),
      pane('ai', 'ai'),
      pane('rows', 'records'),
      pane('lamp', 'homelight'),
    ],
    [
      cord('dial', 'level', 'calm', 'level'),
      cord('calm', 'text', 'post', 'text'),
      cord('words', 'text', 'post', 'text'),
      cord('go', 'go', 'ai', 'go'),
      cord('ai', 'text', 'rows', 'text'),
    ],
  );

test('every tool that changes something has an entry, and one without counts as not known', () => {
  for (const { name } of mcp.names()) assert.ok(isEntered(name), `${name}: say in step-kinds.js what it leads to`);
  const of = world([ROOM()]);
  for (const name of ['something_new', 'invento_burn_box', 'constructor', '__proto__', '']) {
    assert.equal(isEntered(name), false, name);
    assert.deepEqual(of(name, {}), ['unknown'], name);
  }
  assert.ok(APPS.test('invento_burn_box'), 'an app’s new tool isn’t let off by its name');
});

test('using a card counts with everything it leads to, also what waits there', () => {
  const of = world([ROOM()]);
  assert.deepEqual(of('card_use', { card: 'dial', inputs: { level: 1 } }), ['sends', 'internet']);
  assert.deepEqual(of('card_use', { card: 'go' }), ['deletes', 'money', 'changes']);
  assert.deepEqual(of('card_use', { card: 'lamp' }), ['devices']);
  assert.deepEqual(of('card_use', { card: 'gone' }), ['unknown']);
  assert.deepEqual(of('card_use', {}), ['unknown']);
  assert.deepEqual(of('card_use', { use: 'u1' }), [], 'only hears how it went');
  assert.deepEqual(of('card_use', { use: 'u1', card: 'dial' }), ['sends', 'internet']);
});

test('a cord, a setting, new code and new words count as what they set off right then, and not what waits for Start', () => {
  const of = world([ROOM()]);
  assert.deepEqual(of('board_cords', { plug: [cord('dial', 'level', 'calm', 'level')] }), ['sends', 'internet']);
  assert.deepEqual(of('board_cords', { plug: [cord('dial', 'level', 'rows', 'text')] }), ['deletes', 'changes']);
  assert.deepEqual(of('board_cords', { plug: [cord('dial', 'level', 'lamp', 'light')] }), ['devices']);
  assert.deepEqual(of('board_cords', { plug: [cord('words', 'text', 'ai', 'text')] }), [], 'it waits for Start');
  assert.deepEqual(of('board_cords', { unplug: [cord('dial', 'level', 'calm', 'level')] }), []);
  assert.deepEqual(of('board_set_card', { card: 'dial' }), ['sends', 'internet']);
  assert.deepEqual(of('board_set_card', { card: 'ai', prompt: 'x' }), []);
  assert.deepEqual(of('board_move_cards', { cards: ['calm'], to: 'other' }), ['sends', 'internet']);
  assert.deepEqual(of('artifact_update', { artifact: 'calm', code: 'x' }), ['sends', 'internet']);
  assert.deepEqual(of('artifact_update', { artifact: 'calm', name: 'x', howto: 'y' }), []);
  assert.deepEqual(of('artifact_make', { code: 'x' }), []);
  assert.deepEqual(of('artifact_make', { code: 'x', hosts: ['api.openai.com'] }), ['money', 'sends', 'internet']);
  assert.deepEqual(of('artifact_make', { code: 'x', cords: [{ out: 'text', to: 'post', in: 'text' }] }), [
    'sends',
    'internet',
  ]);
  assert.deepEqual(of('board_add_card', { artifact: 'pays' }), ['money', 'sends', 'internet']);
  assert.deepEqual(of('board_add_card', { artifact: 'nobody-knows' }), ['unknown']);
  assert.deepEqual(of('board_add_card', { kind: 'slider' }), []);
  assert.deepEqual(of('board_swap_card', { card: 'calm', artifact: 'pays' }), ['money', 'sends', 'internet']);
  assert.deepEqual(of('board_make', { cards: [{ kind: 'artifact', artifact: 'posts' }] }), ['sends', 'internet']);
});

test('a chain counts as soon as something starts it without a press', () => {
  const chain = (starter, out = 'go') =>
      board(
        'b',
        [pane('n', 'note', { piece: NOTE }), starter, pane('ai', 'ai'), pane('s', 'send')],
        [cord('n', 'text', 'ai', 'text'), cord('ai', 'text', 's', 'text'), cord('x', out, 'ai', 'go')],
      ),
    steps = [
      ['pieces_write_note', { id: NOTE }],
      ['board_set_card', { card: 'ai', prompt: 'x' }],
      ['board_cords', { plug: [cord('n', 'text', 'ai', 'text')] }],
    ];
  const all = (starter, want) => {
    const of = world([chain(starter)]);
    for (const [tool, args] of steps) assert.deepEqual(of(tool, args), want, `${starter.app} ${starter.on} ${tool}`);
  };
  for (const app of ['timer', 'arrival', 'hook', 'listen', 'spot']) {
    all(pane('x', app, { on: true }), ['money', 'sends']);
    all(pane('x', app), []);
  }
  all(pane('x', 'button'), []);
  all(pane('x', 'made', { made: 'calm' }), ['money', 'sends']); // its code presses for itself

  // The cord that joins them is the step itself, and a chain on another board is reached through its card.
  const apart = chain(pane('x', 'timer', { on: true }));
  apart.layout.cables = apart.layout.cables.slice(1, 2);
  assert.deepEqual(world([apart])('board_cords', { plug: [cord('x', 'go', 'ai', 'go')] }), ['money', 'sends']);
  assert.deepEqual(world([apart])('board_cords', { plug: [cord('n', 'text', 'ai', 'text')] }), []);
  assert.deepEqual(world([apart])('artifact_make', { code: 'x', cords: [{ out: 'done', to: 'ai', in: 'go' }] }), [
    'money',
    'sends',
  ]);
  const joins = { cords: [{ out: 'go', to: 'ai', in: 'go' }] };
  assert.deepEqual(world([apart])('board_add_card', { kind: 'button', ...joins }), []);
  assert.deepEqual(world([apart])('board_add_card', { kind: 'midi', ...joins }), ['money', 'sends']);
  assert.deepEqual(world([apart])('board_add_card', { kind: 'timer', ...joins }), []);
  assert.deepEqual(world([apart])('board_add_card', { kind: 'timer', on: true, ...joins }), ['money', 'sends']);
  const byThis = { cords: [{ from: 'this', out: 'go', to: 'ai', in: 'go' }] };
  assert.deepEqual(world([apart])('board_add_card', { kind: 'timer', on: true, ...byThis }), ['money', 'sends']);
  assert.deepEqual(world([apart])('board_add_card', { kind: 'timer', ...byThis }), []);

  // The step that switches it on.
  const off = world([chain(pane('x', 'timer'))]);
  for (const card of ['x', ' x ']) {
    assert.deepEqual(off('board_set_card', { card, on: true }), ['money', 'sends']);
    assert.deepEqual(off('board_set_card', { card, on: false }), []);
    assert.deepEqual(off('board_set_card', { card, every: 5 }), []);
  }
  assert.deepEqual(world([chain(pane('x', 'timer', { on: true }))])('board_set_card', { card: 'x', every: 5 }), [
    'money',
    'sends',
  ]);

  // A board that's made, whole.
  const make = (on, more = []) => ({
    cards: [
      { key: 't', kind: 'timer', on },
      { key: 'a', kind: 'semantic' },
      { key: 's', kind: 'send_webhook' },
      ...more,
    ],
    cords: [cord('t', 'go', 'a', 'go'), cord('a', 'text', 's', 'text')],
  });
  assert.deepEqual(world([apart])('board_make', make(true)), ['money', 'sends']);
  assert.deepEqual(world([apart])('board_make', make(false)), []);
  assert.deepEqual(world([])('board_make', make(false, [{ key: 'm', kind: 'artifact', artifact: 'posts' }])), [
    'sends',
    'internet',
  ]);
  assert.deepEqual(world([])('board_make', make(false, [{ key: 'm', artifact: 'nobody-knows' }])), ['unknown']);
  const inner = board('in', [pane('i', 'enter'), pane('s', 'send')], [cord('i', 'text', 's', 'text')]),
    outer = (on) =>
      board(
        'out',
        [pane('n', 'note', { piece: NOTE }), pane('x', 'timer', on ? { on } : {}), pane('c', 'chain', { board: 'in' })],
        [cord('n', 'text', 'c', 'text'), cord('x', 'go', 'c', 'go')],
      );
  assert.deepEqual(world([outer(true), inner])('pieces_write_note', { id: NOTE }), ['sends']);
  assert.deepEqual(
    world([inner])('board_make', {
      cards: [
        { key: 't', kind: 'timer', on: true },
        { key: 'c', kind: 'chain', holds: 'in' },
      ],
      cords: [cord('t', 'go', 'c', 'go')],
    }),
    ['sends'],
  );
  assert.deepEqual(world([outer(false), inner])('pieces_write_note', { id: NOTE }), []);
});

test('a note is known however it’s named, on every board it’s on', () => {
  const of = world([ROOM(), board('two', [pane('n', 'note', { piece: NOTE })])]);
  for (const id of [NOTE, ` ${NOTE} `, [NOTE], [[NOTE]], `pieces:note:${NOTE}`])
    for (const tool of ['pieces_write_note', 'pieces_edit_note', 'pieces_restore_version', 'pieces_move_to_bin'])
      assert.deepEqual(of(tool, { id }), ['sends', 'internet'], `${tool} ${JSON.stringify(id)}`);
  assert.deepEqual(of('pieces_write_note', { title: 'New' }), []);
  assert.deepEqual(of('pieces_name_version', { id: NOTE }), []);
});

test('other tools: what they do whatever is put in, and an app’s by what it said', () => {
  const of = world([ROOM()], { appKinds: (e, a) => (a.tool === 'known' ? ['sends', 'changes'] : null) });
  assert.deepEqual(of('app_use', { tool: 'known', inputs: {} }), ['sends', 'changes']);
  assert.deepEqual(of('app_use', { tool: 'other' }), ['unknown']);
  assert.deepEqual(of('computer_use', { tool: 'x' }), ['computer', 'unknown']);
  assert.deepEqual(of('video_make', { card: 'v' }), ['money', 'sends']);
  assert.deepEqual(of('todo_delete_tasks', { ids: ['1'] }), ['deletes']);
  assert.deepEqual(of('board_get', {}), []);
  for (const args of [
    null,
    undefined,
    'x',
    [],
    { cards: 'x' },
    { plug: 'x', cords: { to: 'post' } },
    { plug: [null, 7] },
  ])
    for (const { name } of mcp.names()) assert.ok(Array.isArray(of(name, args)), name);
});

test('the levels: which can be what, and what isn’t a word is no', () => {
  assert.deepEqual(
    LEAD_KINDS,
    Object.keys(RISKS).filter((k) => !['changes', 'unknown'].includes(k)),
  );
  assert.deepEqual(Object.keys(LEVEL_LEADS), Object.keys(LEVELS));
  assert.deepEqual(new Set(Object.values(LEVEL_LEADS.look)), new Set(['no']));
  const { edit } = LEVEL_LEADS;
  assert.deepEqual([edit.deletes, edit.money, edit.access, edit.sends], ['ask', 'ask', 'ask', 'ask']);
  assert.deepEqual([edit.devices, edit.computer, edit.personal, edit.internet], ['no', 'yes', 'yes', 'yes']);
  for (const [k, can] of Object.entries(LEADS_TO))
    for (const v of Object.values(LEVEL_LEADS)) assert.ok(can.includes(v[k]), k);
  assert.deepEqual(new Set(Object.values(leadsOf(null))), new Set(['']), 'a line from before has none');
  const odd = leadsOf({ deletes: 'yes', devices: 'yes', money: 'sure', computer: null, personal: 'yes' });
  assert.deepEqual(
    [odd.deletes, odd.devices, odd.money, odd.computer, odd.personal, odd.internet],
    ['ask', 'no', 'no', 'no', 'yes', ''],
  );
  assert.equal(strictestLeads(leadsOf(null), LEVEL_LEADS.edit, { deletes: 'no' }).deletes, 'no');
  assert.equal(moreLeads(LEVEL_LEADS.edit, LEVEL_LEADS.suggest), true);
  assert.equal(moreLeads(LEVEL_LEADS.edit, leadsOf(null)), false, 'as before held nothing back');
  assert.equal(moreLeads(leadsOf(null), LEVEL_LEADS.edit), true, 'so going back to that takes the check');
});

test('not known goes by the strictest of the seven that can be set, and the answer names one kind', () => {
  const lines = (more) => leadsOf({ ...Object.fromEntries(LEAD_KINDS.map((k) => [k, 'yes'])), ...more });
  assert.deepEqual(heldBy(lines({ money: 'no' }), ['unknown']), { is: 'no', kind: 'unknown' });
  assert.deepEqual(heldBy(lines({ money: 'no' }), ['sends', 'money']), { is: 'no', kind: 'money' });
  assert.deepEqual(heldBy(lines(), ['sends']), { is: 'ask', kind: 'sends' });
  assert.deepEqual(heldBy(lines(), ['computer', 'changes']), { is: '', kind: '' });
  assert.deepEqual(heldBy(LEVEL_LEADS.edit, ['unknown']), { is: 'ask', kind: 'unknown' });
  assert.deepEqual(heldBy(LEVEL_LEADS.edit, ['computer', 'unknown']), { is: 'ask', kind: 'unknown' });
  assert.deepEqual(heldBy(LEVEL_LEADS.edit, ['devices', 'unknown']), { is: 'no', kind: 'devices' });
  assert.deepEqual(heldBy(LEVEL_LEADS.look, ['unknown']), { is: 'no', kind: 'unknown' });
  assert.deepEqual(heldBy(leadsOf(null), ['unknown']), { is: '', kind: '' });
  for (const k of [...LEAD_KINDS, 'unknown']) {
    assert.ok(saysNo(k).includes(k === 'unknown' ? 'can’t tell' : RISKS[k].word));
    for (const other of LEAD_KINDS)
      if (other !== k) assert.ok(!new RegExp(`\\b${RISKS[other].word}\\b`).test(saysNo(k)), `${k} names ${other}`);
  }
});

test('no answer is ever looser with kinds than without: every tool, card, level and line', () => {
  const of = world([ROOM()], { appKinds: (e, a) => (a.tool ? ['sends', 'personal'] : null) }),
    steps = new Set();
  for (const { name } of mcp.names())
    for (const id of ROOM().layout.panes.map((p) => p.id))
      steps.add(
        JSON.stringify(
          of(name, {
            id: NOTE,
            card: id,
            cards: [id],
            artifact: 'posts',
            tool: 'x',
            code: 'x',
            plug: [{ from: 'dial', out: 'level', to: id, in: 'x' }],
          }),
        ),
      );
  for (const k of Object.keys(RISKS)) steps.add(JSON.stringify([k]));
  assert.ok(steps.size > 8);
  const lines = [null, ...Object.values(LEVEL_LEADS)];
  for (const base of [...lines])
    for (const k of LEAD_KINDS) for (const v of ['no', 'ask', 'yes', '', 'odd']) lines.push({ ...base, [k]: v });
  let stricter = 0;
  for (const step of steps)
    for (const line of lines)
      for (const answer of RANK) {
        const got = withHeld(answer, heldBy(leadsOf(line), JSON.parse(step)));
        assert.ok(
          RANK.indexOf(got) <= RANK.indexOf(answer),
          `${step} ${JSON.stringify(line)}: ${answer} became ${got}`,
        );
        if (got !== answer) stricter++;
        if (!line) assert.equal(got, answer, 'a line from before changes nothing');
      }
  assert.ok(stricter > 100);
});
