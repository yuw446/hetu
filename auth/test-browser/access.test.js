// "Allow all" in Access (desk/custom/access.js), used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const WEATHER = 'api.open-meteo.com',
  TIDES = 'marine-api.open-meteo.com',
  MOON = 'api.sunrise-sunset.org';
const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const text = [{ name: 'text', type: 'text', label: 'Text' }];
const code = (name, host) =>
  `<main class="card-root"><p>${name} runs</p></main><script>hetu.fetch('https://${host}/v1').catch(() => {});</script>`;

/** Four cards: Tides and Moon, which their own agent made, run and ask a site; Weather and Talk came in someone else's file and wait to run. Weather asks a site, and Talk's takes a
 *  key. A note is plugged into Weather. */
async function four(t, { cord = true } = {}) {
  const seed = (db, desk) => {
    const made = makeMade({ db, desk }),
      put = (id, name, host, x, how) => ({
        id,
        app: 'made',
        title: name,
        made: how({ name, code: code(name, host), hosts: [host], inlets: text }).artifact,
        ports: { in: text, out: [] },
        x,
        y: 0,
        w: 432,
        h: 360,
      });
    const own = (a) => made.tool(ME, 'artifact_make', { ...a, board: 'own', author: 'claude', conn: 'c' }),
      strange = (a) => made.takeIn(ME, a);
    const panes = [
      { id: 'words', app: 'note', x: 0, y: 432, w: 432, h: 408 },
      put('weather', 'Weather', WEATHER, 0, strange),
      put('talk', 'Talk', 'api.openai.com', 480, strange),
      put('tides', 'Tides', TIDES, 960, own),
      put('moon', 'Moon', MOON, 1440, own),
    ];
    // Read after they're made, since making one puts it on the board.
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = panes;
    b.layout.cables = cord ? [{ from: 'words', out: 'text', to: 'weather', in: 'text' }] : [];
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed }),
    { page } = got;
  await tab(page, 'own').click();
  await card(page, 'weather').waitFor();
  const panel = page.locator('.board-cards .v-panel');
  const sites = async () =>
    (await (await page.request.get(`${got.base}/desk/api/sites`)).json()).cards
      .map((c) => `${c.card} ${c.host}`)
      .sort();
  const open = async () => {
    await page.locator('.board-access').click();
    await panel.getByRole('heading', { name: 'The whole board' }).waitFor();
  };
  const shot = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  return { ...got, panel, sites, open, shot };
}

const its = (page, name) => page.locator('.board-cards .v-item', { hasText: name });
/** A button drawn less than 0.6 seconds ago takes no press. */
const ready = (page) => page.waitForTimeout(700);
const runs = (page, id, name) => card(page, id).frameLocator('iframe').getByText(`${name} runs`).waitFor();
const ALL = 'Runs 2 cards, allows 2 sites.';

const times = (says, x) => says.split(x).length - 1;

test('what’s true of every card is said once, and each card says it where they differ', async (t) => {
  const same = await four(t, { cord: false });
  await same.open();
  await same.panel.getByText(ALL).waitFor();
  const once = await same.panel.innerText();
  for (const x of ['Someone else wrote', 'Hetu doesn’t know this code', 'an AI card there costs money'])
    assert.equal(times(once, x), 1, `${x}: ${once}`);
  assert.equal(times(once, 'Nothing of yours is plugged in'), 2, 'once for each list');
  for (const host of [WEATHER, TIDES, MOON]) assert.ok(once.includes(host), host);
  const mixed = await four(t);
  await mixed.open();
  await mixed.panel.getByText(ALL).waitFor();
  const each = await mixed.panel.innerText();
  assert.match(each, /Weather\n[^]*?Plugged in: [^]*?Talk\n[^]*?Nothing of yours is plugged in\./);
  assert.equal(times(each, 'Someone else wrote'), 1);
  assert.deepEqual([...same.errors, ...mixed.errors], []);
});

test('“Allow all” runs the cards that wait and allows the sites of their own, and a stranger’s site has a yes of its own', async (t) => {
  const { page, errors, panel, sites, open, shot } = await four(t);
  await open();
  await panel.getByText(ALL).waitFor(); // the sites come a moment after the cards
  const says = await panel.innerText();
  for (const x of [
    'Weather',
    'Talk',
    `Asks you about ${WEATHER} once it runs`,
    `Sends to ${TIDES}`,
    `Sends to ${MOON}`,
  ])
    assert.ok(says.includes(x), `${x} is said: ${says}`);
  assert.ok(!says.includes(`Sends to ${WEATHER}`), says);
  assert.deepEqual(await sites(), [], 'nothing is allowed before the press');
  await ready(page);
  await shot('before');
  await panel.getByRole('button', { name: 'Allow all' }).click();
  await runs(page, 'weather', 'Weather');
  await runs(page, 'talk', 'Talk');
  await panel.getByRole('heading', { name: 'Someone else’s cards ask to send things out' }).waitFor();
  await panel.getByRole('heading', { name: 'Needs you on its own' }).waitFor(); // a key is theirs to add
  await panel.getByText('Needs a key for api.openai.com').waitFor();
  assert.deepEqual(await sites(), [`moon ${MOON}`, `tides ${TIDES}`], 'not the stranger’s');
  assert.equal(await panel.locator('.v-foot').count(), 0, 'there’s nothing left to allow at once');
  await until(
    'the count beside the board’s name',
    () => page.locator('.board-access .count').textContent(),
    (x) => x === '2',
  );
  await ready(page);
  await shot('after');
  await panel.getByRole('button', { name: 'Allow', exact: true }).click();
  await until('the stranger’s site is allowed by its own yes', sites, (x) => x.length === 3);
  assert.deepEqual(errors, []);
});

test('“Only let them run” allows no site, and a stranger’s own page offers no “Allow all”', async (t) => {
  const { page, errors, panel, sites, open, shot } = await four(t);
  await open();
  await its(page, 'Weather').click();
  await panel.getByText(`Then: ${WEATHER}`).waitFor();
  assert.equal(await panel.locator('.v-foot').count(), 0);
  await shot('one');
  await its(page, 'The whole board').click();
  await panel.getByText(ALL).waitFor();
  await ready(page);
  await panel.getByRole('button', { name: 'Only let them run' }).click();
  await runs(page, 'weather', 'Weather');
  await panel.getByText('Allows 2 sites.').waitFor();
  assert.deepEqual(await sites(), []);
  assert.deepEqual(errors, []);
});

test('something plugged in on another page after the list was drawn isn’t allowed along', async (t) => {
  const { page, base, errors, panel, sites, open } = await four(t);
  await open();
  await panel.getByText(ALL).waitFor();
  await ready(page);
  // The other page's change, made on the server just before the press, so this page hasn't heard of it.
  const b = (await (await page.request.get(`${base}/desk/api/state`)).json()).boards.find((x) => x.id === 'own');
  b.layout.cables.push({ from: 'words', out: 'text', to: 'moon', in: 'text' });
  const r = await page.request.put(`${base}/desk/api/boards/own`, { data: b, headers: { origin: base } });
  assert.equal(r.status(), 200, await r.text());
  await panel.getByRole('button', { name: 'Allow all' }).click();
  await panel.locator('.v-told.bad').waitFor();
  assert.ok(!(await sites()).includes(`moon ${MOON}`));
  assert.deepEqual(errors, []);
});

test('what they said “Not now” to is left out, and keeps a yes of its own', async (t) => {
  const { page, errors, panel, sites, open, shot } = await four(t);
  await open();
  await its(page, 'Weather').click();
  await ready(page);
  await panel.getByRole('button', { name: 'Not now' }).click(); // to its code
  await its(page, 'Moon').click();
  await panel.getByRole('button', { name: 'Allow', exact: true }).waitFor();
  await ready(page);
  await panel.getByRole('button', { name: 'Not now' }).click(); // to its site
  await its(page, 'The whole board').click();
  await panel.getByRole('heading', { name: 'You said not now' }).waitFor();
  await panel.getByText('Runs 1 card, allows 1 site.').waitFor(); // Talk, and Tides
  await ready(page);
  await shot('not-now');
  await panel.getByRole('button', { name: 'Allow all' }).click();
  await runs(page, 'talk', 'Talk');
  await panel.getByText('Needs a key for api.openai.com').waitFor(); // drawn anew for the last time
  assert.deepEqual(await sites(), [`tides ${TIDES}`]);
  assert.equal(await card(page, 'weather').locator('iframe').count(), 0);
  await ready(page);
  await panel.getByRole('button', { name: 'Allow', exact: true }).click();
  await until('its own yes counts', sites, (x) => x.length === 2);
  assert.deepEqual(await sites(), [`moon ${MOON}`, `tides ${TIDES}`]);
  assert.deepEqual(errors, []);
});

test('on a phone, “Allow all” has room', async (t) => {
  const { page, panel, open, shot } = await four(t);
  await open();
  await page.setViewportSize({ width: 390, height: 844 });
  await its(page, 'The whole board').click();
  await panel.getByText(ALL).waitFor();
  await ready(page);
  await shot('phone');
  const at = await panel.getByRole('button', { name: 'Allow all' }).boundingBox();
  assert.ok(at.x >= 0 && at.x + at.width <= 390 && at.y + at.height <= 844, JSON.stringify(at));
});

test('the list says with an icon what each card asks for, and gives the site its name', async (t) => {
  const { page, open } = await four(t);
  await open();
  const row = async (name) => [
    await its(page, name).locator('.badge').getAttribute('aria-label'),
    await its(page, name).locator('small').textContent(),
  ];
  // A card asks its site only once it runs.
  await until(
    'Moon asks',
    () => row('Moon').catch(() => []),
    ([sign]) => sign === 'Asks a site',
  );
  assert.deepEqual(await row('Moon'), ['Asks a site', MOON]);
  assert.deepEqual(await row('Weather'), ['Runs code', 'Someone else’s code']);
});
