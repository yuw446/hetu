// The arrow on a card's bar, pressed and held: straight to the bar, by mouse and by finger (desk/cards/hold.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, middle, tab, until } from './use.js';

const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

test('a press collapses a card one step, and holding the arrow all the way', async (t) => {
  const at = (id, x, w, more) => ({ id, app: 'filter', x, y: 0, w, h: 288, ...more });
  const { page, errors } = await openDesk(t, [
    [
      'own',
      'Own',
      {
        panes: [
          at('wide', 0, 384),
          at('other', 432, 384),
          at('small', 864, 240, { name: 'A filter with a long name' }),
        ],
      },
    ],
  ]);
  await tab(page, 'own').click();
  const arrow = (id) => card(page, id).locator(':scope > .pane-bar [data-act="fold"]'),
    menus = () => page.locator('.ctx').count(),
    is = (id, step) =>
      until(
        `${id} is ${step}`,
        () => card(page, id).getAttribute('data-fold'),
        (x) => (x || 'false') === step,
      );
  await arrow('wide').waitFor();
  assert.match(await arrow('wide').getAttribute('title'), /Hold to collapse it to its bar/);

  await arrow('wide').click();
  await is('wide', 'brief');
  await arrow('wide').click();
  await is('wide', 'true');
  assert.equal(await arrow('wide').getAttribute('title'), 'Open this card');
  await arrow('wide').click();
  await is('wide', 'false');

  // By mouse. It happens while the button is down, and letting go is no press as well.
  const hold = async (id) => {
    const { x, y } = await middle(arrow(id));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await wait(650);
  };
  await hold('wide');
  await is('wide', 'true');
  await page.mouse.up();
  await wait(500);
  await is('wide', 'true');
  // On the bar alone there's nothing more to do, so it's a press: it opens.
  await hold('wide');
  await page.mouse.up();
  await is('wide', 'false');
  // Moved away, it's neither.
  await hold('other').then(() => page.mouse.up());
  await is('other', 'true');
  await arrow('other').click();
  await is('other', 'false');
  const p = await middle(arrow('other'));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 60);
  await wait(650);
  await page.mouse.up();
  await is('other', 'false');

  // By finger, where resting on a bar opens the card's menu: not on the arrow.
  const touch = await page.context().newCDPSession(page);
  const rest = async (point, ms) => {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await wait(ms);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await rest(await middle(arrow('other')), 900);
  await wait(500);
  await is('other', 'true');
  assert.equal(await menus(), 0);
  await rest(await middle(card(page, 'wide').locator('.title')), 900);
  await until('the menu, from the name', menus, (n) => n === 1);
  await page.keyboard.press('Escape');

  // Behind "…" it has a line of its own.
  await card(page, 'small').locator('[data-act="folded"]').click();
  const lines = await page.locator('.ctx-item').allTextContents();
  assert.ok(lines.includes('Show only its essentials'), lines.join());
  await page.locator('.ctx-item', { hasText: 'Collapse to its bar' }).click();
  await is('small', 'true');
  assert.deepEqual(errors, []);
});
