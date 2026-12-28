// A card's settings copied onto others, in a browser (desk/boards/pasting.js, desk/custom/paste-window.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

/** A card with sliders that keeps their values, and an id of its own. */
const SLIDERS = (names, extra = '') =>
  `<main class="card-root"><div class="card-look"><div class="card-rows">${names
    .map(
      (n) =>
        `<label class="card-row"><span>${n[0].toUpperCase() + n.slice(1)}</span><input type="range" min="0" max="1" step="0.01" id="${n}"></label>`,
    )
    .join('')}</div></div></main>
<script>
  const fields = [...document.querySelectorAll('input')]; let kept = { ${names.map((n) => `${n}: 0.5`).join(', ')}${extra} };
  const show = () => { for (const f of fields) f.value = kept[f.id]; };
  for (const f of fields) { f.oninput = () => { kept[f.id] = Number(f.value); hetu.save(kept); };
    hetu.control(f.id, { label: f.previousElementSibling.textContent, type: 'number', el: f, value: () => kept[f.id], set: () => {} }); }
  show(); hetu.ready.then((old) => { if (old) kept = { ...kept, ...old }; if (!kept.id) { kept.id = Math.random().toString(36).slice(2, 10); hetu.save(kept); } show(); document.body.dataset.up = 1; });
</script>`;

const pane = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 336, h: 264, ...more });

test('settings go from one card to others, and back with one press', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          panes: [
            pane('w1', 'wave', 0, 700, { shape: 'square', value: 0.8, flip: true, colour: 'gold' }),
            pane('w2', 'wave', 400, 700),
            pane('w3', 'wave', 800, 700, { colour: 'teal' }),
            pane('n', 'note', 1200, 700),
            pane('s1', 'ai', 0, 1100, { who: 'openai' }),
            pane('s2', 'ai', 400, 1100, { who: 'client', model: 'mac/qwen' }),
            pane('s3', 'ai', 800, 1100, { who: 'gemini' }),
          ],
        },
      ],
    ],
    { ai: true, viewport: { width: 1500, height: 1000 } },
  );
  const shot = async (name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}-${name}.png` });
  const make = (name, code) =>
      agent('artifact_make', { board: 'own', name, about: 'Sliders', code, inlets: [], outlets: [] }),
    a = await make('Mouse ripple', SLIDERS(['radius', 'magnify', 'ripple'], ", note: 'mine'")),
    c = await make('Mouse trail', SLIDERS(['radius', 'length']));
  const again = await agent('board_add_card', { board: 'own', kind: 'artifact', artifact: a.artifact });
  assert.ok(a.card && c.card && again.card, JSON.stringify([a, c, again]));
  await page.reload();
  await tab(page, 'own').click();
  const inside = (id) => card(page, id).frameLocator('iframe'),
    value = (id, name) => inside(id).locator(`#${name}`).inputValue(),
    up = (id) => inside(id).locator('body[data-up]').waitFor(),
    state = async (id) => {
      const { cards } = await agent('artifact_get', { artifact: id === c.card ? c.artifact : a.artifact, for: 'look' });
      return cards.find((x) => x.card === id).state;
    };
  for (const id of [a.card, again.card, c.card]) await up(id);
  for (const [n, v] of [
    ['radius', '0.9'],
    ['magnify', '0.2'],
  ])
    await inside(a.card)
      .locator(`#${n}`)
      .evaluate((f, x) => {
        f.value = x;
        f.dispatchEvent(new Event('input', { bubbles: true }));
      }, v);
  const its = (
    await until(
      'the first has an id',
      () => state(again.card),
      (x) => x?.id,
    )
  ).id;

  const bar = (id) => card(page, id).locator('.pane-bar .title').first(),
    menu = async (id, item) => {
      await bar(id).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
      if (item) await page.getByRole('menuitem', { name: item }).click();
    };
  await menu(a.card);
  await shot('1-copy');
  await page.getByRole('menuitem', { name: 'Copy settings' }).click();
  await menu(again.card);
  await shot('2-paste');
  await page.getByRole('menuitem', { name: 'Paste from “Mouse ripple”' }).click();
  const win = page.getByRole('dialog', { name: 'Paste settings' });
  await win.getByText('0.5 → 0.9').waitFor();
  assert.equal(await win.getByRole('checkbox', { name: /Radius/ }).isChecked(), true);
  assert.equal(await win.getByRole('checkbox', { name: /^id/ }).isChecked(), false);
  await shot('3-window');
  await win.getByRole('button', { name: 'Paste' }).click();
  await win.waitFor({ state: 'detached' });
  await until(
    'it has them',
    () => value(again.card, 'radius').catch(() => ''),
    (x) => x === '0.9',
  );
  await shot('4-pasted');
  await page.waitForTimeout(2500); // whatever it saves by itself
  assert.deepEqual([(await state(again.card)).id, (await state(again.card)).magnify], [its, 0.2]);
  await page.locator('.undo').getByRole('button', { name: 'Undo' }).click();
  await until(
    'it’s taken back',
    () => value(again.card, 'radius').catch(() => ''),
    (x) => x === '0.5',
  );
  await page
    .locator('.undo')
    .getByRole('button', { name: /Do it again/ })
    .click();
  await until(
    'and done again',
    () => value(again.card, 'radius').catch(() => ''),
    (x) => x === '0.9',
  );

  // Another kind of card gets what it knows by name.
  await menu(c.card, 'Paste from “Mouse ripple”');
  await win.getByText('The other card has no').waitFor();
  await shot('5-other-kind');
  await win.getByRole('button', { name: 'Paste' }).click();
  await until(
    'only the radius',
    () => value(c.card, 'radius').catch(() => ''),
    (x) => x === '0.9',
  );
  assert.equal(await value(c.card, 'length'), '0.5');

  // Hetu's own cards, several at once.
  for (const id of ['w2', 'w3', 'w1']) await bar(id).click({ modifiers: ['Shift'] });
  await menu('w1');
  await shot('6-several');
  await page.getByRole('menuitem', { name: /to the other 2/ }).click();
  const waves = async () =>
    (await saved('own')).layout.panes.filter((p) => p.app === 'wave').map((p) => [p.shape, p.value, p.flip, p.colour]);
  assert.deepEqual(await until('all three', waves, (x) => x.every((w) => w[0] === 'square')), [
    ['square', 0.8, true, 'gold'],
    ['square', 0.8, true, undefined],
    ['square', 0.8, true, 'teal'],
  ]);
  await shot('7-waves');
  await page.locator('.undo').getByRole('button', { name: 'Undo' }).click();
  await until('one press takes both back', waves, (x) => x.filter((w) => w[0] === 'square').length === 1);

  // What makes a card paid says so, and one press takes it back.
  await page.keyboard.press('Escape');
  for (const id of ['s2', 's3', 's1']) await bar(id).click({ modifiers: ['Shift'] });
  await menu('s1', /to the other 2/);
  await page.locator('.undo').getByText('Settings pasted into 2 cards. 1 of them is now paid by use.').waitFor();
  await shot('8-paid');
  const whose = async () => (await saved('own')).layout.panes.filter((p) => p.app === 'ai').map((p) => p.who);
  await until('all three ask one AI', whose, (x) => x.every((w) => w === 'openai'));
  await page.locator('.undo').getByRole('button', { name: 'Undo' }).click();
  assert.deepEqual(await until('and it’s free again', whose, (x) => x[1] === 'client'), ['openai', 'client', 'gemini']);
  await page.keyboard.press('Escape');
  await bar('n').click({ button: 'right' });
  assert.equal(await page.getByRole('menuitem', { name: 'Settings', exact: true }).count(), 0, 'a note has none');
  assert.deepEqual(errors, []);
});
