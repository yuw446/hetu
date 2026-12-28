// The names of a card's sockets come out from behind it (cords/sockets.css), on a desk in a real browser: the card's own edge stays as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

for (const scale of [1, 0.5])
  test(`the names of a card’s sockets leave its edge alone, at ${scale * 100}%`, async (t) => {
    const { page, errors } = await openDesk(
      t,
      [
        [
          'own',
          'Own',
          {
            camera: { x: 100, y: 200, scale },
            panes: [{ id: 'ask', app: 'ai', x: 0, y: 0, w: 336, h: 240 }],
          },
        ],
      ],
      { scale: 2 },
    );
    await tab(page, 'own').click();
    const ask = card(page, 'ask');
    await ask.locator('textarea').first().waitFor();
    await page.waitForTimeout(800); // it has faded in
    const box = await ask.boundingBox();
    // Every socket's name, also of those with their word in them, without the pointer: a socket under it grows.
    await ask.evaluate((n) => {
      for (const x of n.querySelectorAll('.said, .all-said')) x.classList.remove('said', 'all-said');
    });
    for (const side of ['in', 'out']) {
      // The card's edge between two sockets: its line, and what's just inside it.
      const [one, two] = await Promise.all(
          [0, 1].map((i) => ask.locator(`:scope > .port.${side}`).nth(i).boundingBox()),
        ),
        x = Math.ceil(one.x + one.width + 4 * scale),
        clip = {
          x,
          y: side === 'in' ? box.y : box.y + box.height - 2,
          width: Math.max(2, Math.floor(two.x - 2 * scale - x)),
          height: 2,
        },
        names = (is) =>
          ask.evaluate((n, is) => {
            if (is) n.dataset.names = is;
            else delete n.dataset.names;
          }, is),
        shows = () => ask.locator(`:scope > .port-row.${side}`).evaluate((n) => Number(getComputedStyle(n).opacity));
      const before = await page.screenshot({ clip });
      await names(side);
      await until(`the names ${side}`, shows, (o) => o === 1);
      await page.waitForTimeout(400);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${scale}-${side}.png` });
      assert.ok(before.equals(await page.screenshot({ clip })), `the card's edge changed (${side})`);
      await names('');
      await until(`no names ${side}`, shows, (o) => o === 0);
    }
    assert.deepEqual(errors, []);
  });
