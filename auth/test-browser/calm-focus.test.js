// Pressing a card or a cord fades the lines round cards and the cords' colours over, once, and leaves the cord under the mouse in the page
// (card-bar.css, cords.css, showAtHand in desk/cords/wiring.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const at = (id, x, y) => ({ id, app: 'ai', x, y, w: 336, h: 240 }),
  cord = (from, to) => ({ from, out: 'text', to, in: 'text' });
const panes = [at('one', 0, 0), at('two', 0, 432), at('three', 480, 432), at('alone', 480, 0)],
  cables = [cord('one', 'two'), cord('one', 'three')];

/** What was seen of something in each frame until it stands, and how often cords were put into the page. */
const watch = (page) =>
  page.evaluate(() => {
    const seen = (window.seen = { lines: {}, strokes: {}, put: [], over: 0 });
    const note = (list, key, v) => {
      const had = (list[key] ||= []);
      if (had.at(-1) !== v) had.push(v);
    };
    new MutationObserver((all) => {
      for (const m of all)
        for (const n of m.addedNodes)
          if (n.matches?.('.cord, .cord-blend'))
            seen.put.push(`${n.getAttribute('class')} ${n.dataset.i ?? ''} at ${Math.round(performance.now())}`);
    }).observe(document.querySelector('.cords'), { childList: true, subtree: true });
    document.addEventListener('pointerover', () => seen.over++, true);
    (function look() {
      for (const p of document.querySelectorAll('.pane'))
        note(seen.lines, p.dataset.id, getComputedStyle(p).outlineColor);
      for (const g of document.querySelectorAll('.cord'))
        note(seen.strokes, g.dataset.i, getComputedStyle(g.querySelector('.cord-line')).stroke);
      requestAnimationFrame(look);
    })();
  });
const clear = (page) => page.evaluate(() => Object.assign(window.seen, { lines: {}, strokes: {}, put: [], over: 0 }));
const seen = (page) => page.evaluate(() => window.seen);
/** It had a colour between the first and the last. A busy computer draws few frames, so one is enough. */
const fades = (list) => list.length > 2;
const once = (list) => new Set(list).size === list.length;

test('a pressed card or cord is shown by one fade, and the cord under the mouse stays in the page', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [['own', 'Own', { panes, cables, camera: { x: 60, y: 60, scale: 0.9 } }]],
    { ai: true },
  );
  await tab(page, 'own').click();
  await card(page, 'three').waitFor();
  await page.locator('.cord').nth(1).waitFor({ state: 'attached' });
  await page.waitForTimeout(800);
  await watch(page);

  await card(page, 'one').locator('.pane-bar .title').click();
  await page.waitForTimeout(700);
  const pressed = await seen(page);
  for (const id of ['one', 'two', 'three']) {
    assert.ok(fades(pressed.lines[id]), `the line round ${id} fades: ${pressed.lines[id]}`);
    assert.ok(once(pressed.lines[id]), `and only once: ${pressed.lines[id]}`);
  }
  assert.equal(pressed.lines.alone.length, 1, 'a card that isn’t joined has none');
  for (const i of [0, 1]) {
    assert.ok(fades(pressed.strokes[i]), `cord ${i} fades to its colour: ${pressed.strokes[i]}`);
    assert.ok(once(pressed.strokes[i]), `and only once: ${pressed.strokes[i]}`);
  }

  // A cord, with the mouse on it: the first of the two is drawn under the other, so it's the one that has to come up.
  const spot = await page.evaluate(() => {
    const line = document.querySelector('.cord[data-i="0"] .cord-line'),
      far = line.getTotalLength(),
      m = line.getScreenCTM();
    for (let f = 0.1; f < 0.95; f += 0.05) {
      const p = line.getPointAtLength(far * f).matrixTransform(m);
      if (document.elementFromPoint(p.x, p.y)?.closest('.cord')?.dataset.i === '0') return [p.x, p.y];
    }
  });
  await page.mouse.move(...spot);
  await until(
    'it’s under the mouse',
    () => page.locator('.cord.at-hand').count(),
    (n) => n === 1,
  );
  await page.waitForTimeout(400);
  await clear(page);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(700);
  const after = await seen(page);
  assert.equal(await page.locator('.cord.open.at-hand').count(), 1, 'the cord is looked at');
  assert.deepEqual(after.put, [], 'no cord was taken out and put back');
  assert.ok(after.over <= 3, `the mouse didn’t come onto it again and again: ${after.over}`);

  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.cord:is(.at-hand, .blended), .cord-blend').count(), 0, 'nothing is left of it');
  assert.deepEqual(errors, []);
});
