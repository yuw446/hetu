// A linked copy of a stack, in a browser: made from its menu, following the original, and with a value of its own (desk/boards/linking.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const CODE = `<main class="card-root"><div class="card-look full"><p id="says"></p></div><div class="card-bar"><label for="bloom">Bloom</label><input id="bloom" type="range" min="0" max="1" step="0.01"></div></main>
<script type="module">
const s = Object.assign({ bloom: 0.5 }, await hetu.ready), i = document.getElementById('bloom'), show = () => { document.getElementById('says').textContent = 'Bloom ' + s.bloom; };
i.value = s.bloom; show();
i.oninput = () => { s.bloom = Number(i.value); show(); hetu.save(s); };
</script>`;

test('a stack is copied as linked, follows, and keeps what’s its own', async (t) => {
  const { page, errors, saved, agent, base } = await openDesk(
    t,
    [
      ['one', 'Neotype Lab', { panes: [] }],
      ['two', 'Projects page', { panes: [{ id: 'z', app: 'wave', x: 0, y: 480, w: 336, h: 264 }] }],
    ],
    { ai: true, scale: 2 },
  );
  const shot = async (name) => {
    await page.waitForTimeout(500);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` });
  };
  const make = (name, more) =>
    agent('artifact_make', { board: 'one', name, about: name, code: CODE, inlets: [], outlets: [], icon: 'film', colour: 'gold', width: 360, height: 288, ...more }); // prettier-ignore
  const a = await make('Camera'),
    b = await make('CRT filter'),
    { stack } = await agent('board_stack', { board: 'one', cards: [a.card, b.card], name: 'Look', shows: a.card });
  assert.ok(stack, JSON.stringify([a, b]));
  await page.goto(base);
  await tab(page, 'one').click();
  const menu = async (id, label) => {
    await card(page, id).locator(':scope > .pane-bar .title').click({ button: 'right' });
    await page.getByRole('menuitem', { name: label }).click();
  };
  const frame = (id) => card(page, id).frameLocator('iframe').first(),
    set = async (id, keys) => {
      const i = frame(id).locator('#bloom');
      await i.click();
      for (const k of keys) await i.press(k);
    },
    says = (id) => frame(id).locator('#says').textContent();
  await card(page, stack).waitFor();
  await menu(stack, 'Copy as linked');
  await tab(page, 'two').click();
  await page.locator('.stage').click({ button: 'right', position: { x: 700, y: 330 } });
  await page.getByRole('menuitem', { name: 'as a linked copy' }).click();
  const two = await until('the copy is on the board', () => saved('two'), (x) => x.layout.panes.length === 4), // prettier-ignore
    copy = two.layout.panes.find((p) => p.app === 'folder').id,
    cam = two.layout.panes.find((p) => p.made === a.artifact).id;
  const mark = (id) => card(page, id).locator(':scope > .pane-bar > .link-mark');
  await mark(copy).waitFor({ timeout: 30_000 });
  await shot('1-copy');

  // The original changes, and so does the copy.
  await tab(page, 'one').click();
  await mark(stack).waitFor();
  await set(a.card, ['End']);
  await until('the original shows it', () => says(a.card), (x) => x === 'Bloom 1'); // prettier-ignore
  await page.waitForTimeout(3000);
  await tab(page, 'two').click();
  await until('the copy has it', () => says(cam), (x) => x === 'Bloom 1'); // prettier-ignore

  // The copy gets a value of its own, which the next change leaves alone.
  await set(cam, ['Home']);
  await page.waitForTimeout(3000);
  await mark(copy).click();
  await page.getByText('Its own here').waitFor();
  await shot('2-own');
  await page.keyboard.press('Escape');
  await tab(page, 'one').click();
  await set(a.card, ['ArrowLeft']);
  const now = await says(a.card); // the click comes down near the middle, a step more or less
  assert.match(now, /^Bloom 0\.(4|5)\d?$/);
  await page.waitForTimeout(3000);
  await mark(stack).click();
  await page.getByRole('menuitem', { name: /Projects page.*1 of its own/ }).waitFor();
  await shot('3-original');
  await page.getByRole('menuitem', { name: /Projects page/ }).click();
  await until('the copy kept its own', () => says(cam), (x) => x === 'Bloom 0'); // prettier-ignore

  // And gives it back, on the open board.
  await mark(copy).click();
  await page.getByRole('menuitem', { name: /Bloom/ }).click();
  await until('it’s the original’s again', () => says(cam).catch(() => ''), (x) => x === now); // prettier-ignore
  // What an agent changes in the original waits for a press here.
  const did = await agent('board_stack', { board: 'one', stack, shows: b.card });
  assert.ok(!did.error, JSON.stringify(did));
  await page.locator(`.pane[data-id="${copy}"] .link-mark.behind`).waitFor({ timeout: 15_000 });
  await mark(copy).click();
  await page.getByText('By an AI: 1 change').waitFor();
  await shot('5-waits');
  await page.getByRole('menuitem', { name: 'Update from the original' }).click();
  const crt = two.layout.panes.find((p) => p.made === b.artifact).id,
    shows = async () => (await saved('two')).layout.panes.find((p) => p.id === copy).view;
  await until('the copy shows the other card too', shows, (x) => x === crt);
  await page.locator(`.pane[data-id="${copy}"] .link-mark:not(.behind)`).waitFor();
  // With a card's new version that waits, "Update all" takes both (custom/updating.js). Undo leaves the stack.
  assert.ok(!(await agent('board_stack', { board: 'one', stack, shows: a.card })).error);
  await page.evaluate(async () => {
    const { api } = await import(
      document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
    );
    await api('/desk/api/ais/boards', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: true }),
    });
  });
  assert.equal((await agent('artifact_update', { artifact: b.artifact, from_version: 1, code: `${CODE} ` })).suggested, true); // prettier-ignore
  await page.locator('.updates-bar').getByRole('button', { name: 'Update all…' }).click({ timeout: 15_000 });
  await page.locator('dialog.waiting').getByText('By an AI: 1 change.').waitFor();
  await shot('6-both');
  await page.waitForTimeout(700); // a press just after it opened doesn't count
  await page.getByRole('button', { name: 'Update 1 card and 1 stack' }).click();
  await page.locator('.toast').getByText('1 card and 1 stack updated').waitFor();
  await until('the copy shows the first card again', shows, (x) => x === cam);
  await page.locator('.toast').getByRole('button', { name: 'Close this notice' }).click();
  await mark(copy).click();
  await page.getByRole('menuitem', { name: 'Stop following' }).click();
  await until('the mark is gone', () => mark(copy).count(), (n) => n === 0); // prettier-ignore
  await shot('4-stopped');
  assert.deepEqual(errors, []);
});
