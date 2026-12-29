// Boards that stay shared until their owner ends it (src/friends/stays.js, desk/friends/staying.js, with-me.js), from both sides. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';

const MIRA = 'mira@example.com',
  JO = 'jo@example.com',
  HER = crypto.randomBytes(32).toString('base64url');

test('a board stays shared: the other person opens it from their own Hetu, and the owner sees what they did and ends it', async (t) => {
  const pieces = makePieces(),
    note = pieces.store.createNote(ME, { text: '# Day 1\n\nThe bell rings.', by: 'Fran' }),
    slider = (id, name, x) => ({ id, app: 'slider', name, value: 0.2, x, y: 0, w: 264, h: 120 }),
    camera = { x: 80, y: 90, scale: 1 };
  const { page, errors, browser, saved, base } = await openDesk(
    t,
    [
      [
        'b',
        'Pumpkin story',
        {
          camera,
          panes: [
            { id: 'daynote01', app: 'note', piece: note.id, title: 'Day 1', x: 0, y: 0, w: 384, h: 312 },
            slider('speed0001', 'Text speed', 432),
          ],
        },
      ],
      ['c', 'Light bar', { camera, panes: [slider('light0001', 'Warmth', 0)] }],
    ],
    {
      passkey: true,
      ai: true,
      scale: 2,
      pieces: await pieces.listen(t),
      seed: (db) => {
        db.exec(`CREATE TABLE IF NOT EXISTS sessions (
          id_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
        db.prepare('INSERT INTO sessions (id_hash, email, expires_at) VALUES (?, ?, ?)').run(
          crypto.createHash('sha256').update(HER).digest('base64url'),
          MIRA,
          Date.now() + 3600_000,
        );
      },
      env: (at) => ({
        FRIENDS_HOST: `${at}/friends`,
        SITES_HOST: 'hetu.example.com',
        SMTP2GO_API_KEY: 'api-0123456789abcdef',
        SIGNIN_EMAILS: `${ME},${MIRA},${JO}`,
        NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(`const f=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).includes('smtp2go')?new Response(JSON.stringify({data:{succeeded:1,email_id:'x'}}),{status:200,headers:{'content-type':'application/json'}}):f(u,o);`)}`,
      }),
    },
  );
  const shot = async (p, name, { phone = false } = {}) => {
    if (!process.env.SHOTS) return;
    const was = p.viewportSize();
    for (const look of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: look });
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${process.env.SHOTS}/${name}-${look}.png` });
    }
    await p.emulateMedia({ colorScheme: 'light' });
    if (!phone) return;
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png` });
    await p.setViewportSize(was);
    await p.waitForTimeout(400);
  };
  const win = page.locator('dialog.show-look');
  /** Share the open board until it's ended. */
  const share = async (on, people, name) => {
    await card(page, on).locator('.pane-bar').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Share live…' }).click();
    await win.getByRole('radio', { name: /Work together/ }).check();
    await win.getByLabel('Ends', { exact: true }).selectOption('stays');
    for (const x of people) {
      await win.getByLabel('Friends', { exact: true }).fill(x);
      await win.getByRole('button', { name: 'Add' }).click();
    }
    await win.getByLabel('Your name').fill('Fran');
    await win.getByLabel('Board name they see').fill(name);
    await win.getByRole('radio', { name: 'Edit all' }).check();
    await until('it may start', () => win.getByRole('button', { name: 'Share', exact: true }).isEnabled(), Boolean);
    await shot(page, `window-${on}`);
    const about = win.getByRole('button', { name: 'About sharing until you end it' });
    await about.click();
    await win.getByText('If you don’t open Hetu for 30 days it pauses.').waitFor();
    await shot(page, `about-${on}`);
    await about.click();
    await win.getByRole('button', { name: 'Share', exact: true }).click();
    await page
      .locator('dialog.sure')
      .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
      .click();
    await win.getByText('Nobody is here just now').waitFor();
    await win.getByRole('button', { name: 'Close' }).click();
  };
  await tab(page, 'b').click();
  await page.getByText('The bell rings.').waitFor();
  await share('daynote01', [MIRA, JO], 'Our story');
  await tab(page, 'c').click();
  await share('light0001', [MIRA], 'Light bar');

  // The other person, in their own Hetu.
  const theirs = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 }),
    me = (await page.context().cookies(base)).find((c) => c.name === 'fran_session');
  await theirs.addCookies([{ ...me, value: HER }]);
  const home = await theirs.newPage();
  home.setDefaultTimeout(8000);
  home.on('pageerror', (e) => errors.push(`home: ${e.stack || e}`));
  await home.goto(base);
  const list = home.locator('dialog.with-me-look');
  const openMine = async (name) => {
    await home.getByRole('button', { name: 'Hetu menu' }).click();
    const item = home.getByRole('menuitem', { name: 'Shared with me…' });
    await item.waitFor();
    if (name === 'Our story') await shot(home, 'their-menu');
    await item.click();
    await list.getByText(name).waitFor();
    if (name === 'Our story') await shot(home, 'with-me', { phone: true });
    const [tab_] = await Promise.all([theirs.waitForEvent('page'), list.getByRole('button', { name }).click()]);
    tab_.setDefaultTimeout(8000);
    tab_.on('pageerror', (e) => errors.push(`friend: ${e.stack || e}`));
    await list.getByRole('button', { name: 'Close' }).click();
    return tab_;
  };
  let friend = await openMine('Our story');
  await friend.getByText('The bell rings.').waitFor();
  await shot(friend, 'friend', { phone: true });
  const speed = async () => (await saved('b')).layout.panes.find((p) => p.id === 'speed0001').value;
  const set = async (p) => {
    await p.getByRole('slider').first().focus();
    await p.keyboard.press('End');
  };
  // Opening another board leaves the first one's page behind: it says so and does nothing on the other.
  const other = await openMine('Light bar');
  await other.locator('.pane-bar', { hasText: 'Warmth' }).waitFor();
  await set(friend);
  await friend
    .getByText(/You opened another board/)
    .first()
    .waitFor();
  assert.equal(await speed(), 0.2);
  assert.equal((await saved('c')).layout.panes[0].value, 0.2);
  await other.close();
  await friend.close();
  friend = await openMine('Our story');
  await friend.getByText('The bell rings.').waitFor();
  await set(friend);
  await until('set', speed, (v) => v === 1);

  // The owner comes back: the bar says there's something new.
  await tab(page, 'b').click();
  const pill = page.locator('.show-pill');
  await pill.getByText('1 new').waitFor();
  await shot(page, 'pill', { phone: true });
  // An agent's words wait until they let them be seen.
  pieces.store.saveNote(ME, note.id, { text: '# Day 1\n\nThe bell rings.\n\nFrom my mail: Bluebeard', by: 'Claude' });
  await page.getByText('Not shown to friends yet').waitFor({ timeout: 30_000 });
  await shot(page, 'waits');
  assert.equal(await friend.getByText('Bluebeard').count(), 0);
  await page.getByRole('button', { name: 'Let them see it' }).click();
  await friend.getByText('Bluebeard').waitFor({ timeout: 20_000 });

  await pill.click();
  await win.locator('.show-did summary').click();
  await win.getByText('Also shared until you end it').waitFor();
  await shot(page, 'window-did', { phone: true });
  await pill.getByText('new').waitFor({ state: 'detached' });
  await win.getByRole('button', { name: /^Keep/ }).click();
  await win.locator('.show-did').waitFor({ state: 'detached' });
  assert.equal(await speed(), 1);
  await win.getByRole('button', { name: 'End sharing “Light bar”' }).click();
  await win.getByText('Also shared until you end it').waitFor({ state: 'hidden' });
  // Taken off: out at once, while the share goes on for the others.
  await win.getByRole('button', { name: `Take ${MIRA} off` }).click();
  await friend.getByText('This has ended', { exact: true }).waitFor();
  await shot(friend, 'friend-ended');
  assert.equal((await win.getByText(JO).count()) > 0, true);
  await win.getByRole('button', { name: 'End sharing', exact: true }).click();
  await win.getByRole('button', { name: 'Close' }).click();
  await pill.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
