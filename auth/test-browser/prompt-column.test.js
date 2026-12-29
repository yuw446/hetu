// The line between a Semantic card's prompt and its answer is pulled (desk/agents/ask-width.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const ASK =
    'Read the notes that come in about {{place}} and write what somebody who has never been there should know first.',
  ANSWER = `## Before you go

The market opens at six and the best of it is gone by nine. Bring small change, a bag of your own, and shoes that can get wet.

- **Mornings** are for fish and greens.
- **Afternoons** are for tea, and for sitting by the canal.
- **Evenings** belong to the noodle stalls under the bridge.

Most people are glad to be asked about what they sell. Ask before you take a picture of them.`;
const at = (id, x, w, more) => ({ id, app: 'ai', x, y: 0, w, h: 480, ...more });

test('the prompt’s column is pulled wider and narrower, and stays so', async (t) => {
  const { page, base, errors, saved } = await openDesk(
    t,
    [['own', 'Own', { camera: { x: 40, y: 60, scale: 0.8 }, panes: [at('wide', 0, 800), at('slim', 860, 360)] }]],
    { scale: PICS ? 2 : 1 },
  );
  await page.route('**/desk/api/ai?*', async (r) => {
    const said = await r.fetch(),
      all = await said.json();
    for (const c of all.cards || []) Object.assign(c, { answer: ANSWER, answeredAt: Date.now() });
    await r.fulfill({ response: said, json: all });
  });
  for (const id of ['wide', 'slim']) {
    const r = await page.request.put(`${base}/desk/api/ai/cards/${id}`, {
      headers: { origin: base },
      data: { ask: ASK },
    });
    if (!r.ok()) t.diagnostic(`${r.status()} ${await r.text()}`);
  }
  await page.reload();
  await tab(page, 'own').click();
  const wide = card(page, 'wide'),
    grip = wide.locator('.ask-edge > .edge-grip'),
    field = wide.locator('.ai-ask');
  await grip.waitFor();
  assert.equal(await card(page, 'slim').locator('.ask-edge > .edge-grip').isVisible(), false);

  /** In the board's own units: the prompt's column, the answer, and how far the line's middle is from where they meet. */
  const now = () =>
    wide.evaluate((n) => {
      const [p, a, g] = ['.card-page', '.ai-work', '.ask-edge'].map((s) => n.querySelector(s).getBoundingClientRect()),
        ink = n.querySelector('.ask-ink'),
        ask = n.querySelector('.ai-ask'),
        zoom = n.getBoundingClientRect().width / n.offsetWidth;
      return {
        page: Math.round(p.width / zoom),
        answer: Math.round(a.width / zoom),
        off: Math.abs(g.left - a.left),
        ink: ink.offsetWidth - ask.clientWidth,
        card: `${n.style.transform} ${n.offsetWidth} ${n.offsetHeight}`,
      };
    });
  const is = (what, w, by = 2) =>
    until(what, now, (x) => Math.abs(x.page - w) <= by && x.off < 1 && Math.abs(x.ink) < 1);
  const column = async () => (await saved('own')).layout.panes.find((p) => p.id === 'wide').column;
  const pull = async (dx) => {
    const from = await middle(grip);
    await drag(page, from, { x: from.x + dx, y: from.y + 6 });
  };
  const shot = async (name) => PICS && (await wide.screenshot({ path: `${PICS}/${name}.png` }));
  await field.click();
  const first = await now();
  await page.mouse.move(5, 5);
  await shot('1-usual');
  await pull(-120);
  const less = await is('narrower, by as much as the hand went', first.page - 150);
  assert.equal(less.card, first.card, 'the card stays');
  await shot('2-narrower');
  const share = (100 * less.page) / (less.page + less.answer);
  const was = await until('saved', column, (x) => Math.abs(x - share) < 0.4);

  await page.reload();
  await grip.waitFor();
  await is('after a reload', less.page);

  await pull(-600);
  await is('the narrowest', 220);
  await shot('3-narrowest');
  await pull(900);
  await until('the widest', now, (x) => Math.abs(x.answer - 220) <= 2 && x.off < 1);
  await shot('4-widest');

  await grip.focus();
  const { page: far } = await now();
  await page.keyboard.press('ArrowLeft');
  await is('an arrow key', far - 24);
  assert.equal((await now()).card, first.card, 'and the arrow didn’t move the card');
  await shot('5-by-key');
  await grip.dblclick();
  await is('twice pressed, as it was', first.page);
  await until('nothing kept', column, (x) => x === undefined);

  await field.evaluate((x) => x.blur());
  await page.keyboard.press('Control+z');
  await until('undo', column, (x) => x !== undefined);
  t.diagnostic(`kept ${was}`);
  assert.deepEqual(errors, []);
});
