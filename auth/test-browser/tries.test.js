// Tries of a card and saving them as one version (agents/tries.js), in the Work chat, the Story and its window, in a real browser. SHOTS=folder makes pictures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const says = (word) =>
  `<main class="card-root"><p id="a" style="font:600 28px system-ui;padding:20px">${word}</p></main><script>hetu.ready.then(() => {});</script>`;
const shot = async (page, name, at) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await (at || page).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('tries stay out of the Story until they’re saved as one version, and one can go back to any of them', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b-one', 'One', { panes: [] }]], { ai: true, scale: 3 });
  const one = await agent('artifact_make', {
    about: 'Dot page',
    name: 'Dot page',
    code: says('one'),
    board: 'b-one',
    changes: 'A page to draw on',
    width: 420,
    height: 420,
  });
  let n = 1;
  const up = async (word, kind, changes, more = {}) => {
    const r = await agent('artifact_update', {
      artifact: one.artifact,
      from_version: n++,
      code: says(word),
      kind,
      changes,
      ...more,
    });
    assert.equal(r.version, n, JSON.stringify(r));
  };
  await up('two', 'new', 'A brush that draws in dots');
  await up('three', 'fix', 'The brush works with a finger again');
  await up('four', 'fix', 'Undo no longer clears the page');
  await page.reload();
  await tab(page, 'b-one').click();
  const its = card(page, one.card),
    reads = (word) => its.frameLocator('iframe').getByText(word, { exact: true }).waitFor();
  await reads('four');
  await its.locator('[data-act="talk"]').click();
  const talk = page.locator('.talk'),
    box = talk.locator('.tries-box:visible'),
    words = box.getByRole('textbox');
  await box.waitFor();
  assert.equal(await words.inputValue(), 'A brush that draws in dots');
  await shot(page, 'chat', talk);
  // What they type stays while another try comes in.
  await words.fill('A dotted brush');
  await up('five', 'fix', 'The dots stay inside the card', { so_far: 'A brush that draws in dots, by finger too' });
  await reads('five');
  await box.getByText('Not saved · 4 tries').waitFor();
  assert.equal(await words.inputValue(), 'A dotted brush');
  assert.ok(await words.evaluate((x) => x === document.activeElement), 'and so does the keyboard');
  await box.getByRole('button', { name: /4 tries/ }).click();
  await shot(page, 'chat-open', talk);
  assert.deepEqual(await box.locator('li > span').allTextContents(), [
    'The dots stay inside the card',
    'Undo no longer clears the page',
    'The brush works with a finger again',
    'A brush that draws in dots',
  ]);
  await box.getByRole('button', { name: /^Revert to The brush works/ }).click();
  await reads('three');
  await box.getByText('Not saved · 5 tries').waitFor();
  n = 6;
  await talk.getByRole('tab', { name: 'Versions' }).click();
  await box.waitFor();
  assert.deepEqual(await talk.locator('.talk-story .talk-entry .notes-view').allTextContents(), ['A page to draw on']);
  await shot(page, 'story-unsaved', talk);
  await page.waitForTimeout(700); // a press right after it changed doesn't count (shared/late.js)
  await box.getByRole('button', { name: 'Save version' }).click();
  await box.waitFor({ state: 'detached' });
  const entries = talk.locator('.talk-story .talk-entry');
  assert.deepEqual(await entries.locator('.notes-view').allTextContents(), ['A dotted brush', 'A page to draw on']);
  // What kind of change it was, in words nobody reads as "you haven't seen this".
  assert.match(await entries.first().locator('.talk-by').textContent(), /^AddedVersion 6/);
  assert.match(await entries.last().locator('.talk-by').textContent(), /^First version/);
  // A press leaves no frame on the tab, also when a key follows it. The arrows bring it back.
  const side = talk.getByRole('tab', { name: 'Versions' }),
    framed = (x) => x.evaluate((b) => getComputedStyle(b).outlineStyle !== 'none');
  await side.click();
  await page.keyboard.press('Shift');
  assert.equal(await framed(side), false);
  await shot(page, 'story-words', talk);
  await page.keyboard.press('ArrowRight');
  assert.equal(await framed(talk.getByRole('tab', { name: 'Work chat' })), true);
  await page.keyboard.press('ArrowLeft');
  await entries.first().getByRole('button', { name: '5 tries, versions 2 to 6' }).click();
  assert.equal(await entries.first().locator('li').count(), 5);
  await shot(page, 'story-saved', talk);
  await up('six', 'look', 'Softer dots');
  await up('seven', 'fix', 'The dots are round');
  await reads('seven');

  await talk.getByRole('button', { name: 'See every version' }).click();
  const win = page.locator('dialog.of-story'),
    names = () => win.locator('.s-item .v-name').allTextContents();
  await win.locator('.s-item').first().waitFor();
  assert.deepEqual(await names(), ['The dots are round', 'A dotted brush', 'A page to draw on']);
  assert.equal(await win.locator('.s-dots .s-dot').count(), 3);
  // The words of each entry keep off the edges of its box, and so off the next one's.
  const room = await win.locator('.s-item').evaluateAll((all) =>
    all.map((b) => {
      const words = b.querySelector('.v-what');
      return Math.min(words.offsetTop, b.offsetHeight - words.offsetTop - words.offsetHeight);
    }),
  );
  assert.ok(
    room.every((x) => x >= 7),
    JSON.stringify(room),
  );
  assert.deepEqual(await win.locator('.s-item .s-kind').allTextContents(), ['Fixed', 'Added', 'First version']);
  await win.getByRole('button', { name: '4 earlier tries, versions 2 to 5' }).click();
  await until('its tries show', names, (all) => all.length === 7);
  await shot(page, 'window');
  await win.locator('.s-item.tried').first().click();
  await win.getByRole('heading', { name: 'Version 5' }).waitFor();
  await win.getByRole('button', { name: '4 earlier tries, versions 2 to 5' }).click();
  await win.getByRole('heading', { name: 'Version 6' }).waitFor();
  assert.deepEqual(errors, []);
});

test('the box fits a phone, in the dark', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b-one', 'One', { panes: [] }]], {
    ai: true,
    scale: 2,
  });
  const one = await agent('artifact_make', {
    about: 'Dot page',
    name: 'Dot page',
    code: says('one'),
    board: 'b-one',
    changes: 'A page',
  });
  await agent('artifact_update', { artifact: one.artifact, from_version: 1, code: says('two') });
  await page.reload();
  await tab(page, 'b-one').click();
  await card(page, one.card).waitFor();
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await card(page, one.card).locator('[data-act="talk"]').click();
  const box = page.locator('.talk .tries-box:visible'),
    go = box.getByRole('button', { name: 'Save version' });
  await box.waitFor();
  assert.ok(await go.isDisabled(), 'without a note there’s nothing to save it by');
  await box
    .getByRole('textbox')
    .fill('A much longer line about what is different now, which takes more than one row on a phone');
  await shot(page, 'phone');
  const over = await box.evaluate((b) => b.scrollWidth - b.clientWidth);
  assert.ok(over <= 0, `${over}px too wide`);
  assert.ok(await go.isEnabled());
  // Many tries: the newest six, and the rest behind a press.
  for (let v = 2; v <= 12; v++)
    await agent('artifact_update', {
      artifact: one.artifact,
      from_version: v,
      code: says(`try ${v}`),
      kind: v % 3 ? 'fix' : 'look',
      changes: v % 2 ? `The line at the edge is gone, also when the card is small (${v})` : `Softer dots (${v})`,
    });
  await box.getByRole('button', { name: '12 tries' }).click();
  assert.equal(await box.locator('li').count(), 7);
  await shot(page, 'phone-many');
  const left = () =>
    box
      .locator('li > span')
      .first()
      .evaluate((x) => x.getBoundingClientRect().left);
  const was = await left();
  await box.getByRole('button', { name: '6 older' }).click();
  assert.equal(await left(), was, 'the rows stay where they are');
  assert.equal(await box.locator('li').count(), 12);
  await go.scrollIntoViewIfNeeded();
  await shot(page, 'phone-all');
  // With a finger: what's pressed is high enough, and nothing lies over its neighbour.
  const touch = await page
    .context()
    .browser()
    .newContext({
      storageState: await page.context().storageState(),
      viewport: { width: 820, height: 1000 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
  const pad = await touch.newPage();
  await pad.goto(page.url());
  await tab(pad, 'b-one').tap();
  await card(pad, one.card).locator('[data-act="talk"]').tap();
  const its = pad.locator('.talk .tries-box:visible');
  await its.getByRole('button', { name: '12 tries' }).tap();
  await shot(pad, 'touch', pad.locator('.talk'));
  const rows = await its.locator('li').evaluateAll((all) => all.slice(0, 6).map((x) => x.offsetHeight));
  assert.ok(
    rows.every((h) => h >= 40),
    `the rows are ${rows.map(Math.round)} high`,
  );
  await touch.close();
  assert.deepEqual(errors, []);
});
