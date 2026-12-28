// Cards tested together with the cords between them (desk/custom/tryout-wires.js, src/custom/tryout-with.js), in a browser that seals cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { until } from './use.js';

/** A wall to drag along, which says where a person is, and a button that sends them out. */
const ROOM = `<canvas id="wall" aria-label="Wall" width="200" height="60" style="touch-action:none"></canvas><button id="go">Out</button>
<script>
  const wall = document.getElementById('wall');
  let down = false;
  const say = (kind, e) => hetu.send('person', { id: 1, kind, at: e.offsetX / 200, press: 1 });
  wall.onpointerdown = (e) => { down = true; say('down', e); };
  wall.onpointermove = (e) => { if (down) { say('move', e); hetu.send('along', e.offsetX / 200); } };
  wall.onpointerup = (e) => { down = false; say('up', e); };
  document.getElementById('go').onclick = () => { hetu.send('note', 'out'); hetu.send('gone'); };
</script>`,
  BAR = `<p id="is">dark</p><p id="who"></p><script>
  let rest = 0;
  hetu.ready.then((s) => { rest = s?.rest ?? 0; });
  hetu.on('near', (t) => { const it = Array.isArray(t) ? t.at(-1) : t; document.getElementById('who').textContent = 'person ' + it.kind; });
  hetu.on('level', (n) => {
    if (n === null) return;
    document.getElementById('is').textContent = 'lit ' + n.toFixed(2) + ' over ' + rest;
    hetu.send('light', { points: [{ at: 0.5, level: n }], fade: 0.1 });
  });
  hetu.on('off', () => { document.getElementById('is').textContent = 'off'; });
</script>`,
  METER = `<p id="m">none</p><p id="t"></p><script>
  hetu.on('light', (l) => { document.getElementById('m').textContent = l ? 'sees ' + l.points[0].level.toFixed(2) : 'none'; });
  hetu.on('words', (t) => { document.getElementById('t').textContent = 'reads ' + t; });
</script>`;
const port = (name, type) => ({ name, type });
const roomOut = [port('person', 'touch'), port('along', 'number'), port('note', 'text'), port('gone', 'trigger')];

async function rooms(t) {
  const world = await openDesk(t, [['own', 'Own', { panes: [], deck: [] }]], { ai: true }),
    { agent } = world,
    on = { board: 'own', width: 300, height: 240 };
  const room = await agent('artifact_make', { about: 'Room', ...on, name: 'Room', code: ROOM, outlets: roomOut }),
    bar = await agent('artifact_make', {
      about: 'Bar',
      ...on,
      name: 'Bar',
      code: BAR,
      inlets: [port('near', 'touch'), port('level', 'number'), port('off', 'trigger')],
      outlets: [port('light', 'light')],
      cords: [
        { from: room.card, out: 'person', to: 'this', in: 'near' },
        { from: room.card, out: 'along', to: 'this', in: 'level' },
        { from: room.card, out: 'gone', to: 'this', in: 'off' },
      ],
    }),
    meter = await agent('artifact_make', {
      about: 'Meter',
      ...on,
      name: 'Meter',
      code: METER,
      inlets: [port('light', 'light'), port('words', 'text')],
      cords: [{ from: bar.card, out: 'light', to: 'this', in: 'light' }],
    });
  for (const x of [room, bar, meter]) assert.ok(x.card, JSON.stringify(x));
  return { ...world, room, bar, meter };
}
/** Once the desk has looked for something to test. */
const tested = (agent, args) =>
  until(
    'the desk is there to test it',
    () => agent('artifact_test', args),
    (r) => r?.state !== 'not_tested',
    20_000,
  );
const of = (list, card) => list?.find((x) => x.card === card);

test('a press in one card reaches the next ones, and nothing of it reaches the board', async (t) => {
  const { page, errors, agent, saved, room, bar, meter } = await rooms(t);
  await page.waitForTimeout(500);
  const before = JSON.stringify(await saved('own'));
  const got = await tested(agent, {
    artifact: room.artifact,
    card: room.card,
    with: [bar.card, meter.card],
    cords: [{ from: room.card, out: 'note', to: meter.card, in: 'words' }],
    steps: [
      { drag: '#wall', at: [20, 30], by: [140, 0] },
      { press: 'Out' },
      { in: 'level', value: 0.25, card: bar.card },
    ],
  });
  assert.equal(got.went, 'without an error', JSON.stringify(got).slice(0, 1500));
  const [, drag, out, put] = got.card.steps;
  assert.ok(drag.gave.person.times >= 3, JSON.stringify(drag));
  assert.ok(of(drag.others, bar.card).gave.light.times >= 1, JSON.stringify(drag));
  assert.equal(out.gave.note.last, 'out');
  assert.match(put.step, /on Bar/);
  assert.equal(of(put.others, bar.card).gave.light.brightest, 0.25);
  assert.match(of(got.card.others, bar.card).text, /lit 0\.25 over 0/);
  assert.match(of(got.card.others, bar.card).text, /person up/);
  assert.match(of(got.card.others, meter.card).text, /sees 0\.25[\s\S]*reads out/);
  assert.deepEqual(got.card.pictures_of, ['Room', 'Bar', 'Meter']);
  assert.equal(got.cords.length, 5);
  assert.equal(await page.locator('iframe.tryout').count(), 0, 'the copies are gone');
  assert.equal(JSON.stringify(await saved('own')), before);
  assert.deepEqual(errors, []);
});

test('two cards that answer each other without end are stopped, and the desk goes on', async (t) => {
  const { page, agent, errors } = await rooms(t),
    code = `<p>x</p><script>hetu.on('i', () => { for (const id of [1, 2, 3]) for (const kind of ['down', 'up']) hetu.send('o', { id, kind, at: 0.5, press: 1 }); });</script>`,
    make = (name, cords) =>
      agent('artifact_make', {
        about: name,
        board: 'own',
        name,
        code,
        inlets: [port('i', 'touch')],
        outlets: [port('o', 'touch')],
        cords,
      });
  const one = await make('Ping', []),
    two = await make('Pong', [{ from: one.card, out: 'o', to: 'this', in: 'i' }]);
  assert.ok(two.card, JSON.stringify(two));
  const got = await tested(agent, {
    artifact: one.artifact,
    card: one.card,
    with: [two.card],
    cords: [{ from: two.card, out: 'o', to: one.card, in: 'i' }],
    steps: [{ in: 'i', value: { id: 1, kind: 'down', at: 0.5, press: 1 } }, { wait: 1500 }],
  });
  assert.equal(got.went, 'with problems', JSON.stringify(got).slice(0, 1500));
  assert.match(got.card.stopped, /More than 500 values a second/);
  await until('the desk answers', () => page.evaluate(() => 1), Boolean);
  assert.deepEqual(errors, []);
});
