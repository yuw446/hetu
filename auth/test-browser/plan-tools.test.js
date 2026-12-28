// Claude Code on a person's computer uses a card (src/agents/by-words.js): the yes that names it, what the card says before a run, and a run with a pretend one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const { SHOTS: shots } = process.env;
const shot = (page, name) =>
  shots ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${name}.png` })) : null;
const BOARD = {
  camera: { x: 40, y: 90, scale: 0.85 },
  panes: [
    { id: 'r', app: 'records', title: 'Pantry', x: 0, y: 0, w: 408, h: 360 },
    { id: 'a', app: 'ai', title: 'What can I cook?', x: 504, y: 0, w: 408, h: 408 },
    { id: 'slim', app: 'ai', title: 'Narrow', x: 984, y: 0, w: 240, h: 408 },
  ],
  cables: ['a', 'slim'].map((to) => ({ from: 'r', out: 'agent', to, in: 'tools' })),
};

test('Claude Code on a computer gets a yes for a card, says what goes where, and uses it in a run', async (t) => {
  const d = await openWithMac(t, [['pantry', 'Pantry', BOARD]], {
      env: () => ({ ANTHROPIC_API_KEY: 'not-a-key' }),
      viewport: { width: 1470, height: 900 },
    }),
    { page } = d;
  const mac = await d.back([{ engine: 'model', id: 'claude-opus', name: 'Claude Opus', sees: true }]);
  await page.reload();
  await tab(page, 'pantry').click();
  await page.waitForTimeout(800);
  const { computers } = await (await page.request.get(`${d.base}/desk/api/computers`)).json();
  for (const row of ['Rice, 2 kg', 'Two eggs', 'Spring onions']) {
    await card(page, 'r').locator('input:visible').first().fill(row);
    await page.keyboard.press('Enter');
  }
  for (const id of ['a', 'slim']) {
    const c = card(page, id);
    if (!(await c.locator('.card-more:visible').count())) await c.locator('.ai-mind').first().click();
    await c.locator('select[aria-label="Who answers"]:visible').selectOption('client');
    await c.locator('select[aria-label="Model"]:visible').selectOption(`${computers[0].id}/claude-opus`);
    await c.locator('.ai-ask').fill('Say what I can cook with what’s in the pantry.');
    await page.waitForTimeout(2500); // what the yes stands for is asked anew once the board is saved
    await c.locator('.ai-mind').first().click();
    await c.locator('.ai-tools button, .ai-kit button').first().click();
    const pop = page.locator('.tool-wait', { hasText: 'goes to Anthropic, through that computer' });
    await pop.waitFor();
    if (id === 'a') await shot(page, '1-yes');
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: /^Let .* use it$/ }).click();
    await until(
      'the card says what goes where',
      () => c.locator('.ai-looks').allInnerTexts(),
      (x) => /what its tool gives out to Anthropic, through your computer/.test(x.join(' ')),
    );
  }
  assert.equal(
    await card(page, 'a').locator('.ai-need[role=status]:visible').count(),
    0,
    'nothing is wrong, so no notice',
  );
  assert.match(
    (await card(page, 'a').locator('.ai-looks').allInnerTexts()).join(' '),
    /only when you start it, and up to 10/,
  );
  await shot(page, '2-prompt');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, '3-dark');
  await card(page, 'a').locator('.card-pick button').first().click();
  await shot(page, '3-dark-yes');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'light' });
  // Connected agents' own yes on the same card still has its tick.
  await card(page, 'r').hover();
  await card(page, 'r').locator('.agent-point').press('Enter');
  await shot(page, '3-agents');
  await page.keyboard.press('Escape');
  await card(page, 'a').getByRole('button', { name: /^Run/ }).first().click();
  const one = await mac.next(0),
    bits = one.request.messages[0].content.match(/<use-([0-9a-f]{32})>/)[1];
  await mac.say(one, { took: true });
  await mac.say(
    one,
    { text: 'I’ll look. <use' },
    { text: `-${bits}>[{"card":"card1_records","inputs":{}}]</use-${bits}>` },
  );
  await page.waitForTimeout(300);
  assert.doesNotMatch(await card(page, 'a').innerText(), /<use/);
  await mac.say(one, { done: true, tokens: { in: 1, out: 1 } });
  const two = await mac.next(1);
  assert.match(two.request.messages[0].content, /<from_card-/);
  await shot(page, '4-using');
  await mac.say(
    two,
    { took: true },
    { text: 'Rice with nothing, for now.' },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await until(
    'the answer is there',
    () => card(page, 'a').innerText(),
    (x) => /Rice with nothing/.test(x),
  );
  await shot(page, '5-answer');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForTimeout(1200);
  await shot(page, '6-phone');
  await card(page, 'r').locator('.agent-point').press('Enter');
  await page.locator('button', { hasText: 'can use this card' }).first().click();
  await page.locator('.tool-wait', { hasText: 'goes to Anthropic, through that computer' }).waitFor();
  await shot(page, '7-phone-yes');
  assert.deepEqual(d.errors, []);
});
