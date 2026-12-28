// The popups beside a card have the size of the rest of Hetu, and the browser's own tip doesn't lie over them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk, ME } from './open.js';
import { tab } from './use.js';
import { makeMade } from '../src/custom/made.js';

test('“For agents” is as dense as a window, shows its whole text, and puts the arrow’s tip by while it’s open', async (t) => {
  const seed = (db, desk) =>
    makeMade({ db, desk }).tool(ME, 'artifact_make', {
      name: 'Bats',
      about:
        'The bats of a screen wipe: each kind flapping up close, then a whole wipe, and sliders for speed and size.',
      code: '<main class="card-root"><p>Bats</p></main>',
      outlets: [{ name: 'changes', type: 'text', label: 'Changes' }],
      board: 'own',
      author: 'claude',
      conn: 'c',
    });
  const { page } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed, ai: 1 });
  await tab(page, 'own').click();
  const arrow = page.locator('.agent-point').first(),
    tip = await arrow.getAttribute('title');
  assert.match(tip, /Let agents use this card/);
  await arrow.press('Enter');
  const pop = page.locator('.dress');
  await pop.getByText('Let agents use it').waitFor();
  assert.equal(await arrow.getAttribute('title'), null);
  assert.equal(await arrow.getAttribute('aria-label'), tip, 'a screen reader still has its name');
  const sizes = await pop.evaluate((x) => ({
    name: x.querySelector('input').offsetHeight,
    go: x.querySelector('.tool-go').offsetHeight,
    cut: x.querySelector('textarea').scrollHeight - x.querySelector('textarea').clientHeight,
  }));
  assert.deepEqual(sizes, { name: 28, go: 28, cut: 0 });
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'detached' });
  assert.equal(await arrow.getAttribute('title'), tip);
});
