// A wish on the desk of someone who isn't this Hetu's owner (agents/wishing.js). With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ME, openDesk } from './open.js';
import { card } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', name: 'Slow wave', x: 480, y: 0, w: 288, h: 168 },
  ],
  cables: [{ from: 'speed', out: 'level', to: 'wave', in: 'speed' }],
};
const INVITED = { OWNER_EMAILS: 'owner@example.com', SIGNIN_EMAILS: `owner@example.com,${ME}` };
const LINE = 'Wish for a card here';

async function menu(page) {
  await card(page, 'wave').waitFor();
  await page.waitForTimeout(900); // a press just after the page loads can be lost
  const spot = await card(page, 'speed').boundingBox();
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item').first().waitFor();
  return page.locator('.ctx .ctx-item', { hasText: LINE });
}

test('an invited person leaves a wish for their own AI, and takes it off', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]], {
      scale: 2,
      env: () => ({ ...INVITED, OWN_BOARDS: '1' }),
    }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  const { origin } = new URL(page.url()),
    state = await (await page.request.get(`${origin}/desk/api/state`)).json();
  assert.equal(state.owner, false);
  await page.goto(`${origin}/?board=first`);
  const line = await menu(page);
  await shot('own-1-menu');
  await line.click();
  const panel = page.locator('.wish-panel');
  await panel.getByText('It waits until you ask an agent to look.').waitFor();
  assert.equal(await panel.getByRole('button', { name: 'Make it now' }).count(), 0);
  await panel.locator('textarea').fill('A lamp that follows the slider');
  await shot('own-2-panel');
  await panel.getByRole('button', { name: 'Leave it here' }).click();
  const tag = page.locator('.wish');
  await tag.getByText('A lamp that follows the slider').waitFor();
  await shot('own-3-tag');
  await page.reload();
  await tag.waitFor();
  await tag.click();
  const off = panel.getByRole('button', { name: 'Take this wish off' });
  await off.click();
  await off.click();
  await tag.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('where no AI can be connected, there’s no line for it', async (t) => {
  const { page } = await openDesk(t, [['first', 'First', LAYOUT]], { env: () => INVITED });
  await page.goto(`${new URL(page.url()).origin}/?board=first`);
  assert.equal(await (await menu(page)).count(), 0);
});
