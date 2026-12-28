// A page tuned for more than one shape of screen: the buttons on a Website card (desk/cards/shaping.js), what a card saves meanwhile, and the page that gets its shape from the
// visitor's screen (src/site/page.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPage } from '../src/cards/site.js';
import { openDesk, playwright } from './open.js';

const V = { name: 'video', type: 'video', label: 'Picture' };
const until = async (what, get, ok) => {
  let last;
  for (let i = 0; i < 80; i++) {
    last = await get();
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${what}: ${JSON.stringify(last)}`);
};
/** Gray as its slider says, with a list and a place that no hetu.control knows. */
const DRAWS = `<canvas id="view" width="320" height="180" style="width:100%"></canvas>
<div class="card-bar"><label for="gray">Gray</label><input id="gray" type="range" min="0" max="1" step="0.01"><select id="kind" aria-label="Kind"><option>plain</option><option>dots</option></select></div>
<script>const $ = (id) => document.getElementById(id), view = $('view'), pen = view.getContext('2d');
  let kept = { gray: 0.8, kind: 'plain', x: 0.5 }, saving = 0;
  const shown = () => { $('gray').value = kept.gray; $('kind').value = kept.kind; };
  const save = () => { clearTimeout(saving); saving = setTimeout(() => hetu.save(kept), 300); };
  $('gray').addEventListener('input', () => { kept.gray = Number($('gray').value); save(); });
  $('kind').addEventListener('input', () => { kept.kind = $('kind').value; save(); });
  view.addEventListener('click', (e) => { kept.x = Math.round(e.offsetX / view.clientWidth * 100) / 100; save(); });
  hetu.control('gray', { label: 'Gray', el: $('gray') });
  hetu.ready.then((old) => { kept = { ...kept, ...old }; shown(); });
  const tick = () => { const g = Math.round(kept.gray * 255); pen.fillStyle = 'rgb(' + g + ',' + g + ',' + g + ')'; pen.fillRect(0, 0, 320, 180); hetu.send('video', view); requestAnimationFrame(tick); };
  tick();</script>`;
const PASSES = `<canvas id="view"></canvas><script>const view = document.getElementById('view'); hetu.on('video', (v) => { view.width = v.width; view.height = v.height; view.getContext('2d').drawImage(v, 0, 0); hetu.send('video', view); });</script>`;

test('what’s moved while Upright shows is Upright’s alone, and Wide comes back as it was', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'web', app: 'site', x: 480, y: 0, w: 480, h: 420 }], cables: [] }]],
    { ai: true, env: () => ({ SITES_HOST: 'hetu.example.com' }) },
  );
  const made = await agent('artifact_make', {
    board: 'b',
    name: 'Gray',
    about: 'A gray picture',
    code: DRAWS,
    outlets: [V],
    cords: [{ from: 'this', out: 'video', to: 'web', in: 'video' }],
  });
  assert.ok(made.card, JSON.stringify(made));
  page.setDefaultTimeout(8000);
  await page.reload();
  await page.locator('.tab[data-board="b"]').first().click();
  const pane = page.locator(`.pane[data-id="${made.card}"]`),
    card = pane.frameLocator('iframe'),
    slider = card.locator('#gray'),
    web = page.locator('.site-card'),
    shape = (name) => web.getByRole('button', { name, exact: true }),
    kept = () =>
      page.evaluate((id) => fetch(`/desk/api/made/cards/${id}`).then((r) => r.json()), made.card).then((r) => r.state);
  const value = (v) =>
    until(
      `the slider at ${v}`,
      () => slider.inputValue().catch(() => ''),
      (x) => Number(x) === v,
    );
  await value(0.8);
  const box = async (at) => {
    const b = await slider.boundingBox();
    await page.mouse.click(b.x + 5 + (b.width - 10) * at, b.y + b.height / 2);
  };
  await shape('Upright').click();
  assert.equal(await shape('Upright').getAttribute('aria-pressed'), 'true');
  await pane.locator('.shape-sign').waitFor();
  await box(0.25);
  await card.locator('#kind').selectOption('dots');
  const own = await until('kept', kept, (s) => s?.['hetu:shapes']?.upright?.kind);
  const low = own['hetu:shapes'].upright.gray;
  assert.ok(low < 0.4, JSON.stringify(own));
  assert.equal(await slider.getAttribute('data-own'), '');

  await shape('Wide').click();
  await until(
    'Wide',
    () => slider.getAttribute('data-own').catch(() => ''),
    (x) => x === null,
  );
  await value(own.gray ?? 0.8);
  assert.equal(await pane.locator('.shape-sign').count(), 0);
  await box(0.6);
  const wide = await until('Wide kept', kept, (s) => s?.gray > 0.4 && s.gray < 0.75);
  assert.equal(wide['hetu:shapes'].upright.gray, low, 'Upright stays');

  await shape('Upright').click();
  await value(low);
  await card.locator('label').click();
  await page.waitForTimeout(700); // a press counts once the menu has stood a moment
  await page.getByRole('menuitem', { name: 'Same as Wide again' }).click();
  await value(wide.gray);
  await until('followed', kept, (s) => !Object.hasOwn(s['hetu:shapes']?.upright ?? {}, 'gray'));

  await web.getByRole('button', { name: 'Add a shape' }).click();
  await page.getByRole('menuitem', { name: /iPad/ }).click();
  assert.equal(await shape('iPad 3:4').getAttribute('aria-pressed'), 'true');
  await until(
    'on the board',
    () => saved('b').then((b) => b.layout.panes.find((p) => p.id === 'web').shapes),
    (s) => s?.[0] === '3:4',
  );
  assert.deepEqual(errors, []);
});

test('the page has the values of the visitor’s shape, and changes when the screen is turned', async (t) => {
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const card = (name, code, saved, takes) => ({ name, code, saved, texts: {}, takes, gives: 'video' }),
    own = { gray: 0.8, kind: 'plain', 'hetu:shapes': { 'upright': { gray: 0.2 }, '3:4': { gray: 0.4 } } };
  const html = (ids) =>
    buildPage([card('Gray', DRAWS, own, ''), card('Same', PASSES, null, 'video')], [], [], 'T', null, ids);
  assert.ok(!html(['', 'upright']).includes('hetu:shapes'), 'the name it’s kept under stays here');
  assert.ok(!html(['', 'upright']).includes('3:4'), 'nor does a shape the card doesn’t have');
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } }),
    errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setContent(html(['', 'upright', '3:4']));
  const gray = () =>
      p.evaluate(() => {
        const all = [...document.querySelectorAll('#stage > div')],
          v = all[1].shadowRoot.getElementById('view');
        return v.width ? v.getContext('2d').getImageData(5, 5, 1, 1).data[0] : -1;
      }),
    is = (n) => until(`gray ${n}`, gray, (x) => Math.abs(x - n * 255) < 2);
  await is(0.8);
  await p.setViewportSize({ width: 390, height: 844 });
  await is(0.2);
  await p.setViewportSize({ width: 844, height: 390 });
  await is(0.8);
  await p.setViewportSize({ width: 820, height: 1180 });
  await is(0.4);
  await p.setViewportSize({ width: 390, height: 844 });
  await is(0.2);
  assert.equal(
    await p.evaluate(() => document.querySelectorAll('#stage > div').length),
    4,
    'three of the first and one of the second, however often it’s turned',
  );
  assert.deepEqual(errors, []);
});
