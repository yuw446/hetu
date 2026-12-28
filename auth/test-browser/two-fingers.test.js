// Two fingers on a Mac's trackpad, on the board and over cards (boards/wheel.js), in a browser that says it's on a Mac.
/* global under -- what the page notes for the test */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const LONG = `<main class="card-root"><section class="card-look" id="look" style="overflow:auto"><div style="height:3000px;flex:none">Long</div></section></main>`;

test('two fingers move the board every way, a pinch and a mouse’s wheel zoom, and a card that scrolls keeps its own', async (t) => {
  const { page, base, agent, saved, errors } = await openDesk(
    t,
    [['own', 'Own', { panes: [{ id: 'in', app: 'enter', x: 0, y: 1600, w: 432, h: 408 }] }]],
    { ai: true },
  );
  const r = await agent('artifact_make', { board: 'own', name: 'Long', about: 'Long', code: LONG });
  assert.ok(r.card, JSON.stringify(r));
  await page.goto(`${base}/healthz`); // so the desk doesn't save over it
  const b = await saved('own');
  b.layout.camera = { x: 300, y: 200, scale: 1 };
  Object.assign(
    b.layout.panes.find((p) => p.id === r.card),
    { x: 0, y: 0, w: 480, h: 360 },
  );
  const put = await page.request.put(`${base}/desk/api/boards/own`, {
    headers: { origin: base },
    data: { name: b.name, version: b.version, layout: b.layout },
  });
  assert.ok(put.ok(), await put.text());
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }));
  await page.goto(base);
  await tab(page, 'own').click();
  await page.waitForTimeout(1200); // the board comes up with a little growing

  const cam = () =>
      page.evaluate(() => {
        const m = new DOMMatrix(getComputedStyle(document.querySelector('.world')).transform);
        return { x: Math.round(m.e), y: Math.round(m.f), scale: m.a };
      }),
    inside = await (await card(page, r.card).locator('iframe').elementHandle()).contentFrame(),
    scrolled = () => inside.evaluate(() => document.getElementById('look').scrollTop),
    calm = () => page.waitForTimeout(800), // the next turn begins another run, for Chrome too, which keeps one in the frame it began in
    box = await card(page, r.card).boundingBox(),
    from = await cam();

  // It begins on the empty board, above the card, which comes under the pointer on the way.
  // Chrome keeps a swipe where it began. Firefox asks what's under the pointer at each turn, so that mustn't be the card's frame: noted after the board had the turn.
  await page.evaluate(() => {
    window.under = [];
    addEventListener('wheel', (e) => under.push(document.elementFromPoint(e.clientX, e.clientY).className));
  });
  await page.mouse.move(box.x + box.width / 2, box.y - 30);
  await page.mouse.wheel(4, 30);
  for (let i = 0; i < 9; i++) {
    await page.waitForTimeout(30);
    await page.mouse.wheel(4, 30);
  }
  await until('the whole swipe moved it', cam, (c) => c.x === from.x - 40 && c.y === from.y - 300);
  assert.equal((await cam()).scale, from.scale, 'and nothing zoomed');
  assert.equal(await page.evaluate(() => under.at(-1)), 'shield', 'the card is covered meanwhile');
  assert.equal(await scrolled(), 0, 'the card didn’t take the rest of it');

  // A swipe that begins on the card scrolls it.
  await calm();
  const still = await cam();
  await page.mouse.wheel(1, 60);
  await until('the card scrolls', scrolled, (y) => y > 0);
  assert.deepEqual(await cam(), still);

  // A pinch is the wheel with Ctrl, and a mouse has notches.
  await calm();
  await page.mouse.move(1300, 700);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -20);
  await page.keyboard.up('Control');
  const near = await until('a pinch zooms', cam, (c) => c.scale > still.scale * 1.1);
  await calm();
  await page.mouse.wheel(0, 100);
  await until('a mouse’s wheel zooms', cam, (c) => c.scale < near.scale * 0.95);
  assert.deepEqual(errors, []);
});
