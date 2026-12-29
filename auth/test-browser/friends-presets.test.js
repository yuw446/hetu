// "See all" and "Edit all" in "Share live…" (desk/friends/presets.js), which cards stay out and why, and the names that are filled in the next time. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';

const MIRA = 'mira@example.com',
  JO = 'jo@example.com';

test('one press gives friends all of a board, to see or to edit, and says what stays out', async (t) => {
  const pieces = makePieces(),
    day = pieces.store.createNote(ME, { text: '# Day 1\n\nThe bell rings.', by: 'Fran' }),
    box = { w: 264, h: 120 };
  const { page, errors } = await openDesk(
    t,
    [
      [
        'b',
        'Pumpkin Rush',
        {
          camera: { x: 80, y: 90, scale: 1 },
          panes: [
            { id: 'daynote01', app: 'note', piece: day.id, title: 'Day 1', x: 0, y: 0, w: 384, h: 312 },
            { id: 'speed0001', app: 'slider', name: 'Text speed', value: 0.2, x: 432, y: 0, ...box },
            { id: 'writer001', app: 'loop', x: 432, y: 160, ...box },
            { id: 'writer002', app: 'loop', x: 432, y: 320, ...box },
            { id: 'webcam001', app: 'camera', name: 'Webcam', x: 0, y: 400, ...box },
          ],
          cables: [],
        },
      ],
    ],
    {
      ...{ passkey: true, ai: true, scale: 2, pieces: await pieces.listen(t) },
      env: (at) => ({
        FRIENDS_HOST: `${at}/friends`,
        SITES_HOST: 'hetu.example.com',
        SMTP2GO_API_KEY: 'api-0123456789abcdef',
        NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(`const f=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).includes('smtp2go')?new Response(JSON.stringify({data:{succeeded:1,email_id:'x'}}),{status:200,headers:{'content-type':'application/json'}}):f(u,o);`)}`,
      }),
    },
  );
  const win = page.locator('dialog.show-look'),
    see = win.getByRole('radio', { name: 'See all' }),
    edit = win.getByRole('radio', { name: 'Edit all' }),
    mayWrite = win.getByText('Live, and friends may write in it'),
    level = (who) => win.getByLabel(`What ${who} may do`),
    ready = (name) => until('it may start', () => win.getByRole('button', { name }).isEnabled(), Boolean),
    sure = () =>
      page
        .locator('dialog.sure')
        .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
        .click(),
    add = async (who) => {
      await win.getByLabel('Friends', { exact: true }).fill(who);
      await win.getByRole('button', { name: 'Add' }).click();
    },
    open = async () => {
      await card(page, 'speed0001').locator('.pane-bar').click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Share live…' }).click();
      await win.getByText('Cards they see').waitFor();
    },
    shot = async (name) => {
      if (!process.env.SHOTS) return;
      for (const look of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: look });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${process.env.SHOTS}/${name}-${look}.png` });
      }
      await page.emulateMedia({ colorScheme: 'light' });
      const was = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png` });
      await win.getByText('Cards they see').scrollIntoViewIfNeeded();
      await see.evaluate((n) => n.closest('.show-ways').scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}-phone-cards.png` });
      await page.setViewportSize(was);
      await page.waitForTimeout(300);
    };
  await tab(page, 'b').click();
  await open();
  assert.equal(await win.getByLabel('Board name they see').inputValue(), 'Pumpkin Rush', 'the board’s own name');
  assert.equal(await win.getByLabel('Your name').inputValue(), '');
  await win.getByText('3 cards can’t be shown: 2 run an AI, 1 isn’t possible yet').waitFor();
  assert.equal(await see.isChecked(), false, 'the note has no tick yet');
  await shot('first');
  await win.getByText('3 cards can’t be shown').click();
  await win.getByText('Loop', { exact: true }).first().waitFor();
  await shot('why');
  await win.getByText('3 cards can’t be shown').click();

  // Each caption is one sentence, and the rest is behind an info icon: a tap opens it, whole and inside the window.
  const whole = async (about) => {
    const i = win.getByRole('button', { name: about });
    await i.click();
    assert.equal(await i.getAttribute('aria-expanded'), 'true');
    // The cards may be drawn anew just now, and its words are new then too.
    const a = await until('its words are there', () => i.locator('xpath=following-sibling::*').boundingBox(), Boolean),
      w = await win.boundingBox();
    assert.ok(a.x >= w.x && a.x + a.width <= w.x + w.width && a.y > w.y && a.y + a.height <= w.y + w.height, about);
    const ground = (n) => n.evaluate((x) => getComputedStyle(x).backgroundColor);
    const mine = await ground(win);
    await until(
      'it follows the theme',
      () => ground(i.locator('xpath=following-sibling::*')),
      (x) => x === mine,
    );
    await shot(`tip-${about.split(' ').at(-1)}`);
    await i.click();
  };
  // It stays open while the cards are drawn anew behind it.
  const get = win.getByRole('button', { name: 'About what friends get' });
  await get.click();
  await get.evaluate((n) => (n.was = true));
  await win.getByLabel('Your name').fill('Fa');
  await until('the cards are drawn anew', () => get.evaluate((n) => !n.was), Boolean);
  assert.equal(await get.getAttribute('aria-expanded'), 'true');
  await get.click();
  await win.getByLabel('Your name').fill('');
  for (const about of ['About Present', 'About Work together', 'About what friends get']) await whole(about);
  await add(MIRA);
  await win.getByLabel('Your name').fill('Fran');
  await see.check();
  await win.getByText('Live, only to read').waitFor();
  assert.equal(await see.isChecked(), true);
  assert.equal(
    await win.getByRole('radio', { name: /Present/ }).isChecked(),
    true,
    'to see all they need no more than Present',
  );

  await edit.check();
  await mayWrite.waitFor();
  assert.equal(await win.getByRole('radio', { name: /Work together/ }).isChecked(), true);
  assert.equal(await level(MIRA).inputValue(), 'edit');
  await see.check();
  await win.getByText('Live, only to read').waitFor();
  assert.equal(await level(MIRA).inputValue(), 'look');
  await add(JO);
  assert.equal(await level(JO).inputValue(), 'look', 'whoever is added after See all only looks too');
  await edit.check();
  await mayWrite.waitFor();
  assert.deepEqual([await level(MIRA).inputValue(), await level(JO).inputValue()], ['edit', 'edit']);
  // One tick of one's own, and it's neither any more.
  await level(JO).selectOption('look');
  await until(
    'neither',
    async () => (await see.isChecked()) || (await edit.isChecked()),
    (x) => !x,
  );
  await edit.check();
  await win.getByLabel('Board name they see').fill('Our story');
  await win.locator('[data-key="row daynote01"] > summary').click();
  await whole('About writing in it');
  await whole('About what they read');
  await win.locator('[data-key="row daynote01"] > summary').click();
  await ready('Show live');
  await shot('edit-all');
  await win.getByRole('button', { name: 'Show live' }).click();
  await sure();
  await win.getByText('Nobody is watching yet').waitFor();

  // While it's on, less counts at once and more waits for Update, with the one check it has.
  await see.check();
  await until(
    'they only look now',
    () => level(MIRA).inputValue(),
    (x) => x === 'look',
  );
  assert.equal(await win.getByText('Edit after Update').count(), 0);
  await ready('Update');
  await edit.check();
  await win.getByText('Edit after Update').first().waitFor();
  await ready('Update');
  await shot('edit-again');
  await win.getByRole('button', { name: 'Update' }).click();
  await sure();
  await until(
    'both may edit',
    () => win.getByText('Edit after Update').count(),
    (n) => n === 0,
  );
  assert.equal(await level(MIRA).inputValue(), 'edit');
  await win.getByRole('button', { name: 'Stop showing' }).click();
  await win.getByText('Nobody sees anything yet').waitFor();
  await win.getByRole('button', { name: 'Close' }).click();

  await until(
    'the window is gone',
    () => win.count(),
    (n) => n === 0,
  );

  // The next time both names are there.
  await open();
  assert.equal(await win.getByLabel('Board name they see').inputValue(), 'Our story');
  assert.equal(await win.getByLabel('Your name').inputValue(), 'Fran');
  assert.deepEqual(errors, []);
});
