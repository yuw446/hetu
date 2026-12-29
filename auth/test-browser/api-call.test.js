// The API call card on a desk in a real browser (desk/cards/api-call.js), its question, and Settings, Sites (desk/custom/site-calls.js). Nothing here reaches a real
// service: a yes is only given where the site is blocked, and an answer is put in the database as if it had come. PICS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openDesk, ME } from './open.js';
import { until } from './use.js';
import { askedKey, apiFields } from '../desk/cards/api-rules.js';
import { keysSecret, makeKeys } from '../src/people/keys.js';
import { makeCalls } from '../src/cards/api-calls.js';

const PICS = process.env.PICS;
const ANSWER = {
  city: 'Boston',
  now: { temp: 3.5, wind: 12, sky: 'Light rain in the evening, clearing by midnight' },
  days: [{ high: 5 }, { high: 7 }],
};
const W = { app: 'api', y: 0, w: 408, h: 456 };
const weather = (id, x, more = {}) => ({
  ...{ ...W, id, x, does: 'GET', at: 'api.example.com/now?city={{city: Boston}}' },
  ...{ blanks: [{ port: 'b1', name: 'city' }], picks: [{ port: 'p1', name: 'temp', path: ['now', 'temp'] }] },
  ...more,
});
const PANES = [
  weather('new', 0, { at: undefined, blanks: undefined, picks: undefined }),
  weather('got', 480),
  weather('slim', 960, { w: 240, h: 408 }),
  weather('sends', 1248, {
    does: 'POST',
    at: 'api.example.com/notes/{{list: Home}}',
    sends: '{\n  "text": "{{message: Milk & rice}}",\n  "count": 2\n}',
    blanks: [
      { port: 'b1', name: 'list' },
      { port: 'b2', name: 'message' },
    ],
    picks: undefined,
  }),
  weather('gone', 1728, { does: 'DELETE', at: 'api.example.com/notes/12', blanks: undefined, picks: undefined }),
];

async function world(t, o = {}) {
  const seed = (db, desk) => {
    makeCalls({ db, desk });
    for (const id of ['got', 'slim']) {
      const p = desk
        .list(ME)
        .flatMap((b) => b.layout.panes)
        .find((x) => x.id === id);
      db.prepare('INSERT INTO desk_api_got (email, card, what, status, body, at) VALUES (?, ?, ?, 200, ?, ?)').run(
        ...[ME, id, askedKey({ ...p, ...apiFields(p) }), JSON.stringify(ANSWER), Date.now()],
      );
    }
  };
  const got = await openDesk(t, [['calls', 'Calls', { panes: PANES, camera: { x: 0, y: 60, scale: 0.8 } }]], {
    ...{ viewport: { width: 1980, height: 640 }, scale: 2, seed },
    ...o,
  });
  const { page } = got;
  await page.goto(`${got.base}/?card=got`);
  await page.locator('.pane[data-id="got"] button[title="now.wind"]').first().waitFor();
  await page.waitForTimeout(700); // the board glides to the card, and a press on something that moves misses
  got.card = (id) => page.locator(`.pane[data-id="${id}"]`);
  got.pic = async (name, what = page) => {
    if (!PICS) return;
    await page.waitForTimeout(500);
    await what.screenshot({ path: `${PICS}/${name}.png` });
  };
  return got;
}

test('it’s filled in on the card, a part gets an outlet, and a question shows the whole request', async (t) => {
  const w = await world(t),
    { page, card } = w;
  await page.keyboard.press('Escape');
  await w.pic('1-cards');
  const at = card('new').getByLabel('Address');
  await at.fill('api.example.com/find?near={{place}}');
  await at.blur();
  await card('new').getByRole('textbox', { name: 'place', exact: true }).waitFor();
  await until(
    'the inlet is kept',
    async () => (await w.saved('calls')).layout.panes.find((p) => p.id === 'new').blanks?.[0]?.name,
    (n) => n === 'place',
  );
  await card('new').getByRole('textbox', { name: 'place', exact: true }).fill('Main St & 2nd');
  await card('new').getByRole('textbox', { name: 'place', exact: true }).blur();
  assert.equal(await at.inputValue(), 'api.example.com/find?near={{place: Main St & 2nd}}');
  await card('got')
    .getByRole('button', { name: /now\.wind/ })
    .click();
  await until(
    'the outlet is kept',
    async () => (await w.saved('calls')).layout.panes.find((p) => p.id === 'got').picks.map((k) => k.name),
    (n) => n.join() === 'temp,wind',
  );
  // Its socket is there at once, and goes again with the part.
  const wind = card('got').locator('.side-outs > [data-port="p2"]');
  await wind.waitFor();
  await card('got')
    .getByRole('button', { name: /now\.wind/ })
    .click();
  await wind.waitFor({ state: 'detached' });
  await card('got')
    .getByRole('button', { name: /now\.wind/ })
    .click();
  await wind.waitFor();
  await card('got').getByRole('button', { name: 'More settings' }).click();
  await w.pic('1b-more');
  await card('got').getByRole('button', { name: 'More settings' }).click();
  for (const id of ['new', 'slim', 'sends', 'gone']) await card(id).locator('.card-go:visible').click();
  await card('gone').getByRole('button', { name: 'Delete this one' }).waitFor();
  await card('new').getByRole('button', { name: 'Allow' }).waitFor();
  assert.match(await card('new').locator('.api-request').innerText(), /near=Main%20St%20%26%202nd/);
  assert.match(await card('new').locator('.api-fills').innerText(), /Main St & 2nd/);
  assert.match(await card('sends').locator('.api-request').innerText(), /"text": "Milk & rice"/);
  assert.equal(await card('gone').getByRole('button', { name: 'Just this once' }).isVisible(), false);
  await w.pic('2-asks');
  await page.emulateMedia({ colorScheme: 'dark' });
  await w.pic('2-asks-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  const inside = await card('slim').evaluate((el) => {
    const bar = el.querySelector('.card-bar').getBoundingClientRect();
    return [...el.querySelectorAll('.card-bar > button:not([hidden])')]
      .filter((b) => b.offsetWidth)
      .every((b) => b.getBoundingClientRect().left >= bar.left && b.getBoundingClientRect().right <= bar.right);
  });
  assert.ok(inside, 'every answer is in reach on a narrow card');
  await page.waitForTimeout(700);
  await card('gone').getByRole('button', { name: 'Not now' }).click();
  await card('gone').getByText('You said no.').waitFor();
  assert.deepEqual(w.errors, []);
});

test('Settings has what waits, and pauses all of it', async (t) => {
  const w = await world(t, { viewport: { width: 1200, height: 800 } }),
    { page, card } = w;
  await page.keyboard.press('Escape');
  await card('got').locator('.card-go:visible').click();
  await card('got').getByRole('button', { name: 'Allow' }).waitFor();
  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  await page.locator('.settings-win').getByRole('button', { name: 'Sites' }).click();
  const row = page.getByRole('list', { name: 'Waiting for you' });
  await row.getByText('api.example.com').waitFor();
  await w.pic('3-settings');
  await page.getByLabel('Pause all of it').click();
  await page.getByText('No card asks or sends anything now.').waitFor();
  await row.getByRole('button', { name: /^Look/ }).click();
  await until(
    'the window is gone',
    () => page.locator('.settings-win').count(),
    (n) => n === 0,
  );
  assert.deepEqual(w.errors, []);
});

test('an agent sets one up with a key, which waits in Settings; only the name of the key is on the card', async (t) => {
  const KEY = 'sk-test-0987654321fedcba',
    added = [];
  // The key is kept before the server starts, as saving one asks for a check that it's Fran.
  const env = (base, dir) => {
    const db = new DatabaseSync(`${dir}/auth.db`, { timeout: 5000 });
    added.push(
      makeKeys({ db, secret: keysSecret(dir) })
        .add(ME, { service: 'other', name: 'Example', host: 'api.example.com', how: 'bearer', key: KEY })
        .then((r) => (db.close(), r.status)),
    );
    return {};
  };
  const w = await world(t, { ai: true, viewport: { width: 1100, height: 760 }, env }),
    { page, card } = w;
  assert.equal(await added[0], 200);
  const call = {
    ...{ does: 'send', address: 'api.example.com/log/{{day: today}}', sends: { text: '{{words: Hello}}' }, key: true },
    outlets: [{ name: 'id', path: ['id'] }],
  };
  const made = await w.agent('board_add_card', { board: 'calls', kind: 'api_call', call, at: { x: 0, y: 720 } });
  assert.ok(made.card, JSON.stringify(made));
  const id = made.card.id || made.card,
    seen = (await w.agent('board_get', { board: 'calls' })).board.cards.find((c) => c.id === id);
  assert.deepEqual(seen.call.outlets, ['id']);
  assert.equal(seen.call.allowed, false);
  assert.match(
    (await w.agent('board_add_card', { board: 'calls', kind: 'api_call', call: { address: 'http://10.0.0.1' } }))
      .message,
    /https/,
  );
  await page.goto(`${w.base}/?card=${id}`);
  await page.waitForTimeout(700);
  await card(id).getByText('Use your key “Example”').waitFor();
  await w.pic('4-agent');
  await page
    .getByRole('button', { name: /^Start/ })
    .first()
    .click();
  await card(id).locator('.card-go:visible').click();
  await card(id).getByText('With your key “Example”').waitFor();
  await w.pic('5-key-asks', card(id));
  assert.ok(!(await page.content()).includes(KEY));
  await page.setViewportSize({ width: 390, height: 760 });
  await page.reload();
  await page.waitForTimeout(800);
  await w.pic('6-phone');
  assert.deepEqual(w.errors, []);
});
