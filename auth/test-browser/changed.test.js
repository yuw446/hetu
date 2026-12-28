// What an agent, another device or Undo changed is marked on its card, and its sliders glide there (boards/changed.js, glide in shared/driven.js); windows
// and the agent's ring fade as they come and go. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const LAMP = (heat) => `<main class="card-root"><div class="card-look"><div class="card-rows">
<label class="card-row"><span>Heat</span><input type="range" id="heat" value="${heat}"><output></output></label>
<label class="card-row"><span>Glow</span><input type="range" id="glow" value="40"><output></output></label></div></div></main><script>
  hetu.slider('#heat', {}); hetu.slider('#glow', {});
  hetu.control('heat', { label: 'Heat', el: '#heat' });
  hetu.control('glow', { label: 'Glow', el: '#glow' });
</script>`;
/** From now on, keep where each slider's thumb is drawn and how often its value was told. */
const follow = (frame) =>
  frame.evaluate(() => {
    window.seen = { slides: [], inputs: 0 };
    document.addEventListener('input', () => window.seen.inputs++, true);
    const step = () => {
      for (const e of document.querySelectorAll('input[type="range"]')) {
        const s = e.style.getPropertyValue('--slide');
        if (s) window.seen.slides.push(parseFloat(s));
      }
      requestAnimationFrame(step);
    };
    step();
  });

test('a change by an agent or Undo marks the card and its control, and the slider glides', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [
      [
        'b',
        'B',
        {
          panes: [
            { id: 'poet', app: 'ai', title: 'Poet', x: 0, y: 0, w: 384, h: 336 },
            { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 432, w: 288, h: 168 },
            { id: 'slow', app: 'wave', name: 'Slow wave', x: 480, y: 432, w: 288, h: 168 },
          ],
          cables: [],
        },
      ],
    ],
    { ai: true },
  );
  const shot = async (name) => {
    if (process.env.PICTURES) await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const made = await agent('artifact_make', { board: 'b', name: 'Lamp', about: 'A lamp', code: LAMP(20) });
  assert.ok(made.card, JSON.stringify(made));
  // Where a custom card's first slider is drawn, as long as that isn't its place.
  await page.addInitScript(() => {
    window.slid = [];
    const step = () => {
      const s = document.querySelector('#heat')?.style.getPropertyValue('--slide');
      if (s) window.slid.push(parseFloat(s));
      requestAnimationFrame(step);
    };
    step();
  });
  await page.reload();
  await tab(page, 'b').click();
  const mark = (id) => card(page, id).locator(':scope > .changed:not(.leaving)');
  await card(page, made.card).frameLocator('iframe').locator('#heat').waitFor();
  await until(
    'it settles',
    () => page.locator('.changed').count(),
    (n) => n === 0,
  );

  // an agent writes a prompt
  await agent('board_set_card', { board: 'b', card: 'poet', prompt: 'Write a haiku about rain.' });
  await mark('poet')
    .locator('.changed-says', { hasText: /^Changed: .*Prompt/ })
    .waitFor();
  await mark('poet').locator('.changed-spot').first().waitFor();
  await page.waitForTimeout(450);
  await shot('prompt');
  assert.equal(await mark('speed').count(), 0, 'only the card that changed');
  await until(
    'the mark goes',
    () => card(page, 'poet').locator('.changed').count(),
    (n) => n === 0,
  );

  // an agent plugs a cord in
  await agent('board_cords', { board: 'b', plug: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }] });
  await until(
    'the cord is there',
    () => page.locator('.cords .cord, svg .cord').count(),
    (n) => n > 0,
  );

  // a new version of a card, with a slider elsewhere
  await page.waitForTimeout(1200); // what its page says of its controls is known by then
  const r = await agent('artifact_update', { artifact: made.artifact, from_version: made.version, code: LAMP(80) });
  assert.ok(r.version, JSON.stringify(r));
  await mark(made.card).locator('.changed-says', { hasText: 'Heat' }).waitFor();
  const heat = card(page, made.card).frameLocator('iframe').locator('#heat');
  assert.equal(await heat.inputValue(), '80');
  const slid = await until(
    'it arrives',
    () => heat.evaluate((e) => (e.style.getPropertyValue('--slide') ? null : window.slid)),
    Boolean,
  );
  assert.ok(slid.length > 5 && slid[0] < -50 && slid.at(-1) > -5, `from the left, a bit at a time: ${slid}`);
  assert.equal(await mark(made.card).locator('.changed-spot').count(), 1, 'Glow stayed');
  await shot('custom-card');

  // Undo moves a slider back
  const speed = card(page, 'speed').locator('input[type="range"]');
  await speed.focus();
  await page.keyboard.press('End');
  await until(
    'it’s saved',
    async () => (await saved('b')).layout.panes.find((p) => p.id === 'speed').value,
    (v) => v > 0.9,
  );
  await follow(page);
  await page.keyboard.press('ControlOrMeta+z');
  await mark('speed').waitFor();
  assert.ok((await mark('speed').getAttribute('class')).includes('mine'));
  await until(
    'it glided',
    () => page.evaluate(() => window.seen.slides.length),
    (n) => n > 5,
  );
  const { slides, inputs } = await page.evaluate(() => window.seen);
  assert.equal(inputs, 0, 'nothing is told on the way');
  assert.ok(slides[0] > 50 && slides.at(-1) < slides[0], String(slides));
  assert.ok(Number(await speed.inputValue()) < 0.3, 'its value is the old one at once');
  await shot('undo');
  assert.deepEqual(errors, []);
});

test('a menu and a window fade as they go, and aren’t in the way meanwhile', async (t) => {
  const { page, errors } = await openDesk(t, [
    ['b', 'B', { panes: [{ id: 'speed', app: 'slider', x: 0, y: 0, w: 288, h: 168 }], cables: [] }],
  ]);
  await tab(page, 'b').click();
  await card(page, 'speed').locator('.pane-bar').click({ button: 'right' });
  await page.locator('.ctx').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.ctx.fading').count(), 1);
  assert.ok(await page.locator('.ctx.fading').evaluate((n) => n.inert));
  await until(
    'it’s gone',
    () => page.locator('.ctx').count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});

test('a control gets its mark in a stack, and none on a card that’s collapsed over it', async (t) => {
  const pane = (id, x, more) => ({ id, app: 'ai', title: id, x, y: 0, w: 384, h: 336, ...more });
  const panes = [pane('one', 0, { collapsed: true }), pane('two', 480), pane('three', 960)];
  const { page, agent } = await openDesk(t, [['b', 'B', { panes, cables: [] }]], { ai: true });
  await agent('board_stack', { board: 'b', cards: ['two', 'three'], name: 'Writers' });
  await tab(page, 'b').click();
  await page.reload();
  await tab(page, 'b').click();
  await page.locator('.pane:visible .ai-ask:visible').last().waitFor();
  await page.waitForTimeout(1000); // the desk hears of changes by now
  await until(
    'it settles',
    () => page.locator('.changed').count(),
    (n) => n === 0,
  );
  for (const id of ['one', 'two']) await agent('board_set_card', { board: 'b', card: id, prompt: 'Be brief.' });
  await page.locator('.changed-spot').waitFor();
  await page.locator('.changed').nth(1).waitFor();
  assert.equal(await page.locator('.changed-spot').count(), 1);
  assert.equal(await card(page, 'one').locator('.changed-spot').count(), 0);
});
