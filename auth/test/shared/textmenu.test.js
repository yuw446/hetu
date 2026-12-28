import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { textItems } from '../../desk/shared/textmenu.js';
import { makeGuard, makeStood, makeTurns } from '../../desk/custom/asked.js';
import { deskText } from '../source.js';

const act = { cut() {}, copy() {}, paste() {}, all() {} },
  names = (can, card) =>
    textItems(can, act, card)
      .filter((x) => x && x !== 'sep' && !x.hint)
      .map((x) => (x.disabled ? `(${x.label})` : x.label));
const all = { write: true, secret: false, picked: true, any: true, paste: true };

test('a text field offers only what works there', () => {
  assert.deepEqual(
    names(all, () => []),
    ['Cut', 'Copy', 'Paste', 'Select all', 'This card'],
  );
  assert.deepEqual(names({ ...all, picked: false }), ['(Cut)', '(Copy)', 'Paste', 'Select all'], 'nothing is chosen');
  assert.deepEqual(names({ ...all, write: false }), ['Copy', 'Select all'], 'it can only be read');
  assert.deepEqual(
    names({ ...all, paste: false }),
    ['Cut', 'Copy', 'Select all'],
    'the browser lets no page read the clipboard',
  );
  assert.deepEqual(
    names({ ...all, secret: true }),
    ['(Cut)', '(Copy)', 'Paste', 'Select all'],
    'a password isn’t copied',
  );
  assert.deepEqual(
    names({ ...all, any: false, picked: false }),
    ['(Cut)', '(Copy)', 'Paste', '(Select all)'],
    'it’s empty',
  );
});

test('the desk and a custom card’s page mean the same fields', () => {
  const types = (file) =>
    [
      ...deskText(file)
        .match(/input:is\(\[type="text"\][^)]*\)/)[0]
        .matchAll(/"(\w+)"/g),
    ].map((x) => x[1]);
  assert.deepEqual(types('made-frame.js'), types('textmenu.js'));
});

test('a card’s page never sends a password to the desk', () => {
  assert.match(
    fs.readFileSync(new URL('../../desk/custom/made-frame.js', import.meta.url), 'utf8'),
    /picked: secret \? '' : /,
  );
});

const clock = () => {
  let t = 1000;
  const now = () => t;
  now.on = (ms) => {
    t += ms;
  };
  return now;
};
const press = (g, item, type = 'mouse') => {
  g.down(item, type);
  return g.click(item, false);
};

test('a menu that a custom card asked for: a resting pointer presses nothing, however long the card waits', () => {
  const now = clock(),
    g = makeGuard(now);
  assert.equal(press(g, 'Paste'), false, 'at once');
  g.move('Paste', 50, 50);
  now.on(5000); // the browser says what's under it when the menu opens
  assert.equal(press(g, 'Paste'), false, 'after a long time');
  g.move('Paste', 52, 51);
  g.move('Paste', 50, 50);
  now.on(1000);
  assert.equal(press(g, 'Paste'), false, 'a hand that trembles');
  g.move('Copy', 50, 48);
  g.move('Paste', 50, 50);
  now.on(1000);
  assert.equal(press(g, 'Paste'), false, 'also on the line between two');
});

test('there a press counts on an item they went to, a moment after', () => {
  const now = clock(),
    g = makeGuard(now);
  g.move('Cut', 10, 10);
  g.move('Copy', 12, 40);
  g.move('Paste', 14, 70);
  now.on(100);
  assert.equal(press(g, 'Paste'), false, 'too soon');
  now.on(300);
  assert.equal(press(g, 'Copy'), false, 'another item');
  assert.equal(press(g, 'Paste'), true);
  assert.equal(g.click('Paste', false), false, 'a press counts once');
  g.left(300, 70);
  assert.equal(press(g, 'Paste'), false, 'the pointer is elsewhere');
  g.redrawn();
  g.move('Close', 14, 70);
  now.on(1000);
  assert.equal(press(g, 'Close'), false, 'other items came under it, as in a submenu in its place');
});

test('a menu whose choices can be undone takes a finger too, once it has stood a moment, and still no key', () => {
  const now = clock(),
    g = makeStood(now);
  now.on(500);
  g.down('Unplug', 'touch');
  now.on(500);
  assert.equal(g.click('Unplug', false), false, 'it began too soon');
  g.down('Unplug', 'touch');
  assert.equal(g.click('Unplug', true), false, 'a key');
  g.down('Unplug', 'touch');
  assert.equal(g.click('Unplug', false), true);
  assert.equal(g.click('Unplug', false), false, 'a press counts once');
  assert.equal(g.key('Enter'), 'close');
  g.redrawn();
  g.down('Unplug', 'mouse');
  assert.equal(g.click('Unplug', false), false, 'other items came under it');
});

test('there a finger presses nothing, wherever the menu was put', () => {
  const now = clock(),
    g = makeGuard(now);
  g.move('Cut', 10, 10);
  g.move('Paste', 14, 70);
  now.on(1000);
  assert.equal(press(g, 'Paste', 'touch'), false);
  assert.equal(press(g, 'Paste', 'pen'), false);
});

test('there no key presses anything, with the pointer on the item or not', () => {
  const now = clock(),
    g = makeGuard(now);
  assert.equal(g.click('Paste', true), false);
  g.move('Cut', 0, 0);
  now.on(400);
  g.move('Paste', 40, 40);
  now.on(400);
  assert.equal(g.click('Paste', true), false);
  g.down('Paste', 'mouse');
  assert.equal(g.click('Paste', true), false, 'nor while the button is down');
  assert.equal(press(g, 'Paste'), true, 'the mouse still does');
});

test('there a game played with Down and Enter only closes the menu, however long between the keys', () => {
  for (const gap of [0, 150, 250, 500, 5000]) {
    const now = clock(),
      g = makeGuard(now);
    for (const k of ['ArrowDown', 'Enter', 'ArrowRight', ' ', 'Home', 'End', 'Tab', 'Escape', 'a']) {
      now.on(gap);
      assert.equal(g.key(k), 'close', k);
      assert.equal(g.click('Paste', true), false, `${k}, ${gap} ms`);
    }
  }
  assert.equal(makeGuard(clock()).key('Meta'), 'wait', '⌘ alone isn’t a key yet');
});

test('a card waits after a menu that they closed, and never has two', () => {
  const now = clock(),
    t = makeTurns(now);
  assert.equal(t.may('a'), true);
  t.opened('a');
  now.on(60_000);
  assert.equal(t.may('a'), false, 'one is open');
  assert.equal(t.may('b'), true);
  t.closed('a', false);
  now.on(1900);
  assert.equal(t.may('a'), false);
  now.on(200);
  assert.equal(t.may('a'), true);
  t.opened('a');
  t.closed('a', true);
  assert.equal(t.may('a'), true, 'they chose something');
});
