// Modes: what each lays over a person's own settings, and what it can't do (desk/settings/modes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeModes, MODES, SWITCHES } from '../../desk/settings/modes.js';
import { noDev } from '../../src/system/web.js';

const store = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};
function begin(disk = store(), email = 'a@example.com') {
  const jar = [],
    m = makeModes(
      () => disk,
      (c) => jar.push(c),
    );
  m.begin(email);
  return { m, disk, jar };
}

test('everyday leaves every setting as they chose it', () => {
  const { m } = begin();
  assert.equal(m.now(), 'everyday');
  for (const k of Object.keys(SWITCHES)) {
    assert.equal(m.holds(k), false);
    assert.equal(m.on(k, true), true);
    assert.equal(m.on(k, false), false);
  }
});
test('a mode is kept in this browser, for this person', () => {
  const { m, disk } = begin();
  m.choose('playing');
  assert.equal(m.on('play'), true);
  assert.equal(begin(disk).m.now(), 'playing');
  assert.equal(begin(disk, 'b@example.com').m.now(), 'everyday');
});
test('without an account, and in a copy on a computer, there are none', () => {
  const { m } = begin(store(), '');
  m.choose('playing');
  assert.equal(m.any(), false);
  assert.equal(m.now(), 'everyday');
  assert.equal(m.on('play'), false);
});
test('no mode turns developer mode on, whatever is kept in the browser', () => {
  for (const mode of Object.keys(MODES)) {
    const disk = store();
    disk.setItem('hetu-mode:a@example.com', JSON.stringify({ mode, own: { [mode]: { dev: true } } }));
    assert.equal(begin(disk).m.on('dev', false), false, mode);
  }
  const { m } = begin();
  m.choose('building');
  m.change('dev', true);
  assert.equal(m.on('dev', false), false);
  assert.equal(m.on('dev', true), true);
});
test('a mode that turns developer mode off tells the server, and only that', () => {
  const { m, jar } = begin(),
    says = () => noDev({ headers: { cookie: `x=1; ${jar.at(-1).split(';')[0]}` } });
  assert.equal(says(), false);
  m.choose('playing');
  assert.equal(says(), true);
  m.choose('building');
  assert.equal(says(), false);
  assert.equal(noDev({ headers: {} }), false);
});
test('developer mode that comes back in another tab waits here for a reload, and goes at once', () => {
  const { m, disk } = begin(),
    key = 'hetu-mode:a@example.com',
    other = begin(disk).m;
  other.choose('playing');
  m.heard({ key });
  assert.equal(m.on('dev', true), false);
  other.choose('everyday');
  m.heard({ key });
  m.heard({ key });
  assert.equal(m.on('dev', true), false);
  assert.equal(begin(disk).m.on('dev', true), true);
});
test('a change is that mode’s, and can be taken back', () => {
  const { m, disk } = begin();
  m.choose('playing');
  m.change('xray', true);
  m.change('boardLoad', null);
  assert.equal(m.on('xray'), true);
  assert.equal(m.on('boardLoad', true), true);
  m.choose('heavy', 'b1');
  assert.equal(m.on('xray'), false);
  const again = begin(disk).m;
  again.choose('playing');
  assert.equal(again.on('xray'), true);
  assert.equal(again.changed('playing'), true);
  again.usual('playing');
  assert.equal(again.on('xray'), false);
  assert.equal(again.changed('playing'), false);
});
test('a board opened for editing stays open until a mode is turned on again', () => {
  const { m } = begin();
  m.choose('playing');
  m.open('b1');
  assert.equal(m.isOpen('b1'), true);
  m.open('b1', false);
  assert.equal(m.isOpen('b1'), false);
  m.open('b1');
  m.choose('playing');
  assert.equal(m.isOpen('b1'), false);
});
test('what isn’t whole in the browser is as if nothing were kept', () => {
  for (const x of [
    'nonsense',
    '[]',
    '{"mode":"constructor"}',
    '{"mode":"playing","own":{"playing":{"play":"x"}},"open":3}',
  ]) {
    const disk = store();
    disk.setItem('hetu-mode:a@example.com', x);
    const { m } = begin(disk);
    assert.equal(typeof m.on('play'), 'boolean');
    assert.equal(m.isOpen('b1'), false);
  }
});
