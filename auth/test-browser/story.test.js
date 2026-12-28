// The story of a custom card, in a browser: its versions on a line, the card as it was in each, and playing them (desk/agents/card-story.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const says = (word) =>
  `<p id="a">${word}</p><script>hetu.ready.then((s) => { document.body.dataset.had = JSON.stringify(s); hetu.save({ word: '${word}' }); });</script>`;

test('a card’s story shows each version by its own code, and changes nothing', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b-one', 'One', { panes: [] }]], { ai: true });
  const one = await agent('artifact_make', {
      about: 'Sign',
      name: 'Sign',
      code: says('first'),
      board: 'b-one',
      changes: 'A sign with a word on it',
      width: 480,
      height: 320,
    }),
    up = (from_version, code, note) =>
      agent('artifact_update', { artifact: one.artifact, from_version, code, ...note });
  await up(1, says('second'), {
    kind: 'look',
    changes: 'Another word',
    why: 'The first was dull',
    asked: 'a better word',
  });
  const bare = await up(2, says('third'), { inlets: [{ name: 'in', label: 'Word', type: 'text' }] });
  assert.match(bare.note, /no note yet/);
  await page.reload();
  await tab(page, 'b-one').click();
  await card(page, one.card).frameLocator('iframe').getByText('third').waitFor();
  await card(page, one.card).locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Card version history…' }).click();
  const box = page.locator('dialog.of-story'),
    look = box.frameLocator('.v-look iframe'),
    show = box.getByRole('button', { name: /^Show version/ });
  await look.getByText('third').waitFor();
  // Its own styles come after the desk's, which they build on.
  const room = await box
    .locator('.s-item')
    .first()
    .evaluate((b) => [getComputedStyle(b).paddingLeft, getComputedStyle(b).paddingRight].map(parseFloat));
  assert.ok(room[0] > room[1], JSON.stringify(room));
  await box.getByRole('button', { name: '1 earlier try, version 2' }).click();
  assert.deepEqual(await box.locator('.s-item .v-name').allTextContents(), [
    'No note',
    'Another word',
    'A sign with a word on it',
  ]);
  assert.deepEqual(await box.locator('.s-socket').allTextContents(), ['Word']);
  const go = async (name, word) => {
    await box.getByRole('button', { name }).click();
    await Promise.race([look.getByText(word).waitFor(), show.waitFor()]);
    if (await show.count()) await show.click();
    await look.getByText(word).waitFor();
  };
  await go(/Another word/, 'second');
  assert.match(
    await box.locator('.s-note').textContent(),
    /Restyled.*Another word.*The first was dull.*You asked, as the AI tells it.*a better word/,
  );
  await go(/A sign with/, 'first');
  // Play goes on from there to the newest, and stops.
  await box.getByRole('button', { name: 'Play the versions' }).click();
  await look.getByText('third').waitFor({ timeout: 15_000 });
  await box.getByRole('button', { name: 'Play the versions' }).waitFor();
  await box.getByRole('button', { name: 'Close' }).click();
  await box.waitFor({ state: 'detached' });
  const got = await agent('artifact_get', { artifact: one.artifact });
  assert.equal(got.version, 3);
  assert.deepEqual(got.cards[0].state, { word: 'third' }, 'what the older code saved went nowhere');
  assert.deepEqual(errors, []);
});

test('a story begins with where the card came from, in the window and in the chat', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b-one', 'One', { panes: [] }]], { ai: true });
  const one = await agent('artifact_make', {
    about: 'Sign',
    name: 'Sign',
    code: says('first'),
    board: 'b-one',
    width: 480,
    height: 320,
  });
  await agent('artifact_update', {
    artifact: one.artifact,
    from_version: 1,
    code: says('second'),
    kind: 'fix',
    changes: 'Another word',
  });
  await page.reload();
  await tab(page, 'b-one').click();
  await card(page, one.card).frameLocator('iframe').getByText('second').waitFor();
  await card(page, one.card).locator('[data-act="talk"]').click();
  await page.getByRole('tab', { name: 'Versions' }).click();
  const entries = page.locator('.talk-story .talk-entry');
  await entries.getByText('Made by an AI').waitFor();
  assert.equal(await entries.count(), 1, 'the change isn’t saved yet (tries.test.js)');
  assert.match(await entries.last().textContent(), /Version 1.*Made by an AI/);
  await page.getByRole('button', { name: 'See every version' }).click();
  await page.locator('dialog.of-story .s-item').first().waitFor();
  assert.deepEqual(await page.locator('dialog.of-story .s-item .v-name').allTextContents(), [
    'Another word',
    'Made by an AI',
  ]);
  assert.deepEqual(errors, []);
});

test('the story goes on into the cards before, plays through them, and one of their versions comes back', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b-one', 'One', { panes: [] }]], { ai: true });
  const size = { width: 480, height: 320 },
    make = (name, word, more) =>
      agent('artifact_make', { about: name, name, code: says(word), board: 'b-one', ...size, ...more });
  const old = await make('Old sign', 'first', { changes: 'A sign with a word on it' });
  await agent('artifact_update', {
    artifact: old.artifact,
    from_version: 1,
    code: says('second'),
    kind: 'look',
    changes: 'Another word',
  });
  const next = await make('Sign', 'third', {
      changes: 'Drawn anew with larger letters',
      not_these: [old.artifact],
      why_new: 'Drawn anew',
    }),
    copy = await make('Sign copy', 'third', {
      place: false,
      not_these: [old.artifact, next.artifact],
      why_new: 'A copy',
    });
  await agent('card_history', { artifact: next.artifact, before: old.artifact });
  await agent('card_history', { artifact: next.artifact, before: copy.artifact });
  await page.reload();
  await tab(page, 'b-one').click();
  await card(page, next.card).frameLocator('iframe').getByText('third').waitFor();
  const story = async () => {
    await card(page, next.card).locator('.pane-bar').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Card version history…' }).click();
  };
  await story();
  const box = page.locator('dialog.of-story'),
    look = box.frameLocator('.v-look iframe'),
    show = box.getByRole('button', { name: /^Show version/ });
  await look.getByText('third').waitFor();
  assert.deepEqual((await box.locator('.s-before b').allTextContents()).sort(), ['Old sign', 'Sign copy']);
  assert.equal(await box.locator('.s-item').count(), 4); // the copy has a note, why it was made, so it keeps its version
  await box.getByRole('button', { name: /A sign with/ }).click();
  await Promise.race([look.getByText('first').waitFor(), show.waitFor()]);
  if (await show.count()) await show.click();
  await look.getByText('first').waitFor();
  assert.equal(await box.locator('.v-head h3').textContent(), 'Version 1 of Old sign');
  await box.getByRole('button', { name: 'Play the versions' }).click();
  await look.getByText('third').waitFor({ timeout: 20_000 });
  await box.getByRole('button', { name: /Another word/ }).click();
  await box.getByRole('button', { name: 'See its code' }).click();
  await page.getByText('Version 2 of Old sign: its code. Save to go back to it').waitFor();
  assert.match(await page.locator('.editor textarea').first().inputValue(), /second/);
  assert.deepEqual(errors, []);
});
