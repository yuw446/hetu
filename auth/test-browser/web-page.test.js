// The Web page card (desk/cards/source.js), as someone uses it who doesn't own this Hetu: what an AI put there waits for their yes, and what changed shows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ME, openDesk } from './open.js';
import { tab } from './use.js';
import { sourceKey } from '../desk/cards/source-rules.js';

const URL_ = 'https://nowhere.invalid.example.com/news?from=hetu';
const web = (id, x, more = {}, w = 408) => ({ id, app: 'source', from: 'web', x, y: 0, w, h: 336, ...more });
export const PANES = [
  web('p-asks', 0, { url: URL_ }),
  web('p-new', 432),
  web('p-news', 864, { url: 'https://example.com/' }),
  web('p-thin', 1296, { url: URL_ }, 240),
];
const ANSWER = JSON.stringify({
  source: 'web',
  url: 'https://example.com/',
  title: 'Town news',
  lines: ['a'],
  cut: false,
});
export const seed = (db) => {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_web_pages (email TEXT NOT NULL, card TEXT NOT NULL, url TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_sources (email TEXT NOT NULL, card TEXT NOT NULL, what TEXT NOT NULL, doc TEXT NOT NULL, news TEXT NOT NULL DEFAULT '',
      checked_at INTEGER NOT NULL, changed_at INTEGER NOT NULL, PRIMARY KEY (email, card))`);
  db.prepare('INSERT INTO desk_web_pages VALUES (?, ?, ?, 1)').run(ME, 'p-news', 'https://example.com/');
  db.prepare('INSERT INTO desk_sources VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    ME,
    'p-news',
    sourceKey(PANES[2]),
    ANSWER,
    '- New: The bridge opens on Monday\n- New: Library closed for a week from 4 January\n- Gone: Market moved to the square',
    Date.now() - 60_000,
    Date.now() - 7200_000,
  );
};
export const env = () => ({ OWNER_EMAILS: 'owner@example.com' });

test('a page an AI put there waits for a yes, one typed here doesn’t', async (t) => {
  const { page, base, errors } = await openDesk(t, [['one', 'Board', { panes: PANES }]], { seed, env });
  const card = (id) => page.locator(`.pane[data-id="${id}"]`),
    asks = card('p-asks').locator('[data-asks]'),
    allowed = async (id) => {
      const r = await (await page.request.get(`${base}/desk/api/ai?board=one`)).json();
      return r.cards?.find((c) => c.card === id)?.allowed;
    };
  await tab(page, 'one').click();
  await asks.waitFor();
  assert.equal(await asks.locator('.source-address').textContent(), URL_, 'the whole address');
  assert.equal(await card('p-asks').getByRole('button', { name: 'Check now' }).isDisabled(), true);
  assert.equal(await card('p-news').locator('[data-asks]').isHidden(), true);
  assert.match(await card('p-news').innerText(), /Town news/);
  await page.waitForTimeout(700); // a question that has only just come takes no press
  await asks.getByRole('button', { name: 'Allow' }).click();
  await asks.waitFor({ state: 'hidden' });
  await card('p-asks').locator('.card-said.bad, .bad').first().waitFor();
  assert.equal(await allowed('p-asks'), true);
  // For a moment the old line is there beside the new one.
  await card('p-asks')
    .locator('.card-empty')
    .filter({ hasText: /try the site’s feed \(RSS\), or another page/ })
    .waitFor();

  const field = card('p-new').getByRole('textbox');
  await field.fill('localhost');
  await field.press('Enter');
  assert.match(await card('p-new').innerText(), /Paste the address of a public page/);
  await field.fill('nowhere.example.com/a');
  await field.press('Enter');
  await card('p-new').getByText('can’t be reached').waitFor();
  assert.equal(await field.inputValue(), 'https://nowhere.example.com/a');
  assert.equal(await allowed('p-new'), true);
  assert.deepEqual(errors, []);
});
