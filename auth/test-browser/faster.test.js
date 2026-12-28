// A heavy board suggests performance mode, or says where it works (boards/faster.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const busy = (ms) => `<main class="card-root"><p>At work</p></main><script>
  const burn = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
  (function draw() { burn(${ms}); requestAnimationFrame(draw); })();
</script>`;
async function heavyDesk(t, options) {
  const desk = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true, apart: true, ...options });
  for (const [name, ms] of [
    ['Room', 30],
    ['Clock', 6],
  ]) {
    const made = await desk.agent('artifact_make', { board: 'own', name, about: 'Works hard', code: busy(ms) });
    assert.ok(made.card, JSON.stringify(made));
  }
  return desk;
}
const pics = async (page, name) => {
  if (!process.env.PICS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.PICS}/${name}.png` });
};
const fresh = async (page) => {
  await page.reload();
  await tab(page, 'own').click();
};
const note = (page) => page.locator('.load-note');
const SOON = { timeout: 45_000 };

test('the notice turns it on, and the page comes back with it on', async (t) => {
  const { page, errors } = await heavyDesk(t);
  // It had its notice before performance mode could be suggested.
  await page.evaluate(() => localStorage.setItem('hetu-desk:heavy-told', '["own"]'));
  await fresh(page);
  await note(page).getByText('Performance mode keeps').waitFor(SOON);
  await pics(page, 'suggest');
  await page.getByRole('button', { name: 'See its cards' }).click();
  const panel = page.getByRole('dialog', { name: 'Performance of this board' });
  await panel.getByText('Performance mode keeps').waitFor();
  await pics(page, 'suggest-panel');
  await panel.getByRole('button', { name: 'Turn it on and reload' }).click();
  await until(
    'cards apart',
    () =>
      page
        .locator('.pane iframe')
        .evaluateAll((all) => all.map((f) => new URL(f.src, location.href).hostname.split('.')[0]).toSorted())
        .catch(() => []),
    (x) => x.join() === 'run0,run1',
    15_000,
  );
  assert.equal(await page.evaluate(() => localStorage.getItem('hetu-apart')), '1');
  assert.deepEqual(errors, []);
});

test('a browser that can’t have it hears where it works', async (t) => {
  const { page, errors } = await heavyDesk(t);
  await page.addInitScript(() => {
    if (window === top) Object.defineProperty(navigator, 'userAgentData', { value: undefined });
  });
  await fresh(page);
  // Where cards can't be sealed, each asks before its code runs.
  for (let i = 0; i < 2; i++) {
    const go = page.getByRole('button', { name: 'Open it here' }).first();
    await go.waitFor();
    await page.waitForTimeout(1000); // a new question takes no press for a moment
    await go.click();
  }
  await note(page).waitFor(SOON);
  assert.match(await note(page).innerText(), /doesn’t work in this browser. Open Hetu in Chrome, Edge/);
  assert.equal(await page.getByRole('button', { name: 'Turn it on and reload' }).count(), 0);
  await pics(page, 'elsewhere');
  assert.deepEqual(errors, []);
});

test('nothing is said of it where this Hetu isn’t set up for it', async (t) => {
  const { page, errors } = await heavyDesk(t, { apart: false });
  await fresh(page);
  await note(page).getByText('of a processor core here').waitFor(SOON);
  assert.equal(await page.getByText('Performance mode').count(), 0);
  assert.deepEqual(errors, []);
});
