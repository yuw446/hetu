// What opens beside a card is as high as the card: how to use it, its chat, its code and the developer tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const HIGH = { small: 192, middle: 480, tall: 1200 };

test('what opens beside a card is as high as it, unless they gave it a height', async (t) => {
  const seed = (db, desk) => {
    const { artifact } = makeMade({ db, desk }).tool(ME, 'artifact_make', {
      name: 'Tides',
      code: '<main class="card-root"><p>High at noon</p></main>',
      howto: 'Read it.',
      place: false,
    });
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = Object.entries(HIGH).map(([id, h], i) => ({
      id,
      app: 'made',
      made: artifact,
      x: i * 1500,
      y: 0,
      w: 384,
      h,
    }));
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const { page, base, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed });
  const set = await page.request.put(`${base}/desk/api/settings`, { data: { dev: true }, headers: { origin: base } });
  assert.equal(set.status(), 200);
  await page.reload();
  await tab(page, 'own').click();
  const button = (act, id) => card(page, id).locator(`:scope > .pane-bar [data-act="${act}"]`);
  const PANEL = {
    howto: '.leaf.howto:not(.leaving)',
    talk: '.leaf.talk:not(.leaving)',
    code: '.pane.editor:not(.devtools)',
    dev: '.pane.devtools',
  };
  /** The board glides to a card and to what opened. A press on the way there would miss. */
  const still = async (at) => {
    let was = '';
    await until(
      'it stands still',
      async () => {
        const now = JSON.stringify(await at.boundingBox()),
          same = now === was;
        was = now;
        return same;
      },
      Boolean,
    );
  };
  const goTo = async (id) => {
    await page.goto(`${base}/?card=${id}`);
    await until(
      'its card is in view',
      () => button('talk', id).boundingBox(),
      (b) => b && b.x > 0 && b.x < 1300,
    );
    await still(card(page, id));
  };
  /** Its top and height against its card's, in the board's own units. */
  const beside = (act, id) =>
    page.evaluate(
      ([panel, id]) => {
        const c = document.querySelector(`.pane[data-id="${id}"]`),
          p = document.querySelector(panel);
        if (!p) return null;
        const [a, b] = [c.getBoundingClientRect(), p.getBoundingClientRect()],
          zoom = a.width / c.offsetWidth;
        return {
          top: Math.round((b.top - a.top) / zoom),
          high: Math.round(b.height / zoom),
          seen: b.bottom <= innerHeight && b.top >= 0,
        };
      },
      [PANEL[act], id],
    );
  const press = (act, id) => button(act, id).evaluate((b) => b.click()); // also when it's behind "…"
  const shut = async (act) => {
    await page.locator(PANEL[act]).locator('[aria-label^="Close"]').first().click();
    await until(
      'it is closed',
      () => page.locator(PANEL[act]).count(),
      (n) => !n,
    );
  };
  const opened = async (act, id, good) => {
    await press(act, id);
    const got = await until(
      `${act} beside ${id}`,
      () => beside(act, id),
      (b) => b && b.seen && good(b),
    );
    await still(page.locator(PANEL[act]));
    if (PICS) {
      await page.screenshot({ path: `${PICS}/${act}-${id}.png` });
    }
    return got;
  };
  for (const act of Object.keys(PANEL)) {
    await goTo('middle');
    await opened(act, 'middle', (b) => b.top === 0 && b.high === HIGH.middle);
    await shut(act);
    await goTo('small');
    await opened(act, 'small', (b) => b.high >= HIGH.small && b.high <= 384 && (act === 'howto' || b.high >= 288));
    await shut(act);
    await goTo('tall');
    await opened(act, 'tall', (b) => b.high > 600 && b.high < HIGH.tall);
    await shut(act);
  }
  // Pulled wider only, it stays as high as its card. Pulled down, it keeps that height, beside another card too.
  const pull = async (at, dx, dy) => {
    const r = await at.boundingBox(),
      x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  };
  const GRIP = { talk: '.leaf-grip', code: ':scope > .grip' };
  for (const act of ['talk', 'code']) {
    await goTo('middle');
    await opened(act, 'middle', (b) => b.high === HIGH.middle);
    await pull(page.locator(PANEL[act]).locator(GRIP[act]), 48, 0);
    await shut(act);
    await opened(act, 'middle', (b) => b.high === HIGH.middle);
    await pull(page.locator(PANEL[act]).locator(GRIP[act]), 0, 72);
    const { high } = await until(
      'higher',
      () => beside(act, 'middle'),
      (b) => b.high > HIGH.middle + 40,
    );
    await page.waitForTimeout(300);
    await shut(act);
    await goTo('small');
    await opened(act, 'small', (b) => Math.abs(b.high - high) <= 24);
    if (act === 'talk') {
      await page.locator('.leaf-grip').dblclick();
      await until(
        'its usual size',
        () => beside(act, 'small'),
        (b) => b.high === 320,
      );
    }
    await shut(act);
  }
  // With Shift the code editor keeps its shape (shared/ratio.js).
  await goTo('middle');
  await opened('code', 'middle', (b) => b.high > 0);
  const shapeOf = () => page.locator(PANEL.code).evaluate((n) => [n.offsetWidth, n.offsetWidth / n.offsetHeight]);
  const [wide, shape] = await shapeOf();
  await page.keyboard.down('Shift');
  await pull(page.locator(PANEL.code).locator(GRIP.code), 120, 0);
  await page.keyboard.up('Shift');
  const [wider, like] = await until('the editor is wider', shapeOf, ([w]) => w > wide + 40);
  assert.ok(Math.abs(like / shape - 1) < 0.012, `${wide} to ${wider}: ${shape} and ${like}`);
  await shut('code');
  // In a card that fills the window, and on the phone, it's as high as its words, as before.
  const words = () =>
    page.locator(PANEL.howto).evaluate((n) => [n.offsetHeight, n.querySelector('.howto-page').offsetHeight]);
  await goTo('middle');
  await button('focus', 'middle').click();
  await page.locator('.pane.focused').waitFor();
  await press('howto', 'middle');
  await until('its words show in a full window', words, ([, h]) => h > 30 && h < 200);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${base}/?card=middle`);
  await until(
    'it opens on the phone',
    async () => {
      if (!(await page.locator(PANEL.howto).count())) await press('howto', 'middle'); // the page may still be starting
      await page.waitForTimeout(400);
      return page.locator(PANEL.howto).count();
    },
    Boolean,
  );
  await until('its words show on the phone', words, ([, h]) => h > 30 && h < 200);
  assert.deepEqual(errors, []);
});
