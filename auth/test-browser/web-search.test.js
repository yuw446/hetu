// The Web search card (desk/cards/source.js), a Semantic card's Web search (desk/agents/ai-search.js) and who may search (desk/settings/web-rows.js), as someone uses them.
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ME, openDesk } from './open.js';
import { tab } from './use.js';
import { keysSecret, makeKeys } from '../src/people/keys.js';

const search = (id, x, more = {}) => ({ id, app: 'source', from: 'search', x, y: 0, w: 408, h: 336, ...more }),
  semantic = (id, x) => ({ id, app: 'ai', x, y: 384, w: 480, h: 384 });
const PANES = [
  search('p-asks', 0, { words: 'new bridges in Boston' }),
  search('p-new', 432),
  semantic('a-free', 0),
  semantic('a-fed', 504),
];
const CABLES = [{ from: 'a-free', out: 'text', to: 'a-fed', in: 'text' }];
const GUEST = 'guest@example.com';

/** A key as Settings would keep it, without asking the service or the person for a check. */
async function addKey(dir) {
  const db = new DatabaseSync(path.join(dir, 'auth.db'), { timeout: 5000 });
  const keys = makeKeys({ db, secret: keysSecret(dir), send: async () => ({ status: 200, headers: {}, body: '{}' }) });
  const r = await keys.add(ME, { service: 'brave', key: 'brave-key-123456' });
  db.close();
  assert.equal(r.status, 200, JSON.stringify(r));
}

test('searching the web waits for a yes, and an AI fed by another card gets none', async (t) => {
  let dir;
  const env = (base, at) => ((dir = at), { SIGNIN_EMAILS: `${ME},${GUEST}` });
  const { page, base, errors } = await openDesk(t, [['one', 'Board', { panes: PANES, cables: CABLES }]], { env });
  const card = (id) => page.locator(`.pane[data-id="${id}"]`),
    about = async (id) =>
      (await (await page.request.get(`${base}/desk/api/ai?board=one`)).json()).cards?.find((c) => c.card === id);
  await tab(page, 'one').click();
  const asks = card('p-asks').locator('.source-asks').filter({ hasText: 'May Hetu search' });
  await asks.waitFor();
  assert.match(await asks.innerText(), /new bridges in Boston/);
  await card('p-new').getByText('Add a Brave Search key in Settings first.').waitFor();
  assert.equal(await card('p-new').getByRole('button', { name: 'Add a key' }).isVisible(), true);

  await addKey(dir);
  await page.reload();
  await asks.waitFor();
  await page.waitForTimeout(700); // a question that has only just come takes no press
  await asks.getByRole('button', { name: 'Allow' }).click();
  await asks.waitFor({ state: 'hidden' });
  assert.equal((await about('p-asks')).allowed, true);

  const free = card('a-free').locator('.ai-seek'),
    fed = card('a-fed').locator('.ai-seek');
  await free.waitFor();
  await page.waitForTimeout(700);
  await card('a-free').getByRole('textbox').first().fill('What’s new about bridges?');
  await free.click();
  await card('a-free').getByText('Its AI may search the web.').waitFor();
  assert.equal(await free.getAttribute('aria-pressed'), 'true');
  assert.equal((await about('a-free')).search.on, true);
  await fed.click();
  await card('a-fed').getByText('It can’t search while').waitFor();
  assert.equal(await fed.getAttribute('aria-pressed'), 'false');

  await page.goto(`${base}/?settings=sites`);
  const who = page.locator('.web-rows');
  await who.getByText('of 1,000 searches this month').waitFor();
  await page.waitForTimeout(900); // a page that opened from a link takes no press for its first 600 ms
  await who.getByRole('radio', { name: 'Their own key' }).or(who.getByText('Their own key')).first().click();
  await page.waitForTimeout(400);
  const web = await (await page.request.get(`${base}/desk/api/web`)).json();
  assert.deepEqual(web.people, [{ email: GUEST, way: 'own', month: 0 }]);
  assert.deepEqual(errors, []);
});
