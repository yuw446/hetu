// Tests that stay with a card (custom/card-tests.js, custom/made-offer.js, src/custom/kept-tests.js) in a real browser: saved from the board, held against an agent's
// new version, and shown when one fails. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PORTS = {
  inlets: [{ name: 'f', type: 'text', label: 'Degrees' }],
  outlets: [{ name: 'c', type: 'text', label: 'Result' }],
};
const code = (
  sum,
  more = '',
) => `<main class="card-root"><div class="card-look"><output class="card-big" id="o">–</output></div></main>
<script>${more}hetu.on('f', (v) => { const n = Number(v); const c = v.trim() && isFinite(n) ? (${sum}).toFixed(1) : ''; o.textContent = c ? c + ' °C' : '–'; if (c) hetu.send('c', c); });</script>`;
const RIGHT = '(n - 32) / 1.8';
const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('a card keeps tests, and an agent’s version that fails one waits', async (t) => {
  const { page, errors, agent } = await openDesk(
    t,
    [
      [
        'first',
        'First',
        {
          panes: [{ id: 'one', app: 'slider', value: 0.25, x: 0, y: 0, w: 260, h: 160 }],
          camera: { x: 60, y: 90, scale: 1 },
        },
      ],
    ],
    { ai: true, viewport: { width: 1100, height: 760 } },
  );
  const made = await agent('artifact_make', {
      about: 'Fahrenheit to Celsius',
      name: 'Fahrenheit to Celsius',
      code: code(RIGHT),
      ...PORTS,
      board: 'First',
      x: 340,
      y: 0,
    }),
    id = made.artifact,
    update = async (c) =>
      agent('artifact_update', {
        artifact: id,
        from_version: (await agent('artifact_get', { artifact: id })).version,
        code: c,
      });
  assert.ok(id, JSON.stringify(made));
  await tab(page, 'first').click();
  await page.frameLocator('.made-frame iframe').locator('#o').waitFor();
  const open = async () => {
    await card(page, made.card).locator('.pane-bar .title').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Tests…' }).click();
    return page.locator('dialog.card-tests');
  };
  const win = await open();
  await win.getByText('No tests yet').waitFor();
  await shot(page, 'empty');
  await win.getByRole('button', { name: 'Save what it does now' }).click();
  await win.getByLabel('Name').fill('A warm day');
  await win.getByLabel('When Degrees gets').fill('72');
  await until(
    'the card answered',
    () =>
      win
        .getByLabel('Result gives')
        .inputValue()
        .catch(() => ''),
    (v) => v === '22.2',
  );
  await shot(page, 'form');
  await win.getByLabel('Result gives').fill('30');
  await win.getByRole('button', { name: 'Save' }).click();
  await win.getByText('The card gives 22.2 now.').waitFor();
  await shot(page, 'form-off');
  await win.getByLabel('Result gives').fill('22.2');
  await win.getByRole('button', { name: 'Save' }).click();
  await win.getByText('72 in, 22.2 out').waitFor();
  const second = await agent('artifact_test', { artifact: id, keep: 'Freezing', steps: [{ in: 'f', value: '32' }] });
  assert.equal(second.kept?.in_words, '32 in, 0.0 out', JSON.stringify(second));
  const third = await agent('artifact_test', {
    artifact: id,
    keep: 'Not a number',
    steps: [{ in: 'f', value: 'abc' }],
  });
  assert.equal(third.kept?.in_words, '“abc” in, nothing out', JSON.stringify(third));
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });
  await open();
  await win.getByText('All pass on version 1').waitFor();
  await shot(page, 'list');
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });

  const bad = await update(code('n * 2.25'));
  assert.equal(bad.tests, 'fails 2 of 3', JSON.stringify(bad));
  const strip = page.locator('.made-asks');
  await strip.getByText('Claude’s new version fails 2 of 3 tests').waitFor();
  await shot(page, 'fails');
  const good = await update(code(RIGHT, '/* tidier */'));
  assert.equal(good.version, 2, JSON.stringify(good));
  await strip.getByText('new version').waitFor({ state: 'detached' });

  await update(code('n * 2.25'));
  await strip.getByRole('button', { name: 'Use it anyway' }).waitFor();
  await page.waitForTimeout(700); // its buttons take no press for a moment
  await strip.getByRole('button', { name: 'Use it anyway' }).click();
  await page.locator('.fixes, [aria-label*="to fix"]').first().waitFor();
  await page.locator('[aria-label*="to fix"]').first().click();
  await page.getByText('It fails 2 of 3 tests').waitFor();
  await shot(page, 'wrong');
  await page.getByRole('button', { name: 'Tests', exact: true }).click();
  await win.getByText('2 of 3 fail on version 3').waitFor();
  await shot(page, 'list-fails');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'list-fails-dark');
  await win.getByRole('button', { name: 'Expect this from now on' }).first().click();
  await win.getByText('72 in, 162.0 out').waitFor();
  await page.emulateMedia({ colorScheme: 'light' });
  const asked = await agent('artifact_test', { artifact: id, keep: 'Freezing', steps: [{ in: 'f', value: '32' }] }),
    gone = await agent('artifact_test', { artifact: id, forget: 'Not a number' });
  assert.ok(!asked.error && !gone.error, JSON.stringify([asked, gone]));
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });
  await open();
  await win.getByText('An agent wants it to be: 32 in, 72.0 out').waitFor();
  await win.getByText('An agent wants to take this test away.').waitFor();
  await win.getByRole('button', { name: 'Delete “A warm day”…' }).click();
  await shot(page, 'asks');
  await win.getByRole('button', { name: 'Cancel' }).click();
  await win.getByRole('button', { name: 'Keep it as it is' }).first().click();
  await win.getByText('An agent wants it to be').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('on a phone, in a browser that can’t seal a card, tests run only by a press', async (t) => {
  const { page, errors, agent, base } = await openDesk(
    t,
    [['first', 'First', { panes: [{ id: 'one', app: 'slider', value: 0.25, x: 0, y: 0, w: 288, h: 168 }] }]],
    { ai: true, viewport: { width: 390, height: 760 } },
  );
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: undefined })); // as in Safari and Firefox
  const double = (by) =>
      `<main class="card-root"><div class="card-look"><output class="card-big" id="o">–</output></div></main><script>hetu.on('level', (v) => { o.textContent = (v * ${by}).toFixed(2); hetu.send('out', v * ${by}); });</script>`,
    made = await agent('artifact_make', {
      about: 'Half as much',
      name: 'Half as much',
      code: double(0.5),
      inlets: [{ name: 'level', type: 'number', label: 'Level' }],
      outlets: [{ name: 'out', type: 'number', label: 'Half' }],
      board: 'First',
      cords: [{ from: 'one', out: 'level', to: 'this', in: 'level' }],
    });
  assert.ok(made.artifact, JSON.stringify(made));
  await page.goto(`${base}/?board=first`);
  const its = card(page, made.card);
  await its.getByRole('button', { name: 'Open it here' }).waitFor();
  await page.waitForTimeout(700);
  await its.getByRole('button', { name: 'Open it here' }).click();
  await shot(page, 'phone-0');
  await its.frameLocator('iframe').getByText('0.13').waitFor();
  await its.locator('.pane-bar .title').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Tests…' }).click();
  const win = page.locator('dialog.card-tests');
  await win.getByRole('button', { name: 'Save what it does now' }).click();
  assert.equal(await win.getByLabel('When Level gets').inputValue(), '0.25', 'what the slider gives');
  await until(
    'the card answered',
    () => win.getByLabel('Half gives').inputValue(),
    (v) => v === '0.125',
    12_000,
  );
  await win.getByLabel('Name').fill('A quarter');
  await shot(page, 'phone-form');
  await win.getByRole('button', { name: 'Save' }).click();
  await win.getByText('0.25 in, 0.125 out').waitFor();
  await shot(page, 'phone-list');
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });
  const r = await agent('artifact_update', { artifact: made.artifact, from_version: 1, code: double(0.6) });
  assert.equal(r.suggested, true, JSON.stringify(r));
  const strip = its.locator('.made-asks').filter({ hasText: 'new version' });
  await strip.getByRole('button', { name: 'Test it' }).waitFor({ timeout: 15_000 });
  await strip.scrollIntoViewIfNeeded();
  await shot(page, 'phone-untested');
  await page.waitForTimeout(700);
  await strip.getByRole('button', { name: 'Test it' }).click();
  await strip.getByText('fails 1 of 1 test').waitFor({ timeout: 12_000 });
  await shot(page, 'phone-fails');
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.waitForTimeout(700);
  await its.evaluate((p) => (p.style.width = '240px'));
  await page.waitForTimeout(2500);
  await shot(page, 'small-fails');
  assert.deepEqual(errors, []);
});
