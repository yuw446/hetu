// A Button on the front of a closed stack (desk/boards/front.js) presses the card's own button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const at = (id, app, x, rest = {}) => ({ id, app, x, y: 0, w: 288, h: 240, ...rest });

test('a Button on a closed stack’s front starts what it’s plugged into', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          panes: [
            at('stack', 'folder', 0, {
              folded: true,
              front: [
                {
                  pieces: [
                    { card: 'btn', control: 'at-go', type: 'trigger' },
                    { card: 'ask', control: 'at-go', type: 'trigger' },
                  ],
                },
              ],
            }),
            at('btn', 'button', 0, { folder: 'stack' }),
            at('ask', 'ai', 336, { folder: 'stack' }),
            at('q', 'ask', 720),
          ],
          cables: [{ from: 'btn', out: 'trigger', to: 'q', in: 'run' }],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  await card(page, 'q').waitFor();
  const press = page.locator('[data-piece-of="btn"] button');
  await until(
    'it can be pressed',
    () => press.isEnabled(),
    (x) => x,
  );
  assert.equal(await press.innerText(), 'Press');
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/front-button.png` });
  await press.click();
  await card(page, 'q').locator('.ai-yes').first().waitFor();
  assert.deepEqual(errors, []);
});
