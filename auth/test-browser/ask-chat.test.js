// "Ask in chat" on what's wrong (desk/agents/ask-chat.js), and what a chat says of work that went on in a card. PICS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const BREAKS = (n) => `<main class="card-root"><p>Breaks</p></main><script>\n${'\n'.repeat(n)}null.width;</script>`;
const shots = (page) => async (name) => {
  if (!process.env.PICS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.PICS}/${name}.png` });
};
async function make(agent, name, code) {
  const r = await agent('artifact_make', { board: 'own', name, about: name, code, inlets: [], outlets: [] });
  assert.ok(r.card, JSON.stringify(r));
  return r.card;
}

test('a broken card’s button opens its chat with the words ready, and sends nothing', async (t) => {
  const { page, agent } = await openDesk(t, [['own', 'Own', { panes: [], camera: { x: 60, y: 90, scale: 1 } }]], {
      ai: true,
    }),
    shot = shots(page);
  const clock = await make(agent, 'Clock', BREAKS(3)),
    map = await make(agent, 'Map', BREAKS(9));
  await tab(page, 'own').click();
  const ask = card(page, clock).getByRole('button', { name: 'Ask in chat' });
  await ask.waitFor({ timeout: 15_000 });
  await shot('card');
  await ask.click();
  const chat = page.locator('.leaf.talk'),
    field = chat.locator('.talk-write .chat-field');
  await until(
    'the words are in the field',
    () => field.evaluate((n) => n.value),
    (x) => x === 'This card has a problem: TypeError. Tell me what’s wrong, and fix it.',
  );
  assert.equal(await chat.locator('.talk-you').count(), 0, 'nothing is sent');
  await chat.getByText('Your AI answers when it next uses Hetu').waitFor();
  await shot('chat');
  await ask.click();
  assert.equal((await field.evaluate((n) => n.value)).match(/has a problem/g).length, 1, 'a second press adds nothing');

  // From the list: no computer answers here, so there's no board's chat, and all of them are copied. One alone goes to its card.
  await page.locator('.wrong-pill').click();
  const panel = page.locator('.wrong');
  await panel.getByRole('button', { name: 'Copy all' }).waitFor();
  await shot('list');
  await panel.getByRole('button', { name: 'Ask in chat' }).last().click();
  await panel.waitFor({ state: 'hidden' });
  await until(
    'the other card’s chat',
    () => chat.getAttribute('aria-label'),
    (x) => /Map|Clock/.test(x),
  );
  assert.ok(map);
});

test('several go to the board’s chat, and it says what came of work that went on in a card', async (t) => {
  const d = await openWithMac(t, [['own', 'Own', { panes: [], camera: { x: 60, y: 90, scale: 1 } }]], {
      viewport: { width: 1500, height: 1000 },
    }),
    { page, agent, say, use, next } = d,
    shot = shots(page);
  const clock = await make(agent, 'Clock', BREAKS(3));
  await make(agent, 'Map', BREAKS(9));
  await page.reload();
  await tab(page, 'own').click();
  await page.locator('.board-talk').waitFor();
  await until(
    'both broke',
    () => page.locator('.wrong-pill').innerText(),
    (x) => /2/.test(x),
    15_000,
  );
  await page.locator('.wrong-pill').click();
  await shot('list-board');
  await page.locator('.wrong .wrong-all').getByRole('button', { name: 'Ask in chat' }).click();
  const chat = page.locator('.leaf.talk.of-board'),
    field = chat.locator('.talk-write .chat-field');
  await until(
    'the words are in the board’s field',
    () => field.evaluate((n) => n.value),
    (x) => /Clock has a problem: TypeError\./.test(x) && /Map has a problem/.test(x),
  );
  await shot('board-ready');
  await field.press('Enter');
  const job = await next(0);
  assert.match(job.request.words, new RegExp(`\\[\\[card:${clock}\\]\\] has a problem`));
  await say(job, { took: true }, { text: 'I’ll read Clock first.', new: true });
  await use(job, 'card_read', { card: clock });
  await use(job, 'card_suggest', { move_to: clock, found: 'It reads the width of nothing.' });
  await chat.getByText('Went on in').waitFor();
  assert.equal(await chat.getByText('didn’t work').count(), 0, 'reading a broken card is no failure');
  await chat.locator('.talk-handed', { hasText: 'Working on it' }).waitFor();
  await shot('went-on');
  await say(
    job,
    { text: 'Clock read the width of something that isn’t there. I took that line out.', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await chat.getByText('I took that line out').waitFor();
  await shot('came-back');

  // The link leads to the card's own chat.
  const link = chat.locator('.talk-handed .talk-card');
  await link.click();
  await page.locator(`.leaf.talk:not(.of-board)`).waitFor();
  await shot('link');

  // Once more, and the card goes before there's an answer.
  await page.locator('.board-talk').click();
  await field.fill('Make Clock tick');
  await field.press('Enter');
  const second = await next(1);
  await say(second, { took: true }, { text: 'Clock it is.', new: true });
  await use(second, 'card_suggest', { move_to: clock, found: 'It has no hands.' });
  await chat.locator('.talk-handed', { hasText: 'Working on it' }).waitFor();
  const r = await agent('board_remove_card', { board: 'own', card: clock });
  assert.ok(!r.error, JSON.stringify(r));
  await chat.getByText('taken off before the work was done').waitFor({ timeout: 15_000 });
  await shot('card-gone');
  await chat.getByRole('button', { name: 'Ask again' }).click();
  assert.equal(await field.evaluate((n) => n.value), 'Make Clock tick');
});
