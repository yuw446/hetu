// Sockets that take several cards: the pile behind them, and the lines in their menu that add another one (desk/cords/takes.js and another.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const ai = (id, title, x, y) => ({ id, app: 'ai', title, prompt: 'Kind and short', x, y, w: 624, h: 288 });
const BOARD = [
  'several',
  'Several',
  {
    panes: [ai('tone', 'Tone', 0, 0), ai('ask', 'Invitation', 0, 384)],
    cables: [{ from: 'tone', out: 'text', to: 'ask', in: 'text' }],
  },
];

test('a socket that takes several is a small pile, and adds a card that’s plugged in, taken back in one step', async (t) => {
  const { page, errors, saved } = await openDesk(t, [BOARD], { ai: true });
  await tab(page, 'several').click();
  const socket = (name) => card(page, 'ask').locator(`.port.in[data-port="${name}"]`);
  await socket('text').waitFor();
  await page.waitForTimeout(500); // the board has come in
  const pile = (name) => socket(name).locator('.port-more').count();
  assert.deepEqual([await pile('text'), await pile('style')], [1, 0]);
  assert.match(await socket('text').getAttribute('aria-label'), /Takes several$/);

  const layout = async () => (await saved('several')).layout,
    into = (l) => l.cables.filter((c) => c.to === 'ask' && c.in === 'text').length,
    now = (what, panes, cords) =>
      until(
        what,
        async () => [(await layout()).panes.length, into(await layout())],
        ([p, c]) => p === panes && c === cords,
      );

  await socket('style').click();
  await page.getByRole('menu').waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Add a card…' }).count(), 0, 'one cord takes no other');
  await page.keyboard.press('Escape');

  await socket('text').click();
  await page.getByRole('menuitem', { name: 'Another Tone' }).click();
  await now('a second Tone is plugged in', 3, 2);
  await page.keyboard.press('ControlOrMeta+z');
  await now('one step back takes the card and its cord', 2, 1);

  await socket('text').click();
  await page.getByRole('menuitem', { name: 'Add a card…' }).click();
  await page.getByPlaceholder('Find a card to plug in').fill('Records');
  await page.keyboard.press('Enter');
  await now('the new card is plugged in', 3, 2);
  assert.deepEqual(errors, []);
});
