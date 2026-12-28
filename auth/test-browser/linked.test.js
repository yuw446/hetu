// Connected apps (desk/settings/linked.js) and the question before a use of one (desk/agents/app-asks.js), on a desk in a real browser. The apps are only rows on the server: nothing here
// reaches one. Signing in and using them is tried in test/agents/apps.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { stampOf } from '../src/agents/app-gate.js';
import { makeAppStore } from '../src/agents/app-store.js';
import { openDesk, ME } from './open.js';
import { until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const READS = { readOnlyHint: true };
const tool = (name, description, properties = {}, annotations = READS) => ({
  name,
  description,
  annotations,
  inputSchema: { type: 'object', properties },
});
const PANTRY = [
  tool('find_food', 'Finds what is in the pantry, <b>by name</b> or by place.', {
    query: { type: 'string' },
    where: { type: 'string', description: 'Which shelf' },
  }),
  tool('open_today', 'Says whether the shop is open.', { late: { type: 'boolean' } }),
  tool('old_list', 'Reads last year’s list.'),
  tool('add_food', 'Puts something on a shelf.', { what: { type: 'string' } }, { destructiveHint: false }),
  tool('buy', 'Buys something.', { what: { type: 'string' } }, { readOnlyHint: false }),
];
const NOTION = [
  tool('notion-search', 'Search your workspace.', { query: { type: 'string' } }),
  tool('notion-fetch', 'Read one page.', { id: { type: 'string' } }),
  tool('notion-create-pages', 'Make pages.', { pages: { type: 'array' } }, {}),
  tool('notion-move-pages', 'Move pages.', {}, {}),
];

async function world(t, o = {}) {
  const seed = (db) => {
    const store = makeAppStore({ db, secret: Buffer.alloc(32) }),
      now = Date.now();
    const put = (r, tools) => {
      store.add({ email: ME, header: '', place: '', ...r }, null, now);
      db.prepare('UPDATE desk_apps SET looked = ? WHERE id = ?').run(now, r.id);
      const kind = r.kind;
      for (const x of tools)
        db.prepare('INSERT INTO desk_app_tools (app, tool, stamp, shape, state) VALUES (?, ?, ?, ?, ?)').run(
          r.id,
          x.name,
          stampOf(x, kind),
          JSON.stringify(x),
          x.name === 'old_list' ? 'changed' : 'off',
        );
    };
    if (o.none) return;
    put(
      {
        id: `a-${'1'.repeat(16)}`,
        kind: 'notion',
        name: 'Notion',
        url: 'https://mcp.notion.com/mcp',
        how: 'signin',
        place: 'mcp.notion.com',
      },
      NOTION,
    );
    put(
      { id: `a-${'2'.repeat(16)}`, kind: 'custom', name: 'Pantry', url: 'https://pantry.example.com/mcp', how: 'none' },
      PANTRY,
    );
  };
  const got = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: 2, seed, ...o });
  const { page } = got;
  await page.goto(`${got.base}/?apps`);
  const win = page.locator('dialog.linked-win');
  await win.waitFor();
  const pic = async (name) => {
    if (!PICS) return;
    await page.waitForTimeout(400); // what fades is there
    await page.screenshot({ path: `${PICS}/${name}.png` });
  };
  /** What the check that it's Fran leaves behind (desk/settings/check.js). */
  const sure = (step, of) => page.request.get(`${got.base}/login?check=${step}&of=${of}&rd=/`);
  return { ...got, win, pic, sure };
}

test('an app is there with its agents and tools, all off, and each switch is kept', async (t) => {
  const { page, win, errors, base, pic, sure } = await world(t, { scale: 2 });
  const state = async () => (await (await page.request.get(`${base}/desk/api/linked`)).json()).apps;
  await win.locator('.win-item', { hasText: 'Pantry' }).click();
  await win.getByRole('heading', { name: 'Pantry' }).waitFor();
  assert.equal(await win.locator('input:checked, [aria-checked="true"]').count(), 0);
  assert.equal(
    await win.locator('.app-says', { hasText: '<b>by name</b>' }).count(),
    1,
    'an app’s own words are only text',
  );
  assert.equal(await win.locator('li', { hasText: 'buy' }).getByText('Asks every time').count(), 1);
  await pic('app-off');
  const all = win.locator('li', { hasText: 'find_food' }).locator('details');
  await all.locator('summary').click();
  assert.match(
    await all.locator('pre').innerText(),
    /by place[\s\S]*"where"[\s\S]*Which shelf/,
    'all that an agent reads',
  );
  await pic('app-all');
  await all.locator('summary').click();
  await sure('let-app', `a-${'2'.repeat(16)}_c-${'1'.repeat(16)}`);
  await win.getByRole('switch', { name: 'Claude' }).click();
  await win.getByRole('switch', { name: 'find_food' }).click();
  await win.getByRole('switch', { name: 'open_today' }).click();
  await until('kept', state, (s) => s[1].lets.length === 1 && s[1].tools.filter((x) => x.state === 'on').length === 2);
  await win.locator('li', { hasText: 'open_today' }).getByLabel('Without asking me').click();
  await until('let through', state, (s) => s[1].tools[1].free === true);
  await pic('app-on');
  await win.locator('.win-item', { hasText: 'Notion' }).click();
  await win.getByRole('heading', { name: 'Notion' }).waitFor();
  assert.equal(await win.getByText('1 more tool stays out').count(), 1);
  await pic('app-notion');
  assert.deepEqual(errors, []);
});

test('“Allow all” says what it turns on first, and “Turn all off” takes it back', async (t) => {
  const { page, win, errors, base, pic } = await world(t, { scale: 2 });
  const on = async () =>
    (await (await page.request.get(`${base}/desk/api/linked`)).json()).apps[1].tools
      .filter((x) => x.state === 'on')
      .map((x) => x.name)
      .join();
  await win.locator('.win-item', { hasText: 'Pantry' }).click();
  await win.getByRole('heading', { name: 'Pantry' }).waitFor();
  const bar = win.locator('.app-bar'),
    foot = win.locator('.win-foot');
  assert.match(await bar.innerText(), /0 of 5 on/);
  assert.equal(await bar.getByRole('button', { name: 'Turn all off' }).count(), 0);
  await bar.scrollIntoViewIfNeeded();
  await pic('all-bar');
  await bar.getByRole('button', { name: 'Allow all' }).click();
  assert.match(
    await foot.innerText(),
    /Turn on 4 tools\? 2 look things up, 2 change things\. Agents still ask you first\./,
  );
  assert.equal(await on(), '', 'nothing yet');
  await pic('all-ask');
  await foot.getByRole('button', { name: 'Cancel' }).click();
  await foot.getByRole('button', { name: 'Disconnect' }).waitFor();
  await bar.getByRole('button', { name: 'Allow all' }).click();
  await foot.getByRole('button', { name: 'Only the 2 that look' }).click();
  await until('the looking ones', on, (x) => x === 'find_food,open_today');
  await bar.getByText('2 of 5 on').waitFor();
  await bar.getByRole('button', { name: 'Allow all' }).click();
  const at = () => win.locator('.win-rows').evaluate((x) => x.scrollTop),
    was = await at();
  await foot.getByRole('button', { name: 'Allow all' }).click();
  await until('all but the changed one', on, (x) => x === 'find_food,open_today,add_food,buy');
  await bar.getByText('no agent may use them yet').waitFor();
  assert.ok(Math.abs((await at()) - was) < 2, 'the list stays where it was');
  await pic('all-on');
  await win.getByRole('switch', { name: 'buy' }).click();
  await bar.getByText('3 of 5 on').waitFor();
  await bar.getByRole('button', { name: 'Turn all off' }).click();
  await until('off', on, (x) => x === '');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await bar.getByRole('button', { name: 'Allow all' }).click();
  await pic('all-ask-phone');
  assert.deepEqual(errors, []);
});

test('an app that goes ahead without asking says so, and in the agent’s row too', async (t) => {
  const w = await world(t, { scale: 2 }),
    { page, base, win, errors, agent, pic, sure } = w,
    id = await mayChange(w);
  const knob = win.getByRole('switch', { name: 'Go ahead without asking me' });
  assert.equal(await win.getByText('May also change things, with my yes').count(), 2);
  await knob.scrollIntoViewIfNeeded();
  await sure('skip-app', id);
  await knob.click();
  await until(
    'kept',
    async () => (await (await page.request.get(`${base}/desk/api/linked`)).json()).apps[1].skips,
    (x) => x === true,
  );
  await win.getByText('May also change things, without asking').first().waitFor();
  await pic('ahead');
  await win.getByRole('button', { name: 'About going ahead without asking' }).click();
  assert.match(
    await win.locator('#app-skip-tip').innerText(),
    /goes to pantry\.example\.com, and Hetu trusts what the app says.*Other people may see/s,
  );
  assert.equal(await win.evaluate((d) => d.scrollTop), 0, 'the words behind the “i” open inside the page');
  await pic('ahead-tip');
  await win.getByRole('button', { name: 'About going ahead without asking' }).click();
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await pic('ahead-phone');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.keyboard.press('Escape');
  await agent('app_use', { tool: `${id}/add_food`, inputs: { what: 'Rice' } }); // the app isn't there, so it fails without a question
  await page.locator('.who-face.agent').first().click();
  const row = page.locator('.app-session', { hasText: 'Goes ahead in Pantry without asking you.' });
  await row.waitFor();
  await page.waitForTimeout(700); // it takes no press right after it was drawn
  await page.getByRole('button', { name: 'See changes' }).click();
  await page.locator('.app-changes summary', { hasText: 'without asking' }).waitFor();
  await pic('ahead-row');
  assert.deepEqual(errors, []);
});

test('disconnecting asks first', async (t) => {
  const { page, win, errors, base } = await world(t);
  await win.locator('.win-item', { hasText: 'Pantry' }).click();
  await win.getByRole('button', { name: 'Disconnect' }).click();
  await win.getByRole('button', { name: 'Keep' }).click();
  await win.getByRole('button', { name: 'Disconnect' }).click();
  await win.locator('.win-ask + .danger').click();
  await until(
    'gone',
    async () => (await (await page.request.get(`${base}/desk/api/linked`)).json()).apps.map((a) => a.name),
    (x) => x.join() === 'Notion',
  );
  await win.getByRole('heading', { name: 'Notion' }).waitFor();
  assert.deepEqual(errors, []);
});

test('connecting one: the form says what’s wrong, and shows both addresses before the sign-in', async (t) => {
  const { page, win, errors, base, pic, sure } = await world(t, { none: true, scale: 2 });
  await pic('add');
  await win.locator('.key-kind', { hasText: 'Another app' }).click();
  await win.getByLabel('Address').fill(`${base}/mcp`);
  await sure(
    'link-app',
    crypto
      .createHash('sha256')
      .update(JSON.stringify(['url', `${base}/mcp`]))
      .digest('base64url'),
  );
  await win.getByRole('button', { name: 'Next' }).click();
  await win.locator('.set-line .bad').waitFor();
  await pic('add-refused');
  await page.route('**/desk/api/linked/begin', (r) =>
    r.fulfill({
      json: { go: 'https://sign.example.net/authorize', place: 'sign.example.net', host: 'pantry.example.com' },
    }),
  );
  await win.getByLabel('Name').fill('Pantry');
  await win.getByLabel('Address').fill('https://pantry.example.com/mcp');
  await win.getByRole('button', { name: 'Next' }).click();
  const go = win.getByRole('link', { name: 'Go to sign.example.net' });
  await go.waitFor();
  assert.equal(await go.getAttribute('href'), 'https://sign.example.net/authorize');
  assert.equal(await win.locator('dd', { hasText: 'pantry.example.com' }).count(), 1);
  await pic('add-where');
  assert.deepEqual(errors, []);
});

test('Gmail: what to set up at Google first, once, and what the sign-in allows', async (t) => {
  const { page, win, errors, pic, sure, base } = await world(t, { none: true, scale: 2 });
  await win.locator('.key-kind', { hasText: 'Gmail' }).click();
  const id = win.getByLabel('Client ID'),
    secret = win.getByLabel('Client secret'),
    next = win.getByRole('button', { name: 'Next' });
  assert.equal(await win.locator('.app-hand code').innerText(), `${base}/auth/apps/callback`);
  assert.equal(await win.getByRole('link', { name: 'Open the setup page at Google' }).getAttribute('target'), '_blank');
  await pic('gmail-setup');
  await win.locator('.key-kind', { hasText: 'Notion' }).click();
  assert.equal(await id.count(), 0);
  await win.locator('.key-kind', { hasText: 'Gmail' }).click();
  await sure(
    'link-app',
    crypto
      .createHash('sha256')
      .update(JSON.stringify(['kind', 'gmail']))
      .digest('base64url'),
  );
  await id.fill('not an id');
  await secret.fill('GOCSPX-pretend_secret_0123456789');
  await next.click();
  await win.locator('.set-line .bad', { hasText: 'client ID' }).waitFor();
  await pic('gmail-wrong');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await pic('gmail-setup-phone');
  assert.equal(
    await win.evaluate((d) => [d, ...d.querySelectorAll('.win-rows')].some((x) => x.scrollWidth > x.clientWidth + 1)),
    false,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  let sent = null;
  await page.route('**/desk/api/linked/begin', (r) => {
    sent = r.request().postDataJSON();
    return r.fulfill({
      json: {
        go: 'https://accounts.google.com/o/oauth2/v2/auth',
        place: 'accounts.google.com',
        host: 'gmailmcp.googleapis.com',
        more: [],
        allows: ['read your mail'],
        note: 'Hetu can miss one.',
      },
    });
  });
  await id.fill(' 123456789012-abcdefghijklmnop.apps.googleusercontent.com ');
  await next.click();
  await win.getByText('Hetu asks to read your mail, and nothing more. Hetu can miss one.').waitFor();
  assert.deepEqual(sent, {
    kind: 'gmail',
    client: {
      id: '123456789012-abcdefghijklmnop.apps.googleusercontent.com',
      secret: 'GOCSPX-pretend_secret_0123456789',
    },
  });
  await pic('gmail-where');
  // Once Google knows Hetu, the form is a line.
  await page.route('**/desk/api/linked', async (r) => {
    const is = await (await r.fetch()).json();
    is.known.find((k) => k.kind === 'gmail').byHand.set = true;
    return r.fulfill({ json: is });
  });
  await page.goto(`${base}/?apps`);
  await win.locator('.key-kind', { hasText: 'Gmail' }).click();
  await win.getByText('Google knows this Hetu already').waitFor();
  assert.equal(await id.count(), 0);
  await pic('gmail-known');
  await win.getByRole('button', { name: 'Use another ID' }).click();
  await id.waitFor();
  assert.deepEqual(errors, []);
});

test('an agent’s question shows everything that would be sent, and No is the end of it', async (t) => {
  const { page, win, errors, agent, pic, sure } = await world(t, { scale: 2 });
  await win.locator('.win-item', { hasText: 'Pantry' }).click();
  await sure('let-app', `a-${'2'.repeat(16)}_c-${'1'.repeat(16)}`);
  await win.getByRole('switch', { name: 'Claude' }).click();
  await win.getByRole('switch', { name: 'find_food' }).click();
  await win.getByText('Used').or(win.getByText('Not used yet')).first().waitFor();
  await page.keyboard.press('Escape');
  const long = `rice ${'and more '.repeat(200)}the end`;
  const { tools } = await agent('app_tools', {});
  const asked = agent('app_use', { tool: tools[0].tool, inputs: { query: long, where: 'shelf\u200b two' } });
  await page.locator('.who-face.ask').click();
  await page.locator('.ai-sends').waitFor();
  const text = await page.locator('.ai-sends').innerText();
  assert.ok(text.includes('the end') && !text.includes('\u200b'), text.slice(-200));
  await pic('question');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'No', exact: true }).click();
  const r = await asked;
  assert.match(JSON.stringify(r), /no/i);
  await page.locator('.ai-sends').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('Settings leads to it, and it fits a phone', async (t) => {
  const { page, win, base, errors, pic } = await world(t, { scale: 2, viewport: { width: 390, height: 780 } });
  await page.goto(`${base}/?settings=board`);
  await page.locator('dialog[open]').waitFor();
  await page.waitForTimeout(700); // it takes no press right after it appears
  await page.locator('dialog[open]').getByRole('button', { name: 'Connected apps' }).click();
  await win.locator('.win-item', { hasText: 'Pantry' }).click();
  await win.getByRole('heading', { name: 'Pantry' }).waitFor();
  const wide = await win.evaluate((d) =>
    [d, ...d.querySelectorAll('.win-rows')].some((x) => x.scrollWidth > x.clientWidth + 1),
  );
  assert.equal(wide, false);
  await page.emulateMedia({ colorScheme: 'dark' });
  await pic('phone-dark');
  assert.deepEqual(errors, []);
});

/** Pantry lets the first agent in and change things, and its tools that change are on. */
async function mayChange({ page, base, win, sure }) {
  const id = `a-${'2'.repeat(16)}`,
    conn = `c-${'1'.repeat(16)}`;
  await win.locator('.win-item', { hasText: 'Pantry' }).click();
  await sure('let-app', `${id}_${conn}`);
  await win.getByRole('switch', { name: 'Claude' }).click();
  const also = win.locator('li', { hasText: 'Claude' }).getByLabel('May also change things').first();
  await until(
    'usable',
    () => also.isEnabled(),
    (x) => x,
  );
  await sure('let-app-change', `${id}_${conn}`);
  await also.click();
  for (const name of ['add_food', 'buy']) await win.getByRole('switch', { name }).click();
  const state = async () => (await (await page.request.get(`${base}/desk/api/linked`)).json()).apps[1];
  await until('kept', state, (a) => a.changers.length === 1 && a.tools.filter((x) => x.state === 'on').length === 2);
  return id;
}

test('a yes for a session shows in the agent’s row, with what was changed, until End', async (t) => {
  const w = await world(t, { scale: 2 }),
    { page, errors, agent, pic } = w,
    id = await mayChange(w);
  await pic('app-changes');
  await page.keyboard.press('Escape');
  const asked = agent('app_use', { tool: `${id}/add_food`, inputs: { what: 'Rice, two bags' } });
  await page.locator('.who-face.ask').click();
  await page.locator('.ai-sends').waitFor();
  assert.match(await page.locator('.ai-asking').innerText(), /in all its chats.*other people can see/s);
  await pic('question-change');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Allow for this session' }).click();
  await asked; // the app isn’t there, so it fails, and the yes holds all the same
  const row = page.locator('.app-session');
  await row.waitFor();
  assert.match(await row.innerText(), /add_food in Pantry until .* 1 change so far/s);
  await page.getByRole('button', { name: 'See changes' }).click();
  await page.locator('.app-changes summary').click();
  assert.match(await page.locator('.app-changes dd').innerText(), /Rice, two bags/);
  await pic('session');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await pic('session-phone');
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'nothing sticks out on a phone',
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  // What weighs more asks each time, with no session to choose.
  const buys = agent('app_use', { tool: `${id}/buy`, inputs: { what: 'Beans' } });
  await page.locator('.ai-sends', { hasText: 'Beans' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Allow for this session' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Allow once' }).count(), 1);
  await pic('question-weighs');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await buys;
  await page.getByRole('button', { name: 'End this in Pantry' }).click();
  await row.waitFor({ state: 'detached' });
  // Another, which is on the list of what's allowed too. Take back there ends it here.
  const again = agent('app_use', { tool: `${id}/add_food`, inputs: { what: 'Oats' } });
  await page.locator('.ai-sends', { hasText: 'Oats' }).waitFor();
  await page.locator('.bar-waits').click();
  const waits = page.locator('dialog.waiting');
  await waits.locator('.ai-sends', { hasText: 'Oats' }).waitFor();
  await waits.getByRole('button', { name: 'Only this once' }).waitFor();
  await pic('question-waiting');
  await page.waitForTimeout(700);
  await waits.getByRole('button', { name: 'Allow for this session' }).click();
  await waits.waitFor({ state: 'detached' });
  await again;
  await page.locator('.who-face.agent').first().click(); // the window took the place of the AI's row
  await row.waitFor();
  const list = page.locator('.allowed');
  await page.getByRole('button', { name: 'All AIs' }).click();
  await list.locator('.allowed-head').click();
  const back = list.getByRole('button', { name: 'Take back: Uses “add_food” in “Pantry” without asking' });
  await back.waitFor();
  assert.match(await list.innerText(), /May change things in the app “Pantry”.*Uses the app “Pantry”/s);
  await back.scrollIntoViewIfNeeded();
  await pic('allowed-list');
  await page.waitForTimeout(700);
  await back.click();
  await until(
    'ended everywhere',
    () => row.filter({ visible: true }).count(),
    (x) => x === 0,
  );
  assert.deepEqual(errors, []);
});

test('YOLO mode is in Settings with Developer mode alone, and its mark switches it off', async (t) => {
  const w = await world(t, { scale: 2 }),
    { page, base, errors, pic, sure } = w,
    open = async () => {
      await page.goto(`${base}/?settings=developer`);
      await page.getByRole('switch', { name: 'Developer mode' }).waitFor();
    };
  await open();
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole('switch', { name: 'YOLO mode' }).count(), 0);
  await page.request.put(`${base}/desk/api/settings`, { data: { dev: true }, headers: { origin: base } });
  await open();
  const knob = page.getByRole('switch', { name: 'YOLO mode' });
  await knob.waitFor();
  await sure('yolo', '');
  await page.waitForTimeout(700);
  await knob.click();
  const mark = page.locator('.yolo-pill');
  await mark.waitFor();
  assert.equal(await knob.getAttribute('aria-checked'), 'true');
  await pic('yolo');
  await open(); // the page as it loads again knows it too
  await until(
    'still on',
    () => knob.getAttribute('aria-checked'),
    (x) => x === 'true',
  );
  await page.waitForTimeout(700); // the browser drops a press right after a page loads
  await page.keyboard.press('Escape');
  await page.locator('dialog.settings-win').waitFor({ state: 'detached' });
  await pic('yolo-mark');
  await mark.click();
  await mark.waitFor({ state: 'detached' });
  assert.equal((await (await page.request.get(`${base}/desk/api/linked`)).json()).yolo, 0);
  assert.deepEqual(errors, []);
});
