// Changes from a computer without internet, on the desk: the button that says some wait, and the window that brings them in (desk/boards/came-back-window.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab } from './use.js';

const PC = 'pc-0123abcd',
  card = { id: 'p-a', app: 'ai', title: 'Haiku' },
  answer = { kind: 'answer', card: { id: 'p-b', app: 'ai', title: 'Rain' }, was: 'old drops', now: 'new drops' },
  json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The desk with a set that waits. asked: what the window sent. */
async function waits(t) {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]]),
    asked = [];
  let there = true,
    now = 'a haiku on trains';
  const list = () => ({
    boards: [{ id: 'own', name: 'Own', what: [{ kind: 'ask', card, was: 'a haiku', now }, answer], notes: [] }],
    runs: 1,
    notes: [],
    mark: now,
  });
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch(),
      back = there ? [{ computer: PC, name: 'My Mac', board: 'own', at: Date.now(), sum: 'abc' }] : [];
    await route.fulfill({ response: r, json: { ...(await r.json()), back } });
  });
  await page.route(`**/desk/api/computers/${PC}/back/own`, (route) => {
    const q = route.request(),
      mark = q.postDataJSON()?.mark;
    if (q.method() === 'GET') return route.fulfill(json(list()));
    asked.push([q.method(), mark]);
    if (q.method() === 'POST' && mark !== now)
      return route.fulfill(json({ error: 'Something changed since. Look again.', ...list() }, 409));
    there = false;
    return route.fulfill(json(q.method() === 'POST' ? list() : {}));
  });
  await page.reload();
  await tab(page, 'own').click();
  return { page, errors, asked, newer: (words) => (now = words) };
}

test('changes from a computer are shown whole, and Bring in counts for just that list', async (t) => {
  const { page, errors, asked, newer } = await waits(t);
  await page.getByRole('button', { name: 'Changes from My Mac' }).click();
  const box = page.getByRole('dialog', { name: 'Changes from My Mac' });
  await box.getByText('a haiku on trains').waitFor();
  await box.getByText('1 past run', { exact: true }).waitFor();
  await box.getByText('New answer').waitFor();
  await box.getByText('old drops').waitFor();
  newer('a haiku \u202Eon boats');
  await page.waitForTimeout(700); // a press right after the list came doesn't count
  await box.getByRole('button', { name: 'Bring in' }).click();
  await box.getByText('Look again.').waitFor();
  await box.getByText('a haiku on boats').waitFor(); // without what turns writing around
  await page.waitForTimeout(700);
  await box.getByRole('button', { name: 'Bring in' }).click();
  await box.getByText('Brought in.').waitFor();
  assert.deepEqual(asked, [
    ['POST', 'a haiku on trains'],
    ['POST', 'a haiku \u202Eon boats'],
  ]);
  await Promise.all([page.waitForEvent('load'), box.getByRole('button', { name: 'Close' }).last().click()]);
  await tab(page, 'own').waitFor();
  assert.equal(await page.locator('.came-back:visible').count(), 0);
  assert.deepEqual(errors, []);
});

test('changes left out are gone from the bar, and nothing is brought in', async (t) => {
  const { page, errors, asked } = await waits(t);
  await page.getByRole('button', { name: 'Changes from My Mac' }).click();
  const box = page.getByRole('dialog', { name: 'Changes from My Mac' });
  await box.getByText('a haiku on trains').waitFor();
  await box.getByRole('button', { name: 'Leave out' }).click();
  await box.getByText('Left out.').waitFor();
  assert.deepEqual(asked, [['DELETE', 'abc']]);
  await box.getByRole('button', { name: 'Close' }).last().click();
  assert.equal(await page.locator('.came-back:visible').count(), 0);
  assert.deepEqual(errors, []);
});
