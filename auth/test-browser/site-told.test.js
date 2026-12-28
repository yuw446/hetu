// What an AI is told that a click on a website does (src/agents/websites.js), held to what the page does (src/site/page.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { tapOf } from '../src/agents/websites.js';
import { buildPage } from '../src/cards/site.js';
import { playwright } from './open.js';

const LETTERS = (list) => `<style>#view { width: 100%; height: 100%; }</style><canvas id="view"></canvas>${
  list ? '<select id="colors"><option>red</option><option>lime</option></select>' : ''
}<script>
  const view = document.getElementById('view'), pen = view.getContext('2d');
  let color = 'red';
  hetu.on('colors', (v) => { color = v; view.dataset.color = v; });
  document.getElementById('colors')?.addEventListener('input', (e) => { color = e.target.value; view.dataset.color = color; });
  const tick = () => { pen.fillStyle = color; pen.fillRect(0, 0, 300, 150); hetu.send('video', view); requestAnimationFrame(tick); };
  tick();
</script>`;
const PALETTE = "<script>hetu.on('next', () => hetu.send('colors', 'blue'));</script>";
const foot = (buttons) => [
  { title: '', text: JSON.stringify({ kind: 'page', label: 'by someone', links: [], buttons }) },
];
const card = (name, code, more) => ({
  card: name,
  name,
  code,
  saved: null,
  texts: {},
  takes: '',
  gives: 'video',
  ...more,
});

async function opened(t, chain, sides) {
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 800, height: 500 } });
  p.setDefaultTimeout(10_000);
  await p.setContent(buildPage(chain, [], sides));
  await p.locator('body.plays').waitFor();
  return {
    click: () => p.mouse.click(300, 200),
    colored: () =>
      p.evaluate(() => document.querySelector('#stage > div').shadowRoot.getElementById('view').dataset.color ?? ''),
    wait: () => p.waitForTimeout(300),
    buttons: () => p.locator('#next').evaluate((n) => !n.hidden && getComputedStyle(n).opacity !== '0'),
  };
}

test('a card beside the chain moves on, the first card’s own colors do, or nothing', async (t) => {
  const side = card('Palette', PALETTE, { side: true, into: 'Letters', to: 0, takes: 'colors', gives: 'colors' }),
    kept = (chain, sides = []) => ({ cards: [...sides, ...chain] });
  for (const [chain, sides, does, color] of [
    [[card('Letters', LETTERS(true), { texts: { page: foot(false) } })], [side], ['Palette'], 'blue'],
    [[card('Letters', LETTERS(true), { texts: { page: foot(true) } })], [], ['Letters'], 'lime'],
    [[card('Letters', LETTERS(false))], [], undefined, ''],
  ]) {
    assert.deepEqual(
      tapOf(kept(chain, sides)).sets_off?.map((c) => c.card),
      does,
    );
    const p = await opened(t, chain, sides);
    if (sides.length) assert.equal(await p.buttons(), false, 'the Page card has them off');
    await p.click();
    await p.wait();
    assert.equal(await p.colored(), color);
  }
});
