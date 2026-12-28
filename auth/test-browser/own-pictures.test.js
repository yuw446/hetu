// Picture and Style cards on the desk of someone who isn't this Hetu's owner: on a key of their own, and the card says so while there's none. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ME, openDesk } from './open.js';
import { card } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'look', app: 'style', name: 'Ink', x: 0, y: 0, w: 480, h: 480 },
    { id: 'pic', app: 'paint', x: 552, y: 0, w: 360, h: 408 },
    { id: 'slim', app: 'paint', x: 984, y: 0, w: 240, h: 360 },
  ],
  cables: [{ from: 'look', out: 'style', to: 'pic', in: 'style' }],
};
const INVITED = { OWNER_EMAILS: 'owner@example.com', SIGNIN_EMAILS: `owner@example.com,${ME}` };

test('an invited person has Picture and Style cards, and an empty one says which key it needs', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]], { scale: 2, env: () => INVITED }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  const { origin } = new URL(page.url()),
    state = await (await page.request.get(`${origin}/desk/api/state`)).json();
  assert.deepEqual([state.owner, state.styles, state.shots], [false, true, false]);
  await page.goto(`${origin}/?board=first`);
  const pic = card(page, 'pic'),
    look = card(page, 'look');
  await pic.getByText('This card needs your Google API key').waitFor();
  await look.getByPlaceholder('How it’s drawn').waitFor();
  await shot('pic-1-board');
  await look.getByPlaceholder('How it’s drawn').fill('Loose ink lines, two colours');
  // Who makes it: no computer is offered, since only an owner can pair one.
  await pic.locator('.paint-set .ai-mind').first().click();
  const makers = await pic.getByLabel('Who makes it').locator('option').allTextContents();
  assert.deepEqual(makers, ['Gemini (add a key)', 'OpenAI (add a key)']);
  await shot('pic-2-makers');
  await page.waitForTimeout(900); // the page passes over a press this soon
  await pic.getByRole('button', { name: 'Add a key' }).click();
  await page.getByText('Google Gemini').first().waitFor();
  await shot('pic-3-key');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('pic-4-dark');
  assert.deepEqual(errors, []);
});

test('both are in the + panel', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]], { env: () => INVITED });
  await page.goto(`${new URL(page.url()).origin}/?board=first`);
  await card(page, 'pic').getByText('This card needs your Google API key').waitFor();
  await page.waitForTimeout(900); // a press just after the page loads can be lost
  await page.locator('button.add').click();
  const panel = page.locator('.panel');
  for (const name of ['Picture', 'Style']) await panel.locator('.name').getByText(name, { exact: true }).waitFor();
  if (process.env.PICTURES) await page.screenshot({ path: path.join(process.env.PICTURES, 'pic-5-panel.png') });
  assert.deepEqual(errors, []);
});
