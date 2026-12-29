// Planting a wish (agents/wishes.js, planted-panel.js), and what comes of it at its tag, on a desk in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { ADMIN_TOKEN } from './open.js';
import { atRest, card, tab, until } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', name: 'Slow wave', x: 480, y: 0, w: 288, h: 168 },
  ],
  cables: [{ from: 'speed', out: 'level', to: 'wave', in: 'speed' }],
};

/** Claude Code finds that a wish takes a new card, and the owner lets it: ends in the card's own chat. n: the run at the wish. */
async function makeIt(page, { use, say, next }, n = 0) {
  const job = await next(n),
    panel = page.locator('.of-spot');
  await use(job, 'card_read');
  await use(job, 'card_suggest', { new_card: { name: 'Something', why: 'Nothing here does this.' } });
  await say(job, { text: 'It takes a new card.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const make = panel.getByRole('button', { name: 'Create card' });
  await make.waitFor();
  await page.waitForTimeout(800);
  await make.click();
  await panel.waitFor({ state: 'detached' });
  return next(n + 1);
}
const plantAt = async (page, words) => {
  const spot = await atRest(card(page, 'speed'));
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Add a work order here' }).click();
  const panel = page.locator('.wish-panel');
  await panel.locator('textarea').fill(words);
  await page.waitForTimeout(700);
  await panel.getByRole('button', { name: 'Start now' }).click();
  await page.locator('.of-spot').getByText(words).waitFor();
};

test('a planted wish is answered at its tag: Apply, Undo, and the bin takes it off', async (t) => {
  const { page, say, use, next, errors } = await openWithMac(t, [['first', 'First', { ...LAYOUT, cables: [] }]]);
  await page.reload();
  await tab(page, 'first').click();
  await card(page, 'wave').waitFor();
  await plantAt(page, 'I want to set the speed by hand');
  const tag = page.locator('.wish'),
    panel = page.locator('.of-spot'),
    cords = () => page.locator('.cord').count();
  await tag.getByText('In progress').waitFor();
  assert.equal(await page.locator('.pane').count(), 2, 'no card came');
  const job = await next(0);
  await use(job, 'card_read');
  await use(job, 'card_suggest', {
    board: [{ tool: 'board_cords', args: { plug: [{ from: 'speed', out: 'level', to: 'wave', in: 'speed' }] } }],
  });
  await say(job, { text: 'Your slider can do it.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await tag.getByText('Suggestion ready').waitFor();
  await panel.getByRole('button', { name: 'Decline' }).waitFor();
  assert.equal(await cords(), 0);
  await panel.getByRole('button', { name: 'Close' }).click();
  await panel.waitFor({ state: 'detached' });
  await tag.click();
  await page.waitForTimeout(900);
  await panel.getByRole('button', { name: 'Apply' }).click();
  await tag.getByText('Done').waitFor();
  await until('the cord', cords, (n) => n === 1);
  await panel.getByRole('button', { name: 'Undo' }).click();
  await until('no cord', cords, (n) => n === 0);
  const off = panel.getByRole('button', { name: 'Remove work order' });
  await off.click();
  await off.click();
  await tag.waitFor({ state: 'detached' });
  await panel.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('a tag keeps its size when the board is zoomed, and shows on an upright cord', async (t) => {
  const tall = structuredClone(LAYOUT);
  Object.assign(tall.panes[1], { x: 0, y: 560 });
  const { page, next } = await openWithMac(t, [['first', 'First', tall]]);
  await page.reload();
  await tab(page, 'first').click();
  const box = await atRest(page.locator('.cord').first());
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Add a work order here' }).click();
  await page.locator('.wish-panel textarea').fill('Slower');
  await page.waitForTimeout(700);
  await page.locator('.wish-panel').getByRole('button', { name: 'Start now' }).click();
  await next(0);
  await page.locator('.of-spot').getByRole('button', { name: 'Close' }).click();
  const tag = page.locator('.wish.cord-beside'),
    high = async () => Math.round((await tag.boundingBox()).height);
  await until(
    'it can be seen',
    () => tag.evaluate((x) => getComputedStyle(x).opacity),
    (o) => o === '1',
  );
  assert.equal(await high(), 28);
  await page.mouse.move(700, 600);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 20);
  await page.keyboard.up('Control');
  await page.waitForTimeout(500);
  assert.equal(await high(), 28);
});

test('an agent’s wish waits for Go ahead, with its words over the talk after that', async (t) => {
  const { page, base, next, jobs, errors } = await openWithMac(t, [['first', 'First', LAYOUT]]);
  const r = await fetch(`${base}/admin/desk`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      tool: 'wish_plant',
      args: { board: 'first', words: 'A Scope would show the wave', place: { x: 100, y: 400 } },
      from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: `c-${'ab'.repeat(8)}` },
    }),
  });
  assert.equal(r.status, 200);
  await page.reload();
  await tab(page, 'first').click();
  await page.locator('.wish.theirs').click();
  const panel = page.locator('.of-spot'),
    go = page.locator('.order-open').getByRole('button', { name: 'Start', exact: true });
  await go.waitFor();
  assert.equal(jobs.length, 0);
  await page.waitForTimeout(700);
  await go.click();
  await next(0);
  await panel.getByText('A Scope would show the wave').waitFor();
  await panel.locator('.chat-field').waitFor();
  assert.deepEqual(errors, []);
});

test('a wish that takes a new card puts a new card there, opens its chat, and shows Claude Code at work', async (t) => {
  const { page, say, use, next, errors } = await openWithMac(t, [['first', 'First', LAYOUT]], { scale: 2 }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  await page.reload();
  await tab(page, 'first').click();
  await card(page, 'wave').waitFor();
  const spot = await atRest(card(page, 'speed'));
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Add a work order here' }).click();
  const panel = page.locator('.wish-panel'),
    make = panel.getByRole('button', { name: 'Start now' });
  await make.waitFor();
  assert.match(await panel.innerText(), /Claude Code on Fran’s Mac/);
  await make.click();
  await page.waitForTimeout(100);
  assert.equal(await panel.locator('.said').innerText(), '', 'a press in the first moment does nothing');
  await page.waitForTimeout(600);
  await make.click();
  await panel.getByText('Write something first.').waitFor();
  await panel.locator('textarea').fill('A frame rate limiter for a 24 fps old movie look');
  await shot('1-wish');
  await make.click();
  const job = await makeIt(page, { use, say, next });
  const chat = page.locator('.pane .leaf.talk:not(.leaving)');
  await chat.getByText('A frame rate limiter for a 24 fps old movie look').waitFor();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.wish').count(), 0, 'no tag is left: it’s in the chat');
  assert.equal(await page.locator('.pane').count(), 3);
  await say(
    job,
    { took: true },
    {
      text: 'You’d like a card that lets through 24 pictures a second. I’ll read how cards are made first.',
      new: true,
    },
  );
  await use(job, 'card_read', { docs: 'start' });
  await chat.getByText('Read how cards are made, Your first card').waitFor();
  await use(job, 'card_read');
  await use(job, 'card_read', { card: 'speed' });
  await use(job, 'card_read', { card: 'wave' });
  await shot('2-at-work');
  await use(job, 'card_suggest', {
    code: '<div class="card-root"><p class="card-big">24</p><p class="card-empty">pictures a second</p></div>',
    name: 'Frame rate',
    hosts: ['api.example.com'],
    reasons: { 'api.example.com': 'Asks it for the frame rate' },
    about: 'Lets through 24 pictures a second',
    changes: 'It lets through 24 pictures a second.',
  });
  await say(
    job,
    { text: 'It’s ready to look at. Plug a video card into it.', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await chat.getByText('It’s ready to look at.').waitFor();
  await page.locator('.talk-next').getByRole('button', { name: '2 cards' }).click();
  await page.locator('.talk-next').getByText('It read 2 cards on this board: Speed, Slow wave.').waitFor();
  await shot('3-ready');
  const take = page.getByRole('button', { name: /^Use (it|the new version)$/ }).first();
  await page.waitForTimeout(700); // it rests for a moment after it's drawn
  await take.click();
  await until(
    'the card has its name',
    () => page.locator('.pane-bar').allInnerTexts(),
    (x) => x.some((b) => b.includes('Frame rate')),
  );
  const opens = page.getByRole('button', { name: 'Open it here' });
  if (await opens.count()) await opens.click();
  await page.waitForTimeout(1500);
  await shot('5-asks');
  await page.locator('.to-access').first().click();
  await page
    .locator('.v-changes, .a-part, .leaf')
    .getByText(/written after reading 2 cards on this board/)
    .first()
    .waitFor();
  await shot('4-used');
  assert.deepEqual(errors, []);
});

/** Two cards with a long cord between them, and wish(words): a wish made on that cord now. */
async function onCord(t) {
  const LONG = structuredClone(LAYOUT);
  Object.assign(LONG.panes[1], { x: 0, y: 720 });
  const { page, say, use, next, errors } = await openWithMac(t, [['first', 'First', LONG]], { scale: 2 }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(process.env.PICTURES, `cord-${name}.png`) });
    },
    cords = () => page.locator('.cord').count();
  await page.reload();
  await tab(page, 'first').click();
  await card(page, 'wave').waitFor();
  const wish = async (words) => {
    const box = await atRest(page.locator('.cord').first());
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.locator('.ctx .ctx-item', { hasText: 'Add a work order here' }).click();
    const panel = page.locator('.wish-panel');
    await panel.getByText(/^Once started/).waitFor();
    await panel.locator('textarea').fill(words);
    await shot('1-wish');
    await page.waitForTimeout(700);
    await panel.getByRole('button', { name: 'Start now' }).click();
    const job = await makeIt(page, { use, say, next });
    await page.locator('.pane .leaf.talk:not(.leaving)').getByText(words).waitFor();
    return job;
  };
  return { page, use, next, wish, shot, cords, past: page.locator('.pane.past'), errors };
}

test('a card wished for on a cord starts plugged in there, and stays there with its first code', async (t) => {
  const { page, use, wish, shot, cords, past, errors } = await onCord(t);
  const job = await wish('Slower and softer');
  await until('two cords', cords, (n) => n === 2);
  await past.waitFor();
  await shot('2-plugged-in');
  await use(job, 'card_read');
  const got = await use(job, 'card_suggest', {
    code: '<main class="card-root"><p class="card-big">Softer</p></main>',
    name: 'Softer',
    changes: 'It makes it softer.',
    inlets: [{ name: 'level', type: 'number' }],
    outlets: [{ name: 'soft', type: 'number' }],
  });
  assert.match(JSON.stringify(got), /Hetu plugs it into the cord/);
  const take = page.getByRole('button', { name: /^Use (it|the new version)$/ }).first();
  await take.waitFor();
  await page.waitForTimeout(700);
  await take.click();
  await until(
    'it’s in use',
    () => past.count(),
    (n) => n === 0,
  );
  assert.equal(await cords(), 2);
  const opens = page.getByRole('button', { name: 'Open it here' });
  if (await opens.count()) await opens.click();
  await shot('4-used');
  assert.deepEqual(errors, []);
});

test('closing the new card leaves the cord as it was, and one undo brings both back', async (t) => {
  const { page, wish, shot, cords, past, errors } = await onCord(t);
  await wish('Slower and softer');
  await past.waitFor();
  // Closed again: the old cord is back, and one undo brings the card and its two cords.
  await past
    .getByRole('button', { name: /^Close/ })
    .first()
    .click();
  await until('one cord', cords, (n) => n === 1);
  await page.waitForTimeout(400);
  await shot('3-closed');
  await page.keyboard.press('ControlOrMeta+z');
  await until('two cords again', cords, (n) => n === 2);
  await past.waitFor();
  assert.deepEqual(errors, []);
});

test('a wish that waits goes to Claude Code from its tag', async (t) => {
  const { page, base, next } = await openWithMac(t, [['first', 'First', LAYOUT]]);
  await page.request.post(`${base}/desk/api/wishes`, {
    headers: { origin: base },
    data: { board: 'first', place: { x: 100, y: 400 }, text: 'A moon clock' },
  });
  await page.reload();
  await tab(page, 'first').click();
  await page.locator('.wish', { hasText: 'A moon clock' }).click();
  const panel = page.locator('.order-open');
  await panel.getByRole('button', { name: 'Edit the text' }).click();
  await panel.getByLabel('What should be done').fill('A moon clock, small');
  await panel.getByRole('button', { name: 'Save' }).click();
  await panel.locator('.wish-text', { hasText: 'A moon clock, small' }).waitFor();
  await page.waitForTimeout(700);
  await panel.getByRole('button', { name: 'Start', exact: true }).click();
  await page.locator('.of-spot').getByText('A moon clock, small').waitFor();
  assert.match((await next(0)).request.words, /A moon clock, small/);
  assert.equal(await page.locator('.wish').count(), 1);
});

test('in Safe mode a wish waits, and says why', async (t) => {
  const { page } = await openWithMac(t, [['first', 'First', LAYOUT]]);
  await page.goto(new URL('/?safe', page.url()).href);
  await tab(page, 'first').click();
  const spot = await atRest(card(page, 'speed'));
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Add a work order here' }).click();
  await page.getByText('Safe mode is on, so nothing new begins here now.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Add', exact: true }).count(), 1, 'planted, it waits');
});
