// A person's computers behind one icon at the top right, on a desk in a real browser: the list that opens under the mouse, by a press, a finger and
// the keyboard. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { openDesk, ME } from './open.js';
import { tab, until } from './use.js';

const token = (n) => `hetu_pc_${String(n).repeat(43)}`;
const NAMES = ['Mac-mini-2', 'basement', 'A desktop with quite a long name in the study'];

/** The desk with this many computers, all connected, the first at work on a card. drop(n): that one goes. */
async function withComputers(t, many, more = {}) {
  const d = await openDesk(
      t,
      [
        [
          'first',
          'First',
          {
            panes: [
              {
                id: 'p-sum',
                app: 'ai',
                title: 'Morning summary',
                who: 'client',
                model: 'pc-00000001/m',
                x: 24,
                y: 24,
                w: 384,
                h: 312,
              },
            ],
          },
        ],
      ],
      {
        ai: 2,
        ...more,
        env: () => ({ KEYS_SECRET: Buffer.alloc(32, 7).toString('base64') }),
      },
    ),
    lines = [],
    db = new (await import('node:sqlite')).DatabaseSync(path.join(d.dir, 'auth.db'));
  for (let n = 1; n <= many; n++)
    db.prepare(
      "INSERT INTO desk_computers (id, email, name, token, system, version, may, added_at) VALUES (?, ?, ?, ?, 'macOS', '0.15.0', '[\"model\"]', ?)",
    ).run(`pc-0000000${n}`, ME, NAMES[n - 1], crypto.createHash('sha256').update(token(n)).digest('hex'), n);
  db.close();
  for (let n = 1; n <= many; n++) {
    const stop = new AbortController(),
      headers = { authorization: `Bearer ${token(n)}`, 'content-type': 'application/json' };
    const r = await fetch(`${d.straight}/desk/client/jobs?run=r${n}`, { headers, signal: stop.signal });
    assert.equal(r.status, 200);
    r.body.pipeTo(new WritableStream()).catch(() => {});
    lines.push(stop);
    await fetch(`${d.straight}/desk/client/offer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        offers: [{ id: 'm', engine: 'model', name: 'gemma4', sees: true, on: true }],
        version: '0.15.0',
      }),
    });
  }
  t.after(() => lines.forEach((l) => l.abort()));
  const face = d.page.locator('.who > button.machine');
  await face.waitFor();
  return { ...d, face, pop: d.page.locator('.who-card'), drop: (n) => lines[n - 1].abort() };
}
const picture = (page, name) =>
  process.env.PICTURES && page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
const rows = (pop) => pop.locator('.devices button');
const shut = (pop) =>
  until(
    'it goes',
    () => pop.isVisible(),
    (x) => !x,
  );

test('three computers are one icon, and the mouse opens the list of them', async (t) => {
  const { page, face, pop, errors, drop } = await withComputers(t, 3, { scale: 2 });
  await until(
    'all three count',
    () => face.innerText(),
    (x) => x.trim() === '3',
  );
  assert.equal(await face.count(), 1);
  await picture(page, 'closed');

  await face.hover();
  await pop.waitFor();
  assert.deepEqual(await pop.locator('.devices b').allInnerTexts(), NAMES);
  assert.deepEqual(await pop.locator('.devices small').allInnerTexts(), ['Connected', 'Connected', 'Connected']);
  assert.ok(await page.evaluate(() => !document.activeElement.closest('.who-card, .who')), 'a look takes no focus');
  await page.waitForTimeout(400);
  await picture(page, 'list');
  const a = await face.boundingBox(),
    b = await pop.boundingBox();
  assert.ok(Math.abs(a.x + a.width - b.x - b.width) < 2, 'it hangs from its icon');

  // The mouse may go over to it, and it goes once the mouse is off both.
  await page.mouse.move(b.x + 40, b.y + 20, { steps: 8 });
  await page.waitForTimeout(600);
  assert.ok(await pop.isVisible());
  await page.mouse.move(300, 700);
  await shut(pop);

  // A press on the icon keeps what the mouse opened, and the next closes it.
  await face.hover();
  await pop.waitFor();
  await face.click();
  await page.mouse.move(300, 700);
  await page.waitForTimeout(600);
  assert.ok(await pop.isVisible());
  await face.click();
  await shut(pop);

  // One of them, and back.
  await page.mouse.move(300, 700);
  await face.hover();
  await rows(pop).nth(2).click();
  await pop.getByText('Connected, with nothing to do').waitFor();
  await page.mouse.move(300, 700);
  await page.waitForTimeout(600);
  await picture(page, 'one');
  await pop.getByRole('button', { name: 'All devices' }).click();
  assert.equal(await rows(pop).count(), 3);
  await page.keyboard.press('Escape');
  await shut(pop);

  // By the keyboard alone.
  assert.ok(await face.evaluate((x) => x === document.activeElement), 'the icon has the keyboard again');
  await page.keyboard.press('Enter');
  await pop.waitFor();
  assert.ok(
    await rows(pop)
      .first()
      .evaluate((x) => x === document.activeElement),
  );

  await page.keyboard.press('Escape');
  await shut(pop);

  // One at work, and one that goes while the list is open.
  await tab(page, 'first').click();
  await page.locator('.pane[data-id="p-sum"] textarea').first().fill('Sum up my notes');
  await page.locator('.pane[data-id="p-sum"]').getByRole('button', { name: 'Run', exact: true }).first().click();
  await until(
    'it’s at work',
    () => face.getAttribute('class'),
    (x) => / on\b/.test(x),
  );
  await page.mouse.move(300, 700);
  await face.hover();
  await pop.waitFor();
  await until(
    'the list says on what',
    () => pop.locator('.devices small').first().innerText(),
    (x) => x === 'Working on Sum up my notes',
  );
  await page.waitForTimeout(400);
  await picture(page, 'working');
  await rows(pop).first().click();
  await page.waitForTimeout(400);
  await picture(page, 'work');
  await pop.getByRole('button', { name: 'All devices' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await picture(page, 'working-dark');
  drop(2);
  await until(
    'two are left',
    () => pop.locator('.devices b').allInnerTexts(),
    (x) => x.length === 2,
  );
  assert.equal((await face.innerText()).trim(), '2');
  assert.deepEqual(errors, []);
});

test('with one computer its work opens straight away', async (t) => {
  const { page, face, pop, errors } = await withComputers(t, 1, { scale: 2 });
  assert.equal((await face.innerText()).trim(), '');
  await face.hover();
  await pop.getByText('Connected, with nothing to do').waitFor();
  assert.equal(await pop.getByRole('button', { name: 'All devices' }).count(), 0);
  await page.waitForTimeout(400);
  await picture(page, 'single');
  assert.deepEqual(errors, []);
});

test('a finger opens the same list on a phone', async (t) => {
  const { base, browser, errors } = await withComputers(t, 3);
  const page = await (
    await browser.newContext({
      viewport: { width: 390, height: 760 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    })
  ).newPage();
  await page.goto(`${base}/login?rd=/`);
  const pop = page.locator('.who-card'),
    face = page.locator('.who > button.machine');
  await face.waitFor();
  await face.tap();
  await pop.waitFor();
  await page.waitForTimeout(600);
  await picture(page, 'phone');
  assert.equal(await rows(pop).count(), 3);
  assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  const b = await pop.boundingBox();
  assert.ok(b.x >= 8 && b.x + b.width <= 382);
  await rows(pop).first().tap();
  await pop.getByRole('button', { name: 'All devices' }).waitFor();
  await face.tap();
  await shut(pop);
  assert.deepEqual(errors, []);
});
