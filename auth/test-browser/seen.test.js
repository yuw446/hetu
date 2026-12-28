// What a custom card's code hears of being seen (desk/custom/seen.js), in a real browser: in a closed stack it goes on giving out data to a card after it, knows
// that nobody looks at it, and draws its face again once the stack is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const level = [{ name: 'level', type: 'number', label: 'Level' }];
const PULSE = `<main class="card-root"><div class="card-look"><p id="face">none</p></div></main>
<script>
  const at = document.getElementById('face');
  window.is = { n: 0, faces: 0, back: 0, told: null };
  const face = () => { is.faces++; at.textContent = is.n; };
  new IntersectionObserver((all) => { is.told = all.at(-1).isIntersecting; }).observe(at); // what the browser says by itself
  (function draw() { is.n++; hetu.send('level', (is.n % 100) / 100); if (hetu.seen) face(); requestAnimationFrame(draw); })();
  hetu.whenSeen(() => { is.back++; face(); });
</script>`;
const METER = `<main class="card-root"><p>Listens</p></main>
<script>window.got = 0; hetu.on('level', () => { got++; });</script>`;

test('a card in a closed stack knows nobody sees it, and still feeds the card after it (seen.js)', async (t) => {
  const { page, base, errors, agent, saved } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true });
  const make = async (name, code, more) => {
    const r = await agent('artifact_make', { board: 'own', name, about: name, code, inlets: [], outlets: [], ...more });
    assert.ok(r.card, JSON.stringify(r));
    return r.card;
  };
  const pulse = await make('Pulse', PULSE, { outlets: level }),
    meter = await make('Meter', METER, {
      inlets: level,
      cords: [{ from: pulse, out: 'level', to: 'this', in: 'level' }],
    });
  await page.goto(`${base}/healthz`); // so the desk doesn't save over it
  const b = await saved('own'),
    of = (id) => b.layout.panes.find((p) => p.id === id);
  b.layout.camera = { x: 100, y: 100, scale: 1 };
  Object.assign(of(meter), { x: 0, y: 0, w: 320, h: 288 });
  Object.assign(of(pulse), { x: 480, y: 0, w: 320, h: 288, folder: 'stack' });
  b.layout.panes.push({ id: 'stack', app: 'folder', title: 'Stack', view: 'none', x: 480, y: 0, w: 320, h: 240 });
  const r = await page.request.put(`${base}/desk/api/boards/own`, {
    headers: { origin: base },
    data: { name: b.name, version: b.version, layout: b.layout },
  });
  assert.ok(r.ok(), await r.text());
  await page.goto(base);
  await tab(page, 'own').click();
  const inside = async (id) => (await card(page, id).locator('iframe').first().elementHandle()).contentFrame(),
    source = await inside(pulse),
    after = await inside(meter),
    now = () => source.evaluate(() => ({ seen: window.hetu.seen, ...window.is })),
    heard = () => after.evaluate(() => window.got);

  await until('it hears that it’s put away', now, (x) => x.seen === false);
  await until('the card after it gets its data', heard, (n) => n > 5);
  const was = await now(),
    had = await heard();
  await page.waitForTimeout(1500);
  const then = await now();
  assert.equal(then.faces, was.faces, 'its face isn’t drawn');
  assert.ok(then.n - was.n > 8, `it goes on working: ${then.n - was.n}`);
  assert.ok((await heard()) - had > 5, 'and what it gives still arrives');
  assert.equal(then.told, true, 'the browser by itself would call it in view');

  await card(page, 'stack').locator('[data-act="folder"]').first().click();
  await until(
    'it hears that it’s back, and draws',
    now,
    (x) => x.seen && x.back > then.back && x.faces > then.faces + 5,
  );
  assert.deepEqual(errors, []);
});
