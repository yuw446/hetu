// "Compare versions" (desk/cards/compare.js): two versions of what a card holds, for each kind of card that keeps them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { card } from './use.js';
import { everyKind } from './versions-seed.js';

test('each kind of card shows what changed between two versions of its content', async (t) => {
  const { page, errors, made, win, open, close, part } = await everyKind(t),
    words = async (name) => [
      await part(name).locator('del').allTextContents(),
      await part(name).locator('ins').allTextContents(),
    ],
    said = () => win.locator('.cv-same').textContent();

  // A note: two saves of one stretch of writing count as one, so it starts with the version before that.
  await open('note');
  assert.deepEqual(await words('Text'), [
    ['at noon.', 'shore.'],
    ['early, before the rain.', 'pier.'],
  ]);
  assert.equal(await said(), 'Unchanged: Title');
  const fold = part('Text').getByRole('button', { name: /unchanged words/ });
  await fold.click();
  await fold.waitFor({ state: 'detached' });
  assert.match(await part('Text').textContent(), /On day 12 the harbour/);
  // Any other two, that small save too.
  const from = win.getByRole('combobox', { name: 'From' });
  await from.selectOption('3');
  await part('Text').locator('ins').first().waitFor();
  assert.equal(await from.locator('optgroup[label="Other saves"] option').count(), 1);
  await win.getByText('+').first().waitFor();
  await win.getByRole('combobox', { name: 'To' }).selectOption('3');
  await win.getByText('Choose two different versions.').waitFor();
  await close();

  await open('single');
  await win.getByText('There’s only one version so far.').waitFor();
  await close();

  await open('text');
  assert.deepEqual(await words('File'), [['06:10'], ['06:40', 'Wind from the west']]);
  await close();
  await open('blend');
  assert.deepEqual(await part('File').getByRole('link').allTextContents(), ['hull.blend', 'hull-2.blend']);
  await close();

  await open('p-aaaaaaaaaaaa');
  assert.deepEqual(await words('Model'), [['Claude Sonnet 5.6'], ['Claude Opus 5.6']]);
  assert.match((await words('Answer'))[1].join(), /wind from the west/);
  await close();

  await open('p-bbbbbbbbbbbb');
  await page.waitForFunction(() => [...document.querySelectorAll('.cv-side img')].every((i) => i.naturalWidth === 640));
  assert.equal(await win.locator('.cv-side img').count(), 2);
  await win.getByRole('button', { name: 'Slider' }).click();
  await win.getByRole('slider').focus();
  await page.keyboard.press('Home');
  assert.equal(await win.locator('.cv-over').evaluate((n) => n.style.getPropertyValue('--at')), '0%');
  await close();

  await open('p-cccccccccccc');
  assert.equal(await win.locator('video').count(), 2);
  assert.deepEqual(await words('Length'), [['4 s'], ['8 s']]);
  await close();

  await open(made);
  assert.deepEqual(await words('Saved content'), [
    ['5', 'Sun over the harbour'],
    ['12', 'Rain over the harbour'],
  ]);
  await win.getByText('1 other value changed.').waitFor();
  await close();

  // A kind that keeps no versions doesn't offer it.
  await card(page, 'slider')
    .locator('.bar, header')
    .first()
    .click({ button: 'right', position: { x: 60, y: 8 } });
  await page.getByRole('menuitem').first().waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Compare versions…' }).count(), 0);
  assert.deepEqual(errors, []);
});
