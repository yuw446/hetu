// What's in Hetu's bar besides values: cards pinned to it, and its own rows (src/boards/bar.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeBar } from '../../src/boards/bar.js';
import { MOST_CARDS, MOST_NAME, OWN_SIGNS, nameOf } from '../../desk/boards/bar-rules.js';
import { ICONS } from '../../desk/shared/icons.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com';
function boot() {
  const clock = { t: 1e12 },
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db, now: () => clock.t }),
    made = makeMade({ db, desk });
  let trusts = ['t1'];
  const bar = makeBar({ db, desk, trusts: () => trusts, now: () => clock.t });
  const board = (change) => {
    const b = desk.list(E)[0],
      layout = structuredClone(b.layout);
    change(layout);
    const r = desk.put(E, b.id, { name: b.name, position: b.position, layout, version: b.version });
    assert.equal(r.status, 200, r.error);
  };
  board((l) => {
    l.panes = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, app: 'slider', x: i * 300, y: 0, w: 288, h: 168 }));
    l.deck = l.panes.map((p) => p.id);
    l.cables = [];
  });
  return {
    clock,
    db,
    desk,
    made,
    bar,
    board,
    trust: (...ids) => {
      trusts = ids;
    },
    names: () => bar.list(E).cards.map((c) => c.name),
  };
}

test('a card is pinned with the name they saw, renamed, moved and taken out', () => {
  const b = boot();
  assert.equal(b.bar.rev(E), '');
  const r = b.bar.pin('FRAN@example.com', { card: 'p0', name: ' Warm\u202eth  \n', icon: 'sliders' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.bar.cards, [
    { card: 'p0', board: b.desk.list(E)[0].id, name: 'Warm th', icon: r.bar.cards[0].icon },
  ]);
  assert.equal(r.bar.rev, b.bar.rev(E));
  assert.equal(b.bar.pin(E, { card: 'p0', name: 'Again' }).bar.cards.length, 1);
  b.bar.pin(E, { card: 'p1', name: 'Two' });
  b.bar.pin(E, { card: 'p2', name: 'Three' });
  b.bar.change(E, { card: 'p2', by: -1 });
  assert.deepEqual(b.names(), ['Warm th', 'Three', 'Two']);
  b.bar.change(E, { card: 'p0', by: -1 });
  assert.deepEqual(b.names(), ['Warm th', 'Three', 'Two']);
  assert.equal(b.bar.change(E, { card: 'p2', name: '\u200b' }).status, 400);
  b.bar.change(E, { card: 'p2', name: 'Last' });
  b.bar.unpin(E, { card: 'p1' });
  assert.deepEqual(b.names(), ['Warm th', 'Last']);
  assert.equal(b.bar.change(E, { card: 'p1', name: 'x' }).status, 404);
  assert.deepEqual(b.bar.list('friend@example.com').cards, []);
});

test('only a card of their own, with a name, no more than fit, and none with a sign of Hetu’s', () => {
  const b = boot();
  assert.equal(b.bar.pin(E, { card: 'nope', name: 'x' }).status, 404);
  assert.equal(b.bar.pin('friend@example.com', { card: 'p0', name: 'x' }).status, 404);
  assert.equal(b.bar.pin(E, { card: 'p0', name: '  ' }).status, 400);
  assert.equal(b.bar.pin(E, null).status, 404);
  for (let i = 0; i < MOST_CARDS; i++)
    assert.equal(b.bar.pin(E, { card: `p${i}`, name: `n${i}`, icon: [...OWN_SIGNS][i] || 'constructor' }).status, 200);
  assert.equal(b.bar.pin(E, { card: 'p9', name: 'x' }).status, 409);
  assert.ok(b.bar.list(E).cards.every((c) => c.icon === 'pin'));
  assert.ok([...OWN_SIGNS].every((x) => ICONS[x]));
  assert.equal([...nameOf('x'.repeat(99))].length, MOST_NAME);
  assert.equal(nameOf('Fran’s 河图, “big”'), 'Fran’s 河图, “big”');
  assert.equal(nameOf(null), '');
});

test('a pin goes with its card, a day later, so that undo brings both back', () => {
  const b = boot();
  b.bar.pin(E, { card: 'p0', name: 'One' });
  let was;
  const close = () =>
      b.board((l) => {
        was = l.panes[0];
        l.panes = l.panes.slice(1);
        l.deck = l.deck.filter((id) => id !== 'p0');
      }),
    back = () =>
      b.board((l) => {
        l.panes.unshift(was);
        l.deck.push('p0');
      });
  close();
  assert.deepEqual(b.names(), []);
  b.clock.t += 3600_000;
  back();
  assert.deepEqual(b.names(), ['One']);
  close();
  b.clock.t += 25 * 3600_000;
  back();
  assert.deepEqual(b.names(), [], 'gone for good');
});

test('the shield is out for the trusts there are then, and any other brings it back', () => {
  const b = boot();
  b.trust('t1', 't2');
  assert.deepEqual(b.bar.list(E).out, { tokens: false, trust: [] });
  assert.deepEqual(b.bar.change(E, { what: 'trust', on: false }).bar.out.trust.sort(), ['t1', 't2']);
  b.trust('t1', 't2', 't3');
  assert.ok(!b.bar.list(E).out.trust.includes('t3'));
  b.trust('t2');
  assert.deepEqual(b.bar.list(E).out.trust, ['t2']);
  b.trust('t1', 't2');
  assert.deepEqual(b.bar.list(E).out.trust, ['t2'], 'one that ended is forgotten');
  assert.deepEqual(b.bar.change(E, { what: 'trust', on: true }).bar.out.trust, []);
  assert.equal(b.bar.change(E, { what: 'tokens', on: false }).bar.out.tokens, true);
  assert.notEqual(b.bar.rev(E), '');
  assert.equal(b.bar.change(E, { what: 'tokens', on: true }).bar.out.tokens, false);
  for (const what of ['safe', 'unlocked', 'halt', 'wrong', 't1'])
    assert.equal(b.bar.change(E, { what, on: false }).status, 400, what);
  assert.equal(b.bar.change(E, { what: 'trust' }).status, 400);
});

test('it’s nowhere but in the bar: not on the board, nor for an agent', () => {
  const b = boot(),
    before = JSON.stringify(b.desk.list(E));
  b.bar.pin(E, { card: 'p0', name: 'Secretname' });
  b.bar.change(E, { what: 'trust', on: false });
  assert.equal(JSON.stringify(b.desk.list(E)), before);
  assert.ok(!JSON.stringify(b.made.tool(E, 'board_get', {})).includes('Secretname'));
  assert.ok(!JSON.stringify(b.desk.settings(E)).includes('Secretname'));
});

test('the desk page pins, and hears of it', async (t) => {
  const w = await bootAuth(t, {
      env: {
        SIGNIN_EMAILS: E,
        OWNER_EMAILS: E,
        APP_HETU_EMAILS: E,
        APP_HETU_HOSTS: 'hetu.home.test',
        DEV_LOGIN_EMAIL: E,
      },
    }),
    at = '/desk/api/bar';
  assert.notEqual((await w.call(at)).status, 200);
  await w.call('/login');
  const state = async () => (await w.call('/desk/api/state')).json(),
    s = await state();
  assert.deepEqual(s.bar, { cards: [], out: { tokens: false, trust: [] }, rev: '' });
  const card = s.boards.find((b) => b.id === 'system').layout.panes[0].id,
    send = (method, body, headers = { origin: w.base }) => w.call(at, { method, body, headers });
  assert.equal((await send('POST', { card, name: 'Mods' }, { origin: 'https://evil.example' })).status, 403);
  const r = await send('POST', { card, name: 'Mods', icon: 'pointer' });
  assert.equal(r.status, 200);
  const { bar } = await r.json();
  assert.equal(bar.cards[0].name, 'Mods');
  assert.equal((await (await w.call('/desk/api/changes')).json()).bar, bar.rev);
  assert.deepEqual((await state()).bar, bar);
  assert.equal((await send('DELETE', { card })).status, 200);
  assert.equal((await (await w.call('/desk/api/changes')).json()).bar, undefined);
});
