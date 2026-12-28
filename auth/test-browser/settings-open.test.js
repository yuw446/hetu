// A card whose settings are open keeps its bar at its foot, also when it asked for a picture so high that the three don't fit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const row = (name) => `<label><span>${name}</span><input type="range" min="0" max="1" step="0.01"></label>`;
const CODE = `<main class="card-root"><div class="card-look full" id="look"><canvas></canvas></div>
  <div class="card-more" id="more" hidden>${['Curve', 'Lines', 'Color', 'Noise', 'Speed'].map(row).join('')}</div>
  <div class="card-bar"><button class="icon" type="button" data-icon="tune" aria-label="Settings" aria-expanded="false" aria-controls="more" id="tune"></button>${row('Glow')}</div></main>
  <style>#look { min-height: 150px; background: #050507; }</style>
  <script>const b = document.getElementById('tune'), m = document.getElementById('more');
    b.addEventListener('click', () => { m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); });</script>`;
const SIZES = { wide: [408, 264], low: [408, 216], narrow: [240, 264] };

test('with its settings open, a card’s bar stays at its foot and its page doesn’t scroll', async (t) => {
  const seed = (db, desk) => {
    const { artifact } = makeMade({ db, desk }).tool(ME, 'artifact_make', { name: 'Tube', code: CODE, place: false });
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    b.layout.camera = { x: 60, y: 90, scale: 1 };
    b.layout.panes = Object.entries(SIZES).map(([id, [w, h]], i) => ({
      id,
      app: 'made',
      made: artifact,
      x: 200 + i * 440 - (i === 2 ? 880 : 0),
      y: i === 2 ? 320 : 0,
      w,
      h,
    }));
    const r = desk.put(ME, 'own', b);
    assert.equal(r.status, 200, r.error);
  };
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed, scale: 2 });
  await tab(page, 'own').click();
  for (const id of Object.keys(SIZES)) {
    const inside = card(page, id).frameLocator('iframe');
    await inside.getByRole('button', { name: 'Settings' }).click();
    const rest = () =>
      inside.locator('.card-root').evaluate(() => {
        const page = document.scrollingElement,
          at = (what) => document.querySelector(what).getBoundingClientRect();
        page.scrollTop = 99;
        return {
          far: page.scrollTop,
          gap: Math.round(innerHeight - at('.card-bar').bottom),
          look: at('.card-look').height,
          more: at('.card-more').height,
        };
      });
    await until(`${id}: all of it fits`, rest, (x) => !x.far && !x.gap && x.look > 40 && x.more > 60);
    if (PICS) await card(page, id).screenshot({ path: `${PICS}/settings-${id}.png` });
  }
  assert.deepEqual(errors, []);
});
