// The switch that lets an AI read what's typed in a board's chat (desk/agents/board-users.js and talk-readers.js), used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithMac } from './mac.js';
import { tab } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look

const seeThrough = (more = {}, name = '') =>
  async function (t) {
    const d = await openWithMac(
        t,
        [['room', 'Room', { panes: [{ id: 'dial', app: 'slider', x: 0, y: 0, w: 432, h: 240 }] }]],
        { ai: 2, passkey: true, scale: PICS ? 2 : 1, ...more },
      ),
      { page } = d,
      shot = async (n) => {
        if (!PICS) return;
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${PICS}/${name}${n}.png` });
      };
    await page.reload();
    if (!more.phone) await tab(page, 'room').click();
    const win = page.locator('.board-cards'),
      panel = win.locator('.v-panel'),
      reads = panel.getByLabel('Read the chat', { exact: true }),
      chat = page.locator('.leaf.talk.of-board'),
      line = chat.getByText('can read what you write here');
    await page.locator('.board-access').click();
    await win.getByRole('tab', { name: 'Users' }).click();
    await win.locator('.v-item').first().waitFor();
    assert.equal(await reads.count(), 0, 'it’s for one AI at a time');
    await win.locator('.v-item').filter({ hasText: 'Claude' }).first().click();
    await reads.scrollIntoViewIfNeeded();
    assert.equal(await reads.inputValue(), 'no');
    await shot('1-off');
    await reads.selectOption('yes');
    const yes = page.getByRole('button', { name: /^Use / }).first();
    await yes.waitFor();
    await shot('2-check');
    await yes.click();
    await panel.locator('.u-reads .u-val.yes').waitFor();
    await shot('3-on');
    if (PICS) await page.emulateMedia({ colorScheme: 'dark' });
    await shot('3-on-dark');
    await win.getByRole('button', { name: 'Close', exact: true }).click();
    if (more.phone) {
      await page.getByRole('button', { name: 'Board settings' }).click();
      await page.getByRole('menuitem', { name: 'Chat', exact: true }).click();
    } else await page.locator('.board-talk').click();
    await line.waitFor();
    await shot('4-chat-dark');
    if (PICS) await page.emulateMedia({ colorScheme: 'light' });
    await shot('4-chat');
    await chat.getByRole('button', { name: 'Change', exact: true }).click();
    await reads.scrollIntoViewIfNeeded();
    await reads.selectOption('no');
    await panel.locator('.u-reads .u-val.no').waitFor();
    await win.getByRole('button', { name: 'Close', exact: true }).click();
    await line.waitFor({ state: 'hidden' });
    assert.deepEqual(d.errors ?? [], []);
  };

test('it’s turned on for one AI with a check, the chat says so, and leads back to it', seeThrough());
test('the same on a phone', seeThrough({ viewport: { width: 390, height: 844 }, phone: true }, 'phone-'));
