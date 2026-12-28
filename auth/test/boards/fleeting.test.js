import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fleeting } from '../../desk/boards/fleeting.js';

test('a message goes by itself, but not while it’s held, and showing it again starts over', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const over = { hover: false, focus: false },
    node = { matches: () => over.hover, contains: () => over.focus };
  globalThis.document = { hidden: false, activeElement: null };
  t.after(() => {
    delete globalThis.document;
  });
  let gone = 0;
  const show = () =>
    fleeting(node, 8000, () => {
      gone++;
    });
  show();
  t.mock.timers.tick(7999);
  assert.equal(gone, 0);
  t.mock.timers.tick(1);
  assert.equal(gone, 1);
  t.mock.timers.tick(60_000);
  assert.equal(gone, 1, 'once');

  show();
  t.mock.timers.tick(5000);
  show();
  t.mock.timers.tick(5000);
  assert.equal(gone, 1, 'a newer message has its own time');
  t.mock.timers.tick(3000);
  assert.equal(gone, 2);

  for (const [hold, free] of [
    [
      () => {
        over.hover = true;
      },
      () => {
        over.hover = false;
      },
    ],
    [
      () => {
        over.focus = true;
      },
      () => {
        over.focus = false;
      },
    ],
    [
      () => {
        document.hidden = true;
      },
      () => {
        document.hidden = false;
      },
    ],
  ]) {
    const before = gone;
    show();
    hold();
    t.mock.timers.tick(30_000);
    assert.equal(gone, before, 'held');
    free();
    t.mock.timers.tick(1500);
    assert.equal(gone, before + 1);
  }
});
