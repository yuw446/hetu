// The story of a website (settings/site-story.js) in a real browser, with the real server: each update in it, going back to one, and deleting one. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const V = { name: 'video', type: 'video', label: 'Picture' },
  CODE = `<canvas id="view" width="640" height="360" style="width:100%"></canvas><label for="size">Dot size</label><input type="range" id="size">
<script>const pen = document.getElementById('view').getContext('2d'); let size = 40;
const at = document.getElementById('size'); at.value = size;
hetu.ready.then((s) => { size = s?.size ?? size; at.value = size; }); at.addEventListener('input', () => { size = Number(at.value); hetu.save({ size }); });
const tick = () => { pen.fillStyle = '#15181d'; pen.fillRect(0, 0, 640, 360); pen.fillStyle = '#f2b84b'; pen.font = 'bold ' + 2 * size + 'px sans-serif'; pen.fillText('neo', 60, 220); hetu.send('video', document.getElementById('view')); requestAnimationFrame(tick); };
tick();</script>`;

test('a Website card tells every update, and goes back to one with the owner’s check', async (t) => {
  const { page, errors, agent } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'web', app: 'site', name: 'Neotype', x: 0, y: 0, w: 480, h: 360 }], cables: [] }]],
    {
      ai: true,
      passkey: true,
      viewport: { width: 1180, height: 800 },
      env: () => ({ SITES_HOST: 'hetu.example.com' }),
    },
  );
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const letters = await agent('artifact_make', {
    board: 'b',
    name: 'Letters',
    about: 'Draws letters for the page.',
    code: CODE,
    outlets: [V],
    cords: [{ from: 'this', out: 'video', to: 'web', in: 'video' }],
  });
  assert.ok(letters.card, JSON.stringify(letters));
  await page.reload();
  await tab(page, 'b').click();
  const win = page.locator('dialog.site-story'),
    story = async () => {
      await card(page, 'web')
        .locator('.pane-bar')
        .click({ button: 'right', position: { x: 60, y: 10 } });
      await page.getByRole('menuitem', { name: 'Website version history…' }).click();
      await win.waitFor();
    };
  await story();
  await win.getByText('Nothing was put online from this card yet').waitFor();
  await shot('empty');
  await page.keyboard.press('Escape');

  const publish = page.locator('dialog.site-look:not(.site-story)'),
    put = async (label) => {
      await card(page, 'web')
        .getByRole('button', { name: /^(Put online|Update)…$/ })
        .click();
      await publish.waitFor();
      const go = publish.locator('footer').getByRole('button', { name: label, exact: true });
      await until('the press', () => go.isEnabled(), Boolean);
      await go.click();
    },
    done = async (text) => {
      const key = page.getByRole('button', { name: /passkey|Touch ID|Continue/i }).last();
      const toast = page.locator('.toast').filter({ hasText: text });
      await until(
        text,
        async () => {
          if (await toast.count()) return true;
          if (await key.isVisible().catch(() => false)) await key.click().catch(() => {});
          return false;
        },
        Boolean,
      );
    };
  await until('the picture', () => card(page, 'web').getByRole('button', { name: 'Put online…' }).isVisible(), Boolean);
  const dots = async (n) => {
    await page.frameLocator(`.pane[data-id="${letters.card}"] iframe`).getByLabel('Dot size').fill(n);
    await page.waitForTimeout(2000); // it's saved, and Hetu notes that its code ran
  };
  await dots('44');
  await put('Put online');
  await done('is online');
  await page.keyboard.press('Escape');
  await publish.waitFor({ state: 'detached' });
  await dots('72');
  await put('Update');
  await done('is updated');
  await shot('publish');

  // From the window that publishes it opens too, on top of it.
  await publish.getByRole('button', { name: 'Version history', exact: true }).click();
  await win.locator('.v-item').first().waitFor();
  await page.keyboard.press('Escape');
  await win.waitFor({ state: 'detached' });
  assert.equal(await publish.isVisible(), true);
  await page.keyboard.press('Escape');
  await publish.waitFor({ state: 'detached' });

  await story();
  const items = win.locator('.v-item');
  await until(
    'two of them',
    () => items.count(),
    (n) => n === 2,
  );
  assert.match(await items.first().innerText(), /Update\s+Online now · Letters/);
  assert.match(await items.last().innerText(), /Put online/);
  await win.locator('.site-news').getByText('Letters').waitFor();
  assert.equal(await win.locator('.v-foot button').count(), 0, 'what’s online has no way back');
  await win.locator('.site-news summary').first().click();
  await shot('wide');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('dark');
  await page.setViewportSize({ width: 390, height: 780 });
  await shot('phone-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await shot('phone-list');
  await items.last().click();
  await win.getByRole('button', { name: 'All pages' }).waitFor();
  await shot('phone-page');
  await page.setViewportSize({ width: 1180, height: 800 });
  await shot('earlier');
  await win.getByRole('button', { name: 'Go back to this page' }).click();
  await shot('ask');
  await win.getByRole('button', { name: 'Cancel' }).click();
  // Marked as sensitive while the window is open: it's said before the press.
  const marked = async (on) => {
    await page.unroute('**/desk/api/site/story?name=*&n=1');
    if (on)
      await page.route('**/desk/api/site/story?name=*&n=1', async (r) => {
        const answer = await r.fetch();
        await r.fulfill({ json: { ...(await answer.json()), closed: { marked: ['Letters'], reached: ['Tube'] } } });
      });
  };
  await marked(true);
  await win.getByRole('button', { name: 'Go back to this page' }).click();
  await win.getByText('“Letters” is marked as sensitive now. Private data has reached “Tube” since.').waitFor();
  assert.equal(await win.getByRole('button', { name: 'Go back anyway' }).isVisible(), true);
  await shot('closed');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('closed-phone');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1180, height: 800 });
  await win.getByRole('button', { name: 'Cancel' }).click();
  await marked(false);
  await win.getByRole('button', { name: 'Go back to this page' }).click();
  await win.getByRole('button', { name: 'Go back', exact: true }).click();
  const sure = page.locator('dialog.sure');
  await sure.waitFor();
  await sure.locator('.connect-body button').last().click();
  await win.getByText('Done. This page is online.').waitFor();
  assert.equal(await items.count(), 3);
  assert.match(await items.first().innerText(), /Went back\s+Online now/);
  await shot('went-back');

  await items.nth(1).click();
  await win.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete this page…' }).click();
  await shot('ask-delete');
  await win.getByRole('button', { name: 'Delete it' }).click();
  await until(
    'one fewer',
    () => items.count(),
    (n) => n === 2,
  );
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });

  // Offline, the card still knows its pages.
  await card(page, 'web').getByRole('button', { name: 'Update…' }).click();
  await publish.locator('footer').getByRole('button', { name: 'Take offline' }).click();
  await done('is offline');
  await page.keyboard.press('Escape');
  await publish.waitFor({ state: 'detached' });
  await story();
  await win.getByText(/^Offline\. These pages are kept until/).waitFor();
  await shot('offline');
  assert.deepEqual(errors, []);
});
