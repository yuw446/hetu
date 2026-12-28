// X-ray's map (agents/xray-map.js) on a desk in a real browser: moving round it as on a board, and the tour on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, x, more = {}) => ({
  id,
  app: 'slider',
  name: id[0].toUpperCase() + id.slice(1),
  value: 0.2,
  x,
  y: 0,
  w: 288,
  h: 168,
  ...more,
});
const LAYOUT = {
  panes: [
    slider('first', 0),
    { id: 'second', app: 'wave', name: 'Second', x: 400, y: 0, w: 288, h: 168 },
    slider('third', 800),
    slider('alone', 1200),
  ],
  cables: [{ from: 'first', out: 'level', to: 'second', in: 'speed' }],
};
const seen = (page) =>
  page.locator('.xmap-world').evaluate((n) => {
    const [, x, y, scale] = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(n.style.transform).map(Number);
    return { x, y, scale };
  });
async function openMap(t, more = {}) {
  const it = await openDesk(t, [['first', 'First', LAYOUT]], more);
  await tab(it.page, 'first').click();
  await card(it.page, 'third').waitFor();
  await it.page.locator('.board-xray').click();
  await it.page.locator('.xray [data-act="map"]').click();
  await it.page.locator('.xmap-card').first().waitFor();
  await it.page.waitForTimeout(400);
  return it;
}

test('the wheel, a drag, the keys and the zoom bar move the map, and a press still chooses a card', async (t) => {
  const { page, errors } = await openMap(t),
    one = page.locator('.xmap-card[data-id="second"]'),
    zoom = page.locator('.xmap > .zoom');
  const start = await seen(page);
  assert.equal(await page.locator('.xmap small, .xmap-whose').count(), 0, 'nobody else’s');

  // The wheel zooms about the pointer: what's under it stays there.
  const box = await one.boundingBox(),
    at = [box.x + 30, box.y + 30];
  await page.mouse.move(...at);
  await page.mouse.wheel(0, -240);
  const near = await until(
    'the wheel zooms in',
    () => seen(page),
    (c) => c.scale > start.scale * 1.1,
  );
  await page.waitForTimeout(400);
  const now = await one.boundingBox(),
    grown = now.width / box.width;
  assert.ok(Math.abs(now.x + 30 * grown - at[0]) < 2, 'about the pointer');
  assert.ok(near.scale > start.scale);

  // A drag that starts on a card moves the map, and chooses nothing.
  const from = await seen(page);
  await page.mouse.down();
  await page.mouse.move(at[0] + 60, at[1] + 40, { steps: 4 });
  await page.mouse.up();
  const to = await seen(page);
  assert.deepEqual([Math.round(to.x - from.x), Math.round(to.y - from.y)], [60, 40]);
  assert.equal(await one.getAttribute('aria-pressed'), 'false');
  await one.click();
  assert.equal(await one.getAttribute('aria-pressed'), 'true');

  // The middle button moves it too.
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(at[0], at[1], { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  assert.notEqual((await seen(page)).x, to.x);

  await zoom.getByRole('button', { name: 'Zoom to 100%' }).click();
  assert.equal((await seen(page)).scale, 1);
  await zoom.getByRole('button', { name: 'Zoom out' }).click();
  assert.ok((await seen(page)).scale < 1);
  await page.locator('.xmap').focus();
  const still = await seen(page);
  await page.keyboard.press('ArrowRight');
  assert.ok((await seen(page)).x < still.x);
  await page.keyboard.press('0');
  const whole = await page.locator('.xmap-stage').boundingBox();
  await page.waitForTimeout(400);
  for (const b of await page.locator('.xmap-card').all()) {
    const r = await b.boundingBox();
    assert.ok(r.x >= whole.x && r.x + r.width <= whole.x + whole.width && r.y >= whole.y, 'all of it shows');
  }
  assert.deepEqual(errors, []);
});

test('the map goes to the tour’s stop and shows how its card looks, but not a private one', async (t) => {
  const { page, errors } = await openMap(t, { seed: (db, desk) => desk.locks.set(ME, ['third'], 'private') });
  const centre = async (id) => {
    const a = await page.locator(`.xmap-card[data-id="${id}"]`).boundingBox(),
      b = await page.locator('.xmap-stage').boundingBox();
    return Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2);
  };
  await page.getByRole('button', { name: 'Show me round', exact: true }).click();
  const seenOf = [];
  for (let i = 0; i < 4; i++) {
    const name = await page.locator('.xray-tour h3').innerText(),
      id = name.toLowerCase();
    await until(
      `${name} comes to the middle`,
      () => centre(id),
      (n) => n < 3,
    );
    const shots = page.locator('.xmap-shot');
    if (id === 'third') {
      await page.waitForTimeout(800);
      assert.equal(await shots.count(), 0, 'a private card has no picture');
    } else {
      await page.locator(`.xmap-card[data-id="${id}"] .xmap-shot`).waitFor();
      assert.equal(await shots.count(), 1);
      const colours = await shots.evaluate((img) => {
        const c = document.createElement('canvas'),
          g = c.getContext('2d');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        g.drawImage(img, 0, 0);
        return new Set(new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer)).size;
      });
      const [has, shows] = await shots.evaluate((i) => [i.naturalWidth / i.naturalHeight, i.width / i.height]);
      assert.ok(Math.abs(has / shows - 1) < 0.03, `it isn’t squashed: ${has}, ${shows}`);
      assert.ok(colours > 20, `the picture shows the card, though the map covers it: ${colours} colours`);
    }
    seenOf.push(id);
    await page.locator('.xray-tour .tour-main').click();
  }
  assert.deepEqual(seenOf.toSorted(), ['alone', 'first', 'second', 'third']);
  await until(
    'the picture goes with the tour',
    () => page.locator('.xmap-shot').count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});

test('that every card came in a file is said once, and of some cards on each of those', async (t) => {
  for (const [ids, once, each, conn] of [
    [LAYOUT.panes.map((p) => p.id), 1, 0],
    [['second'], 0, 1],
    [LAYOUT.panes.map((p) => p.id), 1, 0, 'c-0123456789abcdef'], // one of their own AIs, gone by now
  ]) {
    const { page, errors } = await openMap(t, { seed: (db, desk) => desk.markGiven(ME, ids, conn) });
    const count = (what) => page.locator(`.xmap ${what}`).count();
    await until(
      'it says so',
      async () => (await count('.xmap-whose')) + (await count('small')),
      (n) => n > 0,
    );
    assert.deepEqual([await count('.xmap-whose'), await count('small')], [once, each]);
    const said = await page.locator('.xmap :is(.xmap-whose, small)').first().innerText();
    assert.match(said, conn ? /^Every card here was sent by an AI$/ : /rom someone else’s file$/);
    assert.deepEqual(errors, []);
  }
});
