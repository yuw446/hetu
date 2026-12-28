// The bar that says what the agents on a board are doing (desk/agents/doing-bar.js): it comes with an agent's list, folds, and goes with the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_TOKEN, ME, openDesk } from './open.js';
import { drag, middle, tab, until } from './use.js';

const wave = (id, x) => ({ id, app: 'wave', x, y: 0, w: 384, h: 240 }),
  BOARDS = [
    ['waves', 'Waves', { panes: [wave('one', 0), wave('two', 480)] }],
    ['other', 'Other', { panes: [wave('three', 0)] }],
  ],
  TASKS = [
    { task: 'Plan the cards', state: 'done' },
    { task: 'Make the <b>water</b>', state: 'doing', card: 'two' },
    { task: 'Plug it in' },
  ];

test('an agent’s tasks show on its board, change in place, and fold to one line that’s kept', async (t) => {
  const { page, agent, errors } = await openDesk(t, BOARDS, { ai: 2 }),
    bar = page.locator('.doing-bar:not(.fading)'),
    head = bar.locator('.doing-head'),
    rows = () => bar.locator('.doing-task').evaluateAll((all) => all.map((r) => r.className.split('is-')[1]));
  await tab(page, 'waves').click();
  assert.ok(await bar.isHidden());
  await agent('board_working', { board: 'waves', tasks: TASKS });
  await bar.waitFor();
  assert.deepEqual(await rows(), ['done', 'doing', 'todo']);
  assert.equal(await bar.locator('b').count(), 0, 'its words are only text');
  assert.match(await head.innerText(), /“Claude”\s+Working/);
  await bar.getByRole('button', { name: 'Make the b water /b' }).click();
  await agent('board_working', { board: 'waves', tasks: TASKS.map((x) => ({ ...x, state: 'done' })) });
  await until('all of it is done', rows, (r) => r.every((x) => x === 'done'));
  // A second one: each has its own part.
  await agent('board_working', { board: 'waves', tasks: TASKS }, 1);
  await until(
    'both are there',
    () => bar.locator('.doing-agent').count(),
    (n) => n === 2,
  );
  const at = await head.boundingBox();
  await head.click();
  assert.match(await head.innerText(), /Make the b water \/b\s+1 of 3/);
  assert.equal(await head.getAttribute('aria-expanded'), 'false');
  const folded = await head.boundingBox();
  assert.equal(folded.y, at.y);
  assert.equal(folded.x + folded.width, at.x + at.width, 'the arrow stays under the mouse');
  await page.reload();
  await tab(page, 'waves').click();
  await bar.waitFor();
  assert.equal(await head.getAttribute('aria-expanded'), 'false', 'it stays folded');
  await tab(page, 'other').click();
  await bar.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('it fades in and out, and so does each change in it, with nothing that moves', async (t) => {
  const { page, agent, errors } = await openDesk(t, BOARDS, { ai: true });
  await tab(page, 'waves').click();
  await page.waitForTimeout(500);
  /** What's seen of it at each frame, from now until it's still again. */
  const watch = () =>
      page.evaluate(() => {
        const all = (window.seen = []),
          bar = document.querySelector('.doing-bar:not(.fading)');
        window.over = false;
        (function look() {
          const old = document.querySelector('.doing-bar.fading');
          all.push({
            o: bar.offsetHeight ? +getComputedStyle(bar).opacity : 0,
            old: old ? +getComputedStyle(old).opacity : 0,
            h: bar.offsetHeight,
            y: bar.getBoundingClientRect().top,
            slides: bar
              .getAnimations({ subtree: true })
              .some((a) => ['translate', 'height'].includes(a.transitionProperty)),
          });
          if (!window.over) requestAnimationFrame(look);
        })();
      }),
    seen = async () => {
      await page.waitForTimeout(1200);
      return page.evaluate(() => ((window.over = true), window.seen));
    },
    between = (n) => n > 0.05 && n < 0.95;
  const send = async (tasks) => {
    await watch();
    await agent('board_working', { board: 'waves', tasks });
    return seen();
  };
  const come = await send(TASKS);
  assert.ok(come.filter((f) => between(f.o)).length > 3, 'it comes in');
  const more = await send([...TASKS, { task: 'Look at it all' }]);
  assert.ok(more.at(-1).h > more[0].h);
  assert.ok(
    more.some((f) => between(f.o) && f.old === 1),
    'a new row comes in over how it was, which stays whole till then',
  );
  const less = await send(TASKS.slice(1));
  assert.ok(less.at(-1).h < less[0].h);
  assert.ok(
    less.some((f) => f.o === 1 && between(f.old)),
    'one that goes fades out over how it is now',
  );
  for (const f of [...more, ...less]) assert.ok(f.y === come.at(-1).y && !f.slides);
  assert.equal(await page.locator('.doing-bar').count(), 1, 'nothing is left behind');
  await watch();
  await page.locator('.doing-head').click();
  assert.ok(
    (await seen()).some((f) => between(f.old)),
    'so does what’s folded',
  );
  const go = await send([]);
  assert.ok(go.filter((f) => between(f.o)).length > 3 && go.at(-1).h === 0, 'and it goes');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await send(TASKS);
  const calm = await send(TASKS.slice(1));
  assert.ok(
    calm.every((f) => f.o === 1 && !f.old),
    'less motion: at once',
  );
  assert.deepEqual(errors, []);
});

test('an agent whose app doesn’t know board_working yet: its last steps, by that name, and its plan by card_working', async (t) => {
  const { page, agent, errors, straight } = await openDesk(t, BOARDS, { ai: true });
  await tab(page, 'waves').click();
  const bar = page.locator('.doing-bar:not(.fading)');
  /** The graph reports each call (src/trail.js there). */
  const reports = async (id, tool, title) => {
    for (const more of [
      { phase: 'begin', who: ME, effect: 'looks' },
      { phase: 'end', ended: 'done' },
    ]) {
      const r = await fetch(`${straight}/admin/trail`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          trace: 'a'.repeat(32),
          id: id.repeat(16),
          conn: `c-${'1'.repeat(16)}`,
          tool,
          title,
          ...more,
        }),
      });
      assert.equal(r.status, 200);
    }
  };
  await agent('board_get', { board: 'waves' });
  await reports('1', 'board_get', 'Look at a board');
  await reports('2', 'card_howto', 'Read how a card works');
  await bar.getByText('Last steps').waitFor();
  if (process.env.PICS)
    (await page.waitForTimeout(700), await page.screenshot({ path: `${process.env.PICS}-last.png` }));
  await agent('card_working', { card: 'waves', tasks: JSON.stringify(TASKS) });
  await bar.getByText(TASKS.at(-1).task).waitFor();
  await page.waitForTimeout(600);
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}-plan.png` });
  assert.equal(await bar.getByText('Last steps').count(), 0);
  assert.equal(await bar.locator('.doing-task').count(), TASKS.length);
  assert.deepEqual(errors, []);
});

test('on a phone it’s one line at the bottom, clear of the + button', async (t) => {
  const { page, agent } = await openDesk(t, BOARDS, { ai: true, viewport: { width: 390, height: 760 } });
  await page.locator('.tab-now').click();
  await tab(page, 'waves').click();
  await agent('board_working', { board: 'waves', tasks: TASKS });
  const bar = page.locator('.doing-bar:not(.fading)');
  await bar.waitFor();
  assert.equal(await bar.locator('.doing-head').getAttribute('aria-expanded'), 'false');
  for (let i = 0; i < 2; i++) {
    const b = await bar.boundingBox(),
      add = await page.locator('.add').first().boundingBox();
    assert.ok(b.x >= 0 && b.x + b.width <= add.x && b.y + b.height <= 760, JSON.stringify([b, add]));
    await bar.locator('.doing-head').click();
  }
});

test('it’s dragged by its head and drawn into place, the readout makes way, and its corner takes it back', async (t) => {
  const { page, agent, errors } = await openDesk(t, BOARDS, { ai: true }),
    bar = page.locator('.doing-bar:not(.fading)'),
    head = bar.locator('.doing-head'),
    chip = page.locator('.load-chip'),
    kept = () => page.evaluate(() => localStorage.getItem('hetu-desk:doing-place')),
    still = (at) =>
      at.evaluate((n) => Promise.all(n.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})))),
    boxOf = async (at) => {
      await still(at);
      return at.boundingBox();
    },
    apart = (a, b) => Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height),
    // Its top left corner goes there: it's held by the middle of its head.
    move = async (x, y) => {
      const b = await boxOf(bar),
        m = await middle(head);
      await drag(page, m, { x: x + m.x - b.x, y: y + m.y - b.y });
    };
  await page.evaluate(() =>
    fetch('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ boardLoad: true }),
    }),
  );
  await page.reload();
  await tab(page, 'waves').click();
  await agent('board_working', { board: 'waves', tasks: TASKS });
  await bar.waitFor();
  await chip.waitFor();
  const first = await boxOf(bar);

  await move(600, 300);
  const put = await boxOf(bar);
  assert.ok(Math.abs(put.x - 600) <= 3 && Math.abs(put.y - 300) <= 3, JSON.stringify(put));
  assert.equal(await head.getAttribute('aria-expanded'), 'true', 'a drag doesn’t fold it');
  await head.click();
  assert.equal(await head.getAttribute('aria-expanded'), 'false', 'a press does');
  const folded = await boxOf(bar);
  assert.ok(Math.abs(folded.y - put.y) <= 1, 'and its head stays');
  await page.reload();
  await tab(page, 'waves').click();
  await bar.waitFor();
  assert.ok(Math.abs((await boxOf(bar)).y - put.y) <= 1, 'kept');
  await head.click();

  // On the readout: that one goes aside. And the readout let go of on the bar lies beside it.
  const c = await boxOf(chip);
  await move(c.x + 60, c.y - 30);
  const over = await boxOf(bar);
  await until(
    'the readout made way',
    async () => apart(await boxOf(chip), await boxOf(bar)),
    (n) => n >= 7,
  );
  await drag(page, await middle(chip), { x: over.x + over.width / 2, y: over.y + 20 });
  assert.deepEqual(await boxOf(bar), over, 'the bar stays');
  assert.ok(apart(await boxOf(chip), over) >= 7);

  // Near a side it has the usual space, and near its own corner its styles say where it is again.
  await move(1440 - over.width - 30, 400);
  const side = await boxOf(bar);
  assert.ok(Math.abs(1440 - side.x - side.width - 16) <= 1, JSON.stringify(side));
  await head.focus();
  await page.keyboard.press('ArrowDown');
  assert.ok(Math.abs((await boxOf(bar)).y - side.y - 16) <= 1);
  assert.ok(await kept());
  await move(first.x - 12, first.y + 10);
  assert.deepEqual(await boxOf(bar), first);
  assert.equal(await kept(), null);
  assert.equal(await bar.evaluate((n) => n.style.left), '');
  assert.deepEqual(errors, []);
});
