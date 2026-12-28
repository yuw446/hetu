// What keeps one card from bringing Hetu down again and again (custom/last-time.js): a page that went down, and graphics that fail twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PLAIN = `<main class="card-root"><p id="says">Here</p></main><script></script>`,
  DRAWS = `<main class="card-root"><canvas id="c"></canvas><p id="says"></p></main><script>
  const gl = document.getElementById('c').getContext('webgl'), says = document.getElementById('says');
  says.textContent = 'Drawing';
  window.fail = () => { const x = gl.getExtension('WEBGL_lose_context'); x.loseContext(); setTimeout(() => x.restoreContext(), 100); };
  document.getElementById('c').addEventListener('webglcontextlost', (e) => e.preventDefault());
</script>`;

async function board(t) {
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true }),
    ids = {};
  for (const [name, code] of [
    ['Plain', PLAIN],
    ['Other', PLAIN],
    ['Draws', DRAWS],
  ])
    ids[name] = (await got.agent('artifact_make', { board: 'own', name, about: 'A test', code })).card;
  const { page } = got,
    says = (id, words) => card(page, id).frameLocator('iframe').getByText(words).waitFor();
  await page.reload();
  await tab(page, 'own').click();
  await says(ids.Plain, 'Here');
  await says(ids.Draws, 'Drawing');
  return { ...got, ids, says };
}

test('after the page went down its cards wait, and one yes starts all but those that draw with the graphics card', async (t) => {
  const { page, base, ids, says } = await board(t),
    ran = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hetu-made-ran:')).length);
  // Loaded again as usual: nothing waits.
  const starting = () =>
    page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hetu-made-start:')).length);
  await until('the cards that run are noted', ran, (n) => n === 1);
  await page.reload();
  await says(ids.Plain, 'Here');
  await until('all have started', starting, (n) => n === 0, 10_000);
  const next = await page.context().newPage();
  await next.goto(base);
  await tab(next, 'own').click();
  await card(next, ids.Plain).frameLocator('iframe').getByText('Here').waitFor();
  await next.close();
  // Now it goes down.
  await page.bringToFront();
  await until('noted again', ran, (n) => n === 1);
  const crash = page.waitForEvent('crash');
  page.goto('chrome://crash').catch(() => {});
  await crash;
  const back = await page.context().newPage();
  await back.goto(base);
  await tab(back, 'own').click();
  const waits = (id) => card(back, id).getByText('Hetu closed suddenly last time').waitFor();
  for (const id of Object.values(ids)) await waits(id);
  assert.equal(await back.locator('.pane iframe').count(), 0);
  // Loading again, or looking at something else meanwhile, lets nothing start.
  await back.reload();
  for (const id of Object.values(ids)) await waits(id);
  if (process.env.PICTURES) await back.screenshot({ path: `${process.env.PICTURES}/after-a-crash.png` });
  await card(back, ids.Plain).getByRole('button', { name: 'See what it asks for' }).click();
  await back.getByText('The whole board').first().click();
  await back.getByText('Start these last, one by one').waitFor();
  if (process.env.PICTURES) await back.screenshot({ path: `${process.env.PICTURES}/access.png` });
  await back.waitForTimeout(700); // a press on what has only just come up doesn’t count
  await back.getByRole('button', { name: 'Allow all' }).click();
  await card(back, ids.Other).frameLocator('iframe').getByText('Here').waitFor();
  await waits(ids.Draws);
});

test('a card whose graphics fail twice is stopped, and once is let go', async (t) => {
  const { page, ids, says, agent } = await board(t);
  const fail = async () => {
    const frame = await (await card(page, ids.Draws).locator('iframe').elementHandle()).contentFrame();
    await frame.evaluate(() => window.fail());
  };
  await fail();
  await page.waitForTimeout(2300); // what comes sooner counts as the same failure
  await says(ids.Draws, 'Drawing');
  await fail();
  await card(page, ids.Draws).getByText('graphics failed twice').waitFor();
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/graphics.png` });
  await says(ids.Plain, 'Here');
  await until(
    'its agent hears why',
    async () => JSON.stringify(await agent('board_get', { board: 'own' })),
    (x) => x.includes('lost its WebGL context twice'),
  );
  await card(page, ids.Draws).getByRole('button', { name: 'Start it' }).click();
  await says(ids.Draws, 'Drawing');
});
