// The chat of a card in Work, with a pretend computer paired there: Settings' words before pairing, how the computer stands, a message and its answer, and what
// isn't there. With PICS=<folder> it leaves pictures there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { comeOn } from './mac.js';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const shot = async (at, name) => {
  if (!process.env.PICS) return;
  await new Promise((r) => setTimeout(r, 500));
  await at.screenshot({ path: path.join(process.env.PICS, `${name}.png`) });
};
const slider = (id) => ({ id, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 });
const settings = async (page) => {
  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  const w = page.locator('dialog[open]');
  await w.locator('.win-item', { hasText: 'Computers' }).first().click();
  return w;
};

test('in Work a computer is paired in Settings, and its Claude Code answers in a card’s chat', async (t) => {
  const { page, base, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], {
      work: true,
      passkey: true,
      scale: process.env.PICS ? 2 : 1,
    }),
    missing = [];
  await tab(page, 'diary').waitFor();
  await page.locator('.mark').click();
  await page.locator('[data-profile="work"]').click();
  await page.getByRole('group', { name: 'Open Work?' }).getByRole('menuitem', { name: 'Open Work' }).click();
  await page.waitForFunction(() => document.querySelector('.mark')?.title.includes('Work is open'));
  page.on(
    'response',
    (r) => [403, 404, 500].includes(r.status()) && missing.push(`${r.status()} ${r.request().method()} ${r.url()}`),
  );

  // The app isn't built here, and the page only offers what's there.
  await page.route('**/desk/api/computers', async (route) => {
    const r = await route.fetch();
    await route.fulfill({
      response: r,
      json: { ...(await r.json()), files: ['Hetu-Client-App.exe', 'Hetu-Client.dmg'] },
    });
  });
  let w = await settings(page);
  await w.getByText('No computers yet.').waitFor();
  await w.getByRole('button', { name: 'Add a computer' }).click();
  const before = w.getByRole('group', { name: 'Before you add a computer' });
  await before.getByText(/employer’s agreement/).waitFor();
  await shot(page, 'before');
  await before.getByRole('button', { name: 'Not now' }).click();
  assert.equal(await before.count(), 0);
  await w.getByRole('button', { name: 'Add a computer' }).click();
  await before.getByRole('button', { name: 'Go on' }).click();
  await page
    .locator('dialog[open]')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  const steps = w.getByRole('group', { name: 'Add a computer', exact: true });
  await steps.waitFor();
  await steps.getByRole('combobox').selectOption({ label: 'Windows' });
  await steps.getByText(/can’t be in Work too/).waitFor();
  assert.equal(await steps.getByText(/Add another Hetu/).count(), 0);
  await shot(page, 'steps');
  const code = (await steps.locator('code').first().innerText()).split(' ')[0],
    r = await fetch(`${base}/desk/client/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...{ contract: 1, code, name: 'Office PC', system: 'Windows (amd64)', version: '9.9.9' },
        ...{ abilities: ['model', 'agent'], work: true },
      }),
    }),
    { token } = await r.json();
  assert.ok(token);
  const pc = await comeOn(t, base, token);
  await pc.offer({ on: false, needs: 'account' });
  const row = w.getByRole('region', { name: 'Office PC' });
  await row.getByText(/Waits for your account for work/).waitFor({ timeout: 12_000 });
  await steps.getByRole('button', { name: 'Put the steps away' }).click();
  await shot(page, 'account');
  await page.keyboard.press('Escape');

  // A card with code, and its chat.
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page.locator('.panel').getByText('Paste an artifact').first().click();
  await page.locator('dialog[open] textarea').fill('<main class="card-root"><p id="p">one</p></main>');
  await page.locator('dialog button.primary, dialog button[type=submit]').last().click();
  const card = page.locator('.pane').first();
  await card.waitFor();
  await card.hover();
  await card.getByRole('button', { name: /^Chat/ }).click();
  const chat = page
    .getByRole('region', { name: /^Chat about/ })
    .or(page.locator('.talk'))
    .first();
  await chat.getByText('Ask about this card').waitFor();
  await chat.getByRole('button', { name: 'Add to the message' }).click();
  await page.getByRole('menuitem', { name: /^Link/ }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: /Picture/ }).count(), 0, 'no files in Work');
  await page.keyboard.press('Escape');
  const field = chat.getByRole('textbox', { name: /^Write in/ });
  await field.fill('Say two');
  await field.press('Enter');
  await chat.getByText(/isn’t signed in with your account for work on Office PC/).waitFor();
  await shot(page, 'chat-account');
  await pc.offer();
  const job = await pc.next(0);
  await pc.say(job, { took: true });
  await pc.use(job, 'card_read');
  const edits = [{ old: 'one', new: 'two' }],
    tried = await pc.use(job, 'card_test', { edits });
  assert.match(JSON.stringify(tried), /two/, 'the open page tried it');
  assert.ok(!(await pc.use(job, 'card_suggest', { edits, changes: 'It says two' })).result.isError);
  await pc.say(job, { text: 'It says **two** once you use the new version.', new: true }, { done: true });
  await chat.getByText('A new version waits for you').waitFor({ timeout: 12_000 });
  await chat.getByText(/once you use the new version/).waitFor();
  await shot(page, 'chat-offer');
  await page.waitForTimeout(1200); // a press right after it came isn't taken
  await chat.getByRole('button', { name: /^Use/ }).click();
  await until(
    'it’s used',
    () =>
      page
        .frames()
        .at(-1)
        .locator('#p')
        .innerText()
        .catch(() => ''),
    (x) => x === 'two',
  );
  await chat.getByRole('tab', { name: 'Versions' }).click();
  await chat.getByRole('group', { name: 'Not saved yet' }).or(chat.getByLabel('Not saved yet')).first().waitFor();
  await page.waitForFunction(() => !/Waiting\s*\d/.test(document.body.innerText));
  await shot(page, 'versions');
  assert.equal(
    await page.locator('.bar [aria-label="Board chat"], .board-talk:visible').count(),
    0,
    'no chat for a board',
  );

  // Personal says how many there are, and can take them away.
  await page.keyboard.press('Escape');
  await page.locator('.mark').click();
  await page.locator('[data-profile="personal"]').click();
  await page.waitForFunction(() => !document.querySelector('.mark')?.classList.contains('in-work'));
  await tab(page, 'diary').waitFor();
  w = await settings(page);
  await w.getByText('One computer is paired with Work').waitFor();
  assert.equal(await w.getByText('Office PC').count(), 0);
  await shot(page, 'personal');
  await w.getByRole('button', { name: 'Remove it…' }).click();
  await w.getByRole('button', { name: 'Remove', exact: true }).click();
  await w.getByText('Work has no computer any more').first().waitFor();
  assert.match((await pc.offer()).error, /isn’t paired/);
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});
