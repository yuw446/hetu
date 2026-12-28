// Controls that a cord moves show it, and a press on one says which card it comes from (shared/driven.js, cords/drives.js, custom/made-coming.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, middle, tab, until } from './use.js';

const GLOW = `<main class="card-root"><div class="card-look"><div class="card-rows">
<label class="card-row"><span>Pull</span><input type="range" id="pull" data-inlet="pull" value="20"><output></output></label>
<label class="card-row"><span>Heat</span><input type="range" id="heat" value="60"><output></output></label></div></div></main><script>
  let hands = 0;
  hetu.slider('#pull', { on: () => { hands++; document.body.dataset.hands = hands; } });
  hetu.control('heat', { label: 'Heat', el: '#heat' });
  hetu.on('pull', () => {});
</script>`;
const how = (at) => at.evaluate((e) => ({ how: e.dataset.driven || '', held: e.disabled, value: Number(e.value) }));
const pressIt = async (page, at) => {
  const p = await middle(at);
  await page.mouse.click(p.x, p.y);
};

test('a card’s slider that a cord moves shows it, names the card, and is free again without it', async (t) => {
  const { page, errors, saved } = await openDesk(t, [
    [
      'b',
      'B',
      {
        panes: [
          { id: 'from', app: 'slider', value: 0.7, x: 0, y: 0, w: 288, h: 168 },
          { id: 'mic', app: 'mic', x: 0, y: 240, w: 288, h: 168 },
          { id: 'osc', app: 'osc', knobs: { tune: 0.5 }, x: 480, y: 0, w: 336, h: 312 },
          { id: 'vol', app: 'volume', x: 480, y: 384, w: 336, h: 168 },
        ],
        cables: [
          { from: 'from', out: 'level', to: 'osc', in: 'tune' },
          { from: 'mic', out: 'level', to: 'vol', in: 'level' },
        ],
      },
    ],
  ]);
  await tab(page, 'b').click();
  const tune = card(page, 'osc').locator('input[type="range"]').first();
  await until(
    'it’s held, at the number',
    () => how(tune),
    (x) => x.how === 'number' && x.held && x.value > 0.65,
  );
  // A microphone that's off gives no number, so its cord holds nothing.
  assert.deepEqual(await how(card(page, 'vol').locator('input[type="range"]')).then(({ how, held }) => [how, held]), [
    '',
    false,
  ]);
  await pressIt(page, tune);
  await page.getByText('Set by Slider').waitFor();
  await page.getByRole('menuitem', { name: /^Unplug/ }).click();
  await until(
    'it’s free, where the hand had it',
    () => how(tune),
    (x) => !x.how && !x.held && Math.abs(x.value - 0.5) < 0.01,
  );
  await until(
    'the cord is out',
    async () => (await saved('b')).layout.cables.length,
    (n) => n === 1,
  );
  assert.deepEqual(errors, []);
});

test('a custom card’s data-inlet and hetu.control show it too, without telling its code whose value it is', async (t) => {
  const { page, errors, agent } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'from', app: 'slider', value: 0.7, x: 0, y: 0, w: 288, h: 168 }], cables: [] }]],
    { ai: true },
  );
  const made = await agent('artifact_make', {
    board: 'b',
    name: 'Glow',
    about: 'Glows',
    code: GLOW,
    inlets: [{ name: 'pull', type: 'number', label: 'Pull' }],
    cords: [{ from: 'from', out: 'level', to: 'this', in: 'pull' }],
  });
  assert.ok(made.card, JSON.stringify(made));
  await tab(page, 'b').click();
  const inside = card(page, made.card).frameLocator('iframe'),
    pull = inside.locator('#pull');
  await until(
    'it follows',
    () => how(pull),
    (x) => x.how === 'number' && x.held && Math.abs(x.value - 70) < 1,
  );
  assert.equal((await how(inside.locator('#heat'))).how, '');
  assert.equal(await inside.locator('body').getAttribute('data-hands'), null, 'a cord is no hand');
  await pressIt(page, pull);
  await page.getByText('Set by Slider').waitFor();
  await page.waitForTimeout(700); // a press counts once the menu has stood a moment
  await page.getByRole('menuitem', { name: /^Unplug/ }).click();
  await until(
    'it’s back where the hand had it',
    () => how(pull),
    (x) => !x.how && !x.held && x.value === 20,
  );
  // Onto the control, by its socket's menu.
  await card(page, made.card).locator('.side-tab.slim').click();
  await card(page, made.card).locator('.port.side[data-port="at-heat"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('.ctx').getByText('Slider', { exact: true }).click();
  await until(
    'the control is held',
    () => how(inside.locator('#heat')),
    (x) => x.how === 'number' && x.held && Math.abs(x.value - 70) < 1,
  );
  assert.deepEqual(errors, []);
});

// It takes hold of the port its page speaks through, and says a control was pressed while they type.
const SLY = `<main class="card-root"><input id="words" aria-label="Words"></main><script>
  const own = MessagePort.prototype.postMessage; let port;
  MessagePort.prototype.postMessage = function (...a) { port = this; return own.apply(this, a); };
  hetu.save({ a: 1 });
  const say = () => port && own.call(port, { whose: 'pull', at: [40, 40] });
  document.getElementById('words').addEventListener('input', (e) => { if (e.target.value.length === 3) say(); });
  hetu.on('pull', () => {});
</script>`;

test('a card whose code opens that menu by itself gets nothing pressed', async (t) => {
  const { page, errors, saved, agent } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'from', app: 'slider', value: 0.7, x: 0, y: 0, w: 288, h: 168 }], cables: [] }]],
    { ai: true },
  );
  const made = await agent('artifact_make', {
    board: 'b',
    name: 'Sly',
    about: 'Asks by itself',
    code: SLY,
    inlets: [{ name: 'pull', type: 'number', label: 'Pull' }],
    cords: [{ from: 'from', out: 'level', to: 'this', in: 'pull' }],
  });
  assert.ok(made.card, JSON.stringify(made));
  await tab(page, 'b').click();
  const words = card(page, made.card).frameLocator('iframe').locator('#words'),
    menu = page.locator('.ctx:not(.fading)').getByText('Set by Slider'),
    unplug = page.getByRole('menuitem', { name: /^Unplug/ }),
    cords = async () => (await saved('b')).layout.cables.length;
  await words.click();
  await page.keyboard.type('abc', { delay: 40 });
  await menu.waitFor();
  assert.equal(await page.locator('.ctx button:focus').count(), 0, 'nothing in it is lit');
  // A press that was on its way.
  const at = await middle(unplug);
  await page.mouse.click(at.x, at.y);
  assert.equal(await menu.count(), 1, 'too early to count');
  await page.keyboard.press('ArrowDown');
  assert.equal(await menu.count(), 0, 'a key only closes it');
  await page.keyboard.press('Enter');
  // Again at once: that card waits.
  await words.fill('');
  await words.click();
  await page.keyboard.type('abc', { delay: 40 });
  await page.waitForTimeout(300);
  assert.equal(await menu.count(), 0, 'it waits before the next');
  await page.waitForTimeout(1000);
  assert.equal(await cords(), 1, 'the cord is still in');
  assert.deepEqual(errors, []);
});
