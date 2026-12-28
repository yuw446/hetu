// Whose hands are on which card while cards are shown to friends (desk/friends/holds.js, my-hold.js, src/friends/holding.js), in real pages. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewOf, setUp } from './showing.js';
import { card, tab, until } from './use.js';

const none = (what, at) =>
  until(
    what,
    () => at.count(),
    (n) => n === 0,
  );

test('a friend sees which card the owner has in their hands, and an AI at work, and they see theirs', async (t) => {
  const w = await setUp(t),
    { page, errors, bar, shot } = w;
  // What friends hold comes from what they're let into, which the desk only draws.
  await page.evaluate(() => {
    const Real = EventSource;
    window.EventSource = class extends Real {
      constructor(url) {
        super(url);
        if (!url.endsWith('/friends/hands')) return;
        const holds = [{ card: 'from', by: 2, name: 'Mira' }];
        this.addEventListener('message', () => setTimeout(() => this.onmessage({ data: JSON.stringify({ holds }) })), {
          once: true,
        });
      }
    };
  });
  await tab(page, 'b').click();
  await card(page, bar).frameLocator('iframe').locator('#n').waitFor();
  await page.waitForTimeout(1500); // Hetu hears that the card ran
  const friend = await previewOf(w, ['from', bar], { colorScheme: 'dark' }),
    on = (name, who) =>
      friend
        .locator('section', { has: friend.locator('h2', { hasText: name }) })
        .locator('.holds.here span', { hasText: who });
  await friend.getByText('You see what Fran does, live').waitFor();
  await card(page, 'from').locator('.holds.here', { hasText: 'Mira' }).waitFor();

  // The keyboard in a custom card, then a press on the slider.
  await card(page, bar).frameLocator('iframe').locator('#more').click();
  await on('Light bar', 'Fran').waitFor();
  assert.equal((await w.agent('card_working', { card: 'from', doing: 'secret plans' })).working, true);
  await on('Fade', 'AI').waitFor();
  assert.ok(!(await friend.content()).includes('secret plans'), 'not what it says it does');
  await shot(friend, 'holds-friend');
  await card(page, 'from').locator('.agent-ring').waitFor({ state: 'attached' });
  await shot(page, 'holds-owner');
  await card(page, 'from').locator('input[type="range"]').first().click();
  await on('Fade', 'Fran').waitFor();
  await none('one card at a time', on('Light bar', 'Fran'));
  await friend.locator('.pointer.told.here').waitFor({ state: 'attached' });
  await friend.emulateMedia({ colorScheme: 'light' });
  await shot(friend, 'holds-both');
  await friend.emulateMedia({ colorScheme: 'dark' });

  // A card that isn't shown is nobody's business.
  await card(page, 'hush').locator('input[type="range"]').first().click();
  await none('nothing of a hidden card', on('Fade', 'Fran'));
  await friend.getByRole('button', { name: 'Try it yourself' }).click();
  await none('a copy is one’s own', friend.locator('.holds.here'));
  await friend.getByRole('button', { name: 'Follow Fran' }).click();
  await on('Fade', 'AI').waitFor();
  await friend.setViewportSize({ width: 390, height: 844 });
  await card(page, 'from').locator('input[type="range"]').first().click();
  await on('Fade', 'Fran').waitFor();
  await shot(friend, 'holds-phone');
  assert.deepEqual(errors, []);
});

test('an agent and a friend have the same line round a card, each in their colour, also with nothing shown live', async (t) => {
  const w = await setUp(t),
    { page, errors, bar, shot } = w;
  await tab(page, 'b').click();
  await card(page, bar).frameLocator('iframe').locator('#n').waitFor();
  assert.equal((await w.agent('card_working', { card: 'from', doing: 'softer steps' })).working, true);
  const ring = card(page, 'from').locator('.agent-ring');
  await ring.locator('.agent-tag').waitFor();
  // The friend's is drawn as the desk draws it, on the card beside.
  await page.evaluate(async (id) => {
    const from = [...document.querySelectorAll('script[src]')].map((x) => x.src).find((x) => x.includes('desk.js')),
      { makeHolds } = await import(new URL('./friends/holds.js', from));
    window.theirs = makeHolds({ paneOf: (x) => document.querySelector(`.pane[data-id="${x}"]`) });
    window.theirs.show([{ card: id, by: 1, name: 'Mira' }]);
  }, bar);
  const line = card(page, bar).locator('.holds.here');
  await line.waitFor();
  const look = (at) =>
      at.evaluate((n) => {
        const s = getComputedStyle(n);
        return [s.borderTopStyle, s.borderTopWidth, s.borderTopLeftRadius, s.top, s.left].join();
      }),
    tag = (at) =>
      at.evaluate((n) => {
        const s = getComputedStyle(n);
        return [s.fontSize, s.fontWeight, s.lineHeight, s.borderTopLeftRadius, s.color].join();
      }),
    colour = (at) => at.evaluate((n) => getComputedStyle(n).borderTopColor);
  assert.equal(await look(ring), await look(line));
  assert.equal(await tag(ring.locator('.agent-tag')), await tag(line.locator('span')));
  assert.notEqual(await colour(ring), await colour(line));
  await page.waitForTimeout(700);
  await shot(page, 'one-focus');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'one-focus-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await card(page, 'from')
    .locator('.pane-bar .title')
    .first()
    .click({ modifiers: ['Shift'], force: true });
  await page.evaluate(() => window.theirs.show([{ card: 'from', by: 1, name: 'Mira' }]));
  await card(page, 'from').locator('.holds.here').waitFor();
  assert.match(await colour(ring), /, 0\)$/, 'one line, not two');
  await shot(page, 'one-focus-both');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  await shot(page, 'one-focus-phone');
  assert.deepEqual(errors, []);
});
