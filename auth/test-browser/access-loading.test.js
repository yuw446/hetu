// Presses on the access buttons while a board's cards are still loading, and while another yes is on its way (desk/custom/pressing.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const text = [{ name: 'text', type: 'text', label: 'Text' }];
const HOSTS = ['api.open-meteo.com', 'marine-api.open-meteo.com', 'api.sunrise-sunset.org'];
const code = (name, host) =>
  `<main class="card-root"><p>${name} runs</p></main>${host ? `<script>hetu.fetch('https://${host}/v1').catch(() => {});</script>` : ''}`;

/** A board with these cards: { id, host, strange }. slow(id): ms its code takes to come. */
async function board(t, cards, slow = () => 0) {
  const madeOf = new Map();
  const seed = (db, desk) => {
    const made = makeMade({ db, desk });
    const panes = cards.map(({ id, host, strange }, i) => {
      const what = { name: id, code: code(id, host), hosts: host ? [host] : [], inlets: text },
        r = strange
          ? made.takeIn(ME, what)
          : made.tool(ME, 'artifact_make', { ...what, board: 'own', author: 'claude', conn: 'c' });
      madeOf.set(r.artifact, id);
      return {
        id,
        app: 'made',
        title: id,
        made: r.artifact,
        ports: { in: text, out: [] },
        x: (i % 4) * 480,
        y: Math.floor(i / 4) * 432,
        w: 432,
        h: 360,
      };
    });
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = panes;
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed }),
    { page } = got;
  await page.route(/\/desk\/api\/made\/[^/]+$/, async (route) => {
    const id = madeOf.get(new URL(route.request().url()).pathname.split('/').pop());
    await new Promise((r) => {
      setTimeout(r, id ? slow(id) : 0);
    });
    await route.continue();
  });
  await tab(page, 'own').click();
  await card(page, cards[0].id).waitFor();
  const panel = page.locator('.board-cards .v-panel');
  const sites = async () =>
    (await (await page.request.get(`${got.base}/desk/api/sites`)).json()).cards.map((c) => c.card).sort();
  const shot = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  return { ...got, panel, sites, shot };
}
/** Press where it is now, once, as a hand does: no waiting for a button that stands still. */
async function pressAt(page, at) {
  let r = null; // none while it's drawn anew just then
  for (let i = 0; !r && i < 50; i++) r = await at.boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
}
const runs = (page, id) => card(page, id).frameLocator('iframe').getByText(`${id} runs`).waitFor();

test('“Allow all” takes a press while more cards keep coming, for those that were listed', async (t) => {
  const cards = Array.from({ length: 12 }, (_, i) => ({ id: `card${i}`, host: HOSTS[i % 3] }));
  const { page, errors, panel, sites, shot } = await board(t, cards, (id) => 400 * Number(id.slice(4)));
  await page.locator('.board-access').click();
  const all = panel.getByRole('button', { name: 'Allow all' });
  await all.waitFor();
  await page.waitForTimeout(1500);
  await shot('while-loading');
  assert.ok((await panel.locator('.a-runs li').count()) < cards.length, 'some are still to come');
  await pressAt(page, all);
  const some = await until('the press counts', sites, (x) => x.length > 0, 3000);
  assert.ok(some.length < cards.length, 'only what was there');
  assert.deepEqual(errors, []);
});

test('two cards let run one right after the other both run', async (t) => {
  const { page, errors, shot } = await board(t, [
    { id: 'one', strange: true },
    { id: 'two', strange: true },
  ]);
  let first = true;
  await page.route(/\/desk\/api\/made\/[^/]+\/run$/, async (route) => {
    if (first) {
      first = false;
      await new Promise((r) => {
        setTimeout(r, 2000);
      });
    }
    await route.continue();
  });
  const run = (id) => card(page, id).getByRole('button', { name: 'Let it run' });
  await run('one').waitFor();
  await run('two').waitFor();
  await page.waitForTimeout(800);
  await pressAt(page, run('one'));
  await pressAt(page, run('two'));
  await page.waitForTimeout(300);
  await shot('two-pressed');
  await runs(page, 'one');
  await runs(page, 'two');
  assert.deepEqual(errors, []);
});

test('in Access, presses made while another yes is on its way are carried out after it, but not once they said no', async (t) => {
  const { page, errors, panel, sites, shot } = await board(
    t,
    HOSTS.map((host, i) => ({ id: `card${i}`, host })),
  );
  let first = true;
  await page.route(/\/desk\/api\/sites\/cards\//, async (route) => {
    if (first) {
      first = false;
      await new Promise((r) => {
        setTimeout(r, 4000);
      });
    }
    await route.continue();
  });
  await page.locator('.board-access').click();
  const go = async (id, name) => {
    await page.locator('.board-cards .v-item', { hasText: id }).click();
    await panel.getByRole('heading', { name: id }).waitFor();
    await page.waitForTimeout(750);
    await pressAt(page, panel.getByRole('button', { name, exact: true }));
  };
  await panel.getByText('Allows 3 sites.').waitFor();
  await go('card0', 'Allow');
  await go('card1', 'Allow');
  await panel.locator('button[aria-busy="true"]').waitFor();
  await shot('waits-its-turn');
  await go('card2', 'Allow');
  await pressAt(page, panel.getByRole('button', { name: 'Not now', exact: true }));
  assert.deepEqual(await sites(), [], 'the first is still on its way');
  await until('the first two', sites, (x) => x.length === 2);
  await page.waitForTimeout(500);
  assert.deepEqual(await sites(), ['card0', 'card1']);
  assert.deepEqual(errors, []);
});
