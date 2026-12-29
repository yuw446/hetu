// Comments on a work order that waits (agents/open-order.js), on a desk in a real browser with a pretend Hetu client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithMac } from './mac.js';
import { ADMIN_TOKEN } from './open.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', name: 'Slow wave', x: 480, y: 0, w: 288, h: 168 },
  ],
  cables: [],
};

test('Add leaves it open: comments come under it, also while it’s being looked at, and Start takes them along', async (t) => {
  const { page, base, next, jobs, errors } = await openWithMac(t, [['first', 'First', LAYOUT]]);
  const agent = async (tool, args) => {
    const r = await fetch(`${base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        tool,
        args,
        from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: `c-${'ab'.repeat(8)}` },
      }),
    });
    assert.equal(r.status, 200, tool);
    return r.json();
  };
  await page.reload();
  await tab(page, 'first').click();
  const box = await card(page, 'speed').boundingBox();
  await page.mouse.click(box.x + 60, box.y + box.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Add a work order here' }).click();
  await page.locator('.wish-panel textarea').fill('Set the speed by hand');
  await page.locator('.wish-panel').getByRole('button', { name: 'Add', exact: true }).click();
  const tag = page.locator('.wish'),
    panel = page.locator('.order-open'),
    notes = panel.locator('.order-notes li'),
    field = panel.getByLabel('Add a comment', { exact: true });
  await tag.click();
  await field.fill('With the slider');
  await field.press('Enter');
  await notes.getByText('With the slider').waitFor();
  assert.equal(await field.inputValue(), '');
  await field.fill('Half a thought');
  const { wishes } = await agent('pending_messages', {});
  await agent('wish_comment', { wish: wishes[0].wish, words: 'One <b>cord</b> does it.' });
  await notes.getByText('One <b>cord</b> does it.').waitFor({ timeout: 20_000 });
  assert.equal(await field.inputValue(), 'Half a thought', 'what’s being written stays');
  await until(
    'the tag counts them',
    () => tag.locator('small').innerText(),
    (n) => n.trim() === '2',
  );
  assert.equal(jobs.length, 0, 'nothing began');
  const start = panel.getByRole('button', { name: 'Start', exact: true });
  await page.waitForTimeout(700);
  await start.click();
  await panel.getByText('Send your comment first, or clear it.').waitFor();
  await field.fill('');
  await notes.first().hover();
  await notes.first().getByRole('button', { name: 'Remove this comment' }).click();
  await until(
    'one is left',
    () => notes.count(),
    (n) => n === 1,
  );
  await start.click();
  assert.match((await next(0)).request.words, /"an_ai_wrote":\s*"One <b>cord<\/b> does it\."/);
  await panel.waitFor({ state: 'detached' });
  await page.locator('.of-spot .order-before summary', { hasText: '1 comment' }).click();
  await page.locator('.of-spot .order-notes').getByText('One <b>cord</b> does it.').waitFor();
  assert.deepEqual(errors, []);
});
