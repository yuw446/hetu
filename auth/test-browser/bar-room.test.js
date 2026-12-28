// A card's bar gives its name room first, and folds the buttons that don't fit behind "…" (desk/cards/bar-room.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const WIDTHS = [216, 240, 264, 288, 312, 384, 480, 600];

test('at every width the name can be read, and what doesn’t fit is behind “…”', async (t) => {
  const seed = (db, desk) => {
    const { artifact } = makeMade({ db, desk }).tool(ME, 'artifact_make', {
      name: 'Screen',
      code: '<main class="card-root"><p>On</p></main>',
      howto: 'Look at it.',
      place: false,
    });
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.panes = WIDTHS.flatMap((w, i) =>
      ['Screen', 'The old television in the hall'].map((name, k) => ({
        id: `${k ? 'long' : 'short'}${w}`,
        app: 'made',
        made: artifact,
        name,
        x: k * 648,
        y: i * 168,
        w,
        h: 144,
      })),
    );
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const { page, base, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], {
    seed,
    scale: PICS ? 2 : 1,
    viewport: { width: 1440, height: 1000 },
  });
  await page.request.put(`${base}/desk/api/settings`, { data: { dev: true }, headers: { origin: base } });
  await page.reload();
  await tab(page, 'own').click();
  await card(page, 'short600').locator('[data-act="dev"]').waitFor();
  const bars = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('.pane[data-id] > .pane-bar')].map((bar) => {
          const name = bar.querySelector('.title'),
            box = bar.getBoundingClientRect(),
            scale = box.width / bar.offsetWidth,
            words = document.createRange(),
            shown = [...bar.querySelectorAll('.tools > *')].filter((b) => b.offsetWidth);
          words.selectNodeContents(name);
          return [
            bar.parentNode.dataset.id,
            {
              acts: shown.map((b) => b.dataset.act),
              name: name.getBoundingClientRect().width / scale,
              needs: words.getBoundingClientRect().width / scale,
              bar: bar.clientWidth,
              inside: shown.every((b) => b.getBoundingClientRect().right <= box.right + 1),
            },
          ];
        }),
      ),
    );
  const check = (all) => {
    for (const [id, x] of Object.entries(all)) {
      const says = `${id}: ${JSON.stringify(x)}`;
      assert.ok(x.name >= Math.min(x.needs - 0.05, x.bar * 0.5 - 1), says);
      assert.ok(x.inside && x.acts.at(-1) === 'close', says);
    }
  };
  const all = await bars();
  check(all);
  assert.ok(!all.short600.acts.includes('folded') && all.short600.acts.length === 7, JSON.stringify(all.short600));
  assert.deepEqual(all.long216.acts, ['folded', 'close']);
  if (PICS) await page.screenshot({ path: `${PICS}/widths.png` });

  // The pointer over a bar changes nothing in it.
  await card(page, 'short264').locator('.title').hover();
  assert.deepEqual((await bars()).short264.acts, all.short264.acts);

  // What's behind "…" is pressed from its list, and "…" is lit while it's open.
  const act = (id, a) => card(page, id).locator(`:scope > .pane-bar [data-act="${a}"]`),
    row = (label) => page.locator('.ctx:not(.fading) .ctx-item', { hasText: label });
  const lit = (id) =>
    act(id, 'folded').evaluate((b) => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--accent)';
      b.parentNode.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(b).color === accent;
    });
  assert.equal(await lit('short264'), false);
  const still = async () => {
    let was = null;
    await until(
      'the board is still',
      async () => {
        const { x, y } = await act('long216', 'folded').boundingBox(),
          same = was?.x === x && was.y === y;
        was = { x, y };
        return same;
      },
      (same) => same,
    );
  };
  for (const [label, shut] of [
    ['How to use it', () => row('How to use it').click()],
    ['Developer tools', () => row('Developer tools').click()],
    ['Edit its code', () => page.locator('.editor:not(.devtools) > header [data-act="focus"] ~ .icon').click()],
  ]) {
    await act('long216', 'folded').click();
    if (PICS) await page.screenshot({ path: `${PICS}/list.png` });
    await row(label).click();
    await page.mouse.move(1400, 990);
    await until(
      `“…” lit for ${label}`,
      () => lit('long216'),
      (on) => on,
    );
    await still(); // the board moves to show what opened, and a press on the way would land beside the button
    if (label !== 'Edit its code') await act('long216', 'folded').click();
    if (label !== 'Edit its code') assert.equal(await row(label).getAttribute('aria-checked'), 'true');
    if (PICS) await page.screenshot({ path: `${PICS}/lit-${label.split(' ')[0]}.png` });
    await shut();
    await page.mouse.move(1400, 990);
    await until(
      `“…” plain after ${label}`,
      () => lit('long216'),
      (on) => !on,
    );
  }

  // A longer name takes its room as soon as it's there.
  await card(page, 'short384')
    .locator('.title')
    .evaluate((n) => (n.textContent = 'The old television in the hall'));
  await until(
    'the longer name fits',
    async () => (await bars()).short384,
    (x) => x.acts.join() === all.long384.acts.join(),
  );

  // In play mode nothing is behind "…": the few buttons it leaves are all there.
  await page.locator('.board-lock').click();
  await until(
    'play mode',
    async () => (await bars()).long216.acts,
    (x) => x.join() === 'focus',
  );
  await page.locator('.board-lock').click();
  await until(
    'and after',
    async () => (await bars()).long216.acts,
    (x) => x.join() === 'folded,close',
  );
  assert.deepEqual(errors, []);
});
