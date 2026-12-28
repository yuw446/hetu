// "Make it now" on a wish (agents/wishes.js), on a desk in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', name: 'Slow wave', x: 480, y: 0, w: 288, h: 168 },
  ],
  cables: [{ from: 'speed', out: 'level', to: 'wave', in: 'speed' }],
};

test('Make it now puts a new card there, opens its chat, and shows Claude Code at work', async (t) => {
  const { page, say, use, next, errors } = await openWithMac(t, [['first', 'First', LAYOUT]], { scale: 2 }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  await page.reload();
  await tab(page, 'first').click();
  await card(page, 'wave').waitFor();
  const spot = await card(page, 'speed').boundingBox();
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Wish for a card here' }).click();
  const panel = page.locator('.wish-panel'),
    make = panel.getByRole('button', { name: 'Make it now' });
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
  const chat = page.locator('.leaf.talk:not(.leaving)');
  await chat.getByText('A frame rate limiter for a 24 fps old movie look').waitFor();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.wish').count(), 0, 'no tag is left: it’s in the chat');
  assert.equal(await page.locator('.pane').count(), 3);
  const job = await next(0);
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
  const { page, use, next, errors } = await openWithMac(t, [['first', 'First', LONG]], { scale: 2 }),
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
    const box = await page.locator('.cord').first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.locator('.ctx .ctx-item', { hasText: 'Make a wish here' }).click();
    const panel = page.locator('.wish-panel');
    await panel.getByText(/in a new card in this cord/).waitFor();
    await panel.locator('textarea').fill(words);
    await shot('1-wish');
    await page.waitForTimeout(700);
    await panel.getByRole('button', { name: 'Make it now' }).click();
    await page.locator('.leaf.talk:not(.leaving)').getByText(words).waitFor();
  };
  return { page, use, next, wish, shot, cords, past: page.locator('.pane.past'), errors };
}

test('a card wished for on a cord starts plugged in there, and stays there with its first code', async (t) => {
  const { page, use, next, wish, shot, cords, past, errors } = await onCord(t);
  await wish('Slower and softer');
  await until('two cords', cords, (n) => n === 2);
  await past.waitFor();
  await shot('2-plugged-in');
  const job = await next(0);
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

test('a wish can be left for later, and made from its tag', async (t) => {
  const { page, next } = await openWithMac(t, [['first', 'First', LAYOUT]]);
  await page.reload();
  await tab(page, 'first').click();
  const spot = await card(page, 'speed').boundingBox();
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Wish for a card here' }).click();
  const panel = page.locator('.wish-panel');
  await panel.locator('textarea').fill('A moon clock');
  await panel.getByRole('button', { name: 'Leave it for later' }).click();
  await page.locator('.wish', { hasText: 'A moon clock' }).click();
  await panel.locator('textarea').fill('A moon clock, small');
  await page.waitForTimeout(700);
  await panel.getByRole('button', { name: 'Make it now' }).click();
  await page.locator('.leaf.talk').getByText('A moon clock, small').waitFor();
  assert.match((await next(0)).request.words, /A moon clock, small/);
  assert.equal(await page.locator('.wish').count(), 0);
});

test('in Safe mode a wish waits, and says why', async (t) => {
  const { page } = await openWithMac(t, [['first', 'First', LAYOUT]]);
  await page.goto(new URL('/?safe', page.url()).href);
  await tab(page, 'first').click();
  const spot = await card(page, 'speed').boundingBox();
  await page.mouse.click(spot.x + 60, spot.y + spot.height + 120, { button: 'right' });
  await page.locator('.ctx .ctx-item', { hasText: 'Wish for a card here' }).click();
  await page.getByText('Safe mode is on, so nothing new is made here now.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Make it now' }).count(), 0);
});
