// An outside AI connected to Work, from the menu's steps to where it shows and how Personal ends it. With PICS=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const CB = 'https://claude.ai/api/mcp/auth_callback';

async function choose(page, which, first = false) {
  await page.locator('.mark').click();
  await page.locator(`.profile-pick [data-profile="${which}"]`).click();
  if (first) await page.locator('.profile-go').click();
  await page.locator(which === 'work' ? '.mark.in-work' : '.mark:not(.in-work)').waitFor();
  await page.locator('.tab').first().waitFor();
}

/** The page Claude would open in this browser: its Allow is pressed, and it gives a way to call tools. */
async function allow(page, base, at, shot) {
  const ask = await page.context().newPage(),
    verifier = crypto.randomBytes(48).toString('base64url'),
    { client_id } = await (
      await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ redirect_uris: [CB], client_name: 'Claude' }),
      })
    ).json(),
    q = new URLSearchParams({
      client_id,
      redirect_uri: CB,
      response_type: 'code',
      state: 'st',
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: at,
    });
  await ask.route('https://claude.ai/**', (r) => r.fulfill({ body: 'back in Claude' }));
  await ask.goto(`${base}/oauth/authorize?${q}`);
  await ask.getByRole('heading', { name: 'Connect an AI to Work?' }).waitFor();
  await shot('work-allow', ask);
  await ask.getByRole('button', { name: 'Allow' }).click();
  await ask.waitForURL(`${CB}**`);
  const code = new URL(ask.url()).searchParams.get('code');
  await ask.close();
  const { access_token } = await (
    await fetch(`${base}/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id,
        redirect_uri: CB,
        code_verifier: verifier,
      }),
    })
  ).json();
  return async (name, args = {}) => {
    const r = await fetch(`${base}/boards/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${access_token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    return r.status === 200 ? (await r.json()).result : { status: r.status };
  };
}

test('an AI is connected to Work, is seen and paused there, and Personal says so and ends it', async (t) => {
  const { page, base, errors } = await openDesk(t, [['diary', 'My diary', { panes: [] }]], { work: true, scale: 2 }),
    missing = [],
    shot = async (name, on = page) => {
      if (!process.env.PICS) return;
      await on.waitForTimeout(400);
      await on.screenshot({ path: `${process.env.PICS}/${name}.png` });
      const was = on.viewportSize();
      await on.emulateMedia({ colorScheme: 'dark' });
      await on.setViewportSize({ width: 390, height: 844 });
      await on.waitForTimeout(500);
      await on.screenshot({ path: `${process.env.PICS}/${name}-phone.png` });
      await on.emulateMedia({ colorScheme: 'light' });
      await on.setViewportSize(was);
    };
  await tab(page, 'diary').waitFor();
  await choose(page, 'work', true);
  page.on('response', (r) => r.status() === 404 && missing.push(new URL(r.url()).pathname));
  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: 'Connect your AI…' }).click();
  const steps = page.locator('dialog.connect');
  await steps.getByText('Hetu Work', { exact: true }).waitFor();
  assert.match(await steps.innerText(), /or anything in Personal/);
  assert.match(await steps.innerText(), /Sign in as fran@example\.com/);
  assert.match(await steps.innerText(), /--scope user hetu-work /);
  await shot('work-connect');
  const at = await steps.locator('.copy-row code').first().innerText();
  await page.keyboard.press('Escape');
  const use = await allow(page, base, at, shot);
  // What it makes comes to the open page, and it's in the bar.
  const { structuredContent: made } = await use('board_make', { name: 'Plans', cards: [{ key: 'a', kind: 'slider' }] });
  await page.getByRole('tab', { name: /Plans/ }).or(tab(page, made.board.id)).first().click();
  await use('board_add_card', { board: 'Plans', kind: 'wave' });
  await until(
    'both cards show',
    () => page.locator('.pane[data-id]').count(),
    (n) => n === 2,
  );
  await page
    .locator('.who')
    .getByRole('button', { name: /Claude/ })
    .click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  const list = page.getByRole('dialog', { name: 'Connected AIs' });
  await list.waitFor();
  await page.waitForTimeout(500);
  await shot('work-ais');
  await list.getByRole('button', { name: 'Stop everything' }).click();
  await list.getByRole('button', { name: 'Let it go on' }).waitFor();
  assert.match((await use('board_get')).content[0].text, /stopped everything/);
  await list.getByRole('button', { name: 'Let it go on' }).click();
  await list.getByText('Do that in Personal').waitFor();
  await shot('work-stopped');
  await list.getByRole('button', { name: 'Close' }).click();
  await choose(page, 'personal');
  assert.equal(
    await page
      .locator('.who')
      .getByRole('button', { name: /Claude/ })
      .count(),
    0,
  );
  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Agent instructions' }).click();
  await page.locator('dialog').getByText('AIs connected to Work').waitFor();
  await shot('personal-settings');
  await page.locator('dialog').getByRole('button', { name: 'Your account' }).click();
  await page.getByText('The boards in your Work profile (1 AI)').waitFor();
  await shot('account');
  await page.getByRole('button', { name: /^Disconnect/ }).click();
  await page.getByRole('heading', { name: 'Disconnect' }).waitFor();
  assert.equal((await use('board_get')).status, 401);
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});
