// Saving a card to the library asks which settings to keep, in a browser (desk/cards/library-keeps.js, desk/cards/shelving.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const RIPPLE = `<main class="card-root"><div class="card-look"><div class="card-rows">
<label class="card-row"><span>Radius</span><input type="range" min="0" max="1" step="0.01" id="radius"></label>
<label class="card-row"><span>Ripple</span><input type="range" min="0" max="1" step="0.01" id="ripple"></label></div></div></main>
<script>
  const fields = [...document.querySelectorAll('input')]; let kept = { radius: 0.5, ripple: 0.5 };
  const show = () => { for (const f of fields) f.value = kept[f.id]; };
  for (const f of fields) { f.oninput = () => { kept[f.id] = Number(f.value); kept.id ||= 'r' + Math.random().toString(36).slice(2, 10); hetu.save(kept); };
    hetu.control(f.id, { label: f.previousElementSibling.textContent, type: 'number', el: f, value: () => kept[f.id], set: () => {} }); }
  show(); hetu.ready.then((old) => { if (old) kept = { ...kept, ...old }; show(); document.body.dataset.up = 1; });
</script>`;
const pane = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 336, h: 264, ...more });

test('saving a card asks which settings a new one begins with', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        { panes: [pane('w1', 'wave', 0, 700, { shape: 'square', value: 0.8 }), pane('w2', 'wave', 400, 700)] },
      ],
    ],
    { ai: true, viewport: { width: 1400, height: 900 } },
  );
  const shot = async (name) => {
    if (!process.env.SHOT) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOT}-${name}.png` });
  };
  const a = await agent('artifact_make', {
    board: 'own',
    name: 'Mouse ripple',
    about: 'Ripples',
    code: RIPPLE,
    inlets: [],
    outlets: [],
  });
  assert.ok(a.card, JSON.stringify(a));
  await page.reload();
  await tab(page, 'own').click();
  const inside = (id) => card(page, id).frameLocator('iframe'),
    up = (id) => inside(id).locator('body[data-up]').waitFor(),
    win = page.locator('dialog.keep:not(.fading)'), // one that was just closed fades for a moment
    save = async (id) => {
      await card(page, id).locator('.pane-bar .title').first().click({ button: 'right' });
      const more = page.getByRole('menuitem', { name: 'More', exact: true });
      if (await more.count()) await more.click();
      await page.getByRole('menuitem', { name: 'Save to library…' }).click();
      await win.waitFor();
    },
    add = async (name) => {
      const had = (await saved('own')).layout.panes.map((p) => p.id);
      await page.getByRole('button', { name: 'Open an app on this board' }).click();
      await page.locator('.panel .kept').getByRole('button', { name }).first().click();
      const all = await until(
        'a new card',
        async () => (await saved('own')).layout.panes,
        (x) => x.length > had.length,
      );
      return all.find((p) => !had.includes(p.id));
    };
  await up(a.card);
  await save(a.card);
  assert.equal(await win.getByText('as the default?').count(), 0, 'nothing was changed, so nothing is asked');
  await page.keyboard.press('Escape');
  await inside(a.card)
    .locator('#radius')
    .evaluate((f) => {
      f.value = '0.9';
      f.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await save(a.card); // at once: what it just saved counts
  await win.getByText('Keep its settings as the default?').waitFor();
  assert.equal(await win.getByRole('checkbox', { name: /Radius/ }).isChecked(), true);
  assert.equal(await win.getByRole('checkbox', { name: /^id/ }).isChecked(), false);
  await shot('1-ask');
  await win.locator('input[type=text]').fill('Wide ripple');
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await win.waitFor({ state: 'detached' });
  const made = await add(/^Wide ripple/);
  await up(made.id);
  assert.equal(await inside(made.id).locator('#radius').inputValue(), '0.9');
  await shot('2-new-card');

  await save(made.id); // again, over the same one, without its settings
  await win.getByRole('button', { name: 'Update it' }).waitFor();
  await shot('3-update');
  await win.getByRole('checkbox', { name: /All settings/ }).check();
  await win.getByRole('checkbox', { name: /All settings/ }).uncheck();
  await win.getByRole('button', { name: 'Update it' }).click();
  await win.waitFor({ state: 'detached' });
  const plain = await add(/^Wide ripple/);
  await up(plain.id);
  assert.equal(await inside(plain.id).locator('#radius').inputValue(), '0.5');

  await save('w2');
  assert.equal(await win.getByText('as the default?').count(), 0);
  await page.keyboard.press('Escape');
  await save('w1');
  await shot('4-own-card');
  await win.locator('input[type=text]').fill('Square');
  await win.getByRole('checkbox').uncheck();
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await win.waitFor({ state: 'detached' });
  assert.equal((await add(/^Square/)).shape, undefined);

  await page.keyboard.press('Escape');
  for (const id of ['w1', a.card])
    await card(page, id)
      .locator('.pane-bar .title')
      .first()
      .click({ modifiers: ['Shift'] });
  await page.locator('.picked [data-icon="book"]').click();
  await win.getByText('Keep their settings as the default?').waitFor();
  await win.getByText('Mouse ripple: Radius').waitFor();
  await shot('5-several');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 700 });
  await shot('6-narrow-dark');
  assert.deepEqual(errors, []);
});

test('a card that changes while its board is being saved can still go to the library', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [['own', 'Own', { panes: [pane('w1', 'slider', 0, 0, { value: 0.2 })] }]],
    {
      ai: true,
    },
  );
  await tab(page, 'own').click();
  const knob = card(page, 'w1').locator('input[type=range]').first();
  await knob.waitFor();
  const turn = (to) =>
    knob.evaluate((f, v) => {
      f.value = v;
      f.dispatchEvent(new Event('input', { bubbles: true }));
    }, to);
  let again = 0;
  await page.route('**/desk/api/boards/own', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    if (!again++) await turn('0.6'); // the first save is on its way as it changes once more
    await route.continue();
  });
  await card(page, 'w1').locator('.pane-bar .title').first().click({ button: 'right' });
  const more = page.getByRole('menuitem', { name: 'More', exact: true });
  if (await more.count()) await more.hover();
  await turn('0.4');
  await page.getByRole('menuitem', { name: 'Save to library…' }).click();
  await page.locator('dialog.keep:not(.fading)').waitFor();
  assert.ok(again > 1, 'it was saved again');
  assert.deepEqual(errors, []);
});
