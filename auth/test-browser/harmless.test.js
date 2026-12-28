// Agents press harmless controls on the open board (desk/agents/harmless-press.js), and the switch for it in Connected AIs (harmless-switch.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const CODE = `<main class="card-root"><p id="n">0</p><input type="range" id="r" min="0" max="1" step="0.01" value="0.1"><p id="gone">0</p></main>
<script>
  let n = 0;
  hetu.on('level', (v) => { document.getElementById('n').textContent = v; hetu.save({ v }); });
  hetu.on('go', () => { document.getElementById('gone').textContent = ++n; });
  hetu.control('size', { el: document.getElementById('r'), type: 'number', label: 'Size' });
</script>`;

const ports = {
  in: [
    { name: 'level', type: 'number', label: 'Level' },
    { name: 'go', type: 'trigger', label: 'Go' },
  ],
  out: [],
};
async function opened(t, more = {}) {
  let artifact;
  const got = await openDesk(t, [['own', 'Studio', { panes: [] }]], {
    ai: true,
    passkey: true,
    ...more,
    seed(db, desk) {
      const made = makeMade({ db, desk }),
        r = made.tool(ME, 'artifact_make', {
          name: 'Dial',
          about: 'Shows a number',
          code: CODE,
          inlets: ports.in,
          board: 'own',
          author: 'claude',
        });
      artifact = r.artifact;
      const b = structuredClone(desk.list(ME).find((x) => x.id === 'own')),
        at = (id, app, x, y, rest = {}) => ({ id, app, x, y, w: 288, h: 240, ...rest });
      b.layout.panes = [
        at('dial', 'made', 0, 0, { made: artifact, ports }),
        at('slide', 'slider', 336, 0, { value: 0.2 }),
        at('btn', 'button', 672, 0),
        at('lone', 'button', 1008, 0),
        at('pads', 'pads', 0, 288, { h: 360 }),
        at('vol', 'volume', 336, 288),
        at('tone', 'tone', 672, 288, { h: 288 }),
      ];
      b.layout.cables = [{ from: 'btn', out: 'trigger', to: 'dial', in: 'go' }];
      const put = desk.put(ME, 'own', b);
      assert.equal(put.status, 200, JSON.stringify(put));
    },
  });
  const { page } = got;
  if (!more.viewport) {
    await tab(page, 'own').click();
    await card(page, 'dial').waitFor();
  }
  const use = (id, inputs) => got.agent('card_use', { card: id, ...(inputs ? { inputs } : {}) }),
    inside = page.frameLocator('.pane[data-id="dial"] iframe');
  const shot = async (name) => {
    if (PICS) await page.screenshot({ path: `${PICS}/${name}.png` });
  };
  return { ...got, use, inside, shot };
}

test('an agent moves a slider, presses a button and turns a custom card, and what Fran has a hand on is left be', async (t) => {
  const { page, use, inside, saved, errors, shot } = await opened(t);
  await until(
    'the card runs',
    () =>
      inside
        .locator('#n')
        .textContent()
        .catch(() => ''),
    (x) => x === '0',
  );
  const say = async (id, inputs) => {
    const r = await use(id, inputs);
    return r.state ? `${r.state} ${r.next || ''}` : JSON.stringify(r);
  };
  assert.match(await say('slide', { level: 0.75 }), /^done/);
  await until(
    'the slider is there',
    () => card(page, 'slide').locator('input[type="range"]').inputValue(),
    (v) => Number(v) === 0.75,
  );
  await until(
    'its number says so',
    () => card(page, 'slide').locator('output').textContent(),
    (x) => x === '0.75',
  );
  assert.equal((await saved('own')).layout.panes.find((p) => p.id === 'slide').value, 0.75);
  const kept = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && /\/desk\/api\/made\/cards\/dial/.test(r.url())) kept.push(r.postDataJSON()?.by);
  });
  assert.match(await say('dial', { level: 0.4 }), /^done/);
  await shot('in-use');
  await until(
    'it heard the number',
    () => inside.locator('#n').textContent(),
    (x) => x === '0.4',
  );
  // What the card saves by it isn’t Fran’s hand, so it never pushes out an older save of Fran’s (src/custom/card-saves.js).
  await until(
    'it saved',
    () => kept.filter(Boolean),
    (x) => x.length > 0,
  );
  assert.deepEqual([...new Set(kept.filter(Boolean))], ['itself']);
  assert.match(await say('btn', { press: true }), /^done/);
  await until(
    'the trigger came',
    () => inside.locator('#gone').textContent(),
    (x) => x === '1',
  );
  assert.match(await say('lone', { press: true }), /Nothing is plugged/);
  // Its own control: named by the page, and set.
  const named = await use('dial');
  assert.ok(
    named.from_card.controls.some((c) => c.name === 'size'),
    JSON.stringify(named),
  );
  assert.match(await say('dial', { size: 0.6 }), /^done/);
  await until(
    'its range moved',
    () => inside.locator('#r').inputValue(),
    (v) => Number(v) === 0.6,
  );
  assert.match(await say('dial', { nope: 0.6 }), /no control of that name/);
  // No sound plays.
  for (const [id, inputs] of [
    ['pads', { pad_3: true }],
    ['tone', { cutoff: 0.2 }],
    ['vol', { level: 0.1 }],
  ])
    assert.match(await say(id, inputs), /Sound isn’t playing/, id);
  // Fran's hand wins, on the card's own page too.
  await inside.locator('#n').click();
  assert.match(await say('dial', { level: 0.9 }), /Fran is using/);
  assert.equal(await inside.locator('#n').textContent(), '0.4');
  await card(page, 'slide').locator('input[type="range"]').click();
  assert.match(await say('slide', { level: 0.1 }), /Fran is using/);
  assert.deepEqual(errors, []);
});

test('sound that Fran started can be shaped, and turned down but not up', async (t) => {
  const { page, use, errors } = await opened(t);
  await card(page, 'vol').locator('button[aria-label*="lay"], button[title*="lay"]').first().click();
  await page.waitForTimeout(3300);
  assert.equal((await use('tone', { cutoff: 0.2 })).state, 'done');
  assert.equal((await use('pads', { pad_3: true })).state, 'done');
  assert.equal((await use('vol', { level: 0.3 })).state, 'done');
  assert.match((await use('vol', { level: 0.9 })).next, /Only Fran turns/);
  assert.equal((await use('vol', { level: 0.6 })).state, 'done', 'back to where it was');
  assert.deepEqual(errors, []);
});

test('the switch in Connected AIs turns it off at once, and on again after a check', async (t) => {
  const { page, use, agent, shot } = await opened(t, PICS ? { scale: 2 } : {});
  assert.ok((await agent('card_tools', {})).harmless.length);
  await page.locator('.who-face.agent').first().click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  const tick = page.getByLabel('Let AIs use harmless controls');
  await tick.waitFor();
  assert.equal(await tick.isChecked(), true);
  await shot('switch');
  await tick.click();
  await until(
    'it’s off',
    async () => (await agent('card_tools', {})).harmless.length,
    (n) => n === 0,
  );
  assert.ok(!(await use('slide', { level: 0.5 })).state);
  await tick.click();
  await page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ }).click();
  await until(
    'it’s on',
    async () => (await agent('card_tools', {})).harmless.length,
    (n) => n > 0,
  );
  assert.equal(await tick.isChecked(), true);
});
