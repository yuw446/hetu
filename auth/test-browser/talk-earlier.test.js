// A long chat opens with its last messages, and a line on top brings the ones before (desk/agents/talk-earlier.js). With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTalks } from '../src/agents/talks.js';
import { makeWishes } from '../src/agents/wishes.js';
import { openWithMac } from './mac.js';
import { ME } from './open.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 0, y: 0, w: 288, h: 168 }],
  cables: [],
};

test('earlier messages come at a press, and what was read stays where it was', async (t) => {
  const { page } = await openWithMac(t, [['first', 'First', LAYOUT]], {
    scale: 2,
    passkey: true,
    seed(db, desk) {
      makeTalks({ db, desk, wishes: makeWishes({ db, desk }) });
      const put = db.prepare(
        "INSERT INTO desk_talks (email, card, conn, words, seen, at) VALUES (?, 'speed', 'agent', ?, 1, ?)",
      );
      for (let i = 1; i <= 350; i++)
        put.run(ME, `Answer ${i}. The slider goes from 0 to 1.`, Date.now() - (400 - i) * 60_000);
    },
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.reload();
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  await tab(page, 'first').click();
  await card(page, 'speed').locator('[data-act="talk"]').click();
  const log = page.locator('.talk-log:not(.talk-story)'),
    said = log.locator('.talk-ai'),
    line = log.locator('.talk-earlier');
  await until(
    'the messages',
    () => said.count(),
    (n) => n === 100,
  );
  assert.equal((await line.textContent()).trim(), 'Show earlier messages (250)');
  await line.scrollIntoViewIfNeeded();
  await shot('earlier');
  const at = () => log.getByText('Answer 251.').evaluate((n) => Math.round(n.getBoundingClientRect().top)),
    was = await at();
  await line.click();
  await until(
    'the messages',
    () => said.count(),
    (n) => n === 300,
  );
  assert.ok(Math.abs((await at()) - was) < 40, 'what was read stays where it was');
  assert.equal((await line.textContent()).trim(), 'Show earlier messages (50)');
  await shot('earlier-more');
  await line.click();
  await until(
    'the messages',
    () => said.count(),
    (n) => n === 350,
  );
  assert.equal(await line.count(), 0);
  assert.deepEqual(errors, []);
});
