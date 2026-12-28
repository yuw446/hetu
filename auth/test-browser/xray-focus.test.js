// Where X-ray points goes from one card to another with a fade: only the marks of those two move (agents/xray-rings.js), and no card comes onto the
// board again. The answer is a made-up one: no AI is asked. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const LAMP = `<main class="card-root"><div class="card-look"><div class="card-rows">
<label class="card-row"><span>Heat</span><input type="range" id="heat" value="20"><output></output></label>
<label class="card-row"><span>Glow</span><input type="range" id="glow" value="40"><output></output></label></div></div></main><script>
  hetu.slider('#heat', {}); hetu.slider('#glow', {});
  hetu.control('heat', { label: 'Heat', el: '#heat' });
  hetu.control('glow', { label: 'Glow', el: '#glow' });
</script>`;
const wave = (id, x, y) => ({ id, app: 'wave', name: id, x, y, w: 288, h: 168 });
const events = (...all) => all.map((x) => `data: ${JSON.stringify(x)}\n\n`).join('');

async function xrayed(t, { still = false } = {}) {
  const panes = [wave('one', 0, 0), wave('two', 400, 0), wave('three', 0, 260)];
  const desk = await openDesk(t, [['b', 'B', { panes, cables: [], camera: { x: 60, y: 90, scale: 0.9 } }]], {
      ai: true,
    }),
    { page, agent } = desk;
  if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
  const made = await agent('artifact_make', { board: 'b', name: 'Lamp', about: 'A lamp', code: LAMP });
  assert.ok(made.card, JSON.stringify(made));
  const minds = [{ who: 'claude', name: 'Claude', model: 'claude-opus-5-6', way: 'metered', ready: true }];
  await page.route(/\/desk\/api\/xray(\?.*)?$/, (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ json: { minds, first: minds[0], closed: [], strange: [], opens: [] } })
      : r.fulfill({
          contentType: 'text/event-stream',
          body: events(
            { names: { cards: { k1: 'one', k2: 'two', k3: 'three' }, cords: {}, parts: [], inside: {} } },
            { text: '[[k1]] goes to [[k2]] and [[k3]].' },
            { done: true, cost: 0.01 },
          ),
        }),
  );
  await page.reload();
  await tab(page, 'b').click();
  await card(page, made.card).frameLocator('iframe').locator('#heat').waitFor();
  await page.waitForTimeout(1500); // the cards have come
  await page.evaluate(() => {
    window.moved = [];
    document.addEventListener(
      'animationstart',
      (e) => {
        const at = e.target.closest('.pane');
        if (at) window.moved.push([at.dataset.id, e.target === at ? 'card' : e.target.className]);
      },
      true,
    );
  });
  await page.locator('.board-xray').click();
  /** What began to move in the cards while this was done, and which cards have a ring after it. */
  const during = async (does) => {
    await page.evaluate(() => (window.moved.length = 0));
    await does();
    await page.waitForTimeout(700);
    return page.evaluate(() => ({
      cards: window.moved.filter((x) => x[1] === 'card'),
      rings: window.moved.filter((x) => x[1].includes('xray-at')).map((x) => x[0]),
      on: [...document.querySelectorAll('.xray-at')].map((x) => x.parentNode.dataset.id),
    }));
  };
  const asked = async () => {
    const ask = page.locator('.xray-line .chat-field');
    await ask.fill('Why?');
    await until('it can be asked', () => page.locator('.xray [aria-label="Ask"]').isEnabled(), Boolean);
    await ask.press('Enter');
    const names = page.locator('.xray-log .xray-name');
    await names.nth(2).waitFor();
    await page.waitForTimeout(500);
    return names;
  };
  return { ...desk, during, asked, lamp: made.card };
}

test('from one name in an answer to the next, only the two cards’ rings move', async (t) => {
  const { page, during, asked, errors } = await xrayed(t),
    names = await asked(),
    shot = (name) =>
      process.env.PICTURES && page.screenshot({ path: path.join(process.env.PICTURES, `xray-${name}.png`) });
  assert.deepEqual(await during(() => names.nth(0).hover()), { cards: [], rings: ['one'], on: ['one'] });
  await shot('one');
  assert.deepEqual(
    await during(async () => {
      await names.nth(1).hover();
      await page.waitForTimeout(100);
      const both = await page.locator('.xray-at').evaluateAll((all) => all.map((x) => +getComputedStyle(x).opacity));
      assert.equal(both.length, 2, 'one goes as the other comes');
      assert.ok(
        both.every((x) => x < 1),
        both.join(),
      );
      await shot('between');
    }),
    { cards: [], rings: ['two'], on: ['two'] },
  );
  // Away before it has come: it goes from as far as it was, never up first.
  await names.nth(2).hover();
  await page.waitForTimeout(80);
  const seen = await page.evaluate(async () => {
    const ring = document.querySelector('[data-id="three"] > .xray-at'),
      all = [+getComputedStyle(ring).opacity];
    document.querySelector('.xray-log .xray-name:hover').dispatchEvent(new PointerEvent('pointerleave'));
    while (ring.isConnected) {
      all.push(+getComputedStyle(ring).opacity);
      await new Promise(requestAnimationFrame);
    }
    return all;
  });
  assert.ok(Math.max(...seen) <= seen[0] + 0.1, seen.join());
  await names.nth(0).click();
  await page.waitForTimeout(500);
  assert.deepEqual(await during(() => page.locator('.board-xray').click()), { cards: [], rings: [], on: [] });
  assert.deepEqual(errors, []);
});

test('the walkthrough goes from card to card the same way, and between a card’s controls', async (t) => {
  const { page, during, lamp, errors } = await xrayed(t);
  const all = new Set();
  let r = await during(() => page.getByRole('button', { name: 'Show me round this board' }).click());
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(r.cards, []);
    assert.equal(r.on.length, 1);
    assert.deepEqual(r.rings, r.on);
    all.add(r.on[0]);
    if (r.on[0] === lamp) {
      const parts = page.locator('.xray-parts .xray-name'),
        ring = page.locator('.xray-marks:not(.leaving) .xray-ring');
      await parts.nth(0).click();
      await ring.waitFor();
      const at = await ring.boundingBox();
      await page.waitForTimeout(500);
      await parts.nth(1).click();
      await page.waitForTimeout(80);
      assert.equal(await page.locator('.xray-marks.leaving .xray-ring').count(), 1, 'the first one fades');
      assert.notDeepEqual(await ring.boundingBox(), at);
      await page.waitForTimeout(500);
      assert.equal(await page.locator('.xray-ring').count(), 1);
    }
    if (i < 3) r = await during(() => page.locator('.xray-steps .tour-main').click());
  }
  assert.equal(all.size, 4);
  assert.deepEqual(errors, []);
});

test('with less motion asked for, the ring only changes its place', async (t) => {
  const { during, asked, errors } = await xrayed(t, { still: true }),
    names = await asked();
  assert.deepEqual(await during(() => names.nth(0).hover()), { cards: [], rings: [], on: ['one'] });
  assert.deepEqual(await during(() => names.nth(1).hover()), { cards: [], rings: [], on: ['two'] });
  assert.deepEqual(errors, []);
});
