// What a board and a card keep on the server (boards/boardstore.js, custom/devtools.js), read in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { makeWishes } from '../src/agents/wishes.js';
import { makeTalks } from '../src/agents/talks.js';
import { makeTalkFiles } from '../src/agents/talk-files.js';
import { makeStory } from '../src/agents/story.js';
import { openDesk, ME } from './open.js';
import { card, tab } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const NAMES = ['Pixel font', 'Star map', 'Tide clock', 'Sketchbook', 'Color picker', 'Metronome', 'Moon phase'];

const seed = (db, desk) => {
  const mades = makeMade({ db, desk }),
    wishes = makeWishes({ db, desk });
  makeTalkFiles({ db });
  makeStory({ db, talks: makeTalks({ db, desk, wishes }) });
  const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
  b.layout.panes = NAMES.map((name, i) => {
    const code = `<main class="card-root"><p>${name}</p></main><!--${'x'.repeat(9000 - i * 1200)}-->`,
      made = mades.takeIn(ME, { name, code }).artifact;
    db.prepare('INSERT INTO desk_talks (email, card, words, at) VALUES (?, ?, ?, 0)').run(
      ME,
      `c${i}`,
      'It is good. '.repeat(90 - i * 10),
    );
    return { id: `c${i}`, app: 'made', title: name, made, x: (i % 4) * 480, y: i > 3 ? 408 : 0, w: 432, h: 360 };
  });
  const r = desk.put(ME, 'own', b);
  assert.equal(r.status, 200, r.error);
  const made = b.layout.panes[0].made;
  db.prepare(
    "INSERT INTO desk_story (id, email, thing, what, by, at) VALUES ('s1', ?, ?, 'Letters are grids of cells now.', 'you', 0)",
  ).run(ME, made);
  db.prepare(
    "INSERT INTO desk_wishes (id, email, board, place, text, created_at, updated_at) VALUES ('w1', ?, 'own', ?, 'Like this one', 0, 0)",
  ).run(ME, JSON.stringify({ x: 0, y: 0, card: 'c0' }));
  db.prepare(
    "INSERT INTO desk_talk_files (id, email, wish, name, kind, size, url, at) VALUES ('f1', ?, 'w1', 'letters.png', 'image', 340000, '/x', 0)",
  ).run(ME);
};

test('the board’s performance says what it keeps and which cards the most, and a card’s has a line for each kind', async (t) => {
  const { page, base, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed });
  for (const data of [{ dev: true }, { boardLoad: true }])
    assert.ok((await page.request.put(`${base}/desk/api/settings`, { data, headers: { origin: base } })).ok());
  await page.reload();
  await tab(page, 'own').click();
  await page.locator('.load-chip').click();
  const panel = page.locator('.load-panel'),
    rows = panel.locator('.load-store li');
  await panel.getByText('Most: Pixel font').waitFor();
  assert.deepEqual(await rows.locator('.load-card span').allTextContents(), [
    ...NAMES.slice(0, 5),
    '2 more cards',
    'The board itself',
  ]);
  assert.match(await rows.first().textContent(), /3\d\d KB.*Files in its chat 340 KB/);
  if (PICS) {
    await panel.getByText('Hetu and its own cards').waitFor();
    await page.screenshot({ path: `${PICS}/board-top.png` });
    await rows.last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${PICS}/board.png` });
  }
  await rows.first().getByRole('button').click();
  await panel.waitFor({ state: 'hidden' });

  await card(page, 'c0').locator('[data-act="dev"]').click();
  await page.locator('.devtools [data-page="storage"]').click();
  const tools = page.locator('.devtools');
  await tools.getByText('On Hetu’s server', { exact: true }).waitFor();
  await tools.getByText('Older versions of its code').waitFor(); // the server's lines come a moment after the page's own
  const said = (await tools.locator('.card-list li').allTextContents()).join('\n');
  for (const line of [
    /Older versions of its code.*none/,
    /Notes in its card version history.*31 bytes/,
    /Its chat.*KB/,
    /Files in its chat.*340 KB/,
  ])
    assert.match(said, line);
  if (PICS) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${PICS}/card.png` });
  }
  assert.deepEqual(errors, []);
});
