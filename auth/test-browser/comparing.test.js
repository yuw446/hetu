// A Slider made yours beside Hetu's own: what each side changed, the cards to look at, and the two joined by a press (desk/basics/comparing.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../src/boards/desk.js';
import { makeMade } from '../src/custom/made.js';
import { basic } from '../src/basics/basics.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const LEVEL = { name: 'level', type: 'number', label: 'Level' },
  OLD = { name: 'half', type: 'number', label: 'Half' };
const swap = (code, from, to) => {
  assert.ok(code.includes(from), from);
  return code.replace(from, () => to);
};
/** The desk with such a Slider on it. Hetu's was another when it was made: fewer lines, no Escape in its fields, and an outlet more. They changed the lines too, and a word. */
async function open(t, more = {}) {
  const o = await openDesk(t, [['own', 'Own', {}]], { ai: true, ...more }),
    db = new DatabaseSync(path.join(o.dir, 'auth.db'), { timeout: 5000 }),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    { made: m } = await made.own.mine(ME, 's', { kind: 'slider', keeps: { value: 0.6 } }),
    ports = { in: [], out: [LEVEL, OLD] };
  let base = swap(basic('slider').code, '[0.25, 0.5, 0.75]', '[0.5]');
  base = swap(base, "if (e.key === 'Escape') field.value = words(now());", '');
  const mine = swap(
    swap(base, '[0.5]', '[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]'),
    '<span>Min</span>',
    '<span>From</span>',
  );
  db.prepare('UPDATE desk_made_own SET code = ?, ports = ?').run(base, JSON.stringify(ports));
  db.prepare('UPDATE desk_made_versions SET code = ?, ports = ?').run(mine, JSON.stringify(ports));
  const r = desk.change(ME, 'own', (l) => {
    l.camera = { x: 40, y: 80, scale: 1 };
    l.panes.push(
      { id: 's', app: 'made', made: m.id, title: 'Slider', ports, x: 0, y: 0, w: 288, h: 168 },
      { id: 'r', app: 'range', name: 'Dimmer', x: 480, y: 0, w: 336, h: 264 },
    );
    l.cables.push({ from: 's', out: 'half', to: 'r', in: 'level' });
  });
  assert.equal(r.status, 200, JSON.stringify(r));
  db.close();
  await o.page.reload();
  await tab(o.page, 'own').click();
  return { ...o, window: o.page.locator('dialog.comparing') };
}
async function compare(page) {
  await card(page, 's').frameLocator('iframe').locator('input[type="range"]').waitFor();
  await card(page, 's').locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Compare with Hetu’s Slider…' }).click();
}

test('yours beside Hetu’s, joined by a press', async (t) => {
  const { page, errors, window, dir } = await open(t),
    code = () => {
      const db = new DatabaseSync(path.join(dir, 'auth.db'), { readOnly: true, timeout: 5000 }),
        r = db.prepare('SELECT code FROM desk_made_versions ORDER BY n DESC').get();
      db.close();
      return r.code;
    },
    pics = process.env.PICS,
    snap = (name) => pics && page.screenshot({ path: `${pics}/${name}.png` });
  await compare(page);
  await window.getByText('Hetu changed 3 things since. 2 join by themselves, 1 needs you.').waitFor();
  assert.deepEqual(await window.locator('.cmp-part h3').allTextContents(), [
    'You both changed this',
    'Hetu changed this',
    'You changed this',
  ]);
  await window.getByText('Unplugs Dimmer').waitFor();
  const side = (n) => window.locator('.cmp-side').nth(n);
  await side(1).frameLocator('iframe').locator('input[type="range"]').waitFor();
  assert.equal(await window.locator('iframe').count(), 1, 'only Hetu’s own starts by itself');
  for (const n of [0, 2]) await side(n).locator('.cmp-start').click();
  await side(2).frameLocator('iframe').getByText('From').waitFor();
  await until(
    'it has what the card has',
    () => side(2).frameLocator('iframe').locator('output').textContent(),
    (x) => x === '0.60',
  );
  await page.waitForTimeout(300);
  await snap('compare-1');
  await window.getByRole('button', { name: 'Code' }).first().click();
  await window.locator('.cmp-code pre.on', { hasText: '0.9' }).waitFor();
  await snap('compare-2-code');
  await window.getByRole('button', { name: 'Use Hetu’s' }).first().click();
  await until(
    'the joined one is another now',
    () => side(2).locator('.cmp-start').count(),
    (n) => n === 1,
  );
  assert.equal(await window.locator('.v-tab[aria-pressed="true"]').first().textContent(), 'Use Hetu’s');
  await window.getByRole('button', { name: 'Keep mine' }).first().click();
  await until(
    'back to yours',
    () => window.locator('.v-tab[aria-pressed="true"]').first().textContent(),
    (x) => x === 'Keep mine',
  );
  assert.doesNotMatch(code(), /=== 'Escape'\) field/, 'looking changed nothing');
  await window.getByRole('button', { name: 'Use joined' }).click();
  await window.waitFor({ state: 'detached' });
  await until('it’s in', code, (x) => /=== 'Escape'\) field/.test(x) && /\[0\.1, 0\.2/.test(x) && /<span>From/.test(x));
  await until(
    'the cord to what’s gone came out',
    () => page.locator('.cord').count(),
    (n) => n === 0,
  );
  await compare(page);
  await window.getByText('Hetu’s Slider has nothing new for yours.').waitFor();
  assert.equal(await window.locator('.v-foot').isVisible(), false);
  await page.waitForTimeout(pics ? 600 : 0);
  await snap('compare-3-after');
  assert.deepEqual(errors, []);
});

test('an agent asked to join them: its version waits in the window, with what’s new from it apart', async (t) => {
  const { page, errors, window, dir } = await open(t),
    pics = process.env.PICS,
    snap = (name) => pics && page.screenshot({ path: `${pics}/${name}.png` }),
    /** The agent's answer, as its Work chat gives it to the server. */
    answers = async (lines = '[0.1, 0.25, 0.5, 0.75, 0.9]') => {
      const db = new DatabaseSync(path.join(dir, 'auth.db'), { timeout: 5000 }),
        made = makeMade({ db, desk: makeDesk({ db }) }),
        [{ id }] = db.prepare('SELECT id FROM desk_made').all(),
        x = made.own.joinFor(ME, 's'),
        code = swap(swap(x.hetus.code, '[0.25, 0.5, 0.75]', lines), '<span>Min</span>', '<span>From</span>'),
        ports = { in: x.hetus.inlets, out: x.hetus.outlets },
        { joins } = made.own.joinCheck(ME, 's', { code, ports, hosts: [] }),
        r = await made.suggest(
          ME,
          { artifact: id, code, inlets: ports.in, outlets: ports.out, hosts: [], from_version: 1 },
          'agent',
          joins,
        );
      db.close();
      assert.equal(r.status, 200, JSON.stringify(r));
    },
    lookAtIt = async (told) => {
      await card(page, 's').getByText('Claude joined Hetu’s changes.').waitFor();
      await page.waitForTimeout(pics ? 600 : 0);
      await snap('agent-2-card');
      await card(page, 's').getByRole('button', { name: 'Look at it' }).first().click();
      await window.getByText(told).waitFor();
    };
  const ask = async () => {
    await compare(page);
    await window.getByRole('button', { name: 'Ask an agent' }).waitFor();
    await page.waitForTimeout(pics ? 600 : 0);
    await snap('agent-0-ask');
    if (pics) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      await snap('agent-0-phone');
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await window.getByRole('button', { name: 'Ask an agent' }).click();
    await window.waitFor({ state: 'detached' });
  };
  await ask();
  const field = page.locator('.talk-write .chat-field');
  await until(
    'the words are in the chat, to be sent',
    () => field.textContent(),
    (x) => x.startsWith('Join Hetu’s changes with mine.'),
  );
  await page.waitForTimeout(pics ? 600 : 0);
  await snap('agent-1-chat');
  await answers();
  await lookAtIt('New from the agent');
  assert.deepEqual(await window.locator('.cmp-side h3').allTextContents(), ['Yours now', 'Hetu’s', 'The agent’s']);
  assert.equal(await window.locator('.cmp-part').first().locator('li').count(), 1);
  await window.locator('.cmp-start').last().click();
  await window.locator('.cmp-side').nth(2).frameLocator('iframe').getByText('From').waitFor();
  await window.getByRole('button', { name: 'Code' }).first().click();
  await window.locator('.cmp-code pre.on', { hasText: '0.9' }).waitFor();
  await page.waitForTimeout(pics ? 600 : 0);
  await snap('agent-3-window');
  if (pics) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(400);
    await snap('agent-4-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await snap('agent-5-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await window.getByRole('button', { name: 'Leave it' }).click();
  await window.getByText('You both changed this').waitFor();
  assert.equal(await window.locator('.cmp-side h3').last().textContent(), 'Joined');
  await window.getByRole('button', { name: 'Not now' }).click();
  await window.waitFor({ state: 'detached' });
  await answers('[0.25, 0.5, 0.75]');
  await lookAtIt('Yours it leaves out');
  assert.equal(await window.getByText('New from the agent').count(), 0);
  await window.getByRole('button', { name: 'Code' }).first().click();
  await page.waitForTimeout(pics ? 600 : 0);
  await snap('agent-6-lost');
  await window.getByRole('button', { name: 'Use the agent’s' }).click();
  await window.waitFor({ state: 'detached' });
  await card(page, 's').frameLocator('iframe').getByText('From').waitFor();
  await compare(page);
  await window.getByText('Hetu’s Slider has nothing new for yours.').waitFor();
  assert.deepEqual(errors, []);
});

test('the Story of a card made yours leads to the same view', async (t) => {
  const { page, errors, window } = await open(t);
  await card(page, 's').frameLocator('iframe').locator('input[type="range"]').waitFor();
  await card(page, 's').locator('.pane-bar').click({ button: 'right' });
  const item = page.getByRole('menuitem', { name: 'Card version history…' }),
    code = page.getByRole('menuitem', { name: 'Code', exact: true });
  await item.or(code).first().waitFor();
  if (!(await item.isVisible())) await code.hover();
  await item.click();
  const story = page.locator('dialog.of-story');
  await story.locator('.s-hetu').click();
  if (process.env.PICS) {
    await page.screenshot({ path: `${process.env.PICS}/story.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 780 });
    await page.screenshot({ path: `${process.env.PICS}/story-phone.png` });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await story.getByRole('button', { name: 'Compare with yours' }).click();
  await window.getByText('Hetu changed 3 things since. 2 join by themselves, 1 needs you.').waitFor();
  assert.equal(await page.locator('dialog.of-story[open]').count(), 0, 'one window at a time');
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/story-compare.png` });
  await page.keyboard.press('Escape');
  await window.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
