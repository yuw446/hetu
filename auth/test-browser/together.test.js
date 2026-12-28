// New versions of two cards that go together (src/agents/together.js, desk/custom/goes-with.js), in a real browser with a pretend Hetu client: one press uses both, one Undo takes both back.
// With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

const main = '<main class="card-root"><p id="s"></p></main>',
  says = (words) => `${main}<script>document.getElementById("s").textContent = "${words}"</script>`;

/** They're one row of "Update all", used by the Apply that holds both, and its Undo takes them back with the rest. */
async function inList({ d, page, one, two, shows, shot }) {
  const clock = await d.agent('artifact_make', {
    ...{ about: 'Clock', name: 'Clock', board: 'first', code: says('Clock, old'), at: { x: 960, y: 0 } },
  });
  await page.evaluate(async () => {
    const { api } = await import(
      document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
    );
    await api('/desk/api/ais/boards', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) }); // prettier-ignore
  });
  await shows(clock.card, 'Clock, old');
  const bar = page.locator('.news-bar').filter({ hasText: 'have an update' });
  assert.equal(await bar.isVisible(), false, 'one press does it, so there is no list');
  const next = { artifact: clock.artifact, from_version: 1, code: says('Clock, new') },
    r = await d.agent('artifact_update', next);
  assert.equal(r.suggested, true, JSON.stringify(r));
  await bar.getByText('3 cards have an update').waitFor();
  await bar.getByRole('button', { name: 'Update all…' }).click();
  const win = page.locator('dialog.waiting .win-page'),
    row = win.locator('li').filter({ hasText: 'Go together' });
  await row.waitFor();
  assert.equal(await win.locator('li').count(), 2);
  assert.match(await row.innerText(), /Channels and Lamplight screen|Lamplight screen and Channels/);
  assert.equal(await row.getByRole('checkbox').isChecked(), false, 'what an AI handed out has a tick of its own');
  await row.getByText('An AI divided up this work.').waitFor();
  await shot('1-window');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('1-window-dark');
  await page.setViewportSize({ width: 390, height: 780 });
  await shot('1-window-phone');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await row.getByRole('checkbox').click();
  await page.waitForTimeout(700); // a press just after the window filled doesn’t count
  await win.getByRole('button', { name: 'Update 3 cards' }).click();
  const toast = page.locator('.toast');
  await toast.getByText('3 cards updated').waitFor();
  await shot('2-done');
  await shows(one, 'Channels, new');
  await shows(two, 'Lamplight screen, new');
  await shows(clock.card, 'Clock, new');
  await toast.getByRole('button', { name: /^Undo/ }).click();
  await toast.getByText('3 cards back as before').waitFor();
  await shows(one, 'Channels, old');
  await shows(two, 'Lamplight screen, old');
  await shows(clock.card, 'Clock, old');
}

for (const [size, dark] of [
  ['wide', false],
  ['narrow', true],
  ['phone', true],
  ['list', false], // in "Update all", beside another card
])
  test(`two cards that need each other say so, and one press uses both (${size})`, async (t) => {
    const d = await openWithMac(t, [['first', 'Neotype Lab', { panes: [], cables: [] }]], { scale: 2 }),
      { page, say, use, next } = d,
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    const shot = async (name, what = page) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await what.screenshot({ path: path.join(process.env.PICTURES, `together-${size}-${name}.png`) });
    };
    const make = async (name, x) => {
      const r = await d.agent('artifact_make', {
        ...{ about: name, name, board: 'first', code: says(`${name}, old`), at: { x, y: 0 } },
        ...(size === 'narrow' ? { size: { w: 240, h: 320 } } : {}),
      });
      assert.ok(r.card, JSON.stringify(r));
      return r.card;
    };
    const one = await make('Channels', 0),
      two = await make('Lamplight screen', 480),
      over = { done: true, tokens: { in: 1, out: 1 } };
    await page.reload();
    await tab(page, 'first').click();
    const shows = (id, words) => card(page, id).frameLocator('iframe').getByText(words).waitFor(),
      asks = (id) => card(page, id).locator('.made-asks');
    await shows(one, 'Channels, old');
    await shows(two, 'Lamplight screen, old');
    await page.locator('.board-talk').click();
    const panel = page.locator('.board-panel'),
      field = panel.locator('.chat-field');
    await field.fill('Let the mouse wave show on the screen');
    await field.press('Enter');
    const job = await next(0);
    await say(job, { took: true });
    await use(job, 'card_read');
    const give = await use(job, 'card_suggest', {
      give: [
        { card: one, part: 'Give out the wave.' },
        { card: two, part: 'Draw what comes in.' },
      ],
      why: 'Both need new code.',
    });
    assert.ok(!give.result.isError, give.result.content[0].text);
    await say(job, { text: 'Two cards would change.', new: true }, over);
    const start = panel.getByRole('button', { name: 'Start', exact: true });
    await start.waitFor();
    await page.waitForTimeout(700);
    await start.click();
    const jobs = [await next(1), await next(2)].sort((a) => (a.request.words.includes('Give out the wave') ? -1 : 1));
    const half = async (job, name, changes) => {
      await say(job, { took: true });
      await use(job, 'card_read');
      const r = await use(job, 'card_suggest', { code: says(`${name}, new`), changes });
      assert.ok(!r.result.isError, r.result.content[0].text);
      await say(job, { text: 'Ready.', new: true }, over);
    };
    await say(jobs[1], { took: true });
    await half(jobs[0], 'Channels', 'It gives out the mouse’s wave.');
    await asks(one).getByText('It goes with “Lamplight screen”, where Claude is still at work.').waitFor();
    await asks(one).getByRole('button', { name: 'Use only this' }).waitFor();
    assert.equal(await asks(one).locator('.video-start').count(), 0, 'no button asks to take half of it');
    await shot('1-half');
    await half(jobs[1], 'Lamplight screen', 'It draws the wave that comes in.');
    const last = await next(3);
    await say(last, { took: true });
    await asks(one).getByText('Claude is checking that they fit.').waitFor();
    await say(last, { text: 'Both are ready. They go in together.', new: true }, over);
    const both = asks(one).getByRole('button', { name: 'Use both' });
    await both.waitFor();
    await asks(two).getByRole('button', { name: 'Use both' }).waitFor();
    await panel.getByText('Claude Code suggested 2 changes').waitFor();
    if (size === 'list') {
      await inList({ d, page, one, two, shows, shot });
      return assert.deepEqual(errors, []);
    }
    await panel.getByRole('button', { name: 'Apply', exact: true }).scrollIntoViewIfNeeded();
    if (size === 'phone') {
      await shot('2-chat');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(500);
      await shot('2-phone-chat');
      await page
        .locator('.board-panel')
        .getByRole('button', { name: /^Close/ })
        .first()
        .click();
      await page.waitForTimeout(500);
    }
    await shot('2-both');
    if (size === 'narrow') await shot('2-card', card(page, one));
    await page.waitForTimeout(700);
    await both.click();
    await shows(one, 'Channels, new');
    await shows(two, 'Lamplight screen, new');
    const toast = page.locator('.toast');
    await toast.getByText('2 new versions in use').waitFor();
    await shot('3-used');
    await toast.getByRole('button', { name: /^Undo/ }).click();
    await shows(one, 'Channels, old');
    await shows(two, 'Lamplight screen, old');
    await toast.getByText('Back to the versions from before').waitFor();
    await shot('4-undone');
    assert.deepEqual(errors, []);
  });
