// A pressed button stays held, with a line running on it, until what it started is done (desk/guide/pressed.css, desk/custom/trouble.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const HOSTS = ['api.open-meteo.com', 'marine-api.open-meteo.com', 'api.sunrise-sunset.org'];
const text = [{ name: 'text', type: 'text', label: 'Text' }];

/** Three cards of someone else's, or three of their own that each ask for a site, on a server that takes its time with a yes. */
async function board(t, strange, how = {}) {
  const seed = (db, desk) => {
    const made = makeMade({ db, desk });
    const panes = HOSTS.map((host, i) => {
      const what = {
        name: `Card ${i + 1}`,
        code: `<main class="card-root"><p>card${i} runs</p></main><script>hetu.fetch('https://${host}/v1').catch(() => {});</script>`,
        hosts: [host],
        inlets: text,
      };
      const r = strange
        ? made.takeIn(ME, what)
        : made.tool(ME, 'artifact_make', { ...what, board: 'own', author: 'claude', conn: 'c' });
      return {
        id: `card${i}`,
        app: 'made',
        title: `Card ${i + 1}`,
        made: r.artifact,
        ports: { in: text, out: [] },
        x: i * 480,
        y: 0,
        w: 432,
        h: 360,
      };
    });
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = panes;
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed, ...how }),
    { page } = got;
  await page.route(/\/desk\/api\/(sites\/cards\/|made\/[^/]+\/run$)/, async (route) => {
    await new Promise((r) => {
      setTimeout(r, 1200);
    });
    await route.continue();
  });
  await tab(page, 'own').click();
  await card(page, 'card0').waitFor();
  const shot = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  return { ...got, shot };
}
/** How a button looks: what must not change while it's held, and what must. */
const look = (at) =>
  at.evaluate((b) => {
    const r = b.getBoundingClientRect(),
      s = getComputedStyle(b),
      line = getComputedStyle(b, '::before');
    return {
      busy: b.getAttribute('aria-busy'),
      box: [r.x, r.y, r.width, r.height].map(Math.round),
      words: b.textContent,
      opacity: s.opacity,
      held: s.boxShadow.includes('inset'),
      line: line.content === 'none' ? '' : line.transform,
    };
  });

for (const [name, how] of [
  ['light', {}],
  ['dark', { colorScheme: 'dark' }],
])
  test(`“Allow all” stays held until every yes is given, in the same place and with the same words (${name})`, async (t) => {
    const { page, errors, shot } = await board(t, false);
    await page.emulateMedia(how);
    await page.locator('.board-access').click();
    const all = page.locator('.board-cards .v-panel').getByRole('button', { name: 'Allow all' });
    await page.getByText('Allows 3 sites.').waitFor();
    await page.waitForTimeout(900);
    const before = await look(all);
    assert.equal(before.held, false);
    await shot(`access-${name}-before`);
    await all.click();
    const now = await look(all);
    assert.deepEqual([now.busy, now.held, now.opacity], ['true', true, '1'], 'held from the first moment, not dimmed');
    await page.waitForTimeout(500);
    const later = await look(all);
    await shot(`access-${name}-held`);
    assert.deepEqual([later.box, later.words], [before.box, before.words], 'nothing moved');
    await page.waitForTimeout(150);
    assert.notEqual((await look(all)).line, later.line, 'the line runs');
    await page.waitForTimeout(1600); // the second yes is on its way
    assert.equal((await look(all)).busy, 'true');
    await until(
      'it’s done',
      () => all.count(),
      (n) => n === 0,
      6000,
    );
    assert.deepEqual(errors, []);
  });

test('a question on a card stays held too, and with less motion the line stands still', async (t) => {
  const { page, errors, shot } = await board(t, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const run = card(page, 'card0').getByRole('button', { name: 'Let it run' });
  await run.waitFor();
  await page.waitForTimeout(800);
  await run.click();
  await page.waitForTimeout(300);
  const now = await look(run);
  assert.deepEqual([now.busy, now.held, now.opacity, now.line], ['true', true, '1', 'none']);
  await shot('question-held');
  await card(page, 'card0').frameLocator('iframe').getByText('card0 runs').waitFor();
  assert.deepEqual(errors, []);
});
