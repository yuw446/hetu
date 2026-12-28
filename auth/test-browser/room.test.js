// The room a custom card asks for (custom/made-room.js), used on a desk in a real browser: the question, Access, "Allow all" and taking it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const KEEPS = (
  mb,
) => `<main class="card-root"><div class="card-look"><p class="card-big" id="said" role="status">…</p></div>
<div class="card-bar"><button id="ask">Ask</button><button id="more">Add</button><button id="list">List</button></div></main><script>
  const say = (t) => { document.getElementById('said').textContent = t; }, on = (id, fn) => { document.getElementById(id).onclick = fn; };
  hetu.store.get('piece 0').then((x) => say(x ? 'had ' + x.length : 'nothing yet'));
  on('ask', async () => { say('asking'); say(await hetu.room(${mb}) ? 'yes' : 'no'); });
  on('more', async () => {
    let n = (await hetu.store.list()).pieces.length;
    try { for (let i = 0; i < 5; i++, n++) await hetu.store.set('piece ' + n, String(n % 10).repeat(190000)); say('kept ' + n); } catch (e) { say(e.message); }
  });
  on('list', async () => { const x = await hetu.store.list(); say(x.pieces.length + ' pieces of ' + x.most / 1e6 + ' MB'); });
</script>`;

/** Open a card's developer tools, at Storage. */
async function tools(page, id) {
  await card(page, id).locator('[data-act="dev"]').click();
  await page.locator('.devtools [data-page="storage"]').click();
}
async function desk(t, some) {
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true }),
    { page, agent } = got,
    ids = [];
  for (const [name, mb] of some) {
    const r = await agent('artifact_make', {
      about: name,
      board: 'own',
      name,
      code: KEEPS(mb),
      reasons: { storage: 'Keeps its pieces' },
      width: 432,
      height: 360,
    });
    assert.ok(r.card, JSON.stringify(r));
    ids.push(r.card);
  }
  await page.reload();
  await tab(page, 'own').click();
  const inside = (id) => card(page, id).frameLocator('iframe'),
    press = (id, name) => inside(id).getByRole('button', { name }).click(),
    shot = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  for (const id of ids) await inside(id).getByText('nothing yet').waitFor();
  return { ...got, ids, inside, press, shot, panel: page.locator('.board-cards .v-panel') };
}

test('a card keeps pieces only after a yes on the card, and has them when it opens again', async (t) => {
  const {
    page,
    base,
    errors,
    ids: [id],
    inside,
    press,
    shot,
    panel,
  } = await desk(t, [['Fonts', 1]]);
  await press(id, 'Add');
  await inside(id).getByText('this card has no room yet').waitFor();
  await press(id, 'Ask');
  await card(page, id).getByText('Let “Fonts” keep up to 1 MB on Hetu?').waitFor();
  assert.equal(await inside(id).locator('#said').textContent(), 'asking');
  await page.waitForTimeout(1000); // a question takes no press just after it's drawn
  await shot('question');
  await card(page, id).getByRole('button', { name: 'Allow', exact: true }).click();
  await inside(id).getByText('yes', { exact: true }).waitFor();
  await press(id, 'Add');
  await inside(id).getByText('kept 5').waitFor();
  await page.reload();
  await inside(id).getByText('had 190000').waitFor();
  await press(id, 'Add');
  await inside(id).getByText('1 MB are full').waitFor();
  // How much it uses, in the board's figures and beside the card, for someone who has both on.
  for (const data of [{ dev: true }, { boardLoad: true }])
    assert.ok((await page.request.put(`${base}/desk/api/settings`, { data, headers: { origin: base } })).ok());
  await page.reload();
  await inside(id).getByText('had 190000').waitFor();
  await page.locator('.load-chip').click();
  await page.locator('.load-panel').getByText('Stores 0.9 of 1 MB, nearly full').waitFor({ timeout: 15_000 });
  await shot('board-performance');
  await page.keyboard.press('Escape');
  await tools(page, id);
  await page.locator('.devtools').getByText('0.9 of 1 MB, nearly full').waitFor();
  await shot('performance');
  await page.locator('.devtools').getByRole('button', { name: 'Close the developer tools' }).click();
  // In Access, where it's taken back.
  await page.locator('.board-access').click();
  await page.locator('.board-cards .v-item', { hasText: 'Fonts' }).click();
  await panel.getByText('Uses 0.9 of 1 MB, nearly full.').waitFor();
  await page.waitForTimeout(700);
  await shot('access-given');
  await panel.getByRole('button', { name: /^Take back/ }).click();
  await panel.getByText('Taken back.').waitFor();
  await page.keyboard.press('Escape');
  await press(id, 'List');
  await inside(id).getByText('5 pieces of 0 MB').waitFor();
  assert.deepEqual(errors, []);
});

test('“Not now” answers no and stays in Access, and “Allow all” gives the others room', async (t) => {
  const {
    page,
    errors,
    ids: [one, two, three],
    inside,
    press,
    shot,
    panel,
  } = await desk(t, [
    ['Fonts', 5],
    ['Sounds', 20],
    ['Sketches', 2],
  ]);
  await press(three, 'Ask');
  await page.waitForTimeout(1000);
  const access = card(page, three).getByRole('button', { name: 'Not now' });
  if (await access.count()) await access.click();
  await press(one, 'Ask');
  await press(two, 'Ask');
  await until(
    'the count beside the board’s name',
    () => page.locator('.board-access .count').textContent(),
    (x) => Number(x) >= 2,
  );
  await page.locator('.board-access').click();
  if (!(await inside(three).getByText('no', { exact: true }).count())) {
    await page.locator('.board-cards .v-item', { hasText: 'Sketches' }).click();
    await page.waitForTimeout(700);
    await panel.getByRole('button', { name: 'Not now' }).click();
    await page.locator('.board-cards .v-item', { hasText: 'The whole board' }).click();
  }
  await inside(three).getByText('no', { exact: true }).waitFor();
  await panel.getByText('Gives 2 cards storage.').waitFor();
  await panel.getByRole('heading', { name: 'You said not now' }).waitFor();
  await page.waitForTimeout(700);
  await shot('access-asks');
  await panel.getByRole('button', { name: 'Allow all' }).click();
  await inside(one).getByText('yes', { exact: true }).waitFor();
  await inside(two).getByText('yes', { exact: true }).waitFor();
  await inside(three).getByText('no', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

test('a stranger’s card gets no storage from “Allow all”, and has a yes of its own', async (t) => {
  const seed = (db, desk) => {
    const made = makeMade({ db, desk }).takeIn(ME, { name: 'Theirs', code: KEEPS(3) }).artifact,
      b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = [{ id: 'theirs', app: 'made', title: 'Theirs', made, x: 0, y: 0, w: 432, h: 360 }];
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const { page, agent, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true, seed });
  const r = await agent('artifact_make', {
    about: 'Mine',
    board: 'own',
    name: 'Mine',
    code: KEEPS(2),
    reasons: { storage: 'Keeps its pieces' },
    width: 432,
    height: 360,
  });
  assert.ok(r.card, JSON.stringify(r));
  await page.reload();
  await tab(page, 'own').click();
  const inside = (id) => card(page, id).frameLocator('iframe'),
    ask = (id) => inside(id).getByRole('button', { name: 'Ask' }).click(),
    panel = page.locator('.board-cards .v-panel'),
    access = page.locator('.board-access');
  await inside(r.card).getByText('nothing yet').waitFor();
  await access.click();
  await panel.getByText('Runs 1 card.').waitFor();
  await page.waitForTimeout(700); // no press counts just after it's drawn
  await panel.locator('.v-foot .v-go').click();
  await inside('theirs').getByText('nothing yet').waitFor();
  await page.keyboard.press('Escape');
  await ask('theirs');
  await ask(r.card);
  await access.click();
  await panel.getByRole('heading', { name: 'Someone else’s cards ask for storage' }).waitFor();
  await panel.getByText('Gives 1 card storage.').waitFor();
  await page.waitForTimeout(700);
  if (PICS) await page.screenshot({ path: `${PICS}/access-stranger.png` });
  await panel.locator('.v-foot .v-go').click();
  await inside(r.card).getByText('yes', { exact: true }).waitFor();
  assert.equal(await inside('theirs').locator('#said').textContent(), 'asking');
  await until(
    'nothing is left to allow at once',
    () => panel.locator('.v-foot').count(),
    (n) => n === 0,
  );
  await page.waitForTimeout(700);
  await panel.getByRole('button', { name: 'Allow', exact: true }).click();
  await inside('theirs').getByText('yes', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});
