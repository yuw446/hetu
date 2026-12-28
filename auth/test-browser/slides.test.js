// Cards that make room glide there (boards/slides.js): they stand at their new places at once, are seen on their way, and their cords stay on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.4, x, y, w: 288, h: 144 }),
  hue = (id, x, y) => ({ id, app: 'filter', filter: { kind: 'hue', amount: 0.4 }, x, y, w: 288, h: 240 });

test('a card that makes room glides, with its cord on it', async (t) => {
  const d = await openDesk(
    t,
    [
      [
        'b',
        'Room',
        {
          camera: { x: 100, y: 100, scale: 1 },
          panes: [slider('a', 0, 0), hue('b', 0, 240)],
          cables: [{ from: 'a', out: 'level', to: 'b', in: 'amount' }],
        },
      ],
    ],
    { seed: (db, desk) => desk.setStableLayout('fran@example.com', false) },
  );
  const { page } = d,
    card = page.locator('.pane[data-id="b"]');
  await tab(page, 'b').click();
  await page.locator('.cord').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(600); // the cards have arrived
  const grip = await page.locator('.pane[data-id="a"] .grip').boundingBox(),
    at = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0], at[1] + 120, { steps: 4 });
  await page.evaluate(() => {
    const node = document.querySelector('.pane[data-id="b"]'),
      seen = () => node.getBoundingClientRect().top,
      cord = () => {
        const line = document.querySelector('.cord .cord-line'),
          end = line.getPointAtLength(line.getTotalLength()),
          m = line.getScreenCTM();
        return end.y * m.d + m.f;
      };
    window.way = [];
    addEventListener(
      'pointerup',
      () => {
        const began = performance.now();
        const look = () => {
          way.push({ card: seen(), cord: cord(), stands: node.offsetTop });
          if (performance.now() - began < 900) requestAnimationFrame(look);
        };
        requestAnimationFrame(() => requestAnimationFrame(look)); // after the desk's own drawing in each frame
      },
      { once: true },
    );
  });
  await page.mouse.up();
  await page.waitForTimeout(1000);
  const way = await page.evaluate(() => window.way),
    first = way[0].card,
    last = way.at(-1);
  assert.ok(last.stands > 240, 'it made room');
  assert.ok(way.every((x) => x.stands === last.stands), 'it stands there from the first'); // prettier-ignore
  assert.ok(way.filter((x) => x.card > first + 1 && x.card < last.card - 1).length >= 2, 'it’s seen on its way');
  const off = Math.max(...way.map((x) => Math.abs(x.cord - x.card)));
  assert.ok(off < 3, `the cord stays on it: ${off}`);
  assert.equal(await card.evaluate((n) => n.getAnimations().filter((x) => !(x instanceof CSSAnimation) && !(x instanceof CSSTransition)).length), 0); // prettier-ignore
  assert.deepEqual(d.errors, []);
});
