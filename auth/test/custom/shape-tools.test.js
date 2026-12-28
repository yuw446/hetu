// An agent giving a custom card a value for one shape of screen (src/custom/shape-tools.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, E } from '../agents/agent-boot.js';
import { settingsOf, shapesTold } from '../../src/agents/settings-told.js';

const V = { name: 'video', type: 'video' };
const WIDE = { blur: 0.35, focus: 0.83, on: true, kind: 'Fine', apiKey: 'abc', past: [1, 2] };

async function lab(t, state = WIDE) {
  const { site } = await boot(t),
    { made, desk } = site,
    board = made.tool(E, 'board_make', { name: 'Lab', author: 'claude' }).board.id,
    card = made.tool(E, 'artifact_make', { name: 'Blur', code: '<p>Blur</p>', outlets: [V], board }).card;
  const at = () => desk.list(E).find((b) => b.id === board),
    change = (fn) => assert.equal(desk.change(E, board, fn).status, 200);
  change((l) => l.panes.push({ id: 'web', app: 'site', x: 900, y: 0, w: 480, h: 360, shapes: ['3:4'] }));
  if (state)
    assert.equal(
      made.keep(E, card, { state: JSON.stringify(state), version: 1, by: 'you', turn: made.turns(E)[card] }).status,
      200,
    );
  return {
    ...{ made, desk, board, card, at, change },
    set: (args) => made.tool(E, 'board_set_card', { board, card, author: 'claude', ...args }),
    state: () => made.card(E, card).state,
  };
}

test('it goes in for that shape alone, null is Wide’s again, and what the card had is kept', async (t) => {
  const { made, card, set, state } = await lab(t);
  const r = set({ screen: 'upright', values: { focus: 0.42, on: false } });
  assert.equal(r.status, 200, r.message);
  assert.deepEqual(r.for_shapes, { upright: { focus: 0.42, on: false } });
  assert.deepEqual(state(), { ...WIDE, 'hetu:shapes': { upright: { focus: 0.42, on: false } } });
  assert.deepEqual(made.savedAs(E, card, () => true).state, WIDE);
  assert.equal(set({ screen: '3:4', values: { kind: 'Fast' } }).status, 200);
  assert.equal(set({ screen: 'upright', values: { focus: null } }).status, 200);
  assert.deepEqual(state()['hetu:shapes'], { upright: { on: false }, '3:4': { kind: 'Fast' } });
});

test('Wide, another shape, a name or a kind it doesn’t have, and what an AI may not read are refused', async (t) => {
  const { set, state } = await lab(t);
  const no = (args, why) => {
    const r = set(args);
    assert.notEqual(r.status, 200, JSON.stringify(args));
    assert.match(r.message, why);
  };
  no({ values: { focus: 0.4 } }, /Give the screen/);
  no({ screen: 'wide', values: { focus: 0.4 } }, /Fran sets that/);
  no({ screen: '1:1', values: { focus: 0.4 } }, /No Website card/);
  no({ screen: 'upright' }, /values is/);
  no({ screen: 'upright', values: { nothing: 1 } }, /has no setting/);
  no({ screen: 'upright', values: { apiKey: 'x' } }, /has no setting/);
  no({ screen: 'upright', values: { past: [1] } }, /has no setting/);
  no({ screen: 'upright', values: { 'hetu:shapes': {} } }, /has no setting/);
  no({ screen: 'upright', values: { focus: '0.4' } }, /give a number/);
  no({ screen: 'upright', values: { kind: 'x'.repeat(200) } }, /give a string/);
  no({ screen: 'upright', values: { focus: 0.83, blur: 0.1 }, prompt: 'hi' }, /prompt isn’t/);
  assert.deepEqual(state(), WIDE, 'nothing of it went in');
});

test('a sensitive card, and one that saved nothing, stay as they are', async (t) => {
  const { desk, card, set, state } = await lab(t);
  for (const kind of ['private', 'locked']) {
    assert.deepEqual(desk.locks.set(E, [card], kind), [card]);
    assert.equal(set({ screen: 'upright', values: { focus: 0.4 } }).status, 400, kind);
  }
  desk.locks.set(E, [card], '');
  desk.locks.setLive(E, [card], true);
  assert.match(set({ screen: 'upright', values: { focus: 0.4 } }).message, /open to AIs/);
  assert.deepEqual(state(), WIDE);
  const bare = await lab(t, null);
  assert.match(bare.set({ screen: 'upright', values: { focus: 0.4 } }).message, /saved no settings/);
});

test('what an AI reads of a card tells the shapes apart, and says nothing private of either', () => {
  const state = { ...WIDE, 'hetu:shapes': { upright: { focus: 0.42, apiKey: 'secret-1' } } };
  assert.ok(!Object.hasOwn(settingsOf(state), 'hetu:shapes'));
  assert.equal(shapesTold(state).upright.focus, 0.42);
  assert.ok(!JSON.stringify(shapesTold(state)).includes('secret-1'));
  assert.equal(shapesTold(WIDE), null);
});
