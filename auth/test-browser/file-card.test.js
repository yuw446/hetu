// A File card with a .blend (desk/cards/file.js), used on a desk in a real browser. Its note and the Mac's programs are pretended here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, middle, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const FILE = '/desk/files/0123456789abcdef/River-Chart.blend';

async function blend(t) {
  const mac = { to: [], now: null, why: { is: 'off', computer: 'Mac-mini-2', programs: ['Blender'] } };
  const got = await openDesk(t, [
      [
        'own',
        'Own',
        {
          panes: [
            {
              id: 'scene',
              app: 'file',
              piece: 'abcd1234',
              file: 'other',
              title: 'River Chart.BLEND',
              x: 0,
              y: 0,
              w: 408,
              h: 336,
            },
          ],
        },
      ],
    ]),
    { page } = got;
  const json = (body) => (route) => route.fulfill({ json: typeof body === 'function' ? body() : body });
  await page.route(
    '**/desk/api/notes/abcd1234',
    json({ note: { id: 'abcd1234', title: 'River Chart.BLEND', body: `[River Chart.BLEND](${FILE})`, version: 1 } }),
  );
  await page.route('**/desk/api/filed/abcd1234', json({}));
  await page.route(
    '**/desk/api/opened?**',
    json(() => mac),
  );
  await page.route(`**${FILE}`, (route) => route.fulfill({ body: 'BLENDER' }));
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), notes: true } });
  });
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.reload();
  await tab(page, 'own').click();
  const it = card(page, 'scene');
  await it.waitFor();
  const shot = (name) => PICS && it.screenshot({ path: `${PICS}/${name}.png` });
  return { ...got, mac, it, shot };
}

test('“Open in a program” is grey and says what to do, and works once a program is there', async (t) => {
  const { page, errors, mac, it, shot } = await blend(t);
  const grey = it.getByRole('button', { name: 'Open in a program, not ready' }),
    open = it.getByRole('button', { name: 'Open in a program', exact: true }),
    tip = it.getByRole('tooltip');
  await grey.waitFor();
  assert.equal(await tip.isVisible(), false);
  const at = await middle(grey);
  await grey.hover();
  await tip
    .getByText('On Mac-mini-2, click Hetu’s five dots in the menu bar, open Settings and tick Blender under Programs.')
    .waitFor();
  await page.waitForTimeout(400); // it fades in
  await shot('grey');
  await page.mouse.move(1200, 700);
  await until(
    'the tip goes',
    () => tip.isVisible(),
    (x) => !x,
  );
  await grey.dispatchEvent('click'); // a tap, where nothing hovers
  await until(
    'a tap shows it',
    () => tip.isVisible(),
    (x) => x,
  );
  mac.to = [{ id: 'mac/blender', name: 'Blender on Mac-mini-2', on: true }];
  delete mac.why;
  await page.waitForTimeout(4200); // it asks again no sooner than after LOOK
  await it.locator('.file-look').hover();
  await open.waitFor();
  assert.equal(await grey.count(), 0);
  const then = await middle(open);
  assert.ok(Math.hypot(then.x - at.x, then.y - at.y) < 2, 'in the same place'); // the card was still growing a bit as it came in
  await shot('ready');
  await open.click();
  await it.getByText('Blender on Mac-mini-2').waitFor();
  assert.deepEqual(errors, []);
});

test('Share asks for a second press once, and then says that the browser won’t', async (t) => {
  const { errors, it, shot } = await blend(t);
  const share = it.getByRole('button', { name: 'Share to another app' });
  await share.click();
  await it.getByText('Press Share once more to send it').waitFor();
  await share.click();
  await it.getByText('Can’t share it here').waitFor();
  await shot('share');
  assert.deepEqual(errors, []);
});
