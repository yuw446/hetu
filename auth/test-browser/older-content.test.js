// Agents reading what a custom card had in it before, on a desk in a real browser: the question in a Work chat and in the list of AIs, the line at the foot of the
// card's versions, and Take back. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { ME } from './open.js';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const PICTURES = process.env.PICTURES;

async function opened(t) {
  const d = await openWithMac(t, [['first', 'First', { panes: [] }]], { ai: 2, scale: PICTURES ? 2 : 1 });
  const made = await d.agent('artifact_make', {
    about: 'Keeps a layout',
    name: 'Light layout',
    code: '<main class="card-root"><p>Four lights</p></main>',
    board: 'first',
  });
  assert.ok(made.card, JSON.stringify(made));
  let n = 0;
  /** Older saves of that card, as card-saves.js keeps them. */
  const save = (...ago) => {
    const db = new DatabaseSync(path.join(d.dir, 'auth.db'), { timeout: 5000 });
    for (const ms of ago) {
      const doc = gzipSync(JSON.stringify({ pears: ++n })),
        at = Date.now() - ms;
      db.prepare(
        'INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      ).run(ME, made.card, n, at, at, 'you', made.artifact, 1, `h${n}`, doc.length, doc);
    }
    db.close();
  };
  save(26 * 3600_000, 3 * 3600_000, 60_000);
  await d.page.reload();
  await tab(d.page, 'first').click();
  await card(d.page, made.card).waitFor();
  const shot = async (name, at = d.page) => {
    if (!PICTURES) return;
    for (const colorScheme of ['light', 'dark']) {
      await d.page.emulateMedia({ colorScheme });
      await pause(400);
      await at.screenshot({ path: path.join(PICTURES, `${name}-${colorScheme}.png`) });
    }
    await d.page.emulateMedia({ colorScheme: 'light' });
  };
  return { ...d, made, save, shot };
}

test('the question under an answer in the chat takes a yes, and the next run reads', async (t) => {
  const { page, say, use, next, errors, made, shot } = await opened(t);
  await card(page, made.card).locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    yes = chat.getByRole('button', { name: 'Let it read' });
  await field.fill('Bring back how the lights stood yesterday');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_read', { saved: true, ask: true, why: 'to find where the lights stood yesterday' });
  await say(job, { text: 'I’d look for it in what the card had before.', new: true }, { done: true });
  await yes.waitFor();
  assert.match(await chat.textContent(), /Let Claude Code read what “Light layout” had in it before\?/);
  assert.match(await chat.textContent(), /For newer ones it asks again\./);
  await shot('chat', chat);
  if (PICTURES) {
    const was = await chat.evaluate((x) => x.style.width);
    await chat.evaluate((x) => (x.style.width = '240px'));
    await shot('chat-narrow', chat);
    await chat.evaluate((x, w) => (x.style.width = w), was);
  }
  await pause(700); // a button that just came takes no press for a moment
  await yes.click();
  const more = await next(1);
  assert.match(more.request.words, /^Fran wrote:\nYes, you can read those\.\n/);
  await until(
    'the question goes',
    () => yes.count(),
    (n) => n === 0,
  );
  await say(more, { took: true });
  const got = JSON.stringify(await use(more, 'card_read', { saved: true, version: 1 }));
  assert.match(got, /pears/);
  await say(more, { text: 'There it was.', new: true }, { done: true });
  await chat.getByText('There it was.').waitFor();
  await shot('chat-read', chat);
  assert.deepEqual(errors, []);
});

test('the line under the versions lets an agent, and takes it back', async (t) => {
  const { page, agent, errors, made, save, shot } = await opened(t);
  const read = (which) => agent('card_saves', { card: made.card, version: 1 }, which);
  const versions = async () => {
    await card(page, made.card).locator('.pane-bar .title').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Content version history…' }).click();
    await line.waitFor();
  };
  const line = page.locator('.of-card .v-readers'),
    item = (name) => page.locator('.of-card .ctx').getByText(name, { exact: true });
  await versions();
  assert.equal(await line.textContent(), 'No agent can read these');
  await shot('window');
  await line.click();
  await item('“Codex”').waitFor();
  await shot('menu');
  await pause(700);
  await item('“Codex”').click();
  await until(
    'the line says so',
    () => line.textContent(),
    (x) => x === '“Codex” can read these',
  );
  assert.match(JSON.stringify(await read(1)), /pears/);
  assert.doesNotMatch(JSON.stringify(await read(0)), /pears/);

  save(-50);
  await page.keyboard.press('Escape');
  await pause(300);
  await versions();
  assert.equal(await line.textContent(), '“Codex” can read some');
  await line.click();
  await pause(700);
  await item('“Codex”').click();
  await item('Newer ones too').waitFor();
  await shot('menu-has');
  if (PICTURES) {
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await pause(500);
    if (!(await line.isVisible())) await page.getByRole('button', { name: 'All versions' }).click();
    await line.click();
    await shot('phone');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1440, height: 900 });
    await line.click();
    await pause(700);
    await item('“Codex”').click();
  }
  await item('Take back').click();
  await until(
    'it’s taken back',
    () => line.textContent(),
    (x) => x === 'No agent can read these',
  );
  assert.doesNotMatch(JSON.stringify(await read(1)), /pears/);
  assert.deepEqual(errors, []);
});

test('a connected AI’s question stands in the list of AIs, and its yes under What’s allowed', async (t) => {
  const { page, agent, errors, made, shot } = await opened(t);
  const asked = await agent('card_saves', { card: made.card, ask: true, why: 'to compare the layouts' });
  assert.equal(asked.waiting, true, JSON.stringify(asked));
  await page.locator('.who-face.agent').first().click();
  const yes = page.getByRole('button', { name: 'Let it read' });
  await yes.waitFor();
  await shot('ais');
  await pause(700);
  await yes.click();
  await until(
    'it may read',
    async () => JSON.stringify(await agent('card_saves', { card: made.card, version: 1 })),
    (x) => /pears/.test(x),
  );
  await page.getByRole('button', { name: 'All AIs' }).click();
  const list = page.locator('.allowed');
  await list.locator('.allowed-head').click();
  await list.getByText('Reads what “Light layout” had in it before').waitFor();
  assert.match(await list.textContent(), /Up to .+\. For newer ones it asks again\./);
  await shot('allowed');
  assert.deepEqual(errors, []);
});
