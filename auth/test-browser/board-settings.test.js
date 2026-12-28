// Settings that go from one card to another with a suggestion for the board (src/custom/made-moves.js), in a real browser. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

for (const [size, dark] of [
  ['wide', false],
  ['phone', true],
])
  test(`settings go to the other card with Apply, and it shows them (${size})`, async (t) => {
    const d = await openWithMac(t, [['first', 'Evening', { panes: [], cables: [] }]], { scale: 2 }),
      { page, say, use, next } = d;
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    const shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `settings-${size}-${name}.png`) });
    };
    const make = async (name, code, x, more = {}) => {
      const r = await d.agent('artifact_make', { about: name, name, board: 'first', code, at: { x, y: 0 }, ...more });
      assert.ok(r.card, JSON.stringify(r));
      return r.card;
    };
    const room = await make(
        'Room',
        '<main class="card-root"><p>Room</p></main><script>hetu.ready.then((k) => k || hetu.save({ from: 19, to: 22, lamp: "warm white", days: ["Mon", "Tue", "Fri"] }))</script>',
        0,
      ),
      times = await make(
        'Evening times',
        '<main class="card-root"><p id="s"></p></main><script>hetu.ready.then((k) => { k ||= { start: 18, end: 22, days: ["Sun"] }; document.getElementById("s").textContent = `${k.start} to ${k.end}`; hetu.save(k); })</script>',
        480,
        { outlets: [{ name: 'on', type: 'number' }] },
      );
    // A card after it that asks a site: what it gets could leave Hetu there.
    await make('Porch light', '<main class="card-root"><p>Porch light</p></main>', 960, {
      hosts: ['api.example.com'],
      reasons: { 'api.example.com': 'Asks it when to light up' },
      inlets: [{ name: 'level', type: 'number' }],
      cords: [{ from: times, out: 'on', to: 'this', in: 'level' }],
    });
    await page.reload();
    await tab(page, 'first').click();
    const shows = (id) => card(page, id).frameLocator('iframe').locator('p');
    await page.waitForTimeout(4000); // both have saved
    await card(page, room).locator('[data-act="talk"]').click();
    const chat = page.locator('.talk'),
      field = chat.locator('.chat-field');
    await field.fill('Keep the times in Evening times only');
    await field.press('Enter');
    const job = await next(0);
    await say(job, { took: true });
    await use(job, 'card_read', {});
    await use(job, 'card_read', { board: true });
    const code = await use(job, 'card_suggest', {
      code: '<main class="card-root"><p>Room</p></main><script>hetu.save({ seen: true })</script>',
      changes: 'It keeps no times of its own.',
      why: 'Evening times keeps them.',
    });
    assert.ok(!code.result.isError, code.result.content[0].text);
    const got = await use(job, 'card_suggest', {
      settings: [{ from: room, to: times, names: { from: 'start', to: 'end', days: 'days' } }],
      why: 'So the times you set stay as they are.',
    });
    assert.ok(!got.result.isError, got.result.content[0].text);
    await say(
      job,
      { text: 'Room follows Evening times now, and your times go along.', new: true },
      { done: true, tokens: { in: 1, out: 1 } },
    );
    const asks = page.getByRole('region', { name: 'Suggested changes to the board' });
    await asks.waitFor();
    await chat.getByText('your times go along').waitFor();
    if (size === 'phone') await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    await asks.getByText('Not used any more: “lamp”').scrollIntoViewIfNeeded();
    await shot('1-waits');
    const takes = chat.getByRole('button', { name: 'Use it', exact: true });
    await takes.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await takes.click();
    const apply = asks.getByRole('button', { name: 'Apply', exact: true });
    await apply.waitFor();
    await page.waitForTimeout(3000); // the new code has saved over what the old one kept
    await apply.scrollIntoViewIfNeeded();
    await asks.getByText('a list of 3').click();
    await asks.getByText('["Mon","Tue","Fri"]').waitFor();
    await shot('2-apply');
    await asks.getByText('could send these out, by way of').waitFor();
    await page.waitForTimeout(700);
    await apply.click();
    await chat.getByText('Made 1 change').waitFor();
    if (size === 'wide') {
      await shows(times).getByText('19 to 22').waitFor();
      await chat.getByText('Made 1 change').click();
      await shot('3-done');
      await chat.getByRole('button', { name: 'Undo', exact: true }).last().click();
      await shows(times).getByText('18 to 22').waitFor();
    }
    assert.deepEqual(d.errors ?? [], []);
  });
