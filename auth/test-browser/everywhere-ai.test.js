// Who runs the AI in all of Hetu (desk/cards/compute.js, src/agents/ai-boards.js), with a computer that says it makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { tab, until } from './use.js';

const paint = (id, x, more = {}) => ({ id, app: 'paint', title: `Scene ${id}`, x, y: 0, w: 336, h: 376, ...more });
const BOARDS = [
  ['film', 'Dream film', { panes: [paint('p1', 0), paint('p2', 400), paint('p3', 800, { who: 'openai' })] }],
  ['red', 'Red, part by part', { panes: [paint('p4', 0)] }],
  ['old', 'Fox story', { panes: [paint('p5', 0, { who: 'openai' }), paint('p6', 400, { who: 'openai' })] }],
  ['plain', 'Plans', { panes: [{ id: 'n1', app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 }] }],
];
const shots = process.env.SHOTS;
const shot = (page, name) =>
  shots ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${name}.png` })) : null;

/** The desk with these boards and a PC that shares two makers of pictures. */
async function opened(t, more = {}) {
  const token = 'hetu_pc_made-up-for-a-test-made-up-for-a-test-0000001';
  let base;
  const d = await openDesk(t, BOARDS, {
    ...more,
    env: (b) => ((base = b), { ANTHROPIC_API_KEY: 'not-a-key' }),
    seed: (db) => {
      makeClients({ db });
      db.prepare(
        "INSERT INTO desk_computers (id, email, name, token, system, version, may, added_at) VALUES ('pc-00000001', ?, 'Not', ?, 'Windows', '0.15.0', '[\"model\"]', 1)",
      ).run(ME, crypto.createHash('sha256').update(token).digest('hex'));
    },
  });
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    line = new AbortController();
  const jobs = await fetch(`${base}/desk/client/jobs?run=r1`, { headers, signal: line.signal });
  assert.equal(jobs.status, 200);
  jobs.body.pipeTo(new WritableStream()).catch(() => {});
  t.after(() => line.abort());
  const share = async (on = true) => {
    const offers = [
      { id: 'klein', engine: 'picture', name: 'FLUX.2 klein 4B', on, joins: 6 },
      { id: 'big', engine: 'picture', name: 'A bigger one', on },
      { id: 'gemma', engine: 'model', name: 'gemma4:26b', on },
    ];
    const r = await fetch(`${base}/desk/client/offer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ offers, version: '0.15.0' }),
    });
    assert.equal(r.status, 200);
  };
  await share();
  await d.page.reload();
  await d.page.locator('.bar-top button').first().waitFor();
  await d.page.waitForTimeout(500);
  return { ...d, share, box: d.page.locator('dialog.compute') };
}
async function open({ page, box }) {
  await page.evaluate(() => document.querySelector('dialog[open]')?.close());
  await page.locator('.bar-top button').first().click();
  await page
    .getByRole('menuitem', { name: /^Settings/ })
    .or(page.getByRole('button', { name: /^Settings/ }))
    .first()
    .click();
  await page.locator('.settings-win .win-item', { hasText: 'Who runs the AI' }).click();
  await box.locator('.compute-cards').waitFor();
}
const who = (box) => box.getByRole('combobox', { name: 'Who' });

test('pictures are set to the PC for all boards at once, from Settings', async (t) => {
  const d = await opened(t),
    { page, box, errors, saved } = d;
  await open(d);
  await box.getByRole('button', { name: /Pictures/ }).click();
  await who(box).selectOption('client');
  await page.waitForTimeout(300);
  await shot(page, '1-window');
  assert.deepEqual(await box.locator('.compute-cards b').allTextContents(), [
    'Dream film3 cards',
    'Red, part by part1 card',
    'Fox story2 cards',
  ]);
  await box.locator('[data-card="old"]').click();
  // The PC's program stops and comes back while the window is open: the list says so, and the choice stays.
  const model = box.getByRole('combobox', { name: 'Model' });
  await model.focus();
  for (const [on, says] of [
    [false, /not connected/],
    [true, /on Not$/],
  ]) {
    await d.share(on);
    await page.evaluate(() => dispatchEvent(new Event('hetu:computers')));
    await until(
      'the list says so',
      () => model.locator('option').first().textContent(),
      (s) => says.test(s),
    );
    assert.equal(await model.inputValue(), 'pc-00000001/klein');
    assert.ok(await model.evaluate((n) => n === document.activeElement));
    assert.equal(await box.locator('[data-card="old"] input').isChecked(), false);
  }
  await shot(page, '2-one-left-out');
  await box.getByRole('button', { name: 'Use for 2 boards' }).click();
  await box.waitFor({ state: 'detached' });
  const film = await until(
    'it’s kept',
    () => saved('film'),
    (b) => b.ai?.pictures?.all,
  );
  assert.equal(film.ai.pictures.model, 'pc-00000001/klein');
  assert.ok(film.layout.panes.every((p) => !p.who));
  assert.equal((await saved('old')).ai, undefined);
  assert.equal((await saved('plain')).ai, undefined);

  // A board follows it, says so in its own window, and can have its own.
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((x) => x.close()));
  await tab(page, 'film').click();
  await page.waitForTimeout(600);
  await shot(page, '3-board');
  await until(
    'the card says who',
    () => page.locator('[data-id="p3"] .ai-mind').first().getAttribute('title'),
    (s) => /klein/.test(s),
  );
  await tab(page, 'film').click({ button: 'right', force: true });
  for (const name of ['Settings', 'Who runs its AI…'])
    await page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).last().click();
  await box.locator('.compute-cards label').first().waitFor();
  assert.equal(await who(box).inputValue(), 'all');
  assert.ok(await box.getByRole('combobox', { name: 'Model' }).isDisabled());
  await shot(page, '4-board-window');
  await box.getByRole('button', { name: 'Close' }).click();

  // Again from Settings: what follows is ticked, and what doesn't isn't.
  await open(d);
  await box.getByRole('button', { name: /Pictures/ }).click();
  assert.equal(await box.locator('[data-card="film"] input').isChecked(), true);
  assert.equal(await box.locator('[data-card="old"] input').isChecked(), false);
  await shot(page, '5-again');
  await who(box).selectOption('');
  await shot(page, '6-none');
  await box.getByRole('button', { name: /Words/ }).click();
  await shot(page, '7-words');
  assert.deepEqual(errors, []);
});

if (shots)
  for (const [name, more, scheme] of [
    ['phone', { viewport: { width: 390, height: 780 }, scale: 2 }, 'light'],
    ['dark', {}, 'dark'],
  ])
    test(`pictures of it: ${name}`, async (t) => {
      const d = await opened(t, more);
      await d.page.emulateMedia({ colorScheme: scheme });
      await open(d);
      await shot(d.page, `8-${name}-words`);
      await d.box.getByRole('button', { name: /Pictures/ }).click();
      await who(d.box).selectOption('client');
      await d.page.waitForTimeout(300);
      await shot(d.page, `9-${name}`);
    });
