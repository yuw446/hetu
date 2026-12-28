// How much of the AI plans is used (desk/agents/plan-use.js): what a computer said shows in Tokens used, whoever made the plan.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ME, openDesk } from './open.js';
import { makeClients } from '../src/system/clients.js';
import { makeUsage } from '../src/agents/usage.js';
import { makePlanUse } from '../src/system/plan-use.js';

const HOUR = 3600,
  in_ = (hours) => Math.floor(Date.now() / 1000) + Math.round(hours * HOUR);
const PLANS = [
  {
    maker: 'claude',
    name: 'Claude',
    tier: 'Max',
    limits: [
      { name: '5 hours', used: 0.616, resets: in_(2) },
      { name: 'Week', used: 0.87, resets: in_(70) },
      { name: 'Week, Fable', used: 0.08, resets: in_(70) },
    ],
  },
  {
    maker: 'some-other',
    name: 'Another AI',
    tier: '',
    limits: [{ name: 'Month', used: 0.004, resets: in_(500) }],
  },
];
/** A paired computer, and what it said of its plans. */
const seed = (plans) => (db) => {
  const clients = makeClients({ db }),
    { token } = clients.pair({ code: clients.code(ME).code, name: 'Mac', abilities: ['model'] });
  if (plans)
    assert.equal(makePlanUse({ db, clients, owner: ME }).take(clients.from(`Bearer ${token}`), { plans }).status, 200);
};
const boards = [['one', 'First', { panes: [{ id: 'p-a', app: 'timer', x: 0, y: 0, w: 312, h: 216 }] }]];

test('each plan stands in Tokens used with its limits, and its button is there with no tokens used', async (t) => {
  const { page, errors } = await openDesk(t, boards, {
    seed: seed(PLANS),
    env: () => ({ ANTHROPIC_API_KEY: 'sk-test' }),
  });
  const button = page.locator('.spent-total');
  await button.waitFor();
  assert.equal(await button.getAttribute('aria-label'), 'AI plans. Claude, Week: 87% used');
  await button.click();
  const plans = page.locator('.spend .plan-use');
  await plans.first().waitFor();
  assert.deepEqual(await plans.locator('h3').allInnerTexts(), ['Another AI', 'Claude Max']);
  assert.deepEqual(await plans.locator('.figure').allInnerTexts(), ['under 1%', '62%', '87%', '8%']);
  assert.equal(await plans.locator('.plan-near').count(), 1, 'only the one that’s nearly used up stands out');
  await page.locator('.spend [data-icon="close"]').click();
  assert.deepEqual(errors, []);
});

test('with a computer that shares none, Tokens used says how to let it', async (t) => {
  const { page, errors } = await openDesk(t, boards, {
    seed: (db) => {
      seed(null)(db);
      makeUsage({ db }).add(ME, {
        board: 'one',
        card: 'p-a',
        uses: [{ model: 'claude-sonnet-5-6', in: 9000, out: 400, cost: 0, way: 'plan' }],
        runs: 1,
      });
    },
  });
  await page.getByText('First', { exact: true }).first().click(); // the board the tokens were used on
  const button = page.locator('.spent-total');
  await button.waitFor();
  assert.match(await button.getAttribute('aria-label'), /^Tokens used\./, 'as it was before there were plans');
  await button.click();
  await page.locator('.spend-plans', { hasText: 'Show my AI plans in Hetu' }).waitFor();
  assert.equal(await page.locator('.spend .plan-use').count(), 0);
  assert.deepEqual(errors, []);
});

test('the small print of Tokens used stands behind an icon, and what’s plain already isn’t said twice', async (t) => {
  const { page, errors } = await openDesk(t, boards, {
    seed: (db) =>
      makeUsage({ db }).add(ME, {
        board: 'one',
        card: 'p-a',
        uses: [{ model: 'claude-sonnet-5-6', in: 9000, out: 400, cost: 0, way: 'plan' }],
        runs: 1,
      }),
  });
  await page.getByText('First', { exact: true }).first().click();
  await page.locator('.spent-total').click();
  const foot = page.locator('.spend-foot'),
    tip = foot.locator('.card-tip');
  assert.equal(await foot.locator('p').innerText(), 'Only metered use costs.');
  assert.equal((await page.getByRole('dialog', { name: 'Tokens used' }).innerText()).match(/subscription/gi).length, 1);
  assert.equal(await tip.isVisible(), false);
  await foot.getByRole('button', { name: 'About' }).click();
  await tip.waitFor();
  assert.match(await tip.innerText(), /estimates/);
  await page.mouse.move(5, 5); // pointing at it shows it too
  await page.keyboard.press('Escape');
  await tip.waitFor({ state: 'hidden' });
  assert.equal(await foot.isVisible(), true, 'Escape closes the small print first');
  assert.deepEqual(errors, []);
});
