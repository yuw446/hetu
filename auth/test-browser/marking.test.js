// The camera in a card's chat, and marking up the picture before it's sent (agents/marking.js). There's no file service here, so the picture stops at the upload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, tab, until } from './use.js';

const WAVE = ['waves', 'Waves', { panes: [{ id: 'wave', app: 'wave', x: 0, y: 0, w: 384, h: 240 }] }];

test('a card’s picture is taken in its chat, marked up, and goes into the message', async (t) => {
  const { page, base, errors } = await openDesk(t, [WAVE]);
  const sent = [];
  await page.route('**/desk/api/files**', (route) => {
    sent.push(route.request().postData() || '');
    return route.fulfill({ status: 503, json: { error: 'Not here.' } });
  });
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), notes: true } });
  });
  await page.goto(base);
  await tab(page, 'waves').click();
  await card(page, 'wave').locator('[data-act="talk"]').first().click();
  const chat = page.locator('.leaf.talk'),
    box = page.locator('dialog.marking'),
    picture = box.locator('canvas'),
    undo = box.getByRole('button', { name: 'Undo' }),
    red = () =>
      picture.evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 215 && d[i + 1] < 60 && d[i + 2] < 70) n++;
        return n;
      });
  await chat.getByRole('button', { name: 'Add to the message' }).click();
  await page.getByRole('menuitem', { name: 'Picture of this card, to mark up' }).click();
  await box.waitFor();
  assert.equal(await red(), 0);
  assert.ok(await undo.isDisabled());
  const r = await picture.boundingBox(),
    at = (x, y) => ({ x: r.x + r.width * x, y: r.y + r.height * y });
  let before = 0;
  for (const name of ['Pen', 'Arrow', 'Box']) {
    await box.getByRole('button', { name }).click();
    await drag(page, at(0.2, 0.2), at(0.6, 0.6));
    const now = await red();
    assert.ok(now > before, `${name} left no mark`);
    before = now;
  }
  await box.getByRole('button', { name: 'Words' }).click();
  await page.mouse.click(at(0.1, 0.8).x, at(0.1, 0.8).y);
  await page.keyboard.type('too thin');
  await page.keyboard.press('Enter');
  assert.ok((await red()) > before, 'the words aren’t there');
  await undo.click();
  assert.equal(await red(), before);

  await page.keyboard.press('Escape'); // it asks, since there are marks
  await page.locator('dialog.sure').getByRole('button', { name: 'Go back' }).click();
  await box.getByRole('button', { name: 'Attach' }).click();
  await box.waitFor({ state: 'detached' });
  await until(
    'it’s on its way',
    () => sent.length,
    (n) => n > 0,
  );
  assert.deepEqual(errors, []);
});
