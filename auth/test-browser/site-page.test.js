// The page of a website that is one picture (src/site/page.js): a click or a tap on it goes to the next colors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { playwright } from './open.js';

const src = (f) => fs.readFileSync(new URL(`../src/site/${f}`, import.meta.url), 'utf8');
/** One card that draws its color on a canvas and has its own ear for the pointer, as the Camera has. */
const CARD = `{ saved: null, texts: {}, takes: 'video', gives: 'video', css: '#view { width: 100%; height: 100%; }',
  html: '<main><canvas id="view"></canvas><select id="colors"><option>red</option><option>lime</option><option>blue</option></select></main>',
  run(hetu, document, frame) {
    const view = document.getElementById('view'), colors = document.getElementById('colors'), pen = view.getContext('2d');
    const draw = () => { pen.fillStyle = colors.value; pen.fillRect(0, 0, 300, 150); hetu.send('video', view); };
    view.style.touchAction = 'pinch-zoom';
    view.addEventListener('pointerdown', () => {});
    const tick = () => { draw(); frame(tick); };
    tick();
  } }`;

async function start(t, options) {
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 400, height: 600 }, ...options }),
    errors = [];
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e) => errors.push(e.message));
  const page = src('page.html')
    .replace(/<meta http-equiv[^>]*>/, '')
    .replace('FOOT', '<footer><span>by someone</span></footer>')
    .replace('WORDS', 'words');
  await p.setContent(`${page}<script>const STEP = 1, CHAIN = [${CARD}], SIDES = [];\n${src('page.js')}</script>`);
  await p.locator('body.plays').waitFor();
  const colors = () =>
      p.evaluate(() => document.querySelector('#stage > div').shadowRoot.getElementById('colors').value),
    turned = (to) =>
      p.waitForFunction(
        (c) => document.querySelector('#stage > div').shadowRoot.getElementById('colors').value === c,
        to,
      );
  return { p, errors, colors, turned };
}

test('a click goes to the next colors, and a drag or a press under the picture doesn’t', async (t) => {
  const { p, errors, colors, turned } = await start(t);
  assert.equal(await colors(), 'red');
  await p.mouse.click(200, 250);
  await turned('lime');
  await p.mouse.move(100, 250);
  await p.mouse.down();
  await p.mouse.move(200, 250, { steps: 4 });
  await p.mouse.up();
  await p.getByText('by someone').click();
  await p.waitForTimeout(300);
  assert.equal(await colors(), 'lime');
  assert.deepEqual(errors, []);
});

test('a tap does too, also with a finger that moves a little, and what’s tapped listens for clicks itself, as an iPad needs', async (t) => {
  const { p, errors, turned } = await start(t, { hasTouch: true, isMobile: true });
  const cdp = await p.context().newCDPSession(p),
    send = (type, ...at) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y, id: 0 })) });
  await p.touchscreen.tap(200, 250);
  await turned('lime');
  await send('touchStart', [200, 250]);
  await send('touchMove', [207, 255]);
  await send('touchEnd');
  await turned('blue');
  // Safari there makes a click of a tap only if something from what was tapped up to the body, but not the body or the window, listens for one.
  const {
      result: { objectId },
    } = await cdp.send('Runtime.evaluate', { expression: "document.getElementById('stage')" }),
    { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId });
  assert.ok(listeners.some((l) => l.type === 'click'));
  assert.deepEqual(errors, []);
});
