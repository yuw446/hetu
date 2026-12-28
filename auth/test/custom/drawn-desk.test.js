// A card drawn on another computer, the desk's side: which cards may, how old the picture is, and what a hand sends (desk/custom/drawn.js, drawn-choice.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.RTCPeerConnection ??= class {}; // the choice is only offered where a browser has it
const { before, makeDrawnChoice } = await import('../../desk/custom/drawn-choice.js'),
  { followHand, makeAge } = await import('../../desk/custom/drawn.js');

function choice({ apps = {}, cables = [], privates = [], live = [], closed = [] } = {}) {
  const kept = new Map(),
    is = { cables, privates, live, closed, may: true, reloads: [] };
  const it = makeDrawnChoice({
    may: () => is.may,
    paneById: (id) => ({ id, app: apps[id] || 'made' }),
    flows: () => ({ cables: is.cables }),
    sensitive: () => ({
      is: (id) => is.privates.includes(id),
      kind: (id) => (is.privates.includes(id) ? 'private' : ''),
      isLive: (id) => is.live.includes(id),
      isClosed: (id) => is.closed.includes(id),
    }),
    reload: (id) => is.reloads.push(id),
    kit: {},
    disk: () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }),
    ask: async () => ({ ok: true, json: async () => ({ places: [{ id: 'pc-00000001', name: 'Not' }] }) }),
  });
  return { it, is, kept };
}
const NOT = { id: 'pc-00000001', name: 'Not' };

test('a card stays here once something private reaches it, however far along the cords', () => {
  const { it, is } = choice({
    cables: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
      { from: 'c', to: 'd' },
    ],
  });
  assert.deepEqual([...before({ cables: is.cables }, 'c')].sort(), ['a', 'b', 'c']);
  it.choose('c', NOT);
  assert.deepEqual(it.at('c'), NOT);
  is.privates = ['a'];
  assert.equal(it.at('c'), null);
  assert.match(it.why('c'), /private/);
  is.privates = ['d'];
  assert.deepEqual(it.at('c'), NOT, 'what comes after it doesn’t count');
  is.live = ['c'];
  assert.equal(it.at('c'), null);
  is.live = [];
  is.closed = ['b'];
  assert.equal(it.at('c'), null);
});

test('files, records and an In card before it keep it here', () => {
  for (const app of ['records', 'file', 'items', 'feedback', 'enter', 'hook', 'apppage', 'api', 'repo']) {
    const { it } = choice({ apps: { x: app }, cables: [{ from: 'x', to: 'c' }] });
    it.choose('c', NOT);
    assert.equal(it.at('c'), null, app);
  }
});

test('the choice is this browser’s, and a card that came home waits for a press', () => {
  const { it, is, kept } = choice();
  it.choose('c', NOT);
  assert.deepEqual(is.reloads, ['c']);
  assert.match([...kept.values()][0], /pc-00000001/);
  it.cameBack('c', 'The line dropped.');
  assert.equal(it.at('c'), null);
  assert.equal(it.whyBack('c'), 'The line dropped.');
  it.choose('c', NOT);
  assert.deepEqual([it.at('c'), it.whyBack('c')], [NOT, '']);
  it.choose('c', null);
  assert.equal(it.at('c'), null);
  is.may = false;
  it.choose('c', NOT);
  assert.equal(it.at('c'), null);
});

test('in the menu only for a custom card, and only with a computer that can', async () => {
  const { it, is } = choice();
  assert.equal(it.item({ id: 'c', app: 'made' }), null, 'none is known yet');
  await new Promise((go) => setTimeout(go));
  const names = () =>
    it
      .item({ id: 'c', app: 'made' })
      .items()
      .map((x) => x.label);
  assert.deepEqual(names().slice(0, 2), ['This screen', 'Not']);
  assert.equal(it.item({ id: 'c', app: 'note' }), null);
  is.privates = ['c'];
  const [, not, says] = it.item({ id: 'c', app: 'made' }).items();
  assert.ok(not.disabled);
  assert.match(says.label, /^Not for this card/);
});

test('where it can’t be used, as in Work, Hetu isn’t even asked', async () => {
  const { it, is } = choice();
  is.may = false;
  await it.look();
  is.may = true;
  assert.equal(it.item({ id: 'c', app: 'made' }), null, 'nothing was heard before');
});

test('how old the picture is goes by what was sent and what came', () => {
  let t = 0;
  const age = makeAge(() => t);
  assert.equal(age.age(), Infinity);
  for (t = 0; t < 1000; t += 100) {
    age.told(t / 10);
    age.has(t / 10);
  }
  assert.ok(age.age() <= 100);
  t = 1000;
  for (; t < 3000; t += 100) age.told(t / 10); // it sends on, and nothing comes
  assert.ok(age.age() > 1000);
  age.has(300);
  assert.ok(age.age() <= 100);
});
test('a few that got lost on the way don’t make every later picture old', () => {
  let t = 0;
  const age = makeAge(() => t);
  for (; t < 20_000; t += 250) {
    age.told(t / 16);
    age.has(Math.max(0, t / 16 - 5));
  }
  assert.ok(age.age() <= 500, String(age.age()));
});

function hand() {
  const on = {},
    sent = [],
    saw = [],
    is = { may: true, t: 0 };
  const it = followHand(
    { addEventListener: (what, fn) => (on[what] = fn) },
    { send: (m) => sent.push(m), may: () => is.may, saw: (w) => saw.push(w), now: () => is.t },
  );
  const e = (what, more = {}) => {
    is.t += 10;
    on[what]({
      isTrusted: true,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 5,
      clientY: 6,
      target: {},
      preventDefault() {},
      ...more,
    });
    return sent.splice(0).map((m) => (m.id === undefined ? m.do : `${m.do} ${m.id}`));
  };
  return { e, is, saw, it, sent };
}
test('only real presses go over, and none while something of the desk’s is open', () => {
  const { e, is, saw } = hand();
  assert.deepEqual(e('pointerdown', { isTrusted: false }), []);
  assert.deepEqual(saw, []);
  is.may = false;
  assert.deepEqual(
    [...e('pointerdown'), ...e('pointermove'), ...e('pointerup'), ...e('wheel', { deltaX: 0, deltaY: 1 })],
    [],
  );
  assert.deepEqual(saw, ['press', 'up'], 'the keyboard still hears of it');
  is.may = true;
  assert.deepEqual(
    [...e('pointerdown'), ...e('pointermove'), ...e('pointerup'), ...e('pointermove')],
    ['down', 'drag', 'up', 'over'],
  );
});
test('fingers keep their numbers, a lost one lifts them all, and no key goes over', () => {
  const { e, saw, it, sent } = hand(),
    f = (pointerId) => ({ pointerType: 'touch', pointerId });
  assert.deepEqual(
    [...e('pointerdown', f(7)), ...e('pointerdown', f(9)), ...e('pointermove', f(9))],
    ['land 0', 'land 1', 'slide 1'],
  );
  assert.deepEqual([...e('pointerup', f(7)), ...e('pointerdown', f(12))], ['rise 0', 'land 0']);
  assert.deepEqual(e('pointercancel', f(9)), ['drop']);
  assert.deepEqual(e('pointermove', f(12)), []);
  saw.length = 0;
  assert.deepEqual(
    [...e('keydown', { key: 'a' }), ...e('keydown', { key: 'z', ctrlKey: true }), ...e('keydown', { key: 'Tab' })],
    [],
  );
  assert.deepEqual(saw, ['undo', 'tab']);
  e('pointerdown');
  it.drop();
  assert.deepEqual(
    sent.map((m) => m.do),
    ['up'],
  );
});
