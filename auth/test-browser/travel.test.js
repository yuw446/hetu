// Travel mode in a real browser with a passkey, and a pretend computer (settings/travel.js, travel-key.js). What a real one checks is in client-go/travel_test.go.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { makeClients } from '../src/system/clients.js';
import { comeOn } from './mac.js';
import { ME, openDesk } from './open.js';
import { until } from './use.js';

const BOARD = [
  [
    'web',
    'Web',
    { camera: { x: 0, y: 0, scale: 1 }, panes: [{ id: 'b1', app: 'browser', x: 40, y: 40, w: 560, h: 460 }] },
  ],
];
const number = () => crypto.randomBytes(32).toString('base64url');

test('one passkey turns it on, and each opening is signed by this browser’s own key', async (t) => {
  let token;
  const { page, base, errors } = await openDesk(t, BOARD, {
    passkey: true,
    seed(db) {
      const c = makeClients({ db });
      token = c.pair({ code: c.code(ME).code, name: 'Mac', abilities: ['browser'] }).token;
    },
  });
  const mac = await comeOn(t, base, token, [{ engine: 'browser', id: 'browser', name: 'Chrome' }]);
  const post = (p, body) =>
    fetch(`${base}/desk/client/${p}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const is = (travel) =>
    post('offer', { offers: [{ engine: 'browser', id: 'browser', name: 'Chrome', on: true }], travel });
  /** What Hetu asks of travel mode next, answered with this. */
  let had = 0;
  const answers = async (what) => {
    const x = await until(
      'Hetu asks',
      () => mac.more.filter((x) => x.type === 'travel')[had],
      (x) => !!x,
    );
    had++;
    await post('travel', { n: x.job, ok: true, ...what });
    return x.do;
  };
  await is({ ready: true });
  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  await page.locator('dialog.settings-win').getByRole('button', { name: 'Computers' }).click();
  const part = page.locator('.travel'),
    day = await part.locator('input[type=date]').inputValue();
  await part.getByRole('button', { name: 'Turn on' }).click();
  const one = [number(), number()],
    { device } = await answers({ numbers: one, today: day, fresh: false }),
    on = await answers({});
  const pc = /computer (pc-[0-9a-f]{8}) /.exec(on.said)[1];
  assert.match(on.said, new RegExp(`^hetu travel on v1\norigin ${base}\nuntil ${day}\ndevice ${device}\nname \\w+\n`));
  assert.ok(on.said.endsWith(`computer ${pc} ${one[0]}`));
  const client = JSON.parse(Buffer.from(on.proof.client, 'base64url'));
  assert.equal(client.challenge, crypto.createHash('sha256').update(on.said).digest('base64url'));
  await is({ ready: true, until: day });
  await part.getByText(/^On until/).waitFor();
  await page.keyboard.press('Escape');

  await page.route('**/desk/api/page', (r) => r.fulfill({ json: { shows: false, why: 'refuses', far: 'Mac' } }));
  await page.click('.tab[data-board="web"]');
  await page.locator('.web-where input').fill('shop.example');
  await page.locator('.web-where input').press('Enter');
  await page.getByRole('button', { name: 'Open on Mac' }).click();
  const two = [number(), number()];
  await answers({ numbers: two, today: day, fresh: true });
  const { said, sig } = (await mac.next(0)).request.travel;
  assert.equal(said, `hetu travel open v1\norigin ${base}\ndevice ${device}\ncomputer ${pc} ${two[1]}`);
  const key = crypto.createPublicKey({ key: Buffer.from(device, 'base64url'), format: 'der', type: 'spki' });
  assert.ok(
    crypto.verify('sha256', said, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')),
    'signed by the key that the passkey signed for',
  );
  assert.deepEqual(errors, []);
});
