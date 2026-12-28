// Access says once what goes for every card, and for each card what its maker says it's for (desk/custom/why.js), in a browser that can't seal cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS, // a folder for pictures, when someone wants to look
  TIDES = 'marine-api.open-meteo.com',
  text = [{ name: 'text', type: 'text', label: 'Text' }];
const code = (name, more = '') => `<main class="card-root"><p>${name} runs</p></main><script>${more}</script>`;
const CARDS = [
  ['refer', 'Refer to something on another board', 'Shows how a chat could point at a card on another board'],
  ['site', 'The website as a card', 'A drawing of a website that gives its visitors’ clicks to a board'],
  [
    'agent',
    'Any code agent can go on with a chat',
    'Compares three ways for Codex to take over a chat, so that one can be picked',
  ],
  ['one', 'One original for each card', ''],
  ['drawing', 'Drawing', 'Lets you draw over the plan and send the drawing back'],
];

async function board(t, { dark = false } = {}) {
  const seed = (db, desk) => {
    const made = makeMade({ db, desk }),
      own = (a) =>
        made.tool(ME, 'artifact_make', { inlets: text, ...a, board: 'own', author: 'claude', conn: 'c' }).artifact,
      why = db.prepare('INSERT INTO desk_made_reasons (email, id, what, why, at) VALUES (?, ?, ?, ?, 0)');
    const tides = own({
      name: 'Tides',
      about: 'Draws the tide for the next two days',
      code: code('Tides', `hetu.fetch('https://${TIDES}/v1').catch(() => {});`),
      hosts: [TIDES],
    });
    why.run(ME, tides, TIDES, 'Gets today’s tides for your beach');
    const all = [...CARDS.map(([id, name, about]) => [id, own({ name, about, code: code(name) })]), ['tides', tides]];
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = [
      { id: 'words', app: 'note', x: 0, y: 880, w: 432, h: 408 },
      ...all.map(([id, made_], i) => ({
        id,
        app: 'made',
        title: made.get(ME, made_).name,
        made: made_,
        ports: { in: text, out: [] },
        x: (i % 3) * 480,
        y: Math.floor(i / 3) * 432,
        w: 432,
        h: 360,
      })),
    ];
    b.layout.cables = ['refer', 'site', 'drawing'].map((to) => ({ from: 'words', out: 'text', to, in: 'text' }));
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed }),
    { page } = got;
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { get: () => undefined }));
  if (dark) await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await tab(page, 'own').click();
  await card(page, 'refer').waitFor();
  const panel = page.locator('.board-cards .v-panel');
  const shot = async (name) => {
    if (!PICS) return;
    await page.waitForTimeout(500); // what fades in is there
    await page.screenshot({ path: `${PICS}/${name}.png` });
  };
  return { ...got, panel, shot };
}
const times = (text_, x) => text_.split(x).length - 1;

test('the whole board: the browser’s warning once, and a line for each card with what it’s for', async (t) => {
  const { page, errors, panel, shot } = await board(t);
  await until(
    'the reason on the card',
    () => card(page, 'refer').innerText(),
    (x) => x.includes('Its maker says: “Shows how a chat could point at a card on another board”'),
  );
  assert.doesNotMatch(await card(page, 'one').innerText(), /Its maker says/);
  await shot('cards');
  await page.locator('.board-access').click();
  await panel.getByText('6 cards wait to run').waitFor();
  await panel.getByText(`Sends to ${TIDES}`).waitFor();
  const says = await panel.innerText();
  assert.equal(times(says, 'fully seal'), 1, says);
  assert.equal(times(says, 'Hetu hasn’t checked it'), 1);
  assert.equal(times(says, 'Can’t be sealed'), 0);
  for (const [, , about] of CARDS) if (about) assert.equal(times(says, `“${about}”`), 1);
  assert.equal(times(says, 'No reason given.'), 1, 'one card has none');
  assert.match(says, new RegExp(`Sends to ${TIDES} “Gets today’s tides for your beach”`));
  assert.match(says, /Gets something of yours\n.*Refer to something on another board/);
  assert.doesNotMatch(await page.locator('.board-cards .v-list').innerText(), /To run its code/);
  await shot('whole');
  await panel.locator('.v-changes').evaluate((x) => x.scrollTo(0, 1e6));
  await shot('whole-end');
  await page.locator('.board-cards .v-item', { hasText: 'Tides' }).click();
  await panel.getByText('Then: ').waitFor();
  await shot('one');
  await page.waitForTimeout(700); // a button drawn less than 0.6 seconds ago takes no press
  await panel.getByRole('button', { name: 'Let it run' }).click();
  await until(
    'the site is asked on the card, with its reason',
    () => card(page, 'tides').innerText(),
    (x) => x.includes('Its maker says: “Gets today’s tides for your beach”'),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await shot('asks');
  assert.deepEqual(errors, []);
});

test('dark, and on a phone', { skip: !PICS }, async (t) => {
  const dark = await board(t, { dark: true });
  await dark.page.locator('.board-access').click();
  await dark.panel.getByText(`Sends to ${TIDES}`).waitFor();
  await dark.shot('whole-dark');
  const small = await board(t);
  await small.page.setViewportSize({ width: 390, height: 844 });
  await small.page.locator('.board-access').click();
  await small.page.waitForTimeout(1500);
  await small.shot('phone-list');
  await small.page.locator('.board-cards .v-item').first().click();
  await small.page.waitForTimeout(500);
  await small.shot('phone');
});
