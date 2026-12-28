// Everything a board's cards say is wrong or not as before, in one list (boards/wrong.js): settled together, and kept in its history. PICS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const text = (name, label = name) => ({ name, label, type: 'text' });
const GIVES = (o) =>
  `<p>gives</p><script>setTimeout(() => hetu.send('out', ${JSON.stringify(JSON.stringify(o))}), 100);</script>`;
const TAKES = `<main class="card-root"><p>Takes it</p></main><script>hetu.on('layers', () => {});</script>`;
const BREAKS = (n) => `<main class="card-root"><p>Breaks</p></main><script>\n${'\n'.repeat(n)}null.width;</script>`;

test('all notices of a board in one list, settled with one press for a kind, and kept in its history', async (t) => {
  const { page, errors, agent } = await openDesk(t, [['own', 'Own', { panes: [] }]], {
    ai: true,
    viewport: { width: 1500, height: 1000 },
  });
  const shot = async (name) => {
    if (!process.env.PICS) return;
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${process.env.PICS}/${name}.png` });
  };
  const make = async (name, code, more = {}) => {
    const r = await agent('artifact_make', { board: 'own', name, about: name, code, inlets: [], outlets: [], ...more });
    assert.ok(r.card, JSON.stringify(r));
    return r;
  };
  const stroke = await make('Stroke', GIVES({ kind: 'layer', width: 3 }), { outlets: [text('out')] }),
    pulse = await make('Pulse', GIVES({ beat: 1 }), { outlets: [text('out')] }),
    takes = (from) => ({
      inlets: [text('layers', 'Layers')],
      cords: [{ from: from.card, out: 'out', to: 'this', in: 'layers' }],
    });
  const camera = await make('Camera', TAKES, takes(stroke)),
    screen = await make('Screen', TAKES, takes(stroke)),
    lamp = await make('Lamp', TAKES, takes(pulse));
  await page.reload();
  await tab(page, 'own').click();
  await page.waitForTimeout(4000); // each cord is known by now, and the server has it
  for (const [a, o] of [
    [stroke, { kind: 'layer', size: 3 }],
    [pulse, { beat: 'one' }],
  ]) {
    const r = await agent('artifact_update', { artifact: a.artifact, from_version: 1, code: GIVES(o) });
    assert.ok(r.version, JSON.stringify(r));
  }
  await page.reload();
  const pill = page.locator('.wrong-pill'),
    panel = page.locator('.wrong'),
    says = async () => (await pill.innerText()).replace(/\s+/g, ' ').trim();
  await until('what changed counts by its cause', says, (x) => x === '2 things to check', 15_000);
  await shot('only-changes-board');
  await make('Clock', BREAKS(3));
  await make('Map', BREAKS(9));
  await until('errors count too', says, (x) => x === '4 things to fix', 15_000);

  await pill.click();
  const others = panel.getByRole('region', { name: 'Data changed' }),
    broken = panel.getByRole('region', { name: 'Didn’t work' });
  await others.locator('.wrong-card', { hasText: 'Stroke' }).waitFor();
  assert.deepEqual(await others.locator('li').first().locator('.wrong-card').allInnerTexts(), [
    'Stroke',
    'Camera',
    'Screen',
  ]);
  await shot('list');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('list-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  for (const [name, width, height] of [
    ['ipad', 1061, 820],
    ['phone', 390, 844],
  ]) {
    if (!process.env.PICS) break;
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(600);
    if (!(await panel.isVisible())) await pill.click();
    await shot(`list-${name}`);
    const off = await panel.evaluate((n) =>
      [...n.querySelectorAll('*')]
        .filter((x) => x.getBoundingClientRect().right > innerWidth + 1)
        .map((x) => x.className),
    );
    assert.deepEqual(off, [], name);
  }
  await page.setViewportSize({ width: 1500, height: 1000 });
  if (!(await panel.isVisible())) await pill.click();

  await others.getByRole('button', { name: 'All fine' }).click();
  await until('all of a kind are settled', says, (x) => x === '2 things to fix');
  for (const c of [camera, screen, lamp])
    assert.equal(await card(page, c.card).getByText('something else than before').count(), 0);
  await broken.getByRole('button', { name: 'Put this away' }).first().click();
  await until('one alone', says, (x) => x === '1 thing to fix');
  await panel.getByRole('button', { name: 'What cards said before' }).click();
  await until(
    'the history has all of them',
    () => panel.locator('.wrong-log li').count(),
    (n) => n === 4,
  );
  assert.equal(await panel.getByText('You said it’s fine').count(), 2);
  assert.equal(await panel.getByText('You put it away').count(), 1);
  assert.equal(await panel.getByText('Still there').count(), 1);
  await shot('history');
  await panel.getByRole('button', { name: 'Back to the list' }).click();
  await panel.getByRole('button', { name: 'Put away' }).click();
  await until(
    'nothing is left',
    () => pill.isHidden(),
    (x) => x,
  );

  // After a reload nothing comes back, and the history is still there, from the board's menu.
  await page.waitForTimeout(3000);
  await page.reload();
  await card(page, camera.card).waitFor();
  await page.waitForTimeout(6000);
  assert.ok(await pill.isHidden(), await pill.innerText());
  await page.locator('.board-set').first().click();
  await shot('menu');
  await page.getByRole('menuitem', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Card problems…' }).click();
  await panel.getByText('Nothing to fix here').waitFor();
  await panel.getByRole('button', { name: 'What cards said before' }).click();
  await until(
    'the history stays',
    () => panel.locator('.wrong-log li').count(),
    (n) => n === 4,
  );
  assert.equal(await panel.getByText('You put it away').count(), 2);
  // Clock and Map broke on purpose.
  assert.deepEqual(
    errors.filter((x) => !/reading 'width'/.test(x)),
    [],
  );
});
