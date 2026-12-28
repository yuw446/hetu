// The panel of a board (desk/agents/board-panel.js): its chat, with X-ray's pointing, numbers, map, tour and “This card”. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const slider = (id, y, value) => ({ id, app: 'slider', name: 'Slider', value, x: 0, y, w: 288, h: 168 });
const LAYOUT = {
  panes: [
    slider('up', 0, 0.7),
    { id: 'wave', app: 'wave', name: 'Wave', x: 400, y: 0, w: 288, h: 216 },
    slider('low', 264, 0.2),
  ],
  cables: [{ from: 'up', out: 'level', to: 'wave', in: 'speed' }],
};
const ASKS = 'Let the lower number card set the wave’s speed instead of the upper one.';
const open = async (t, how = {}) => {
  const d = await openWithMac(t, how.boards ?? [['first', 'Try the board’s chat', LAYOUT]], {
      scale: 2,
      passkey: true,
      ...how,
    }),
    { page } = d,
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.reload();
  if (!how.viewport) {
    await tab(page, 'first').click();
    await page.locator('.board-talk').waitFor();
  }
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  return { ...d, errors, shot, panel: page.locator('.board-panel'), field: page.locator('.board-panel .chat-field') };
};
/** The number on a card, wherever it stands. */
const numbers = (page) => page.locator('.xray-marks .xray-n, .pane-bar > .xray-n').allTextContents();

test('one button, and the answer numbers the cards while the board can be used', async (t) => {
  const { page, say, use, next, errors, shot, panel, field } = await open(t);
  assert.equal(await page.locator('.board-xray:visible').count(), 0, 'X-ray has no button of its own beside it');
  await page.locator('.board-talk').click();
  await field.fill(ASKS);
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  const read = JSON.parse((await use(job, 'card_read')).result.content[0].text);
  assert.equal(read.cards.find((c) => c.card === 'low').at.y, 264, 'it knows which one is lower');
  await use(job, 'card_suggest', {
    board: [
      {
        tool: 'board_cords',
        args: {
          unplug: [{ from: 'up', out: 'level', to: 'wave', in: 'speed' }],
          plug: [{ from: 'low', out: 'level', to: 'wave', in: 'speed' }],
        },
      },
    ],
    why: 'The lower one then sets it alone.',
  });
  await say(
    job,
    {
      text: '[[card:low]] would set the speed of [[card:wave]] in place of [[card:up]], which then sets nothing. Apply it below.',
      new: true,
    },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await panel.getByText('which then sets nothing').waitFor();
  await until(
    'the cards are numbered',
    () => numbers(page),
    (n) => n.length === 3,
  );
  assert.deepEqual(await panel.locator('.notes-view .talk-card > .xray-n').allTextContents(), ['1', '2', '3']);
  assert.equal(await page.locator('.pane.away').count(), 0, 'the board doesn’t fade');
  await shot('1-suggested');
  // A name under the mouse points at its card.
  await panel.locator('.notes-view .talk-card').nth(1).hover();
  await until(
    'it points at Wave',
    () => card(page, 'wave').getAttribute('class'),
    (c) => /xray-now/.test(c),
  );
  // The board works as ever: a card can be chosen, and the tab with it stays closed.
  await page.locator('[data-act="aim"]').click();
  assert.equal(await page.locator('body.xray-holds').count(), 1);
  await card(page, 'up').click({ position: { x: 140, y: 60 } });
  await until(
    'it’s in the message',
    () => field.evaluate((n) => n.value),
    (v) => v === 'Slider ',
  );
  await shot('2-pointing');
  await card(page, 'up').click({ position: { x: 140, y: 60 } });
  await until(
    'and out of it',
    () => field.evaluate((n) => n.value),
    (v) => v === '',
  );
  await card(page, 'low').click({ position: { x: 140, y: 60 } });
  await field.press('End');
  await field.pressSequentially('is what?');
  await field.press('Enter');
  const second = await next(1);
  assert.match(JSON.stringify(second.request), /\[\[card:low\]\] is what\?/);
  await field.press('Escape');
  assert.equal(await page.locator('body.xray-holds').count(), 0, 'Escape stops the pointing first');
  assert.equal(await panel.count(), 1);
  assert.deepEqual(errors, []);
});

test('the map, the tour, This card and the menu are in it', async (t) => {
  const { page, errors, shot, panel, field } = await open(t);
  await page.locator('.board-talk').click();
  await field.waitFor();
  await panel.getByRole('tab', { name: 'This card' }).click();
  await panel.getByText('Press a card to see what it does').waitFor();
  await card(page, 'wave').click({ position: { x: 140, y: 80 } });
  await panel.locator('.xmap-side').getByText('Wave').first().waitFor();
  assert.equal(await field.evaluate((n) => n.value), '', 'a card that’s looked at doesn’t go into the message');
  await shot('3-this-card');
  await panel.getByRole('tab', { name: 'Chat' }).click();
  await panel.locator('[data-act="tour"]').click();
  await page.getByText('1 of 3').waitFor();
  await shot('4-tour');
  await page.getByRole('button', { name: 'Tell me more' }).click();
  assert.match(await field.evaluate((n) => n.value), /^What does Slider do here/);
  await field.press('Escape');
  assert.equal(await page.locator('.xray-tour').count(), 0);
  await panel.locator('[data-act="map"]').click();
  await page.locator('.xmap').waitFor();
  await shot('5-map');
  await field.press('Escape');
  assert.equal(await page.locator('.xmap:not(.fading)').count(), 0);
  await panel.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'What it’s told' }).click();
  await panel.getByText('These are the words Hetu comes with').waitFor();
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(await panel.count(), 0);
  assert.equal(await page.locator('body.xraying').count(), 0);
  assert.deepEqual(errors, []);
});

test('“Explain it” in a card’s menu asks there', async (t) => {
  const { page, errors, field } = await open(t);
  await card(page, 'wave').locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Explain it' }).click();
  await until(
    'the question is ready',
    () => field.evaluate((n) => n.value),
    (v) => v === 'What does Wave do, and how do I use it?',
  );
  assert.deepEqual(errors, []);
});

test('the walkthrough stands under the board and its map, and each stop comes into the room above it', async (t) => {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 820, height: 1180 },
  ]) {
    const { page, shot, panel } = await open(t, { viewport: size });
    const wide = size.width > 1000 ? 'wide' : 'tablet';
    await tab(page, 'first').click();
    await page.locator('.board-talk').click();
    await panel.locator('[data-act="tour"]').click();
    const strip = page.locator('.xray-tour');
    await strip.waitFor();
    const at = (s) => page.locator(s).evaluate((n) => n.getBoundingClientRect().toJSON());
    await page.waitForTimeout(900);
    const s = await at('.xray-tour'),
      p = await at('.board-panel'),
      stage = await at('.stage');
    assert.equal(s.bottom, size.height);
    assert.equal(s.right, p.left);
    assert.equal(s.left, stage.left);
    assert.equal(stage.bottom, s.top);
    assert.equal(await panel.locator('.xray-tour').count(), 0);
    const now = await card(page, 'up').evaluate((n) => n.getBoundingClientRect().toJSON());
    assert.ok(now.top >= stage.top && now.bottom <= s.top && now.right <= p.left, JSON.stringify(now));
    await shot(`8-${wide}-tour`);
    await panel.locator('[data-act="map"]').click();
    await page.locator('.xmap').waitFor();
    assert.equal((await at('.xmap')).bottom, s.top);
    await strip.getByRole('button', { name: 'Next' }).click();
    assert.equal((await at('.xray-tour')).top, s.top, 'it keeps its height');
    const bar = await at('.xmap > .zoom');
    assert.ok(bar.bottom < s.top && s.top - bar.bottom < 40, 'the map’s zoom bar stands right over it');
    await shot(`8-${wide}-map`);
    await panel.locator('[data-act="tour"]').click();
    await until(
      'the room is back',
      () => at('.xmap'),
      (x) => x.bottom === size.height,
    );
  }
});

test('its bar fits on a tablet held upright', async (t) => {
  const { page, shot, panel, field } = await open(t, { viewport: { width: 820, height: 1180 } });
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  await field.waitFor();
  const bar = await panel.locator('.xray-bar').evaluate((x) => [x.scrollWidth, x.clientWidth]);
  assert.ok(bar[0] <= bar[1], `${bar}`);
  await shot('6-tablet');
});

const NOTE = (id) => ({ id, app: 'note', piece: 'a'.repeat(16), title: 'Plan', x: 0, y: 528, w: 288, h: 216 });
test('a control is ringed, what’s linked goes along once, and another AI has a talk of its own there', async (t) => {
  const { page, say, next, errors, shot, panel, field } = await open(t, {
    boards: [
      [
        'first',
        'Try the board’s chat',
        {
          ...LAYOUT,
          panes: [
            ...LAYOUT.panes,
            NOTE('plan'),
            { id: 'osc', app: 'osc', name: 'Osc', x: 400, y: 264, w: 288, h: 480 },
          ],
        },
      ],
      ['other', 'Studio plans', { panes: [NOTE('plan2')], cables: [] }],
    ],
  });
  await page.route('**/desk/api/xray?board=*', async (r) => {
    const res = await r.fetch(),
      j = await res.json();
    j.minds.find((m) => m.model === 'claude-sonnet-5-6' && !m.looks).ready = true;
    await r.fulfill({ response: res, json: j });
  });
  await page.locator('.board-talk').click();
  const who = panel.getByRole('button', { name: 'Who answers in this chat' }),
    menu = page.locator('.ctx:not(.fading)');
  await panel.locator('.talk-set[title="Claude Code on Fran’s Mac"]').waitFor(); // unless another is chosen
  // What's linked to the card in the message: seen first, beside "Open it up" at the right.
  await page.locator('[data-act="aim"]').click();
  await card(page, 'plan').click({ position: { x: 140, y: 120 } });
  await page.locator('[data-act="aim"]').click();
  await field.press('End');
  await field.pressSequentially('is where else?');
  const add = panel.getByRole('button', { name: 'Add what’s linked' });
  await add.waitFor();
  const [b, f] = [await add.boundingBox(), await field.boundingBox()];
  assert.ok(f.x + f.width - b.x - b.width < 32, 'at the right');
  await add.click();
  await panel.locator('.xray-along').getByText('Studio plans').waitFor();
  await shot('6-linked');
  await field.press('Enter');
  const job = await next(0);
  assert.match(job.request.words, /Studio plans/);
  assert.match(job.request.words, /"controls_and_displays"/);
  assert.equal(await panel.locator('.xray-along').isVisible(), false, 'for one message');
  await panel.getByText('With what’s linked').waitFor();
  await say(job, { took: true });
  await say(
    job,
    { text: 'Turn [[control:osc/at-bend]] on [[card:osc]].', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await panel.getByText('Turn').waitFor();
  await until(
    'the card has both numbers from afar',
    () => numbers(page),
    (n) => n.join() === '1, 2',
  );
  await panel.getByRole('button', { name: 'Show Bend in Osc, 1' }).click();
  await until(
    'up close the control has a ring and number of its own',
    () => numbers(page),
    (n) => n.length === 2,
  );
  await shot('7-ringed');
  // Another AI, and the way back.
  const choose = async () => {
    await who.click();
    await menu.getByRole('menuitem', { name: 'Another AI' }).click();
    await shot('8-choosing');
    await menu.getByRole('menuitemradio', { name: 'Claude Sonnet 5.6' }).click();
  };
  await choose();
  const other = page.locator('.xray:not(.board-panel)');
  await other.getByRole('tab', { name: 'Chat' }).waitFor();
  assert.equal(await panel.count(), 0);
  assert.equal(await page.locator('.board-xray:visible').count(), 0, 'still one button');
  await shot('8-another');
  await other.getByText('Paid by use.').waitFor();
  await other.getByRole('button', { name: 'Who reads this board' }).click();
  await shot('8-another-menu');
  await menu.getByRole('menuitemradio', { name: 'Claude Code' }).click();
  await panel.waitFor();
  assert.equal(await other.count(), 0);
  await choose();
  await other.waitFor();
  await page.locator('.board-talk').click();
  await until(
    'its button closes it',
    () => other.count(),
    (n) => n === 0,
  );
  await page.locator('.board-talk').click();
  await panel.waitFor();
  assert.deepEqual(errors, []);
});
