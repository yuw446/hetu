// The window that opens from an AI's icon at the top right, on a desk in a real browser: nothing in it may be squeezed, whatever is open in it.
// With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { until } from './use.js';

/** What's wrong with how the window looks: words cut off or broken into a column, things over each other, or anything that sticks out. */
const wrongs = (box) => {
  const out = [],
    frame = box.getBoundingClientRect(),
    drawn = (n) => n.getClientRects().length > 0,
    named = (n) => `${n.tagName.toLowerCase()}.${n.className} “${n.textContent.trim().slice(0, 30)}”`;
  const words = [...box.querySelectorAll('b, small, label, button, h3, p')].filter(
    (n) => drawn(n) && n.textContent.trim(),
  );
  for (const n of words) {
    const r = n.getBoundingClientRect();
    if (n.matches('b, small, p')) {
      const text = document.createRange();
      text.selectNodeContents(n);
      const lines = new Set([...text.getClientRects()].map((l) => Math.round(l.top))).size,
        letters = n.textContent.trim().length;
      if (lines > 1 && letters / lines < 12) out.push(`${named(n)} is broken into ${lines} lines`);
      if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth < 80) out.push(`${named(n)} is ${n.clientWidth} wide`);
    }
    if (r.left < frame.left || r.right > frame.right) out.push(`${named(n)} sticks out`);
  }
  const parts = [...box.querySelectorAll('.ai-row > *')].filter(drawn);
  for (const [i, a] of parts.entries())
    for (const b of parts.slice(i + 1)) {
      const p = a.getBoundingClientRect(),
        q = b.getBoundingClientRect();
      if (
        Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 &&
        Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1
      )
        out.push(`${named(a)} lies over ${named(b)}`);
    }
  return out;
};

for (const [size, viewport] of [
  ['wide', { width: 1440, height: 900 }],
  ['phone', { width: 360, height: 740 }],
])
  test(`an AI’s window has room for its words, ${size}`, async (t) => {
    const d = await openDesk(t, [['first', 'First', { panes: [], cables: [] }]], { ai: 2, viewport, scale: 2 }),
      { page } = d,
      box = page.locator('.who-card');
    const fine = async (name) => {
      if (process.env.PICTURES) await page.screenshot({ path: path.join(process.env.PICTURES, `${size}-${name}.png`) });
      assert.deepEqual(await box.evaluate(wrongs), [], name);
    };
    await d.agent('board_add_card', { board: 'first', kind: 'slider' });
    await page
      .locator('.who')
      .getByRole('button', { name: /Claude/ })
      .click();
    await box.waitFor();
    await fine('closed');

    const power = box.getByRole('button', { name: /^Pause/ }),
      place = await power.boundingBox();
    await box.getByRole('button', { name: 'Name and limit' }).click();
    await box.getByLabel('Calls an hour').waitFor();
    await fine('settings');
    const now = await power.boundingBox();
    assert.ok(Math.abs(now.x - place.x) < 1 && Math.abs(now.y - place.y) < 1, 'the buttons stay in their place');

    // With the question before changes on, there's a tick box of its own.
    const put = await page.evaluate(
      async () =>
        (
          await fetch('/desk/api/ais/boards', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: '{"on":true}',
          })
        ).status,
    );
    assert.equal(put, 200);
    await box.getByLabel('Auto allow board changes').waitFor();
    await fine('settings-and-tick');
    await box.getByRole('button', { name: 'Name and limit' }).click();
    await until(
      'they are closed',
      () => box.getByLabel('Calls an hour').isVisible(),
      (x) => !x,
    );
    await fine('tick');
    assert.deepEqual(d.errors, []);
  });
