// A custom card swapped for another artifact while its board is open (src/custom/made-swap.js). With PICTURES=<folder> it leaves pictures there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const counts = (word) =>
  `<p>${word} <b></b></p><button>More</button><script>hetu.ready.then((s) => {
    let n = s?.n ?? 0;
    const show = () => { document.querySelector('b').textContent = n; };
    show();
    document.querySelector('button').onclick = () => { n++; show(); hetu.save({ n }); };
  });</script>`;

test('a swapped card is drawn anew on the open board, with what it saved, and a swap that waits says what it is', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b-one', 'One', { panes: [] }]], {
    ai: true,
    passkey: true,
    scale: 2,
  });
  const make = (name, word, more = {}) =>
      agent('artifact_make', {
        about: name,
        name,
        code: counts(word),
        board: 'b-one',
        width: 320,
        height: 240,
        ...more,
      }),
    old = await make('Counter', 'old'),
    latest = await make('Better counter', 'new', { place: false, not_these: [old.artifact], why_new: 'Drawn anew' });
  await tab(page, 'b-one').click();
  const pane = card(page, old.card),
    inside = pane.frameLocator('iframe');
  await inside.getByRole('button', { name: 'More' }).click();
  await inside.getByRole('button', { name: 'More' }).click();
  await inside.getByText('old 2').waitFor();
  const kept = async () => [
    await agent('artifact_get', { artifact: old.artifact, for: 'look' }),
    await agent('artifact_get', { artifact: latest.artifact, for: 'look' }),
  ];
  await until('it’s saved', kept, (c) => JSON.stringify(c).includes('"n":2'));
  const before = await pane.boundingBox();

  const r = await agent('board_swap_card', {
    board: 'b-one',
    card: old.card,
    artifact: latest.artifact,
    different: true,
  });
  assert.equal(r.code, 'different');
  await inside.getByText('new 2').waitFor();
  await pane.getByText('Better counter').first().waitFor();
  await until(
    'it’s where it was',
    () => pane.boundingBox(),
    (b) => JSON.stringify(b) === JSON.stringify(before),
  );
  assert.equal(await page.locator('.pane').count(), 1);
  // It goes on from there, in the new code.
  await inside.getByRole('button', { name: 'More' }).click();
  await until('the new code saves', kept, (c) => JSON.stringify(c).includes('"n":3'));

  await page
    .locator('.who')
    .getByRole('button', { name: /Codex|Claude|AI/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  const list = page.getByRole('dialog', { name: 'Connected AIs' });
  await list.getByLabel('Ask before AIs change my boards').click();
  await until('it asks', () => list.getByLabel('Ask before AIs change my boards').isChecked(), Boolean);
  await list.getByRole('button', { name: 'Close' }).click();
  await agent('board_swap_card', { board: 'b-one', card: old.card, artifact: old.artifact, different: true });
  const line = page.locator('.gate li.does-swap');
  await line.waitFor();
  assert.match(await line.innerText(), /Swap\s+Better counter\s+for\s+Counter, other code/);
  if (process.env.PICTURES) await page.screenshot({ path: path.join(process.env.PICTURES, 'swap.png') });
  assert.deepEqual(errors, []);
});
