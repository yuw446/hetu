// The Routines window (agents/routines.js) on a desk in a real browser: one is written and turned on, a pretend computer runs it, and its changes are ticked, applied and undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeClients } from '../src/system/clients.js';
import { openDesk, ME } from './open.js';
import { until } from './use.js';

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(350); // what comes in has come
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const EMPTY = { camera: { x: 60, y: 110, scale: 1 }, panes: [], cables: [] };
const BOARDS = [
  ['epic', 'Dream Epic', { ...EMPTY, icon: 'star' }],
  ['b52', 'Board 52', EMPTY],
  ['b57', 'Board 57', EMPTY],
  ['red', 'Red, part by part', { ...EMPTY, icon: 'image', colour: 'red' }],
  ['lamps', 'Lamps', EMPTY],
  ['tests', 'Tests for cards', EMPTY],
];

/** A desk with a computer that's paired and there. next(): the job it's given; say and use: what Claude Code there says and calls. */
async function withComputer(t, more = {}) {
  let token;
  const d = await openDesk(t, BOARDS, {
    ai: true,
    passkey: true,
    ...more,
    seed(db, desk) {
      const c = makeClients({ db, allowed: () => true });
      token = c.pair({ code: c.code(ME).code, name: 'Mac', abilities: ['model', 'agent'] }).token;
      desk.setTabs(ME, {
        top: false,
        groups: [
          { id: 'g-epic', name: 'Dream Epic', boards: ['epic'], colour: 'violet' },
          { id: 'g-side', name: 'Side projects', boards: ['red'], colour: 'green' },
        ],
      });
    },
  });
  const authorization = `Bearer ${token}`,
    post = async (path, body, auth = authorization) => {
      const r = await fetch(d.base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: auth },
        body: JSON.stringify(body),
      });
      return r.json().catch(() => null);
    };
  const gone = new AbortController(),
    jobs = [];
  t.after(() => gone.abort());
  const line = await fetch(`${d.base}/desk/client/jobs?run=r`, { headers: { authorization }, signal: gone.signal });
  (async () => {
    let text = '';
    try {
      for await (const c of line.body) {
        text += Buffer.from(c);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const m = /^data: (.*)$/m.exec(text.slice(0, i)),
            x = m && JSON.parse(m[1]);
          if (x?.type === 'job') jobs.push({ ...x, n: 0 });
        }
      }
    } catch {
      // the test is over
    }
  })();
  await post('/desk/client/offer', {
    offers: [
      { engine: 'agent', id: 'claude-sonnet', name: 'Claude Sonnet', on: true, away: true, plan: true, alone: true },
    ],
  });
  return {
    ...d,
    async next() {
      await until('the computer gets the job', () => jobs.length, Boolean);
      return jobs.shift();
    },
    say: (job, ...says) => post('/desk/client/say', { says: says.map((s) => ({ job: job.job, n: job.n++, ...s })) }),
    use: (job, name, args) =>
      post(
        `/desk/client/live/agent/${job.job}`,
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
        `Bearer ${job.request.pass}`,
      ),
  };
}
const CHANGES = [
  { new_group: 'Light bar', colour: 'gold' },
  { board: 'b52', name: 'Epic: scene list', icon: 'checklist', into: 'g-epic' },
  { board: 'red', name: 'Epic: Red, part by part', into: 'g-epic' },
  { board: 'lamps', into: 'Light bar', icon: 'lamp', colour: 'gold' },
  { board: 'tests', name: 'Tests kept on cards', icon: 'check' },
];

test('a routine is written, turned on and run, and its changes are applied and undone', async (t) => {
  const { page, errors, saved, next, say, use } = await withComputer(t);
  const row = page.locator('.bar .bar-routines');
  await row.click();
  const win = page.locator('dialog.win[open]').first(),
    press = (name) => win.getByRole('button', { name, exact: true }).click();
  await win.getByRole('button', { name: 'New routine' }).click();
  await win.getByRole('heading', { name: 'New routine' }).waitFor();
  await shot(page, 'new');
  await win
    .getByLabel('What it does')
    .fill('Put new boards in the group they fit, and give each an icon and a clear name.');
  await win.getByLabel('Name', { exact: true }).fill('Tidy the tabs');
  await press('Turn on');
  const check = page.locator('dialog[open]').filter({ hasText: 'by itself' }).last();
  await check.waitFor();
  await shot(page, 'check');
  await check
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first()
    .click();
  await win.getByText(/^Next: /).waitFor();
  await shot(page, 'on');
  await press('Run now');
  const job = await next();
  await say(job, { took: true });
  await until(
    'it runs',
    () => win.innerText(),
    (x) => /Running now/.test(x),
  );
  await shot(page, 'running');
  const got = await use(job, 'card_suggest', { changes: CHANGES });
  assert.ok(!got.result.isError, JSON.stringify(got));
  await say(job, { done: true, text: 'Done.' });
  const waits = page.locator('.bar .bar-waits'),
    number = async () => (await waits.locator('.waits').allInnerTexts()).join('');
  await until('it’s counted with all that waits', number, (n) => n === '1');
  await shot(page, 'suggested');
  await press('See 4 changes');
  await win.getByText('“Tidy the tabs” suggested 4 changes to your tabs').waitFor();
  await shot(page, 'waits');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await shot(page, 'waits-ipad-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const tick = win.getByRole('checkbox', { name: /Tests kept on cards/ });
  await tick.uncheck();
  await win.getByRole('button', { name: 'Apply 3', exact: true }).waitFor();
  await shot(page, 'unticked');
  await page.waitForTimeout(650); // a press right after a change in what's read doesn't count
  await press('Apply 3');
  await page.locator('.toast', { hasText: '3 changes applied' }).waitFor();
  const tabs = () => page.locator('.bar .tabs').innerText(); // groups are folded, so what's in them is asked of the server
  await until(
    'the tabs have it',
    tabs,
    (x) => /Light bar/.test(x) && /Tests for cards/.test(x) && !/Side projects/.test(x),
  );
  assert.deepEqual([(await saved('b52')).name, (await saved('tests')).name], ['Epic: scene list', 'Tests for cards']);
  assert.deepEqual([await number(), await page.locator('dialog[open]').count()], ['', 0], 'it was the last one');
  await shot(page, 'applied');
  await page.locator('.toast').getByRole('button', { name: /^Undo/ }).click();
  await until('and had before', tabs, (x) => /Board 52/.test(x) && /Side projects/.test(x) && !/Light bar/.test(x));
  assert.equal((await saved('b52')).name, 'Board 52');
  await page.locator('.toast', { hasText: 'Your tabs are as they were before' }).waitFor();
  await row.click();
  await press('3 changes applied, then undone');
  await win.getByRole('heading', { name: '4 changes, undone' }).waitFor();
  await shot(page, 'earlier');
  await press('Words and time');
  await shot(page, 'undone');
  await press('Turn off');
  await win.getByRole('button', { name: 'Turn on', exact: true }).waitFor();
  await win.getByRole('button', { name: 'Delete this routine' }).click();
  await shot(page, 'delete');
  await press('Delete');
  await win.getByRole('heading', { name: 'New routine' }).waitFor();
  assert.deepEqual(errors, []);
});

test('on a phone the row is in the list of boards, and the changes fit', async (t) => {
  const { page, errors, next, say, use } = await withComputer(t, { viewport: { width: 390, height: 844 } });
  const open = async () => {
    await page.locator('.tab-now').click();
    await page
      .locator('.tab-list')
      .getByRole('button', { name: /^Routines/ })
      .click();
  };
  await page.locator('.tab-now').click();
  await shot(page, 'phone-boards');
  await page
    .locator('.tab-list')
    .getByRole('button', { name: /^Routines/ })
    .click();
  const win = page.locator('dialog.win[open]').first();
  await win.getByRole('button', { name: 'All routines' }).click();
  await win.getByRole('button', { name: 'New routine' }).click();
  await win.getByLabel('What it does').fill('Put new boards in the group they fit. \n');
  await win.getByRole('button', { name: 'Turn on', exact: true }).click();
  await page
    .locator('dialog[open]')
    .last()
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first()
    .click();
  await win.getByText(/^Next: /).waitFor();
  await shot(page, 'phone-on');
  await win.getByRole('button', { name: 'Run now', exact: true }).click();
  const job = await next();
  await say(job, { took: true });
  await use(job, 'card_suggest', { changes: CHANGES });
  await say(job, { done: true, text: 'Done.' });
  await win.getByRole('button', { name: 'See 4 changes' }).click({ timeout: 15_000 });
  await win.getByRole('button', { name: 'Apply 4', exact: true }).waitFor();
  await shot(page, 'phone-waits');
  const wide = await win.evaluate((d) =>
    [...d.querySelectorAll('*')].some((x) => x.getBoundingClientRect().right > innerWidth + 1),
  );
  assert.equal(wide, false, 'nothing is wider than the phone');
  await win.getByRole('button', { name: 'Back to the list' }).click();
  await shot(page, 'phone-list');
  await win.getByRole('button', { name: 'Close' }).first().click();
  await page.locator('.tab-now').click();
  await shot(page, 'phone-boards-waits');
  await page.keyboard.press('Escape');
  await open();
  await win.getByRole('button', { name: /4 changes to look at/ }).click(); // the list first, with the security check in it
  await win.getByRole('button', { name: 'See 4 changes' }).waitFor();
  assert.deepEqual(errors, []);
});
