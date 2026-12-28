import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk, ME } from './open.js';
import { until } from './use.js';
import { apiFields, askedKey } from '../desk/cards/api-rules.js';
import { makeCalls } from '../src/cards/api-calls.js';

const PICS = process.env.PICS;
// As the weather service of the board "Try API calls" answers: a unit and its value have one name.
const ANSWER = {
  latitude: 40.71,
  longitude: -74.01,
  timezone: 'America/New_York',
  elevation: 32,
  current_units: { time: 'iso8601', interval: 'seconds', temperature_2m: '°C' },
  current: { time: '2026-12-28T12:30', interval: 900, temperature_2m: 3.4 },
  daily: { sunrise: ['07:19', '07:20'], rain: [0, 2.5], wind: [12, 18], snow: [0, 0] },
};
const api = (id, x, more = {}) => ({
  ...{ id, app: 'api', does: 'GET', at: 'api.example.com/now?city={{city: New York}}', x, y: 0, w: 408, h: 456 },
  ...{ blanks: [{ port: 'b1', name: 'city' }], ...more },
});
const pick = (n, ...path) => ({ port: `p${n}`, name: path.at(-1), path });
const PANES = [
  api('got', 0),
  api('slim', 600, { w: 240, h: 408, picks: [pick(1, 'current', 'temperature_2m'), pick(2, 'daily', 'snow', 1)] }),
  api('bar', 600, { y: 480, w: 240, collapsed: true, picks: [pick(1, 'latitude')] }),
  { id: 'note', app: 'ai', x: 1000, y: 120, w: 336, h: 288 },
  { id: 'low', app: 'ai', x: 120, y: 600, w: 336, h: 288 },
];
const CABLES = [
  { from: 'slim', out: 'p1', to: 'note', in: 'text' },
  { from: 'slim', out: 'p2', to: 'low', in: 'text' },
  { from: 'bar', out: 'p1', to: 'note', in: 'text' },
];

async function world(t, o = {}) {
  const seed = (db, desk) => {
    makeCalls({ db, desk });
    for (const p of desk.list(ME).flatMap((b) => b.layout.panes))
      if (p.app === 'api')
        db.prepare('INSERT INTO desk_api_got (email, card, what, status, body, at) VALUES (?, ?, ?, 200, ?, ?)').run(
          ...[ME, p.id, askedKey({ ...p, ...apiFields(p) }), JSON.stringify(ANSWER), Date.now()],
        );
  };
  const got = await openDesk(
    t,
    [['calls', 'Calls', { panes: PANES, cables: CABLES, camera: { x: 40, y: 60, scale: 0.8 } }]],
    { viewport: { width: 1280, height: 860 }, scale: 2, seed, ...o },
  );
  if (o.touch) {
    const as = await got.browser.newContext({
      ...{ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
      storageState: await got.page.context().storageState(),
    });
    got.page = await as.newPage();
  }
  const { page } = got;
  await page.goto(got.base);
  await page
    .getByRole('tab', { name: 'Calls' })
    .or(page.getByRole('button', { name: 'Calls', exact: true }))
    .first()
    .click();
  got.card = (id) => page.locator(`.pane[data-id="${id}"]`);
  await got.card('got').locator('button[title="current.temperature_2m"]').waitFor();
  await page.waitForTimeout(700);
  got.pic = async (name, what = page) => PICS && (await what.screenshot({ path: `${PICS}/${name}.png` }));
  got.row = (id, title) => got.card(id).locator(`.api-out button[title="${title}"]`);
  got.socket = (id, port) => got.card(id).locator(`.side-outs > [data-port="${port}"]`);
  got.middle = async (x) => {
    const b = await x.boundingBox();
    return b.y + b.height / 2;
  };
  return got;
}

test('a part that’s taken out has its socket at the side, level with its row, also when that scrolls away', async (t) => {
  const w = await world(t),
    { page, card, row, socket, middle } = w;
  await w.pic('1-before');
  const temp = row('got', 'current.temperature_2m');
  await temp.hover();
  await w.pic('2-hover');
  await temp.click();
  await socket('got', 'p1').waitFor();
  await page.waitForTimeout(300);
  await w.pic('3-taken');
  assert.ok(Math.abs((await middle(temp)) - (await middle(socket('got', 'p1')))) < 14, 'beside its row');
  const box = await card('got').boundingBox(),
    s = await socket('got', 'p1').boundingBox();
  assert.ok(s.x < box.x + box.width && s.x + s.width > box.x + box.width, 'on the right edge');
  await row('got', 'current_units.temperature_2m').click();
  await until(
    'the unit has a name of its own',
    async () => (await w.saved('calls')).layout.panes.find((p) => p.id === 'got').picks?.map((k) => k.name) ?? [],
    (n) => n.join() === 'temperature_2m,temperature_2m unit',
  );
  const look = card('got').locator('.api-look');
  await look.evaluate((e) => e.scrollTo(0, 0));
  await page.waitForTimeout(300);
  const view = await look.boundingBox();
  for (const p of ['p1', 'p2']) {
    const y = await middle(socket('got', p));
    assert.ok(y >= view.y - 2 && y <= view.y + view.height + 30, 'held at the edge of the list');
  }
  assert.equal(await socket('got', 'p2').getAttribute('data-away'), 'down', 'it says where its row is');
  await page.mouse.move(5, 300);
  await w.pic('4-scrolled');
});
test('a cord leaves it to the right, one can be pulled from it, and it goes with its part', async (t) => {
  const w = await world(t),
    { page, card, row, socket } = w;
  const starts = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.cord .cord-hit')].map((p) => {
        const a = p.getPointAtLength(0),
          b = p.getPointAtLength(6);
        return [Math.round(b.x - a.x), Math.round(b.y - a.y)];
      }),
    );
  const all = await starts();
  assert.equal(all.length, 3);
  for (const [x, y] of all) assert.ok(x >= 5 && !y, `to the right: ${JSON.stringify(all)}`);
  await row('got', 'latitude').click();
  const from = await socket('got', 'p1').boundingBox(),
    to = await card('low').boundingBox();
  await page.mouse.move(from.x + from.width - 4, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 80, to.y + 60, { steps: 8 });
  await w.pic('5-pulled');
  await page.mouse.up();
  await until(
    'the cord is kept',
    async () => (await w.saved('calls')).layout.cables.some((c) => c.from === 'got' && c.out === 'p1'),
    Boolean,
  );
  await page.waitForTimeout(400);
  await w.pic('6-corded');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await w.pic('6-corded-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await w.pic('7-narrow', card('slim'));
  await row('got', 'latitude').click();
  await socket('got', 'p1').waitFor({ state: 'detached' });
  await until(
    'its cord went along',
    async () => (await w.saved('calls')).layout.cables.some((c) => c.from === 'got'),
    (x) => !x,
  );
  await page.mouse.move(5, 300);
  await socket('bar', 'parts').click();
  await page.getByRole('menuitem', { name: 'latitude' }).waitFor();
  await w.pic('8-bar');
});
test('while a question covers the answer, and by touch, the sockets stay', async (t) => {
  const w = await world(t, { touch: true }),
    { card, row, socket, middle } = w;
  await row('got', 'latitude').tap();
  await socket('got', 'p1').waitFor();
  const was = await middle(socket('got', 'p1'));
  await card('got').locator('.card-go:visible').tap();
  await card('got').getByRole('button', { name: 'Allow' }).waitFor();
  await w.page.waitForTimeout(500);
  assert.ok(Math.abs((await middle(socket('got', 'p1'))) - was) < 2);
  await w.pic('9-asks');
});
