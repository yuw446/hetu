// "Copy to Work…" (desk/boards/work-copy.js): the window that shows what goes and what stays, and a board or one card that's then in Work. PICS=<folder> keeps pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const { PICS } = process.env;
const pane = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 380, h: 240, ...more });
const board = {
  panes: [
    pane('ask', 'ai', 0, 0),
    pane('tm', 'timer', 420, 0, { every: 15 }),
    pane('sl', 'slider', 420, 280, { h: 168, value: 0.4 }),
    pane('nt', 'note', 0, 280, { piece: 'abcd1234', title: 'Groceries' }),
    pane('rec', 'records', 840, 0, { title: 'Household' }),
    pane('mine', 'ai', 840, 280),
    pane('rt', 'route', 0, 560, { question: 'Is it about Dana?', ways: ['Yes, for Dana', 'No'] }),
  ],
  cables: [{ from: 'tm', out: 'trigger', to: 'ask', in: 'run' }],
};
/** Open a profile as another tab of this browser would. */
async function openIn(page, base, open) {
  const { whose } = await (await page.request.get(`${base}/desk/api/state`)).json(),
    r = await page.request.put(`${base}/desk/api/profile`, {
      headers: { origin: base, 'x-hetu-whose': whose },
      data: { open },
    });
  assert.equal(r.status(), 200, await r.text());
}
/** The desk with that board, in Personal, with Work opened before. */
async function begin(t, more = {}) {
  const w = await openDesk(t, [['diary', 'Weekly plan', board]], {
    work: true,
    scale: PICS ? 2 : 1,
    seed: (db, desk) => desk.locks.set(ME, ['mine'], 'private'),
    ...more,
  });
  const { page, base } = w;
  await page.evaluate(() =>
    fetch('/desk/api/ai/cards/ask', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ask: 'Plan my week around what Sam wrote.\nKeep Friday free.' }),
    }),
  );
  await page.goto('about:blank');
  for (const which of ['work', 'personal']) await openIn(page, base, which);
  await page.goto(base);
  return w;
}
const window_ = (page) => page.getByRole('dialog', { name: 'Copy to Work' });
const picture = (page, name) => PICS && page.screenshot({ path: path.join(PICS, `copy-${name}.png`) });
async function fromBoard(page) {
  await tab(page, 'diary').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share' }).click();
  await picture(page, 'menu');
  await page.getByRole('menuitem', { name: 'Copy to Work…' }).click();
  await window_(page).waitFor();
}

test('a board is copied to Work: what stays is said first, and Work opens with it', async (t) => {
  const { page, errors } = await begin(t),
    w = window_(page);
  await tab(page, 'diary').click();
  await card(page, 'sl').waitFor();
  await fromBoard(page);
  const said = await w.locator('.share-page').innerText();
  assert.match(said, /2 cards can’t go/i);
  assert.match(said, /Household/);
  assert.match(said, /marked as sensitive/);
  assert.match(said, /Plan my week around what Sam wrote/);
  assert.match(said, /Is it about Dana\?\s+Yes, for Dana\s+No/);
  assert.match(said, /Hetu can’t tell which words are people’s names/);
  await picture(page, 'about');
  await w.locator('.share-row').nth(1).click();
  await picture(page, 'card');
  await w.getByRole('checkbox', { name: /Slider/ }).uncheck();
  await w.locator('.share-row').first().click();
  await w.getByLabel('Name in Work').fill('Job plan');
  await w.getByRole('button', { name: 'Copy to Work' }).click();
  await w.getByText('“Job plan” is in Work now, with 4 cards.').waitFor();
  await picture(page, 'done');
  await w.getByRole('button', { name: 'Open Work' }).click();
  await page.locator('.mark.in-work').waitFor();
  const boards = await page.evaluate(async () => (await (await fetch('/desk/api/state')).json()).boards),
    [b] = boards.filter((x) => x.name === 'Job plan');
  assert.deepEqual(b.layout.panes.map((p) => p.app).sort(), ['ai', 'note', 'route', 'timer']);
  await tab(page, b.id).click();
  await page.locator('.pane').first().waitFor();
  await picture(page, 'in-work');
  // In Work the menu has no such line.
  await tab(page, b.id).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename…' }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Copy to Work…' }).count(), 0);
  assert.deepEqual(errors, []);
});

test('one card is copied from its own menu, and a private one says why it can’t', async (t) => {
  const { page, errors } = await begin(t),
    w = window_(page);
  await tab(page, 'diary').click();
  const from = async (id) => {
    await card(page, id).locator('.pane-bar').first().click({ button: 'right' });
    const line = page.getByRole('menuitem', { name: 'Copy to Work…' }),
      more = page.getByRole('menuitem', { name: 'More', exact: true });
    await more.click();
    await line.click();
  };
  await from('mine');
  await page.getByText('It’s marked as sensitive. Take the mark off first, on the card.').waitFor();
  assert.equal(await w.count(), 0);
  await from('sl');
  await w.waitFor();
  assert.equal(await w.getByLabel('Name in Work').inputValue(), 'Slider');
  assert.equal(await w.getByRole('checkbox', { checked: true }).count(), 1);
  await w.getByRole('button', { name: 'Copy to Work' }).click();
  await w.getByText('“Slider” is in Work now, with 1 card.').waitFor();
  await page.keyboard.press('Escape');
  await until(
    'the window is gone',
    () => w.count(),
    (n) => !n,
  );
  assert.deepEqual(errors, []);
});

test('it fits a phone, in the dark', async (t) => {
  const { page, errors } = await begin(t),
    w = window_(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await tab(page, 'diary').click();
  await fromBoard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await picture(page, 'phone');
  assert.ok(await w.evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth));
  await w.locator('.share-page').evaluate((p) => {
    p.scrollIntoView();
    p.scrollTop = p.scrollHeight;
  });
  await picture(page, 'phone-page');
  assert.deepEqual(errors, []);
});
