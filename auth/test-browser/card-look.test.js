// An agent sees a card as it looks now (board_picture with live), drawn by the open desk (desk/agents/looking.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const CODE = `<style>body{margin:0;background:#0a0}</style><canvas id="c" width="80" height="80"></canvas><canvas id="e" width="40" height="40"></canvas><script>
const g = document.getElementById('c').getContext('2d'); g.fillStyle = '#f00'; g.fillRect(0, 0, 80, 80);</script>`;

test('an agent sees a card of the open board as it looks, and hears why it can’t see another', async (t) => {
  const { page, errors, agent } = await openDesk(
    t,
    [
      ['here', 'Here', { panes: [{ id: 'wave', app: 'wave', x: 0, y: 0, w: 384, h: 240 }] }],
      ['there', 'There', { panes: [{ id: 'far', app: 'slider', x: 0, y: 0, w: 288, h: 168 }] }],
    ],
    { ai: true },
  );
  await tab(page, 'here').click();
  await card(page, 'wave').waitFor();
  const made = await agent('artifact_make', { about: 'Red on green', name: 'Red on green', code: CODE, board: 'here' });
  assert.ok(made.card, made.message);
  await card(page, made.card).waitFor();
  const look = (id) => agent('board_picture', { card: id, live: true });
  const wave = await until(
    'the wave',
    () => look('wave'),
    (r) => r.pictures,
    25_000,
  );
  assert.match(wave.pictures[0], /^data:image\/jpeg/);
  assert.equal(wave.picture.not_in_it, undefined);

  const open = card(page, made.card).getByRole('button', { name: /open it here|run/i });
  if (await open.count()) await open.first().click();
  const r = await until(
    'the custom card',
    () => look(made.card),
    (x) => x.pictures,
    25_000,
  );
  assert.match(String(r.picture.not_in_it), /canvas/); // the second one has nothing on it
  const at = await page.evaluate(async (src) => {
    const im = Object.assign(new Image(), { src });
    await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }),
      g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    return [
      [30, 30],
      [im.width - 20, im.height - 20],
    ].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).map((n) => Math.round(n / 85)));
  }, r.pictures[0]);
  assert.deepEqual(at, [
    [3, 0, 0],
    [0, 2, 0],
  ]);

  assert.match((await look('far')).message, /another board/);
  await page.close();
  assert.deepEqual(errors, []);
});

/** A card with one canvas for 3D, painted in this colour when `when` says so. */
const deep = (
  when,
) => `<canvas id="c" width="80" height="80" style="display:block;width:100%;height:200px"></canvas><script>
const g = document.getElementById('c').getContext('webgl', { alpha: false });
const paint = () => { g.clearColor(0, 1, 0, 1); g.clear(g.COLOR_BUFFER_BIT); }; ${when}</script>`;

test('3D comes out as it looks while it’s paused, and is named when it stands still', async (t) => {
  const { page, errors, agent } = await openDesk(t, [['here', 'Here', { panes: [] }]], { ai: true });
  await tab(page, 'here').click();
  const middleOf = (src) =>
    page.evaluate(async (src) => {
      const im = Object.assign(new Image(), { src });
      await im.decode();
      const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }),
        g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      return [...g.getImageData(im.width / 2, 40, 1, 1).data].slice(0, 3).map((n) => Math.round(n / 85));
    }, src);
  const seen = async (name, when) => {
    const made = await agent('artifact_make', { about: name, name, code: deep(when), board: 'here' });
    assert.ok(made.card, made.message);
    await card(page, made.card).waitFor();
    const open = card(page, made.card).getByRole('button', { name: /open it here|run/i });
    if (await open.count()) await open.first().click();
    const r = await until(
      name,
      () => agent('board_picture', { card: made.card, live: true }),
      (x) => x.pictures,
      25_000,
    );
    return { middle: await middleOf(r.pictures[0]), lost: r.picture.not_in_it };
  };
  // Drawn once a second, in a frame asked for just before, as a paused card does
  assert.deepEqual(await seen('Paused', 'paint(); setInterval(() => requestAnimationFrame(paint), 1000);'), {
    middle: [0, 3, 0],
    lost: undefined,
  });
  // Drawn once, and again only when Hetu asks: in a frame or at once
  for (const [name, how] of [
    ['Asked, in a frame', 'hetu.whenSeen(() => requestAnimationFrame(paint))'],
    ['Asked, at once', 'hetu.whenSeen(paint)'],
  ])
    assert.deepEqual(await seen(name, `paint(); ${how};`), { middle: [0, 3, 0], lost: undefined }, name);
  const tried = await agent('artifact_test', {
    code: deep('paint(); hetu.whenSeen(() => requestAnimationFrame(paint));'),
  });
  assert.deepEqual(await middleOf(tried.pictures[0]), [0, 3, 0], 'a test’s picture');
  const still = await seen('Standing', 'paint();');
  assert.deepEqual(still.middle, [0, 0, 0]);
  assert.match(String(still.lost), /black/);
  await page.close();
  assert.deepEqual(errors, []);
});

test('nothing is shown of a card that someone types in, and nothing that was typed and isn’t saved', async (t) => {
  const { page, errors, agent } = await openDesk(
    t,
    [
      [
        'here',
        'Here',
        {
          panes: [
            { id: 'wave', app: 'wave', x: 0, y: 0, w: 384, h: 240 },
            { id: 'ask', app: 'ai', x: 0, y: 264, w: 384, h: 408 },
          ],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'here').click();
  await card(page, 'wave').waitFor();
  const made = await agent('artifact_make', {
    about: 'A field',
    name: 'A field',
    code: '<input id="f" aria-label="Field">',
    board: 'here',
  });
  await card(page, made.card).waitFor();
  const look = (id) => agent('board_picture', { card: id, live: true }),
    seen = (id) =>
      until(
        id,
        () => look(id),
        (r) => r.pictures,
        30_000,
      );
  const open = card(page, made.card).getByRole('button', { name: /open it here|run/i });
  if (await open.count()) {
    assert.match((await look(made.card)).message, /question/);
    await open.first().click();
  }
  await seen(made.card);
  // A custom card's frame that has the keyboard: what goes on in it isn't known here, so it counts.
  await card(page, made.card).frameLocator('iframe').getByLabel('Field').click();
  assert.match((await look(made.card)).message, /typing/);

  const ask = card(page, 'ask').locator('.ai-ask');
  await ask.click();
  await page.keyboard.type('my secret plan');
  assert.match((await look('ask')).message, /typing/);
  assert.match((await look(made.card)).message, /typing/); // just before
  await ask.evaluate((x) => x.blur());
  assert.match((await look('ask')).message, /typing/);
  const r = await seen('ask');
  assert.match(String(r.picture.not_in_it), /typed into its fields/);
  assert.equal(await ask.inputValue(), 'my secret plan', 'the card itself keeps it');
  await page.close();
  assert.deepEqual(errors, []);
});
