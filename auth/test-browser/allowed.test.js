// "What's allowed" in the list of connected AIs (desk/agents/allowed.js), used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const PHONE = { width: 390, height: 844 };

/** A board with a card that an agent wrote and that may ask a site, one of someone else's that was let run, and an agent that's trusted. */
async function opened(t, viewport) {
  const HOST = 'api.open-meteo.com',
    text = [{ name: 'text', type: 'text', label: 'Text' }];
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], {
    ai: true,
    ...(viewport ? { viewport } : {}),
    seed(db, desk) {
      const made = makeMade({ db, desk }),
        code = '<main class="card-root"><p>It runs</p></main>',
        { artifact: tides } = made.tool(ME, 'artifact_make', {
          name: 'Tides',
          code,
          hosts: [HOST],
          inlets: text,
          board: 'own',
          author: 'claude',
          conn: 'c-1111111111111111',
        }),
        { artifact: theirs } = made.takeIn(ME, { name: 'Stranger’s clock', code, inlets: text });
      const b = structuredClone(desk.list(ME).find((x) => x.id === 'own')),
        put = (id, title, a, x) => ({
          id,
          app: 'made',
          title,
          made: a,
          ports: { in: text, out: [] },
          x,
          y: 0,
          w: 432,
          h: 360,
        });
      b.layout.panes = [put('tides', 'Tides', tides, 0), put('clock', 'Clock', theirs, 480)];
      assert.equal(desk.put(ME, 'own', b).status, 200);
    },
  });
  const { page, base } = got,
    send = (method, path, data) => page.request.fetch(`${base}${path}`, { method, data, headers: { origin: base } });
  const madeOf = async (id) => (await got.saved('own')).layout.panes.find((p) => p.id === id).made,
    stampOf = async (id) => (await (await page.request.get(`${base}/desk/api/made/${await madeOf(id)}`)).json()).stamp;
  const site = await send('PUT', `/desk/api/sites/cards/tides/${HOST}`, { stamp: await stampOf('tides'), fed: [] });
  assert.equal(site.status(), 200, await site.text());
  const run = await send('POST', `/desk/api/made/${await madeOf('clock')}/run`, {
    stamp: await stampOf('clock'),
    fed: [],
  });
  assert.equal(run.status(), 200, await run.text());
  await page.reload();
  if (viewport) await page.waitForTimeout(1500);
  else {
    await tab(page, 'own').click();
    await card(page, 'tides').waitFor();
  }
  const list = page.locator('.allowed');
  const open = async () => {
    if (viewport) {
      await page.locator('.menu-button, [aria-haspopup="menu"][aria-label*="Hetu"]').first().click();
      await page.getByRole('menuitem', { name: 'Connected AIs…' }).click();
    } else {
      await page.locator('.who-face.agent').first().click();
      await page.getByRole('button', { name: 'All AIs' }).click();
    }
    await list.locator('.allowed-head').click();
    await list.getByText('Not on this list').waitFor();
  };
  const sites = async () => (await (await page.request.get(`${base}/desk/api/sites`)).json()).cards.length;
  return { ...got, list, open, sites };
}

test('it says who may do what, and Take back ends that one', async (t) => {
  const { page, errors, list, open, sites } = await opened(t);
  await open();
  const rows = list.locator('li');
  assert.match(await list.textContent(), /Asks api\.open-meteo\.com/);
  assert.match(await list.textContent(), /Runs someone else’s code: “Stranger’s clock”/);
  if (PICS) await page.screenshot({ path: `${PICS}/allowed.png` });
  const n = await rows.count(),
    back = list.getByRole('button', { name: 'Take back: Asks api.open-meteo.com' });
  await back.evaluate((b) => b.click()); // too soon after it was drawn, unless that took long
  await page.waitForTimeout(700);
  if (await back.count()) await back.click();
  await until(
    'the row is gone',
    () => rows.count(),
    (x) => x === n - 1,
  );
  assert.equal(await sites(), 0);
  assert.match(await list.locator('[role=status]').textContent(), /^Taken back\.$/);
  if (PICS) await page.screenshot({ path: `${PICS}/taken-back.png` });
  await page.waitForTimeout(700);
  await list.getByRole('button', { name: /^Take back: Runs someone else/ }).click();
  await until(
    'it’s held again',
    () => rows.filter({ hasText: 'Stranger’s clock' }).count(),
    (x) => x === 0,
  );
  await until(
    'and stopped on the board',
    () => card(page, 'clock').textContent(),
    (x) => /Let it run|someone else/i.test(x),
  );
  assert.deepEqual(errors, []);
});

test('on a phone it fits, and goes to Settings', async (t) => {
  const { page, errors, list, open } = await opened(t, PHONE);
  await open();
  const wide = await page.locator('.spend:visible').evaluate((e) => e.scrollWidth - e.clientWidth);
  assert.ok(wide <= 0, `${wide}px too wide`);
  if (PICS) await page.screenshot({ path: `${PICS}/allowed-phone.png` });
  await list.getByRole('button', { name: 'Computers' }).click();
  await page.locator('dialog[open]').waitFor();
  assert.deepEqual(errors, []);
});

test('a question is answered once, stands on the list, and is refused again when it’s taken back', async (t) => {
  const { page, errors, list, agent } = await opened(t),
    call = () => agent('board_add_card', { board: 'own', kind: 'happen' }),
    no = await call(),
    refusal = /access_ask with refusal "([\w-]{12})"/.exec(JSON.stringify(no).replaceAll('\\', ''))?.[1];
  assert.ok(refusal, JSON.stringify(no));
  const { asked } = await agent('access_ask', { refusal, why: 'To start the show' });
  await page.locator('.who-face.ask').click();
  await page.getByText('Put an empty Desk event card on “Own”?').waitFor();
  await page.getByText('It says why: “To start the show”').waitFor();
  if (PICS) await page.screenshot({ path: `${PICS}/question.png` });
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Allow once' }).click();
  await page.getByText('Allowed once, within the hour.').waitFor();
  assert.equal((await agent('access_ask', { asked })).is, 'allowed');
  const every = page.getByRole('button', { name: 'All AIs' });
  if (await every.isVisible()) await every.click();
  await list.locator('.allowed-head').click();
  const back = list.getByRole('button', { name: 'Take back: One thing, once' });
  await back.waitFor();
  await page.waitForTimeout(700);
  await back.click();
  await back.waitFor({ state: 'detached' });
  assert.equal((await agent('access_ask', { asked })).is, 'gone');
  assert.ok(!(await call()).card);
  assert.deepEqual(errors, []);
});
