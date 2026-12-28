// Live cards in a real browser: marking one from its menu (desk/cards/guarding.js), and the questions when an agent changes what feeds it or uses it
// (desk/agents/live-ask.js, tool.js, app-asks.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAi } from '../src/agents/ai.js';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const PHONE = { width: 390, height: 844 };
const title = (page, id) => card(page, id).locator('.pane-bar .title').first();
const line = (page, name) => page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).last().click();
async function pick(page, at, ...lines) {
  await at.click({ button: 'right', force: true });
  for (const name of lines) await line(page, name);
}
const LONG = Array.from({ length: 40 }, (_, i) => `${i + 1}. The plants by the window want water.`).join('\n');

async function opened(t, viewport) {
  const got = await openDesk(t, [['own', 'Studio', { panes: [] }]], {
    ai: true,
    passkey: true,
    scale: 2,
    ...(viewport ? { viewport } : {}),
    seed(db, desk) {
      const made = makeMade({ db, desk }),
        text = [{ name: 'text', type: 'text', label: 'Message' }],
        { artifact } = made.tool(ME, 'artifact_make', {
          name: 'Tell the studio',
          code: '<main class="card-root"><p>Sends what it gets</p></main>',
          hosts: ['hooks.example.com'],
          inlets: text,
          board: 'own',
          author: 'claude',
        });
      const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
      b.layout.panes = [
        { id: 'words', app: 'ai', title: 'Write the message', x: 0, y: 0, w: 432, h: 360 },
        {
          id: 'out',
          app: 'made',
          title: 'Tell the studio',
          made: artifact,
          ports: { in: text, out: [] },
          x: 528,
          y: 0,
          w: 432,
          h: 360,
        },
      ];
      b.layout.cables = [{ from: 'words', out: 'text', to: 'out', in: 'text' }];
      assert.equal(desk.put(ME, 'own', b).status, 200);
      makeAi({ db, desk, keyFor: () => '' }).save(ME, 'words', { ask: 'Say in one line what was watered.' });
    },
  });
  const { page, base } = got;
  if (viewport) await page.waitForTimeout(1500);
  else {
    await tab(page, 'own').click();
    await card(page, 'out').waitFor();
  }
  const send = (method, path, data) =>
    page.request.fetch(`${base}${path}`, { method, data, headers: { origin: base } });
  /** Let agents use the card, as the panel at its edge does. */
  const letUse = async () => {
    const s = (await (await page.request.get(`${base}/desk/api/uses?board=own`)).json()).tools.out,
      r = await send('PUT', '/desk/api/uses/cards/out', { on: true, name: s.name, about: s.about, seen: s.stamp });
    assert.equal(r.status(), 200, await r.text());
  };
  const shot = async (name) => {
    if (PICS) await page.screenshot({ path: `${PICS}/${name}.png` });
  };
  const confirm = () => page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ }).click();
  return { ...got, send, letUse, shot, confirm };
}

test('a card is marked as Live from its menu, says so on its bar, and the mark comes off after a check', async (t) => {
  const { page, errors, shot, confirm } = await opened(t);
  const bell = card(page, 'out').locator('[data-act="lock"]');
  assert.equal(await bell.isVisible(), false);
  await title(page, 'out').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'What AIs may do' }).click();
  await page.waitForTimeout(300);
  await shot('menu');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await pick(page, title(page, 'out'), 'More', 'What AIs may do', 'Ask me before each use (Live)');
  await bell.waitFor();
  assert.match(await bell.getAttribute('title'), /^Live: AIs ask you/);
  await page.waitForTimeout(500);
  await shot('marked');
  await pick(page, title(page, 'out'), 'More', 'What AIs may do', 'Ask me before each use (Live)');
  await confirm();
  await bell.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

for (const [where, viewport] of [
  ['the desk', null],
  ['a phone', PHONE],
])
  test(`an agent’s change to what feeds a Live card shows both texts, and its button waits for the end of them, on ${where}`, async (t) => {
    const { page, errors, agent, send, shot } = await opened(t, viewport),
      end = viewport ? '-phone' : '';
    assert.equal((await send('PUT', '/desk/api/sensitive', { cards: ['out'], live: true })).status(), 200);
    const call = () => agent('board_set_card', { board: 'own', card: 'words', prompt: LONG }),
      no = JSON.stringify(await call()).replaceAll('\\', ''),
      refusal = /access_ask with refusal "([\w-]{12})"/.exec(no)?.[1];
    assert.ok(refusal, no);
    const { asked } = await agent('access_ask', { refusal, why: 'You asked for the plants by name' });
    if (viewport) {
      await page.locator('.menu-button, [aria-haspopup="menu"][aria-label*="Hetu"]').first().click();
      await page.getByRole('menuitem', { name: 'Connected AIs…' }).click();
    } else await page.locator('.who-face.ask').click();
    const all = page.locator('.ai-sends'),
      go = page.getByRole('button', { name: 'Allow once' });
    await all.waitFor();
    await page.waitForTimeout(700);
    assert.match(await all.textContent(), /Now: Say in one line what was watered\.Then: 1\. The plants/);
    assert.equal(await go.isDisabled(), true);
    await shot(`change${end}`);
    await all.evaluate((x) => x.scrollTo(0, x.scrollHeight));
    await until('the button works', () => go.isEnabled(), Boolean);
    await go.click();
    await page.getByText('Allowed once, within 5 minutes.').waitFor();
    assert.equal((await agent('access_ask', { asked })).is, 'allowed');
    assert.equal((await call()).card, 'words');
    assert.deepEqual(errors, []);
  });

for (const [where, viewport] of [
  ['the desk', null],
  ['a phone', PHONE],
])
  test(`an agent’s use of a Live card says where it goes, and runs only after a check, on ${where}`, async (t) => {
    const { page, errors, agent, send, letUse, shot, confirm } = await opened(t, viewport),
      end = viewport ? '-phone' : '';
    assert.equal((await send('PUT', '/desk/api/sensitive', { cards: ['out'], live: true })).status(), 200);
    await letUse();
    await page.reload();
    if (viewport) {
      await page.waitForTimeout(1500);
      await page.setViewportSize({ width: 1200, height: 844 });
      await tab(page, 'own').click();
      await page.setViewportSize(viewport);
    }
    await card(page, 'out').waitFor();
    await page.waitForTimeout(2500); // it looks which cards agents may use, and waits for uses
    const use = (text) => agent('card_use', { card: 'out', inputs: { text } });
    const bar = page.locator('.tool-ask'),
      go = bar.getByRole('button', { name: 'Send this once' });
    const first = use('Watering is done for today.\nNext: Tuesday, 8 AM.');
    await bar.waitFor();
    await until('the button works', () => go.isEnabled(), Boolean);
    await page.waitForTimeout(700);
    assert.match(await bar.textContent(), /To hooks\.example\.com, outside Hetu\. It can’t be taken back\./);
    await shot(`use${end}`);
    await go.click();
    await confirm();
    assert.equal((await first).state, 'done', JSON.stringify(await first));
    const long = use(LONG);
    await bar.waitFor();
    await page.waitForTimeout(700);
    assert.equal(await go.isDisabled(), true);
    await shot(`use-long${end}`);
    if (viewport) await bar.getByRole('button', { name: 'Don’t send' }).click();
    else {
      // The same in the window of all that waits, where it's allowed only once the end of it was seen too.
      await page.locator('.bar-waits').click();
      const win = page.locator('dialog.waiting'),
        send = win.getByRole('button', { name: 'Send this once' });
      await win.getByText('Scroll to the end of it to allow it.').waitFor();
      assert.equal(await send.isDisabled(), true);
      await shot('use-long-waiting');
      await win.locator('.tool-block').evaluate((x) => x.scrollTo(0, x.scrollHeight));
      await until('the button works', () => send.isEnabled(), Boolean);
      await page.waitForTimeout(700);
      await win.getByRole('button', { name: 'Don’t send' }).click();
      await win.waitFor({ state: 'detached' });
    }
    assert.equal((await long).state, 'refused');
    assert.deepEqual(errors, []);
  });
