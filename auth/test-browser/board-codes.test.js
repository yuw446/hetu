// One Apply for the new code of two cards, a cord and the settings (src/agents/board-codes.js), in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

const main = '<main class="card-root"><p id="s"></p></main>',
  ROOM = `${main}<script>hetu.ready.then((k) => { k ||= { from: 19, to: 22 }; document.getElementById("s").textContent = "Lit " + k.from + " to " + k.to; hetu.save(k); })</script>`,
  ROOM2 = `${main}<script>document.getElementById("s").textContent = "Follows its cord"; hetu.on("start", () => {});</script>`,
  TIMES = `${main}<script>hetu.ready.then((k) => { k ||= { start: 18, end: 21 }; document.getElementById("s").textContent = k.start + " to " + k.end; hetu.save(k); })</script>`,
  TIMES2 = TIMES.replace('hetu.save(k);', 'hetu.save(k); hetu.send("start", k.start);');

for (const [size, dark] of [
  ['wide', false],
  ['phone', true],
])
  test(`one Apply uses the code of both cards, and one Undo takes it back (${size})`, async (t) => {
    const d = await openWithMac(t, [['first', 'Evening', { panes: [], cables: [] }]], { scale: 2 }),
      { page, say, use, next } = d,
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    const shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `codes-${size}-${name}.png`) });
    };
    const make = async (name, code, x) => {
      const r = await d.agent('artifact_make', { about: name, name, board: 'first', code, at: { x, y: 0 } });
      assert.ok(r.card, JSON.stringify(r));
      return r.card;
    };
    const room = await make('Room', ROOM, 0),
      times = await make('Evening times', TIMES, 480),
      over = { done: true, tokens: { in: 1, out: 1 } };
    await page.reload();
    await tab(page, 'first').click();
    const shows = (id, words) => card(page, id).frameLocator('iframe').getByText(words).waitFor();
    await shows(room, 'Lit 19 to 22');
    await shows(times, '18 to 21');
    await page.waitForTimeout(2500); // both have saved
    await page.locator('.board-talk').click();
    const panel = page.locator('.board-panel'),
      field = panel.locator('.chat-field');
    await field.fill('Let the room go by the evening times');
    await field.press('Enter');
    const job = await next(0);
    await say(job, { took: true });
    await use(job, 'card_read');
    const give = await use(job, 'card_suggest', {
      give: [
        { card: room, part: 'Follow the start that comes in, and keep no times.' },
        { card: times, part: 'Give out the start.' },
      ],
      why: 'Both need new code.',
    });
    assert.ok(!give.result.isError, give.result.content[0].text);
    await say(job, { text: 'Two cards would change.', new: true }, over);
    const start = panel.getByRole('button', { name: 'Start', exact: true });
    await start.waitFor();
    await page.waitForTimeout(700);
    await start.click();
    for (const job of [await next(1), await next(2)]) {
      const mine = job.request.words.includes('keep no times');
      await say(job, { took: true });
      await use(job, 'card_read');
      const r = await use(job, 'card_suggest', {
        code: mine ? ROOM2 : TIMES2,
        ...(mine
          ? { inlets: [{ name: 'start', type: 'number' }], changes: 'It follows the start that comes in.' }
          : { outlets: [{ name: 'start', type: 'number' }], changes: 'It gives out when the evening starts.' }),
      });
      assert.ok(!r.result.isError, r.result.content[0].text);
      await say(job, { text: 'Ready.', new: true }, over);
    }
    const last = await next(3);
    await say(last, { took: true });
    await use(last, 'card_read');
    const got = await use(last, 'card_suggest', {
      board: [{ tool: 'board_cords', args: { plug: [{ from: times, out: 'start', to: room, in: 'start' }] } }],
      settings: [{ from: room, to: times, names: { from: 'start', to: 'end' } }],
      why: 'So the room goes by one set of times.',
    });
    assert.ok(!got.result.isError, got.result.content[0].text);
    await say(last, { text: 'The room goes by Evening times now, with the times you had set.', new: true }, over);
    const asks = panel.getByRole('region', { name: 'Suggested changes to the board' }),
      apply = asks.getByRole('button', { name: 'Apply', exact: true });
    await apply.waitFor();
    await asks.getByText('Claude Code suggested 4 changes').waitFor();
    assert.equal(await asks.getByRole('button', { name: 'See the code' }).count(), 2);
    if (size === 'phone') await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    await asks.getByText('Claude Code suggested 4 changes').scrollIntoViewIfNeeded();
    await shot('1-top');
    await apply.scrollIntoViewIfNeeded();
    await asks.getByRole('button', { name: 'See the code' }).first().scrollIntoViewIfNeeded();
    await shot('2-codes');
    await apply.scrollIntoViewIfNeeded();
    if (size === 'wide') {
      // Looked at first, and closed again: Apply is still there.
      await asks.getByRole('button', { name: 'See the code' }).first().click();
      await asks.getByText('is open in the editor').waitFor();
      assert.equal(await asks.getByText('New code for').count(), 2, 'its line stays');
      await shot('2-look');
      const code = page.locator('.pane:has(.cm-editor), .pane:has-text("Claude suggests 1 change")').first();
      await code
        .getByRole('button', { name: /^Close/ })
        .first()
        .click();
      await apply.waitFor();
    }
    await page.waitForTimeout(700);
    await apply.click();
    await panel.getByText('Made 4 changes').waitFor();
    await shows(room, 'Follows its cord');
    await shows(times, '19 to 22');
    await panel.getByText('Made 4 changes').click();
    await shot('3-done');
    await panel.getByRole('button', { name: 'Put this away. It stays in the conversation' }).click();
    await panel.locator('.talk-past', { hasText: 'Made 4 changes' }).waitFor();
    assert.equal(await panel.locator('.talk-ends').count(), 0);
    await shot('4-put-away');
    await panel.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await shows(room, 'Lit 19 to 22');
    await shows(times, '18 to 21');
    assert.deepEqual(errors, []);
  });
