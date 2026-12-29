// The Routine card (desk/agents/routine-card.js) on a board that's pinned as a launch pad: chosen, started with a press, its list seen, and what it says when it can't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANGES, EMPTY, shot, withComputer } from './routine-desk.js';
import { card as paneOf, until } from './use.js';

const pane = (id, x, more = {}) => ({ id, app: 'routine', x, y: 0, w: 360, h: 264, ...more });
const PAD = (panes) => [['pad', 'Launch pad', { ...EMPTY, icon: 'rocket', panes }]];
const passkey = (page) =>
  page
    .locator('dialog[open]')
    .last()
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first();
const button = (card, name) => card.getByRole('button', { name, exact: true });
/** A button that just came or changed takes no press for a moment (shared/late.js). */
const press = async (card, name) => {
  await button(card, name).waitFor();
  await card.page().waitForTimeout(650);
  await button(card, name).click();
};

test('a launch pad: a card is given its routine, a press starts it, and what it suggests waits', async (t) => {
  const { page, errors, saved, next, say, use } = await withComputer(
    t,
    {},
    PAD([
      pane('p1', 0),
      pane('p2', 384, { routine: 'check' }),
      pane('p3', 0, { y: 288, w: 720 }),
      pane('p4', 744, { y: 288, w: 240 }),
    ]),
  );
  await page.locator('.bar').getByRole('button', { name: 'Launch pad' }).first().click();
  await page.locator('.bar').getByRole('button', { name: 'Launch pad' }).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin to the top' }).click();
  const card = paneOf(page, 'p1');
  await button(card, 'Tidy the tabs').waitFor();
  await shot(page, 'card-choose');
  await button(card, 'Tidy the tabs').click();
  await button(card, 'Start').waitFor();
  await card.getByText('Runs on Mac', { exact: true }).waitFor(); // before the passkey is asked for
  await until(
    'the board has it',
    async () => (await saved('pad')).layout.panes.find((p) => p.id === 'p1').routine,
    (id) => /^r-[0-9a-f]{16}$/.test(id),
  );
  for (const p of ['p3', 'p4']) await button(paneOf(page, p), 'Tidy the tabs').click();
  await button(paneOf(page, 'p4'), 'Start').waitFor();
  await shot(page, 'card-ready');

  await press(card, 'Start');
  await passkey(page).waitFor();
  await shot(page, 'card-check');
  await page.keyboard.press('Escape');
  await button(card, 'Start').waitFor();
  await shot(page, 'card-not-allowed');
  await press(card, 'Start');
  await passkey(page).click();
  const job = await next();
  await say(job, { took: true });
  await card.getByText('Running now').waitFor();
  await button(card, 'Stop').waitFor();
  await shot(page, 'card-running');
  await use(job, 'card_suggest', { changes: CHANGES });
  await say(job, { done: true, text: 'Done.' });
  await button(card, 'See 4 changes').waitFor();
  assert.equal(await button(card, 'Start').isVisible(), false, 'not while a list waits');
  await shot(page, 'card-waits');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'card-waits-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await press(card, 'See 4 changes');
  const win = page.locator('dialog.win[open]').first();
  await win.getByText('“Tidy the tabs” suggested 4 changes to your tabs').waitFor();
  await shot(page, 'card-see');
  await page.waitForTimeout(650); // a press right after a change in what's read doesn't count
  await win.getByRole('button', { name: /^Apply \d$/ }).click();
  await button(card, 'Start').waitFor();
  await shot(page, 'card-done');

  await press(card, 'Start'); // it's on now, so a press is enough
  const second = await next();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no passkey the second time');
  await say(second, { took: true });
  // A press that lands just as Stop turns into Start.
  const sent = [];
  page.on(
    'request',
    (r) => r.method() === 'POST' && /\/desk\/api\/routines$/.test(r.url()) && sent.push(r.postDataJSON().do),
  );
  await button(card, 'Stop').evaluate((b) => {
    new MutationObserver((_, o) => {
      if (b.textContent !== 'Start') return;
      o.disconnect();
      window.landed = true;
      b.click();
    }).observe(b, { childList: true, characterData: true, subtree: true });
  });
  await press(card, 'Stop');
  await card.getByText(/^Stopped · /).waitFor();
  assert.equal(await page.evaluate(() => window.landed), true);
  await page.waitForTimeout(700);
  assert.deepEqual(sent, ['stop'], 'it wasn’t asked to begin again');
  await button(card, 'Start').waitFor();
  await shot(page, 'card-stopped');

  await button(card, 'Steps and time').click();
  await win.getByLabel('What it does').waitFor();
  await until(
    'it runs only when pressed',
    () => win.locator('select').evaluateAll((all) => all.map((s) => s.value)),
    (v) => v.includes('press'),
  );
  await shot(page, 'card-steps');
  assert.deepEqual(errors, []);
});

test('on a phone, by touch', async (t) => {
  const { page, errors } = await withComputer(
    t,
    { viewport: { width: 390, height: 844 } },
    PAD([pane('p1', 0, { w: 300 })]),
  );
  await page.locator('.tab-now').click();
  await page
    .locator('.tab-list')
    .getByRole('button', { name: /^Launch pad/ })
    .click();
  const card = paneOf(page, 'p1');
  await button(card, 'Tidy the tabs').waitFor();
  await shot(page, 'card-phone-choose');
  await button(card, 'Tidy the tabs').click();
  await button(card, 'Start').waitFor();
  await shot(page, 'card-phone');
  assert.deepEqual(errors, []);
});
