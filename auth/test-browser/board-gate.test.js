// What AIs on the MCP suggest for the boards (agents/board-gate.js), on a desk in a real browser. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const slider = (id, name, y) => ({ id, app: 'slider', name, x: 0, y, w: 288, h: 168 }),
  wave = (id, name, y) => ({ id, app: 'wave', name, x: 480, y, w: 288, h: 168 });

test('an AI’s changes wait in a bar on the desk, and Auto allow lets one AI’s through', async (t) => {
  const d = await openDesk(
    t,
    [
      [
        'first',
        'First',
        {
          panes: [slider('speed', 'Speed', 0), slider('depth', 'Depth', 264), wave('slow', 'Slow wave', 0)],
          cables: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }],
        },
      ],
      ['second', 'Second', { panes: [slider('other', 'Other', 0)], cables: [] }],
    ],
    { ai: 2, passkey: true, scale: 2 },
  );
  const { page } = d,
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await pause(400);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  const bar = page.locator('.gate'),
    apply = bar.getByRole('button', { name: 'Apply' }),
    panes = async (id) => {
      const { boards } = await (await page.request.get(`${d.base}/desk/api/state`)).json();
      return boards.find((b) => b.id === id).layout.panes.length;
    };
  await tab(page, 'first').click();
  await card(page, 'speed').waitFor();

  // Off, as it is at first: a change is made at once.
  await d.agent('board_add_card', { board: 'second', kind: 'slider' });
  assert.equal(await panes('second'), 2);

  const list = page.getByRole('dialog', { name: 'Connected AIs' }),
    look = async () => {
      await page.locator('.who').getByRole('button', { name: /Codex/ }).click();
      await page.getByRole('button', { name: 'All AIs' }).click();
      await list.waitFor();
    };
  await look();
  const ask = list.getByLabel('Ask before AIs change my boards'),
    allow = list.getByLabel('Auto allow board changes');
  assert.equal(await ask.isChecked(), false);
  assert.equal(await allow.first().isVisible(), false);
  await ask.click();
  await allow.first().waitFor();
  await until('it’s on', () => ask.isChecked(), Boolean);
  await shot('1-settings');
  await list.getByRole('button', { name: 'Close' }).click();

  // Changes gather, and the buttons stay where they are.
  const { card: step } = await d.agent('board_add_card', { board: 'first', kind: 'wave' });
  assert.equal(step, 'step1');
  await bar.getByText('suggested 1 change', { exact: false }).waitFor();
  const place = await apply.boundingBox();
  await d.agent('board_cords', {
    board: 'first',
    unplug: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }],
    plug: [{ from: 'depth', out: 'level', to: step, in: 'speed' }],
  });
  await d.agent('board_card_look', { board: 'first', card: 'speed', colour: 'orange' });
  await bar.getByText('suggested 4 changes', { exact: false }).waitFor();
  const now = await apply.boundingBox();
  assert.ok(Math.abs(now.x - place.x) < 1 && Math.abs(now.y - place.y) < 1, 'Apply stays in its place');
  assert.equal(await bar.locator('li').count(), 4);
  assert.equal(await panes('first'), 3);
  await shot('2-suggested');

  // A press right after a new change is for what was there before.
  await d.agent('board_card_look', { board: 'first', card: 'depth', colour: 'violet' });
  await bar.getByText('suggested 5 changes', { exact: false }).waitFor();
  await apply.click();
  assert.equal(await panes('first'), 3, 'too soon');

  // Put away, there's nothing to press by mistake.
  await bar.getByRole('button', { name: 'Put it away for now' }).click();
  assert.equal(await apply.isVisible(), false);
  await shot('3-away');
  await bar.getByRole('button', { name: 'Look at them' }).click();
  await pause(700);
  await apply.click();
  await bar.getByText('made 5 changes', { exact: false }).waitFor();
  await until(
    'the new card is on the open board',
    () => page.locator('.pane').count(),
    (n) => n === 4,
  );
  await shot('4-applied');
  await pause(700);
  await bar.getByRole('button', { name: 'Undo' }).click();
  await until(
    'it’s as it was',
    () => panes('first'),
    (n) => n === 3,
  );

  // One AI is let through, after a check. The other still asks.
  await look();
  await allow.first().click();
  const check = page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ });
  await check.waitFor();
  await shot('5-check');
  await check.click();
  await until('it’s let through', () => allow.first().isChecked(), Boolean);
  await list.getByRole('button', { name: 'Close' }).click();
  const said = [
    await d.agent('board_add_card', { board: 'second', kind: 'slider' }, 0),
    await d.agent('board_add_card', { board: 'second', kind: 'slider' }, 1),
  ];
  assert.equal(said.filter((r) => r.suggested).length, 1);
  assert.equal(await panes('second'), 3);
  // It's for another board, so there's no bar here, only the number at Waiting (all-waits.test.js).
  await page.getByRole('button', { name: 'Waiting for you: 1' }).waitFor();
  assert.equal(await bar.isVisible(), false);
  await tab(page, 'second').click();
  await bar.getByText('suggested 1 change', { exact: false }).waitFor();
  await pause(700);
  await bar.getByRole('button', { name: 'Leave it' }).click();
  await until(
    'the bar is gone',
    () => bar.isVisible(),
    (x) => !x,
  );
  assert.equal(await panes('second'), 3);
  assert.deepEqual(d.errors, []);
});
