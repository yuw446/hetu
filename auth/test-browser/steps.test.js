// The board that says how agents work, in a browser (desk/agents/steps.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { until } from './use.js';

test('the board opens from the list of AIs, Fran’s words reach the next agent, and what it skips is refused', async (t) => {
  const { page, errors, agent, saved, base } = await openDesk(t, [['own', 'Own', { panes: [], deck: [] }]], {
    ai: true,
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: undefined })); // as in Safari and Firefox
  await page.reload();
  await page.locator('.who-face.agent').first().click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  await page.getByRole('button', { name: 'How agents work' }).click();
  await page.locator('.step-card').nth(5).waitFor();
  const side = page.locator('.steps-side'),
    power = side.getByRole('checkbox');
  const face = await page.locator('.who-face').first().boundingBox();
  assert.equal((await side.boundingBox()).y - face.y - face.height, 8, 'right under who’s here');
  assert.equal(await power.isChecked(), false);
  await power.check();
  await page.getByLabel('Block code without a plan').check();
  await page.getByLabel('Block untested or failing code on a board').check();
  const words = page.getByLabel('Plan cards: instructions');
  await words.fill('Three cards at most.');
  await words.blur();
  const id = await until(
    'the words are saved',
    async () => {
      const { board } = await (await page.request.get(`${base}/desk/api/steps`)).json();
      return (await saved(board)).layout.panes.some((p) => p.says === 'Three cards at most.') && board;
    },
    Boolean,
  );
  const { id: wish } = await (
    await page.request.post(`${base}/desk/api/wishes`, {
      headers: { origin: base },
      data: { board: 'own', text: 'A clock that shows the tide', place: { x: 0, y: 0 } },
    })
  ).json();
  const got = await agent('wish_take', { wish });
  assert.equal(got.steps[1].do, 'Three cards at most.');
  const code = '<p>Tide</p>',
    make = () => agent('artifact_make', { about: 'Tide clock', board: 'own', name: 'Tide clock', code });
  assert.match((await make()).message, /wants a plan/);
  await agent('wish_plan', { wish, cards: [{ name: 'Tide clock', how: 'new' }] });
  assert.match((await make()).message, /untested/);
  assert.equal((await saved('own')).layout.panes.length, 0);
  // A browser that can't seal a card asks first.
  const running = agent('artifact_test', { code });
  await page.getByRole('button', { name: 'Let it test' }).waitFor({ timeout: 25_000 }); // on a busy computer it comes late
  await page.waitForTimeout(1500); // a press that comes too soon doesn't count
  await page.getByRole('button', { name: 'Let it test' }).click();
  const ran = await running;
  assert.equal(ran.went, 'without an error', JSON.stringify(ran).slice(0, 600));
  assert.ok((await make()).artifact);
  await side.getByText('A clock that shows the tide').waitFor();
  await side.getByText('Blocked: code without a plan').waitFor();
  await page.getByText('Blocked 1 time: code without a plan').waitFor();
  await page.getByText('Recorded in 1 of 1 job').nth(4).waitFor();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}.png` });
  if (process.env.SHOT) {
    await page.setViewportSize({ width: 390, height: 844 });
    await side.getByRole('button', { name: 'How agents work' }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${process.env.SHOT}-phone.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(800);
  }
  await page.locator('[data-board="own"]').first().click();
  await until('the side is gone', () => side.isHidden(), Boolean);
  assert.equal((await saved(id)).layout.panes.length, 6);
  assert.deepEqual(errors, []);
});

test('a browser that seals cards tests one without asking, on a board that has none yet', async (t) => {
  const { page, errors, agent } = await openDesk(t, [['own', 'Own', { panes: [], deck: [] }]], { ai: true });
  // Its part for custom cards, which knows whether the browser seals them, is slow to come.
  await page.route('**/custom/made.js*', async (route) => {
    await page.waitForTimeout(6000);
    await route.continue();
  });
  await page.reload();
  const asked = page.getByRole('button', { name: 'Let it test' }),
    asks = asked.waitFor({ timeout: 30_000 }).then(
      () => 'it asked',
      () => null,
    );
  const ran = await until(
    'the desk is there to test it',
    () => Promise.race([asks, agent('artifact_test', { code: '<p>Tide</p>' })]),
    (r) => r?.state !== 'not_tested',
    20_000,
  );
  assert.equal(ran?.went, 'without an error', JSON.stringify(ran).slice(0, 600));
  assert.deepEqual(errors, []);
});

test('a box ticked while another is being saved stays ticked, and is saved so', async (t) => {
  const { page, errors, base } = await openDesk(t, [['own', 'Own', { panes: [], deck: [] }]], { ai: true });
  await page.locator('.who-face.agent').first().click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  await page.getByRole('button', { name: 'How agents work' }).click();
  await page.locator('.step-card').nth(5).waitFor();
  const asks = []; // each answer waits here until the test lets it go
  await page.route('**/desk/api/steps', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    await new Promise((go) => asks.push(go));
    await route.fulfill({ response });
  });
  const power = page.locator('.steps-side').getByRole('checkbox'),
    plan = page.getByLabel('Block code without a plan');
  await power.check();
  await until(
    'the first tick is saved',
    () => asks.length,
    (n) => n === 1,
  );
  await plan.check();
  await until(
    'the second is, too',
    () => asks.length,
    (n) => n === 2,
  );
  asks[0]();
  await page.waitForTimeout(300);
  assert.equal(await plan.isChecked(), true, 'the answer to the first tick leaves the second alone');
  asks[1]();
  await page.waitForTimeout(300);
  assert.deepEqual([await power.isChecked(), await plan.isChecked()], [true, true]);
  const now = await (await page.request.get(`${base}/desk/api/steps`)).json();
  assert.deepEqual([now.on, now.stops], [true, ['plan']]);
  assert.deepEqual(errors, []);
});
