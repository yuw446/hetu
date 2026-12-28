// A board that runs slow (boards/boardload.js, boards/slow.js): a line is kept, the panel shows it, and an agent reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const BUSY = `<main class="card-root"><p>At work</p></main><script>
  const burn = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
  (function draw() { burn(40); requestAnimationFrame(draw); })();
</script>`;

// A card that hangs needs a full Chromium: here it would stop the desk too, as they share one process.
test('a heavy board leaves a line, which the panel shows, an agent reads and they can empty', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true }),
    made = await agent('artifact_make', { board: 'own', name: 'Busy', about: 'Works hard', code: BUSY });
  assert.ok(made.card, JSON.stringify(made));
  await page.reload();
  await tab(page, 'own').click();
  await card(page, made.card).waitFor();
  const lines = async () => (await agent('board_performance', { board: 'own' })).lines;
  await until('a line for the load', lines, (all) => all.length === 1, 40_000);
  const [slow] = await lines();
  assert.equal(slow.why, 'work');
  assert.equal(slow.cards[0].card, made.card);
  assert.equal(slow.cards[0].code_version, 1);
  assert.ok(slow.cards[0].load > 500 && slow.cards[0].draws > 1, JSON.stringify(slow.cards[0]));
  await page.getByRole('button', { name: 'See its cards' }).click();
  const panel = page.getByRole('dialog', { name: 'Performance of this board' });
  await panel.getByText('Its cards’ code took a lot').waitFor();
  await panel.getByText('Most: Busy (').waitFor();
  await panel.getByRole('button', { name: 'Empty this list' }).click();
  await panel.getByText('Not in the last 30 days').waitFor();
  assert.deepEqual(await lines(), []);
  assert.deepEqual(errors, []);
});
