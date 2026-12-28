// The Job card (agents/job.js) on a desk in a real browser, with no computer at hand: written, started, waiting, stopped, and there again after a reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';
import { makeClients } from '../src/system/clients.js';

const JOB = {
  panes: [
    { id: 'go', app: 'button', x: 0, y: 0, w: 288, h: 192 },
    { id: 'job', app: 'job', x: 360, y: 0, w: 360, h: 408 },
  ],
  cables: [{ from: 'go', out: 'trigger', to: 'job', in: 'run' }],
};
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

test('a Job card is written, started once and stopped, and waits for the computer (agents/job.js)', async (t) => {
  const { page, agent, errors } = await openDesk(
    t,
    [['first', 'First', { camera: { x: 60, y: 110, scale: 1 }, ...JOB }]],
    {
      ai: true,
      passkey: true,
    },
  );
  const dial = await agent('artifact_make', { about: 'Dial', name: 'Dial', code: '<p>Dial</p>', board: 'First' });
  assert.ok(dial.card, JSON.stringify(dial));
  await page.reload();
  await tab(page, 'first').click();
  const job = card(page, 'job'),
    said = () => job.locator('.card-said').innerText(),
    press = (name) => job.getByRole('button', { name, exact: true }).click();
  await job.getByRole('button', { name: 'Start', exact: true }).waitFor();
  assert.ok(await job.getByRole('button', { name: 'Start', exact: true }).isDisabled());
  await job.getByRole('textbox', { name: 'Goal' }).fill('The dial says two.');
  await job.getByLabel('Works on').selectOption({ label: 'Dial' });
  await job.getByLabel('Runs at most').fill('3');
  await shot(page, 'job-written');
  await press('Start');
  const check = page.locator('dialog, [role="dialog"]').filter({ hasText: 'Claude Code will work on this by itself' });
  await check.waitFor();
  await page.waitForTimeout(400); // it has come in
  await shot(page, 'job-check');
  await check
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first()
    .click();
  await until('it stands ready', said, (x) => /^Ready, 0 of 3 runs used/.test(x));
  assert.equal(await job.getByLabel('Works on').isVisible(), false);
  await card(page, 'go').locator('.pane-body button, .card-root button').first().click();
  await until('it waits', said, (x) => x === 'Waits: Claude Code is off');
  await shot(page, 'job-waits');
  await page.reload();
  await until('it still waits', said, (x) => /^Waits/.test(x));
  await job.getByRole('button', { name: 'Goal', exact: true }).click(); // the goal is put away once it's started
  assert.equal(await job.getByRole('textbox', { name: 'Goal' }).inputValue(), 'The dial says two.');
  await press('Stop');
  await job.getByRole('button', { name: 'Start again', exact: true }).waitFor();
  await until('it says who ended it', said, (x) => /you/i.test(x));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  await shot(page, 'job-phone');
  assert.deepEqual(errors, []);
});

test('a Job card says by itself that its run is over, in a page that stays open', async (t) => {
  let token;
  const { page, agent, errors, base } = await openDesk(
    t,
    [['first', 'First', { camera: { x: 60, y: 110, scale: 1 }, ...JOB }]],
    {
      ai: true,
      passkey: true,
      seed(db) {
        const c = makeClients({ db, allowed: () => true });
        token = c.pair({ code: c.code(ME).code, name: 'Mac', abilities: ['model', 'agent'] }).token;
      },
    },
  );
  const authorization = `Bearer ${token}`,
    post = (path, body) =>
      fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization },
        body: JSON.stringify(body),
      });
  // A pretend computer: it takes the job when told to, and says what Claude Code would.
  const gone = new AbortController();
  t.after(() => gone.abort());
  const line = await fetch(`${base}/desk/client/jobs?run=r`, { headers: { authorization }, signal: gone.signal });
  let heard = '';
  (async () => {
    for await (const part of line.body) heard += Buffer.from(part);
  })().catch(() => {});
  const given = () => [...heard.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1])).find((d) => d.type === 'job');
  const offer = { engine: 'agent', id: 'claude-sonnet-5-6', name: 'Claude Code', on: true, away: true, plan: true };
  await post('/desk/client/offer', { offers: [offer] });

  await agent('artifact_make', { about: 'Dial', name: 'Dial', code: '<p>Dial</p>', board: 'First' });
  await page.reload();
  await tab(page, 'first').click();
  const job = card(page, 'job'),
    said = () => job.locator('.card-said').innerText();
  await job.getByRole('textbox', { name: 'Goal' }).fill('The dial says two.');
  await job.getByLabel('Works on').selectOption({ label: 'Dial' });
  await job.getByLabel('Runs at most').fill('1');
  await job.getByRole('button', { name: 'Start', exact: true }).click();
  await page
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first()
    .click();
  await until('it stands ready', said, (x) => /^Ready/.test(x));
  await card(page, 'go').locator('.pane-body button, .card-root button').first().click();
  await until('it works', said, (x) => x === 'Working, run 1 of 1');
  const { job: id, request } = await until('the computer has it', given, Boolean);
  await post('/desk/client/say', { says: [{ job: id, n: 0, took: true }] });
  const tool = (name, args = {}) =>
    fetch(`${base}/desk/client/live/agent/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${request.pass}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }).then((r) => r.json());
  await page.evaluate(() => {
    window.early = [];
    new MutationObserver(() => {
      for (const b of document.querySelectorAll('.job-yes > .card-go, .talk-yes > .card-go')) {
        const where = b.parentNode.className;
        if (window.early.includes(where)) continue;
        window.early.push(where);
        b.click();
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await tool('card_read');
  await tool('card_suggest', { code: '<p>Dial two</p>', changes: 'It says two.' });
  await page.waitForTimeout(1500); // the page has nothing else to ask for meanwhile
  await post('/desk/client/say', {
    says: [
      { job: id, n: 1, text: 'I looked at it.', new: true },
      { job: id, n: 2, done: true },
    ],
  });
  await until('it says that it is over', said, (x) => x === 'All its runs are used.');
  await job.getByRole('button', { name: 'Start again', exact: true }).waitFor();
  assert.ok(await job.getByText('I looked at it.').isVisible()); // the answer has taken the goal's place
  assert.equal(await job.getByRole('textbox', { name: 'Goal' }).count(), 0);

  // The change it suggested can be answered here too.
  const use = job.getByRole('button', { name: 'Use it', exact: true });
  await use.waitFor();
  await shot(page, 'job-change');
  // Both places pressed it by themselves the moment it showed. Such a press was meant for something else, so it doesn't count.
  const dial = page.locator('.pane').filter({ has: page.locator('iframe') });
  await dial.getByRole('button', { name: /chat/i }).first().click();
  const there = page.locator('.talk-next').getByRole('button', { name: 'Use it', exact: true });
  await there.waitFor();
  assert.deepEqual(await page.evaluate(() => window.early.sort()), ['job-yes', 'talk-yes']);
  await page.waitForTimeout(700);
  assert.deepEqual([await use.isEnabled(), await there.isEnabled()], [true, true]);
  await use.click();
  await until(
    'it is gone',
    () => use.count(),
    (n) => n === 0,
  );
  await job.getByText('you used it').waitFor();
  assert.deepEqual(errors, []);
});
