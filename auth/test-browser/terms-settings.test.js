// Privacy in Settings (desk/settings/terms.js): both texts, and what it says to whoever agreed and to the owner, who isn't asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk, ME } from './open.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look

const TERMS = {
  TERMS_WHO: 'Test Owner, Test Lab',
  TERMS_CONTACT: 'hi@example.com',
  TERMS_PLACE: 'Testland',
  TERMS_AGE: '18',
  TERMS_SERVER: 'Testland',
  TERMS_HOST: 'Testhost',
  TERMS_BACKUPS: 'Copies are kept at home.',
  TERMS_LAW: 'Testland',
};

/** Opens the page by the search, as someone who looks for it would. */
async function open(page, typed, touch) {
  const press = (l) => (touch ? l.tap() : l.click());
  await press(page.locator('.mark').first());
  await press(page.locator('.menu').getByText('Settings…'));
  const win = page.locator('dialog.settings-win');
  await win.getByRole('searchbox').fill(typed);
  await press(win.locator('.win-list.found .win-item', { hasText: 'Privacy' }).first());
  await win.locator('.set-page').getByText('User agreement', { exact: true }).waitFor();
  return win;
}
async function look(t, who, o) {
  const { page, browser, base, errors } = await openDesk(t, [['own', 'Mine', { panes: [] }]], {
    viewport: { width: 1280, height: 860 },
    scale: 2,
    ...o,
  });
  const win = await open(page, 'acknowledgement');
  assert.deepEqual(
    await win.locator('.set-page a.plain').evaluateAll((all) => all.map((a) => a.getAttribute('href'))),
    ['/privacy', '/terms'],
  );
  if (PICS) {
    const pic = async (p, name) => {
      await p.waitForTimeout(400); // what fades is there
      await p.screenshot({ path: `${PICS}/${who}-${name}.png` });
    };
    await pic(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await pic(page, 'dark');
    const c = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      storageState: await page.context().storageState(),
    });
    const phone = await c.newPage();
    await phone.goto(base);
    await open(phone, 'privacy', true);
    await pic(phone, 'phone');
    await c.close();
  }
  assert.deepEqual(errors, []);
  return win.locator('.set-page .win-note', { hasText: 'Last changed' }).textContent();
}

test('the owner reads that they aren’t asked, and no date of agreeing', async (t) => {
  const says = await look(t, 'owner', { env: () => TERMS });
  assert.match(says, /^Last changed .*20\d\d\. You run this Hetu, so you’re not asked to agree\.$/);
});
test('someone invited reads when they agreed', async (t) => {
  const says = await look(t, 'invited', {
    env: () => ({ ...TERMS, OWNER_EMAILS: 'owner@example.com' }),
    seed: (db) => {
      db.exec(
        'CREATE TABLE IF NOT EXISTS agreed (email TEXT NOT NULL, version INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, version));',
      );
      db.prepare('INSERT INTO agreed VALUES (?, 1, ?)').run(ME, Date.UTC(2026, 11, 26, 12));
    },
  });
  assert.match(says, /^Last changed .*\. You agreed on .*26.*2026\.$/);
});
