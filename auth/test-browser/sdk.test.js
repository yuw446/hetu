// The calls that cards can count on (desk/custom/sdk.js), in a real card, and hetu.changed: Undo without starting the card again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SDK, STEADY, TRIAL } from '../desk/custom/sdk.js';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

/** how: what the code does with what was changed. */
const lamp = (how) => `<main class="card-root"><div class="card-look">
  <label class="card-row"><span>Speed</span><input type="range" min="0" max="1" step="0.01" id="speed"></label>
  <output id="calls"></output></div></main>
<script>
  const speed = document.getElementById('speed');
  let heard = 0;
  const take = (saved) => { speed.value = saved?.speed ?? 0.5; document.body.dataset.heard = heard++; };
  speed.oninput = () => hetu.save({ speed: Number(speed.value) });
  document.getElementById('calls').value = JSON.stringify([hetu.sdk, Object.keys(hetu)]);
  hetu.ready.then((saved) => { take(saved); hetu.changed((now) => { ${how} }); });
</script>`;

async function lamps(t, how) {
  const at = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true, scale: 2 }),
    { page, agent } = at,
    made = await agent('artifact_make', {
      board: 'own',
      name: 'Lamp',
      about: 'A slider',
      code: lamp(how),
      inlets: [],
      outlets: [],
    });
  assert.ok(made.card, JSON.stringify(made));
  await page.reload();
  await tab(page, 'own').click();
  const it = card(page, made.card),
    inside = it.frameLocator('iframe');
  await inside.locator('body[data-heard]').waitFor();
  let starts = 0;
  page.on('framenavigated', (f) => {
    if (f.parentFrame()) starts++;
  });
  return {
    ...at,
    made,
    it,
    inside,
    starts: () => starts,
    undo: it.locator('.pane-bar [data-act="undo"]'),
    redo: it.locator('.pane-bar [data-act="redo"]'),
    heard: () => inside.locator('body').getAttribute('data-heard'),
    set: async (to) => {
      const r = await inside.locator('#speed').boundingBox();
      await page.mouse.click(r.x + r.width * to, r.y + r.height / 2);
      await page.waitForTimeout(400);
      return inside.locator('#speed').inputValue();
    },
    is: (what, v) =>
      until(
        what,
        () =>
          inside
            .locator('#speed')
            .inputValue({ timeout: 1000 })
            .catch(() => ''),
        (x) => x === v,
      ),
  };
}

test('a card has every stable call, and Undo leaves it running', async (t) => {
  const { page, errors, inside, starts, undo, redo, heard, set, is } = await lamps(t, 'take(now);'),
    [sdk, calls] = JSON.parse(await inside.locator('#calls').textContent());
  assert.equal(sdk, SDK);
  assert.deepEqual(calls.sort(), ['sdk', ...STEADY, ...TRIAL].sort());

  const first = await set(0.8),
    second = await set(0.3);
  await undo.waitFor();
  await undo.click();
  await is('one step back', first);
  await undo.click();
  await is('and one more', '0.5');
  // The card has the older state before the server does, and the button waits for the server.
  await until(
    'nothing is left to undo',
    () => undo.isDisabled(),
    (x) => x,
  );
  await redo.click();
  await is('and forward', first);
  assert.deepEqual([starts(), await heard()], [0, '3'], 'the same page heard all three');

  // What it saves from there on counts as before, and it's all on the server.
  const third = await set(0.6);
  await undo.click();
  await is('its next change goes back to the same', first);
  assert.notEqual(third, second);
  await page.waitForTimeout(2500);
  await page.reload();
  await is('and that is what was kept', first);
  assert.deepEqual(errors, []);
});

test('Undo pressed again while the server is slow goes back twice', async (t) => {
  const { page, errors, undo, redo, set, is } = await lamps(t, 'take(now);');
  await set(0.8);
  const second = await set(0.3);
  await undo.waitFor();
  await page.route(/\/api\/made\/cards\//, async (r) => {
    if (r.request().method() === 'PUT') await new Promise((done) => setTimeout(done, 700));
    await r.continue();
  });
  await undo.click();
  await undo.click();
  await is('both steps back', '0.5');
  await until(
    'nothing is left to undo',
    () => undo.isDisabled(),
    (x) => x,
  );
  await redo.click();
  await redo.click();
  await is('and both forward', second);
  assert.deepEqual(errors, []);
});

test('what the card still saves of the old state doesn’t undo the Undo', async (t) => {
  // It saves the old value again and again, until it hears of the new one.
  const { page, inside, undo, starts, set, is } = await lamps(
      t,
      'take(now); clearInterval(window.again); window.again = 0;',
    ),
    first = await set(0.8);
  await set(0.3);
  await undo.waitFor();
  await inside.locator('body').evaluate(() => {
    const old = { speed: Number(document.getElementById('speed').value) };
    window.again = setInterval(() => window.hetu.save(old), 1);
  });
  await undo.click();
  await is('back', first);
  assert.equal(starts(), 0);
  await page.waitForTimeout(2500);
  await page.reload();
  await is('still back', first);
});

test('code that fails to take it starts again with it', async (t) => {
  const { undo, starts, set, is } = await lamps(t, "throw new Error('not now');");
  await set(0.8);
  await undo.waitFor();
  await undo.click();
  await is('it’s back all the same', '0.5');
  assert.equal(starts(), 1);
});

test('gone back to on another page, it goes on here', async (t) => {
  const { page, made, set, is, starts, heard } = await lamps(t, 'take(now);');
  await set(0.8);
  await page.waitForTimeout(2500); // saved
  const was = await page.evaluate(async (id) => {
    const at = `/desk/api/made/cards/${id}/saved`,
      all = await (await fetch(at)).json(),
      n = (all.saves || all.older || []).at(-1)?.n,
      r = await fetch(`${at}/all`, { method: 'DELETE' });
    return { status: r.status, n };
  }, made.card);
  assert.equal(was.status, 200, JSON.stringify(was));
  await is('it’s empty again', '0.5');
  assert.deepEqual([starts(), await heard()], [0, '1']);
});

// Hetu's own open cards, each made yours: the control that is changed there.
const OWN = {
  slider: { at: 'input[aria-label="Max"]', type: '20' },
  range: { at: 'input[type="text"][aria-label="Max"]', type: '0.5' },
  wave: { at: 'select[aria-label="Shape"]' },
  filter: { at: 'select[aria-label="Filter"]' },
  button: { at: 'select[data-busy]', open: '[data-tune]' },
};
for (const [app, how] of Object.entries(OWN))
  test(`Undo goes on without a new start in a card made yours: ${app}`, async (t) => {
    const pane = { id: 'c', app, x: 0, y: 0, w: 336, h: 288 },
      { page, errors } = await openDesk(
        t,
        [['own', 'Own', { camera: { x: 40, y: 80, scale: 1 }, panes: [pane], cables: [] }]],
        { ai: true },
      );
    await tab(page, 'own').click();
    const it = card(page, 'c'),
      field = it.frameLocator('iframe').locator(how.at),
      now = () => field.inputValue({ timeout: 1000 }).catch(() => '');
    await it.locator('.pane-bar').click({ button: 'right' });
    await page.getByText('Make it yours…').hover();
    await page.getByText('Make it yours and open its code').click();
    await field.waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');
    if (how.open) await it.frameLocator('iframe').locator(how.open).click();
    await field.waitFor();
    let starts = 0;
    page.on('framenavigated', (f) => void (f.parentFrame() && starts++));

    await page.waitForTimeout(600); // the step before it, making it yours, is one of its own
    const first = await now();
    // With real keys: only what a hand did in the card is a step (byHand in made-hearing.js).
    if (how.type) {
      await field.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(how.type);
      await page.keyboard.press('Enter');
    } else {
      await field.click();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(600);
    const second = await now();
    assert.notEqual(second, first);
    await it.locator('.pane-bar').hover();
    await it.locator('.pane-bar [data-act="undo"]').click();
    await until('back', now, (x) => x === first);
    await it.locator('.pane-bar [data-act="redo"]').click();
    await until('and forward', now, (x) => x === second);
    assert.equal(starts, 0, 'the same page all along');
    assert.deepEqual(errors, []);
  });
