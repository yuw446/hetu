// What they write in a prompt stays there while the server is slow (agents/ask-saves.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const SLOW = 1500;

for (const [app, field] of [
  ['ai', '.ai-ask'],
  ['paint', 'textarea'],
])
  test(`a prompt changed after a run stays, and the next run uses it, when saves are slow (${app})`, async (t) => {
    const id = 'p-aaaaaaaaaaaa',
      { page, base, errors } = await openDesk(t, [
        ['own', 'Own', { panes: [{ id, app, x: 0, y: 0, w: 800, h: 500 }] }],
      ]),
      sent = [];
    await tab(page, 'own').click();
    const ask = card(page, id).locator(field).first(),
      go = card(page, id).locator('.card-bar .card-go').last();
    await ask.waitFor();
    await ask.fill('the first prompt');
    await go.click();
    await until(
      'saved',
      async () => (await (await page.request.get(`${base}/desk/api/ai?board=own`)).json()).cards[0]?.ask,
      (x) => x === 'the first prompt',
    );
    await page.waitForTimeout(500);

    // Saves arrive late, and so does what the server said before them.
    await page.route('**/desk/api/ai**', async (r) => {
      const q = r.request();
      if (q.method() === 'PUT') {
        sent.push(q.postDataJSON().ask);
        await new Promise((x) => setTimeout(x, SLOW));
        return r.continue();
      }
      if (q.method() !== 'GET' || !new URL(q.url()).pathname.endsWith('/ai')) return r.continue();
      const said = await r.fetch();
      await new Promise((x) => setTimeout(x, SLOW));
      return r.fulfill({ response: said });
    });
    await ask.fill('the second prompt');
    await until(
      'saving by itself, when they press Run',
      () => sent.length,
      (n) => n === 1,
    );
    await go.click();
    for (const end = Date.now() + 4 * SLOW; Date.now() < end; await page.waitForTimeout(50))
      assert.equal(await ask.inputValue(), 'the second prompt');
    assert.ok(sent.length > 1 && sent.every((x) => x === 'the second prompt'), JSON.stringify(sent));
    assert.deepEqual(errors, []);
  });
