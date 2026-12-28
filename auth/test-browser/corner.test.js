// The corner a card is resized from: it takes a press outside the card too, and nothing from what's beside it (.grip in cards/card.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, tab, until } from './use.js';

const PANES = [
  { id: 'ask', app: 'ai', x: 0, y: 0, w: 384, h: 312 },
  { id: 'near', app: 'wave', x: 408, y: 216, w: 384, h: 240 },
];
const board = (scale) => ['b', 'B', { camera: { x: 80, y: 90, scale }, panes: PANES }];

/** What a press finds at so many screen pixels right of and below a card's corner. */
const at = async (page, id, dx, dy) => {
  const r = await card(page, id).boundingBox();
  return page.evaluate(
    ([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      if (hit?.closest('.grip')) return `corner of ${hit.closest('.pane').dataset.id}`;
      return hit?.closest('.pane')?.dataset.id || 'board';
    },
    [r.x + r.width + dx, r.y + r.height + dy],
  );
};

for (const scale of [1, 0.6])
  test(`a card is resized from just outside its corner, at ${scale * 100}%`, async (t) => {
    const { page, base, errors, saved } = await openDesk(t, [board(scale)]);
    await page.goto(base);
    await tab(page, 'b').click();
    await card(page, 'near').waitFor();
    const out = scale === 1 ? 10 : 8;
    await until(
      'the corner is there',
      () => at(page, 'ask', out, out),
      (x) => x === 'corner of ask',
    );
    assert.equal(await at(page, 'ask', out, -15), 'corner of ask');
    assert.equal(await at(page, 'ask', -15, out), 'corner of ask');
    assert.equal(await at(page, 'ask', 24 * scale + 2, -10), 'near', 'the card beside it keeps its edge');
    assert.equal(await at(page, 'ask', -60, out), 'board');
    // Its main button is right beside the corner, inside.
    const run = await card(page, 'ask').locator('.card-bar button:visible').last().boundingBox();
    assert.ok(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x, y).closest('button'),
        [run.x + run.width / 2, run.y + run.height / 2],
      ),
    );

    const r = await card(page, 'ask').boundingBox(),
      from = { x: r.x + r.width + out, y: r.y + r.height + out };
    await drag(page, from, { x: from.x, y: from.y + 96 * scale });
    const b = await until(
      'the new height is kept',
      () => saved('b'),
      (x) => x.layout.panes.find((p) => p.id === 'ask').h === 408,
    );
    assert.equal(b.layout.panes.find((p) => p.id === 'ask').w, 384);
    assert.deepEqual(errors, []);
  });

test('a finger has more room at the corner', async (t) => {
  const { base, browser, page: first } = await openDesk(t, [board(1)]);
  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
    storageState: await first.context().storageState(),
  });
  const page = await context.newPage();
  await page.goto(base);
  await tab(page, 'b').click();
  await card(page, 'near').waitFor();
  assert.ok(await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
  for (const [dx, dy] of [
    [17, 17],
    [17, -17],
    [-17, 17],
    [-17, -17],
  ])
    await until(
      `${dx}, ${dy} from the corner`,
      () => at(page, 'ask', dx, dy),
      (x) => x === 'corner of ask',
    );
});
