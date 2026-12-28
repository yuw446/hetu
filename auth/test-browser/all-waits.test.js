// All that waits for a yes, in one window (desk/agents/all-waits.js), on a desk in a real browser. With SHOTS=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const slider = (id, name, y) => ({ id, app: 'slider', name, x: 0, y, w: 288, h: 168 }),
  wave = (id, name, y) => ({ id, app: 'wave', name, x: 480, y, w: 288, h: 168 }),
  code = (word) => `<main style="font:600 28px system-ui;padding:20px">${word}</main>`;

test('changes to boards and new versions of cards wait in one window', async (t) => {
  const d = await openDesk(
      t,
      [
        ['one', 'Lamplight', { panes: [slider('speed', 'Speed', 0), wave('slow', 'Slow wave', 0)] }],
        ['two', 'Light bar', { panes: [slider('level', 'Level', 0), wave('glow', 'Glow', 0)] }],
        ['three', 'Nothing here', { panes: [slider('last', 'Last', 0)] }],
      ],
      { ai: 2, scale: process.env.SHOTS ? 2 : 1 },
    ),
    { page, agent, errors } = d,
    pause = () => page.waitForTimeout(700),
    shot = async (name) => {
      if (!process.env.SHOTS) return;
      await page.mouse.move(2, 2);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    };
  const panes = async (id) =>
      (await (await page.request.get(`${d.base}/desk/api/state`)).json()).boards.find((b) => b.id === id).layout.panes
        .length,
    way = page.locator('.bar-waits'),
    win = page.locator('dialog.waiting'),
    rows = win.locator('.win-item'),
    bar = page.locator('.gate');
  await tab(page, 'three').click();

  // With nothing in it, it says so.
  await way.click();
  await win.getByText('Nothing waits for you.').waitFor();
  await shot('empty');
  await win.getByRole('button', { name: 'Close', exact: true }).click();

  const made = {};
  for (const [name, x] of [
    ['Dial', 900],
    ['Lamp', 1300],
  ])
    made[name] =
      (await agent('artifact_make', { about: name, name, code: code(`${name} one`), board: 'two', x, y: 0, w: 300, h: 220 })) // prettier-ignore
      .artifact;
  await page.evaluate(async () => {
    const { api } = await import(
      document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
    );
    await api('/desk/api/ais/boards', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) }); // prettier-ignore
  });
  const { card: step } = await agent('board_add_card', { board: 'one', kind: 'wave' });
  await agent('board_cords', { board: 'one', plug: [{ from: 'speed', out: 'level', to: step, in: 'speed' }] });
  await agent('board_card_look', { board: 'one', card: 'speed', colour: 'orange' });
  await agent('board_cords', { board: 'two', plug: [{ from: 'level', out: 'level', to: 'glow', in: 'speed' }] }, 1);
  await agent('artifact_update', { artifact: made.Dial, from_version: 1, code: code('Dial two') });
  await agent('artifact_update', {
    artifact: made.Lamp,
    from_version: 1,
    code: code('Lamp two'),
    hosts: ['api.example.com'],
    reasons: { 'api.example.com': 'Gets the tides' },
  });

  // The number counts them all, and no bar comes up on a board that none of them is for.
  // The cards come after a few seconds, in which tests of theirs would have run (SOON in update-rules.js).
  await until('all three are counted', () => way.getAttribute('aria-label'), (x) => x === 'Waiting for you: 3', 20_000); // prettier-ignore
  assert.equal(await bar.isVisible(), false);
  await shot('bar');
  await way.click();
  await win.getByText('suggested 3 changes to “Lamplight”').waitFor();
  assert.equal(await rows.count(), 3);
  await shot('board');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('board-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // A change that comes just before the press isn't said yes to.
  await agent('board_card_look', { board: 'one', card: 'slow', colour: 'violet' });
  await win.getByText('suggested 4 changes to “Lamplight”').waitFor();
  await win.getByRole('button', { name: 'Apply' }).click();
  assert.equal(await panes('one'), 2, 'too soon');
  await pause();
  await win.getByRole('button', { name: 'Apply' }).click();
  const toast = page.locator('.toast');
  await toast.getByText('4 changes made on “Lamplight”').waitFor();
  assert.equal(await panes('one'), 3);
  // Impatient presses go on ignored, each of them, so the next one isn't said yes to.
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(250);
    await win.locator('.win-foot .card-go').click();
  }
  assert.equal(await rows.count(), 2);

  // The next one is there, and a second press on the same place doesn't answer it.
  await win.getByText('to “Light bar”').waitFor();
  await shot('next');
  await toast.getByRole('button', { name: /^Undo/ }).click();
  await toast.getByText('“Lamplight” is as it was before').waitFor();
  assert.equal(await panes('one'), 2);
  await toast.getByRole('button', { name: 'Close this notice' }).click();

  await rows.filter({ hasText: '2 cards to update' }).click();
  const box = (name) => win.locator('.updates-list li').filter({ hasText: name }).getByRole('checkbox');
  await box('Dial').waitFor();
  assert.deepEqual([await box('Dial').isChecked(), await box('Lamp').isChecked()], [true, false]);
  await shot('cards');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('cards-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // A phone has the list first, then the one that's pressed.
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('phone-board');
  await page.locator('.tab-now').click();
  await shot('phone-boards');
  await page.locator('.tab-foot').filter({ hasText: 'Waiting' }).click();
  await rows.first().waitFor();
  assert.equal(await win.locator('.win-page').isVisible(), false);
  await shot('phone-list');
  await rows.filter({ hasText: 'Light bar' }).click();
  await win.getByRole('button', { name: 'Leave it' }).waitFor();
  await shot('phone-one');
  await win.getByRole('button', { name: 'Back to the list' }).click();
  await rows.filter({ hasText: 'cards to update' }).click();
  await shot('phone-cards');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.setViewportSize({ width: 1024, height: 768 });
  await way.click();
  await win.getByText('to “Light bar”').waitFor();
  await shot('ipad');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.few-turn').click();
  await shot('few');
  await page.locator('.bar-narrow').click();
  await shot('narrow');
  await page.locator('.bar-narrow').click();
  await page.locator('.few-turn').click();
  await way.click();

  // An answer on the board takes it off the list.
  await win.getByRole('button', { name: 'Go to Glow' }).click();
  await win.waitFor({ state: 'detached' });
  await bar.getByText('suggested 1 change').waitFor();
  await shot('on-the-board');
  await pause();
  await bar.getByRole('button', { name: 'Leave it' }).click();
  await until('one is left', () => way.getAttribute('aria-label'), (x) => x === 'Waiting for you: 1'); // prettier-ignore

  // The last answer closes the window.
  await way.click();
  await box('Lamp').click();
  await pause();
  await win.getByRole('button', { name: 'Update 2 cards' }).click();
  await win.waitFor({ state: 'detached' });
  await toast.getByText('2 cards updated').waitFor();
  await until('none waits', () => way.getAttribute('aria-label'), (x) => x === 'Waiting for you'); // prettier-ignore
  assert.deepEqual(errors, []);
});
