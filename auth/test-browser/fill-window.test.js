// A card that fills the window by touch, as on an iPad: its bar stays at its foot, nothing of the board lies over it, and each press lands where it should.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE, makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
// Its own style takes everything from its buttons, their place too, and comes after them.
const BARE = `<main class="card-root"><div class="card-look text"><p id="said">None</p><div class="rows"><button type="button">One</button><button type="button">Two</button></div></div>
  <div class="card-bar"><p class="card-figure"><b>2</b></p><button class="icon" type="button" data-icon="funnel" aria-label="Fewer"></button></div></main>
  <style>.rows button { all: unset; display: block; height: 40px; }</style>
  <script>document.querySelectorAll('.rows button').forEach((b) => b.addEventListener('click', () => { document.getElementById('said').textContent = b.textContent; }));</script>`;
const OVER = ['.add', '.zoom'];

test('a card that fills the window by touch keeps its bar at its foot, with nothing over it', async (t) => {
  const ids = [];
  const seed = (db, desk) => {
    const made = makeMade({ db, desk }),
      b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    const all = [
      { name: 'Bare', code: BARE },
      ...GUIDE.examples.map(({ code, inlets, outlets }, i) => ({ name: `Example ${i + 1}`, code, inlets, outlets })),
    ];
    b.layout.panes = all.map((x, i) => {
      const r = made.tool(ME, 'artifact_make', { ...x, place: false, not_these: [], why_new: 'For a test.' });
      assert.ok(r.artifact, JSON.stringify(r));
      ids.push(`c${i}`);
      return {
        id: `c${i}`,
        app: 'made',
        made: r.artifact,
        x: (i % 3) * 400,
        y: Math.floor(i / 3) * 340,
        w: 360,
        h: 300,
      };
    });
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const { page, base, browser } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed });
  const touch = await browser.newContext({
      viewport: { width: 1180, height: 788 },
      hasTouch: true,
      isMobile: true,
      storageState: await page.context().storageState(),
    }),
    p = await touch.newPage(),
    errors = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(base);
  await tab(p, 'own').click();
  const seen = () =>
    p.evaluate((all) => all.map((s) => document.querySelector(s).checkVisibility({ visibilityProperty: true })), OVER);
  await until('the board has its buttons', seen, (x) => x.every(Boolean));
  for (const id of ids) {
    const fill = card(p, id).locator(':scope > .pane-bar [data-act="focus"]'),
      inside = card(p, id).frameLocator('iframe');
    await inside.locator('.card-root').waitFor();
    await fill.click();
    await until('nothing of the board is over it', seen, (x) => !x.some(Boolean));
    const rest = () =>
      inside.locator('.card-root').evaluate(() => {
        const page = document.scrollingElement;
        page.scrollTop = 99;
        return [
          page.scrollTop,
          Math.round(innerHeight - document.querySelector('.card-bar').getBoundingClientRect().bottom),
        ];
      });
    await until(`the page of ${id} doesn’t scroll, and its bar is at its foot`, rest, ([far, gap]) => !far && !gap);
    if (id === 'c0') {
      await inside.getByRole('button', { name: 'One' }).tap();
      assert.equal(await inside.locator('#said').textContent(), 'One', 'a press lands on what’s pressed');
    }
    if (PICS) await p.screenshot({ path: `${PICS}/${id}.png` });
    await fill.click();
    await until('the board has its buttons again', seen, (x) => x.every(Boolean));
  }
  assert.deepEqual(errors, []);
});
