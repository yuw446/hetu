// A button on a card's bar is in the card's colour while what it opens is open: how to use it, its chat, its code and the developer tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look

/** A card with a how-to, twice on the board. */
const seed = (db, desk) => {
  const { artifact } = makeMade({ db, desk }).tool(ME, 'artifact_make', {
    name: 'Tides',
    code: '<main class="card-root"><p>High at noon</p></main>',
    howto: 'Read it.',
    place: false,
  });
  const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
  b.layout.panes = ['one', 'two'].map((id, i) => ({
    id,
    app: 'made',
    made: artifact,
    x: 0,
    y: i * 336,
    w: 480,
    h: 288,
  }));
  const r = desk.put(ME, 'own', b);
  assert.equal(r.status, 200, r.error);
};

test('each button on a card’s bar shows that its window is open, on that card alone', async (t) => {
  const { page, base, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed });
  const set = await page.request.put(`${base}/desk/api/settings`, { data: { dev: true }, headers: { origin: base } });
  assert.equal(set.status(), 200);
  await page.reload();
  await tab(page, 'own').click();
  const button = (act, id = 'one') => card(page, id).locator(`:scope > .pane-bar [data-act="${act}"]`);
  await button('dev').waitFor();
  const look = async (act, id) => {
    await page.mouse.move(700, 890); // off the button: under the mouse it has another colour
    return button(act, id).evaluate((b) => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--accent)';
      b.parentNode.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      return [b.getAttribute('aria-expanded'), getComputedStyle(b).color === accent];
    });
  };
  const is = (act, on, id) =>
    until(
      `${act} on ${id || 'one'}, ${on ? 'open' : 'closed'}`,
      () => look(act, id),
      (got) => got[0] === String(on) && got[1] === on,
    );
  const close = {
    howto: () => button('howto').click(),
    talk: () => button('talk').click(),
    code: () => page.locator('.editor:not(.devtools) > header [aria-label^="Close"]').click(),
    dev: () => button('dev').click(),
  };
  for (const act of Object.keys(close)) {
    await is(act, false);
    await button(act).click();
    await is(act, true);
    await is(act, false, 'two');
    if (PICS) await page.screenshot({ path: `${PICS}/${act}.png` });
    await close[act]();
    await is(act, false);
  }
  // The tools go to the other card, and the cue with them.
  await button('dev').click();
  await is('dev', true);
  await button('dev', 'two').click({ force: true });
  await is('dev', true, 'two');
  await is('dev', false);
  assert.deepEqual(errors, []);
});

test('pressed before the code for custom cards is here, how to use it opens once that comes', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed });
  let release;
  const held = new Promise((r) => {
    release = r;
  });
  await page.route(/\/custom\/made\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await tab(page, 'own').click();
  await card(page, 'one').locator(':scope > .pane-bar [data-act="howto"]').click();
  await page.waitForTimeout(1000);
  assert.equal(await page.getByText('Read it.').count(), 0);
  release();
  await page.getByText('Read it.').waitFor();
  assert.deepEqual(errors, []);
});
