// The fields of a prompt on Semantic and Picture cards, and how those cards are arranged (desk/agents/fields.js, field-setup.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS, // a folder for pictures, when someone wants to look
  DARK = process.env.DARK;
const ASK = 'Write a {{tone}} note of {{words}} words to {{for}} about what came in. {{list}}',
  ANSWER = `Dear Mia,

The market opens at six and the best of it is gone by nine. Bring small change, a bag of your own, and shoes that can get wet.

- **Mornings** are for fish and greens.
- **Afternoons** are for tea, and for sitting by the canal.

Most people are glad to be asked about what they sell.`;
const FIELDS = [
  { name: 'tone', kind: 'choice', options: ['plain', 'warm', 'dry'], value: 'warm' },
  { name: 'words', kind: 'slider', low: 50, high: 400, step: 10, value: 120 },
  { name: 'for', kind: 'line', value: 'Mia' },
  { name: 'list', kind: 'switch', on: 'End with a list.', off: '' },
];
const at = (id, x, y, w, h, more = {}) => ({ id, app: 'ai', x, y, w, h, ...more });
const prompts = async (page, base, asks) => {
  for (const [id, ask] of Object.entries(asks)) {
    const r = await page.request.put(`${base}/desk/api/ai/cards/${id}`, { headers: { origin: base }, data: { ask } });
    assert.ok(r.ok(), `${r.status()} ${await r.text()}`);
  }
};
const answered = (page) =>
  page.route('**/desk/api/ai?*', async (r) => {
    const said = await r.fetch(),
      all = await said.json();
    for (const c of all.cards || [])
      if (!c.card.startsWith('draw')) Object.assign(c, { answer: ANSWER, answeredAt: Date.now() });
    await r.fulfill({ response: said, json: all });
  });

test('fields fill in the prompt, are kept, and are set up in a popup', async (t) => {
  const { page, base, errors, saved } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 40, y: 60, scale: PICS ? 0.6 : 0.8 },
          panes: [
            at('wide', 0, 0, 800, 480, { fields: FIELDS }),
            at('slim', 860, 0, 320, 480, { fields: FIELDS, folded: true }),
            at('top', 1440, 0, 400, 480, {
              fields: FIELDS.slice(0, 2),
              arrange: { ask: 'top', text: 'small', hides: ['evolve', 'pin'] },
            }),
            at('bare', 0, 540, 480, 336),
            { ...at('draw', 540, 540, 480, 408, { fields: [FIELDS[0]] }), app: 'paint' },
          ],
        },
      ],
    ],
    { scale: PICS ? 2 : 1 },
  );
  if (DARK) await page.emulateMedia({ colorScheme: 'dark' });
  await answered(page);
  await prompts(page, base, {
    wide: ASK,
    slim: ASK,
    top: 'Sum up what came in, {{tone}}, in {{words}} words.',
    bare: 'A line for {{place}} on {{day: Monday}}.',
    draw: 'A {{tone}} kitchen in {{season: autumn}} light',
  });
  await page.reload();
  await tab(page, 'own').click();
  const wide = card(page, 'wide'),
    paneOf = async (id) => (await saved('own')).layout.panes.find((p) => p.id === id),
    field = async (id, name) => (await paneOf(id)).fields?.find((f) => f.name === name);
  await wide.locator('.ask-fields select').waitFor();
  await until(
    'inlets',
    async () => (await paneOf('draw')).blanks?.length,
    (n) => n === 2,
  );
  const shot = async (name, what = page) => {
    if (!PICS) return;
    await page.mouse.move(3, 3);
    await page.waitForTimeout(400);
    await what.screenshot({ path: `${PICS}/${name}.png` });
  };
  await shot('board');
  for (const id of ['wide', 'slim', 'top', 'bare', 'draw']) await shot(id, card(page, id));

  assert.equal(await wide.locator('.ask-fields > *').count(), 4);
  await wide.locator('.ask-fields select').selectOption('dry');
  await wide.locator('.ask-fields input[type="range"]').fill('200');
  await wide.locator('.ask-fields input[type="checkbox"]').check();
  await wide.locator('.ask-fields input[type="text"]').fill('Noor');
  await wide.locator('.ask-fields input[type="text"]').press('Enter');
  await until(
    'kept',
    async () => (await paneOf('wide')).fields.map((f) => f.value).join(),
    (x) => x === 'dry,200,Noor,true',
  );
  assert.equal(await wide.locator('.ai-ask').inputValue(), ASK, 'the prompt stays as it was written');
  assert.equal(await wide.locator('.ask-fields output').textContent(), '200');

  // From what a placeholder still needs, to a field of choices.
  const bare = card(page, 'bare');
  await bare.getByRole('button', { name: 'Give it a field' }).click();
  const pop = page.locator('.dress.setup');
  await pop.getByLabel('Field for place').selectOption('choice');
  await pop.getByLabel('Choices for place, one a line').fill('the market\nthe canal');
  await pop.getByLabel('Field for day').selectOption('slider');
  await shot('popup');
  await pop.getByLabel('From').fill('9');
  await pop.getByLabel('From').press('Tab');
  await pop.getByLabel('To', { exact: true }).fill('2');
  await pop.getByLabel('To', { exact: true }).press('Tab');
  assert.match(await pop.locator('.setup-no:not(:empty)').textContent(), /lower than/);
  await shot('popup-wrong');
  await until(
    'its choices',
    async () => (await field('bare', 'place'))?.options?.join(),
    (x) => x === 'the market,the canal',
  );
  await pop.getByLabel('Where the prompt is').selectOption('top');
  await pop.getByLabel('Content version history').uncheck();
  await until(
    'arranged',
    async () => JSON.stringify((await paneOf('bare')).arrange),
    (x) => x === '{"ask":"top","hides":["past"]}',
  );
  await page.keyboard.press('Escape');
  await shot('bare-after', bare);
  assert.equal(await bare.locator('.ask-fields select').inputValue(), 'the market');
  assert.equal(await bare.getByRole('button', { name: 'Content version history' }).isVisible(), false);
  assert.equal(await bare.locator('.ai-need:visible', { hasText: 'Give it a field' }).count(), 0);

  // Another name in the prompt takes the field along.
  await bare.locator('.ai-ask').fill('A line for {{spot}} on {{day: Monday}}.');
  await bare.locator('.ai-ask').evaluate((x) => x.blur());
  await until(
    'renamed',
    async () => (await field('bare', 'spot'))?.kind,
    (x) => x === 'choice',
  );

  // From the menu, on a Picture card.
  await card(page, 'draw').locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Look' }).click();
  await page.getByRole('menuitem', { name: 'Fields and layout…' }).click();
  await shot('popup-picture');
  await pop.getByLabel('Field for season').selectOption('line');
  await until(
    'a line',
    async () => (await field('draw', 'season'))?.value,
    (x) => x === 'autumn',
  );
  assert.deepEqual(errors, []);
});
