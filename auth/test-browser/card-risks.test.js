// A card that asks before something is lost for good (desk/guide/ask.css, the example on the page docs/risks.md), in a real browser. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGES } from '../src/system/docs.js';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const { name, about, code, inlets, outlets } = PAGES.find((p) => p.id === 'risks').examples[0];
const LINES = ['Watered the plants', 'Turned the compost', 'Moved the basil inside'];

for (const width of [240, 360, 720])
  test(`a card ${width} wide brings back what it can, and asks before the rest`, async (t) => {
    const { page, errors, agent } = await openDesk(t, [['first', 'First', { panes: [] }]], {
      ai: true,
      viewport: { width: 1200, height: 700 },
    });
    const made = await agent('artifact_make', {
      ...{ about, name, code, inlets, outlets, width },
      ...{ board: 'First', x: 0, y: 0, height: 336 },
    });
    assert.ok(made.card, JSON.stringify(made));
    assert.equal(made.look, undefined);
    await tab(page, 'first').click();
    const shot = async (called) => {
      if (!process.env.SHOTS) return;
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
      await card(page, made.card).screenshot({ path: `${process.env.SHOTS}/${width}-${called}.png` });
    };
    const c = card(page, made.card).locator('iframe').contentFrame(),
      button = (called) => c.getByRole('button', { name: called, exact: true }),
      rows = c.locator('li'),
      focus = c.locator(':focus');
    await c.getByLabel('Write a line').click(); // a card has the keyboard only after a press in it
    for (const line of LINES) {
      await page.keyboard.type(line);
      await page.keyboard.press('Enter');
    }
    await button('Put all lines away').click();
    await c.getByText('3 lines put away').waitFor();
    assert.equal(await rows.count(), 0);
    await button('Bring back what was put away').click();
    assert.equal(await rows.count(), 3);
    await shot('1-filled');

    await button('Delete everything for good…').click();
    await c.getByText('Delete 3 lines? This can’t be undone.').waitFor();
    assert.equal(await focus.textContent(), 'Keep', 'Enter keeps them');
    await page.keyboard.press('Escape');
    await c.locator('#ask').waitFor({ state: 'hidden' });
    assert.equal(await rows.count(), 3);
    assert.equal(await focus.getAttribute('id'), 'trash');
    await button('Delete everything for good…').click();
    await c.locator('#ask').waitFor();
    await shot('2-asks');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('3-asks-dark');
    await button('Delete').click();
    await c.getByText('Deleted').waitFor();
    assert.equal(await rows.count(), 0);
    assert.ok(await button('Bring back what was put away').isDisabled());
    await shot('4-deleted-dark');
    assert.deepEqual(errors, []);
  });
