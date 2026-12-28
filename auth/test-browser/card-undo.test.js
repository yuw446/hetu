// Undo and Redo on a card, in a browser (desk/boards/card-steps.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

/** Two sliders and a tick that keep their values, a text field, and a pad that takes ⌘Z for itself. */
const CODE = `<main class="card-root"><div class="card-look"><div class="card-rows">
  <label class="card-row"><span>Speed</span><input type="range" min="0" max="1" step="0.01" id="speed"></label>
  <label class="card-row"><span>Glow</span><input type="range" min="0" max="1" step="0.01" id="glow"></label>
  <label class="card-row"><span>Name</span><input id="name"></label>
  <button type="button" id="own">Own keys</button></div></div></main>
<script>
  const sliders = ['speed', 'glow'].map((n) => document.getElementById(n)); let kept = { speed: 0.5, glow: 0.5 };
  const show = () => { for (const f of sliders) f.value = kept[f.id]; document.getElementById('name').value = kept.name || ''; };
  for (const f of sliders) { f.oninput = () => { kept[f.id] = Number(f.value); hetu.save(kept); };
    hetu.control(f.id, { label: f.previousElementSibling.textContent, type: 'number', el: f, value: () => kept[f.id], set: () => {} }); }
  document.getElementById('name').oninput = (e) => { kept.name = e.target.value; hetu.save(kept); };
  document.getElementById('own').onkeydown = (e) => { if (e.key === 'z' && e.ctrlKey) { e.preventDefault(); e.target.textContent = 'Took it'; } };
  show(); hetu.ready.then((old) => { if (old) kept = { ...kept, ...old }; show(); document.body.dataset.up = 1; });
</script>`;

test('a card takes back its own changes, one drag at a time', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          panes: [
            { id: 'w1', app: 'wave', x: 480, y: 0, w: 336, h: 264, value: 0.5 },
            { id: 'w2', app: 'wave', x: 480, y: 336, w: 336, h: 264, value: 0.5 },
          ],
        },
      ],
    ],
    { ai: true, scale: 2 },
  );
  const shot = async (name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}-${name}.png` });
  const made = await agent('artifact_make', {
    board: 'own',
    name: 'Glow lamp',
    about: 'Sliders',
    code: CODE,
    inlets: [],
    outlets: [],
  });
  assert.ok(made.card, JSON.stringify(made));
  await page.reload();
  await tab(page, 'own').click();
  const it = card(page, made.card),
    inside = it.frameLocator('iframe'),
    undo = it.locator('.pane-bar [data-act="undo"]'),
    redo = it.locator('.pane-bar [data-act="redo"]'),
    value = (name) =>
      inside
        .locator(`body[data-up] #${name}`)
        .inputValue({ timeout: 1000 })
        .catch(() => ''),
    is = (what, name, v) =>
      until(
        what,
        () => value(name),
        (x) => (typeof v === 'function' ? v(x) : x === v),
      );
  await inside.locator('body[data-up]').waitFor();
  assert.equal(await undo.isVisible(), false);
  await shot('1-before');

  /** Pull a slider to where it's at `to`, slowly. */
  const pull = async (name, to, hold = 0) => {
    const r = await inside.locator(`#${name}`).boundingBox(),
      y = r.y + r.height / 2;
    await page.mouse.move(r.x + r.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * ((0.5 + to) / 2), y, { steps: 6 });
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.move(r.x + r.width * to, y, { steps: 6 });
    await page.mouse.up();
  };
  await pull('speed', 0.9, 6000); // longer than a browser takes a press for new, and than typing may pause
  const fast = await is('it’s pulled', 'speed', (x) => Number(x) > 0.8);
  await pull('glow', 0.1);
  await undo.waitFor();
  await until(
    'it says which setting',
    () => undo.getAttribute('title'),
    (x) => x.includes('changed “Glow” in “Glow lamp”'),
  );
  assert.equal(await redo.isDisabled(), true);
  assert.equal(await card(page, 'w1').locator('.pane-bar [data-act="undo"]').isVisible(), false);
  await shot('2-changed');

  await undo.click();
  await is('the glow is back', 'glow', '0.5');
  assert.equal(await value('speed'), fast);
  await shot('3-undone');
  await undo.click();
  await is('the whole pull is one step', 'speed', '0.5');
  assert.equal(await undo.isDisabled(), true);
  await redo.click();
  await is('and it’s done again', 'speed', fast);

  // With the keys in the card, its own newest change goes, though something else is newer on the board.
  const wave = async (id) => (await saved('own')).layout.panes.find((p) => p.id === id);
  await page.mouse.click(
    ...(await card(page, 'w1')
      .getByRole('slider', { name: 'Speed' })
      .boundingBox()
      .then((r) => [r.x + r.width * 0.8, r.y + r.height / 2])),
  );
  const w1 = (
    await until(
      'the wave is set',
      () => wave('w1'),
      (p) => p.value !== 0.5,
    )
  ).value;
  await inside.locator('.card-row span').first().click();
  await page.keyboard.press('Control+z');
  await is('⌘Z in the card', 'speed', '0.5');
  assert.equal((await wave('w1')).value, w1);
  await until(
    'the keys are still in it',
    () => page.evaluate(() => document.activeElement?.tagName),
    (x) => x === 'IFRAME',
  );
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+Shift+z');
  await is('and with Shift again', 'speed', fast);

  // A card's own code may take the keys, and a text field keeps its own.
  await inside.locator('#own').click();
  await page.keyboard.press('Control+z');
  await inside.getByText('Took it').waitFor();
  assert.equal(await value('speed'), fast);
  await inside.locator('#name').click();
  await page.keyboard.type('Moon');
  await page.keyboard.press('Control+z');
  assert.equal(await value('speed'), fast);

  // Hetu's own card has the same buttons, and the board's Undo doesn't take the same thing back twice.
  const own = card(page, 'w1').locator('.pane-bar [data-act="undo"]');
  await own.click();
  await until(
    'the wave is back',
    () => wave('w1'),
    (p) => p.value === 0.5,
  );
  await page.keyboard.press('Escape');
  await it.locator('.pane-bar .title').first().click({ button: 'right' });
  await shot('4-menu');
  await page.getByRole('menuitem', { name: /^Undo: changed/ }).click();
  await until(
    'the name is gone',
    () => value('name'),
    (x) => x !== 'Moon',
  );
  assert.equal(await value('speed'), fast);
  await page
    .locator('.zoom, body')
    .first()
    .getByRole('button', { name: /^Undo: / })
    .first()
    .click();
  await is('the board’s Undo goes on from there', 'speed', '0.5');
  assert.equal((await wave('w1')).value, 0.5);

  // The same where a card fills the window: one of Hetu's own, and a custom one.
  const w2 = card(page, 'w2');
  await w2.locator('.pane-bar [data-act="focus"]').click();
  await page.waitForTimeout(600);
  const r = await w2.getByRole('slider', { name: 'Speed' }).boundingBox();
  await page.mouse.click(r.x + r.width * 0.2, r.y + r.height / 2);
  await until(
    'it’s set there',
    () => wave('w2'),
    (p) => p.value !== 0.5,
  );
  await w2.locator('.pane-bar [data-act="focus"]').click(); // its place on the board comes back first
  await w2.locator('.pane-bar [data-act="undo"]').click();
  await until(
    'and back',
    () => wave('w2'),
    (p) => p.value === 0.5,
  );
  await shot('5-filled');
  await it.locator('.pane-bar [data-act="focus"]').click();
  await page.waitForTimeout(600);
  await pull('glow', 0.9);
  const bright = await is('the glow is set there', 'glow', (x) => Number(x) > 0.8);
  await undo.waitFor();
  const at = await undo.boundingBox();
  await pull('glow', 0.2, 300);
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2); // at once, before the end of the pull is noted
  await is('the whole pull went', 'glow', bright);
  await undo.click();
  await is('and back too', 'glow', '0.5');
  await shot('6-custom-filled');
  await it.locator('.pane-bar [data-act="focus"]').click();
  await page.waitForTimeout(600);
  const { w, h } = (await saved('own')).layout.panes.find((p) => p.id === made.card);
  assert.ok(w < 600 && h < 600, `it has its own size again: ${w} by ${h}`);
  assert.deepEqual(errors, []);

  // Signing out leaves nothing of it in the tab.
  const kept = () => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.includes(':steps:')).length);
  assert.equal(await kept(), 1);
  await page.evaluate(() =>
    document.body.append(
      Object.assign(document.createElement('form'), { id: 'out', method: 'post', action: '/logout' }),
    ),
  );
  await page.evaluate(() => document.getElementById('out').submit());
  await page.getByRole('heading', { name: 'Signed out' }).waitFor();
  await until('no steps are left', kept, (n) => n === 0);
});

test('holding Undo opens the card’s history, and a press there goes to any point in one go', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [['own', 'Own', { panes: [{ id: 'w1', app: 'wave', x: 480, y: 0, w: 336, h: 264, value: 0.5 }] }]],
    { ai: true, scale: 2 },
  );
  const made = await agent('artifact_make', {
    board: 'own',
    name: 'Glow lamp',
    about: 'Sliders',
    code: CODE,
    inlets: [],
    outlets: [],
  });
  await page.reload();
  await tab(page, 'own').click();
  const it = card(page, made.card),
    inside = it.frameLocator('iframe'),
    undo = it.locator('.pane-bar [data-act="undo"]'),
    redo = it.locator('.pane-bar [data-act="redo"]'),
    menu = page.locator('.ctx'),
    rows = () => menu.locator('.ctx-item > span:nth-child(2)').allTextContents(),
    values = () =>
      Promise.all(
        ['speed', 'glow'].map((n) =>
          inside
            .locator(`body[data-up] #${n}`)
            .inputValue({ timeout: 1000 })
            .catch(() => ''),
        ),
      ),
    are = (what, now) => until(what, values, (x) => x.join() === now);
  await inside.locator('body[data-up]').waitFor();
  let starts = 0;
  page.on('framenavigated', (f) => {
    if (f.parentFrame()) starts++;
  });
  const set = async (name, to) => {
    const r = await inside.locator(`#${name}`).boundingBox();
    await page.mouse.click(r.x + r.width * to, r.y + r.height / 2);
    await page.waitForTimeout(350);
  };
  const hold = async (button) => {
    const r = await button.boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await menu.waitFor();
    await page.mouse.up();
  };
  await set('speed', 0.9);
  await set('glow', 0.2);
  await set('speed', 0.3);
  const last = (await values()).join();
  await undo.waitFor();

  await hold(undo);
  await page.waitForTimeout(300);
  assert.equal((await values()).join(), last, 'letting go takes nothing back');
  const all = await rows();
  assert.equal(all.length, 4);
  assert.match(all[0], /^Changed “Speed” to 0\.\d+$/);
  assert.match(all[1], /^Changed “Glow” to 0\.\d+$/);
  assert.equal(all[3], 'Before these changes');
  assert.match(await menu.locator('[aria-checked="true"]').textContent(), /Now$/);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-history.png` });
  starts = 0;
  await menu.getByText('Before these changes').click();
  await are('back to how it began', '0.5,0.5');
  await page.waitForTimeout(600);
  assert.equal(starts, 1, 'the card starts again once');
  await page.getByText('Undone: 3 changes in “Glow lamp”').waitFor();
  assert.equal(await undo.isDisabled(), true);

  // The same list from Redo, by the keyboard, with everything still there.
  await redo.focus();
  await page.keyboard.press('ArrowDown');
  await menu.waitFor();
  assert.deepEqual(await rows(), all);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-history-back.png` });
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await until('two are done again', values, ([a, b]) => Number(a) > 0.8 && Number(b) < 0.3);
  await page.getByRole('button', { name: 'Undo it again' }).click();
  await are('and the message goes back as far', '0.5,0.5');

  // From the card's menu, and a quick press still takes one.
  await it.locator('.pane-bar .title').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Undo history' }).click();
  await page
    .getByRole('menuitem', { name: /^Changed “Speed”/ })
    .first()
    .click();
  await are('all of it is done again', last);
  await undo.click();
  await until('one step', values, ([a]) => Number(a) > 0.8);

  // One of Hetu's own cards, by finger.
  const w1 = card(page, 'w1'),
    wave = async () => (await saved('own')).layout.panes.find((p) => p.id === 'w1').value;
  for (const x of [0.8, 0.2]) {
    const r = await w1.getByRole('slider', { name: 'Speed' }).boundingBox();
    await page.mouse.click(r.x + r.width * x, r.y + r.height / 2);
    await page.waitForTimeout(400);
  }
  const own = w1.locator('.pane-bar [data-act="undo"]'),
    r = await own.boundingBox(),
    touch = await page.context().newCDPSession(page),
    point = [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
  await menu.waitFor();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  assert.equal(await menu.count(), 1, 'letting go leaves it open');
  await menu.getByText('Before these changes').click();
  await until('the wave is back', wave, (v) => v === 0.5);
  assert.deepEqual(errors, []);
});

test('a Switch takes back its question, its options, how it decides and the cords that went with that', async (t) => {
  const sw = { id: 's', app: 'route', x: 0, y: 0, w: 432, h: 456, by: 'model', who: 'openai', question: 'How urgent?' };
  const { page, errors, saved } = await openDesk(t, [
    [
      'own',
      'Own',
      {
        panes: [
          { ...sw, ways: ['Today', 'Later'] },
          { id: 'r', app: 'range', x: 528, y: 0, w: 336, h: 264 },
          { id: 'q', app: 'ask', x: 528, y: 312, w: 336, h: 264 },
        ],
        cables: [
          { from: 's', out: 'sure', to: 'r', in: 'level' },
          { from: 's', out: 'r2', to: 'q', in: 'text' },
        ],
      },
    ],
  ]);
  await tab(page, 'own').click();
  const it = card(page, 's'),
    undo = it.locator('.pane-bar [data-act="undo"]'),
    now = async () => {
      const l = (await saved('own')).layout,
        p = l.panes.find((x) => x.id === 's');
      return [
        p.question,
        p.ways.join('/'),
        p.by || 'words',
        l.cables
          .map((c) => c.out)
          .sort()
          .join(),
      ].join(' ');
    },
    is = (what, x) => until(what, now, (got) => got === x),
    pause = () => page.waitForTimeout(1300);
  const start = 'How urgent? Today/Later model r2,sure';
  await it.getByLabel('Question').fill('How long?');
  await is('the question', 'How long? Today/Later model r2,sure');
  await pause();
  await it.getByLabel('Way 1', { exact: true }).fill('Jumbo juice');
  await is('an option', 'How long? Jumbo juice/Later model r2,sure');
  await pause();
  await it.getByLabel('How to tell').selectOption('claude');
  await is('another way to decide', 'How long? Jumbo juice/Later claude r2');
  await pause();
  await it.getByLabel('Remove way 1').click();
  await is('an option less', 'How long? Later claude r1');
  await undo.click();
  await is('the option is back', 'How long? Jumbo juice/Later claude r2');
  await undo.click();
  await is('so is the decision model, with its cord', 'How long? Jumbo juice/Later model r2,sure');
  await undo.click();
  await is('and the option’s words', 'How long? Today/Later model r2,sure');
  await undo.click();
  await is('and the question', start);
  await until(
    'the card shows it',
    () => it.getByLabel('Way 1', { exact: true }).inputValue(),
    (x) => x === 'Today',
  );
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-switch.png` });
  assert.deepEqual(errors, []);
});
