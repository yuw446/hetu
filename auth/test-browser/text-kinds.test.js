// What the text in a socket is, on a desk in a real browser: a cord that brings another kind, and the Mappings card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const GIVES = `<main class="card-root"><p>A font</p></main><script>hetu.send('font', JSON.stringify({ kind: 'pixel-font', fonts: [] }));</script>`,
  TAKES = `<main class="card-root"><p id="in">Nothing yet</p></main><script>hetu.on('NAME', (t) => { document.getElementById('in').textContent = t; });</script>`;
const PICTURES = process.env.PICTURES;

test('a cord that brings another kind of text goes in, and the desk says so; the Mappings card lists what turns into what (cords/text-kinds.js)', async (t) => {
  const size = { w: 336, h: 288 },
    { page, agent, saved, errors } = await openDesk(
      t,
      [['own', 'Own', { panes: [{ id: 'map', app: 'system', shows: 'mappings', x: 0, y: 0, ...size }] }]],
      { ai: true },
    );
  const make = async (name, code, inlets, outlets) => {
    const r = await agent('artifact_make', { board: 'own', name, about: name, code, inlets, outlets });
    assert.ok(r.card, JSON.stringify(r));
    return r.card;
  };
  const text = (name, label, more) => ({ name, type: 'text', label, ...more });
  // The font's card says nothing about its text, as cards from before there were kinds.
  const font = await make('Old font', GIVES, [], [text('font', 'Font')]),
    wall = await make(
      'Wall',
      TAKES.replace('NAME', 'screens'),
      [text('screens', 'Screens', { about: 'The screens to show', kind: 'screen' })],
      [{ name: 'video', type: 'video', label: 'Video' }],
    ),
    list = await make('List', TAKES.replace('NAME', 'list'), [text('list', 'List')], []);
  await page.reload();
  await tab(page, 'own').click();
  for (const id of [font, wall, list]) await card(page, id).waitFor();
  await card(page, 'map').getByText('Screen to Video').waitFor();
  await card(page, font).frameLocator('iframe').getByText('A font').waitFor();
  await page.waitForTimeout(800);
  const socket = (id, name) => card(page, id).locator(`.port[data-port="${name}"]`).first(),
    plug = async (a, out, b, into) => drag(page, await middle(socket(a, out)), await middle(socket(b, into)));

  await socket(wall, 'screens').hover();
  await page.locator('.port-note').filter({ hasText: 'Kind of text: screen' }).waitFor();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/socket.png` });
  await plug(font, 'font', wall, 'screens');
  await page
    .locator('.offline-note')
    .filter({ hasText: 'This cord brings “pixel font”, and Wall takes “screen” there.' })
    .waitFor();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/told.png` });
  await until(
    'it’s in all the same',
    async () => (await saved('own')).layout.cables,
    (x) => x.length === 1,
  );
  await card(page, wall).frameLocator('iframe').getByText('pixel-font').waitFor();

  await plug('map', 'text', list, 'list');
  await card(page, list)
    .frameLocator('iframe')
    .getByText('| Screen | Video | Wall | It keeps none | By its sockets |')
    .waitFor();
  // A card that's made while the desk is open is listed by itself.
  await make(
    'Reader',
    TAKES.replace('NAME', 'page'),
    [text('page', 'Page', { kind: 'page' })],
    [{ name: 'on', type: 'number', label: 'On' }],
  );
  await card(page, 'map').getByText('Page to Number').waitFor({ timeout: 15000 });
  await card(page, list).frameLocator('iframe').getByText('| Page | Number | Reader |').waitFor();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/mappings.png` });
  assert.deepEqual(errors, []);
});

test('a cord whose text lacks what the inlet’s schema needs is told, and no board holds a schema (cords/matching.js)', async (t) => {
  const { page, agent, saved, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true }),
    schema = { type: 'object', required: ['draw'], properties: { draw: { type: 'string' } } },
    one = await agent('artifact_make', {
      about: 'Old screen',
      board: 'own',
      name: 'Old screen',
      code: GIVES,
      outlets: [{ name: 'font', type: 'text', label: 'Screen' }],
    }),
    two = await agent('artifact_make', {
      about: 'Wall',
      board: 'own',
      name: 'Wall',
      code: TAKES.replace('NAME', 'screens'),
      inlets: [{ name: 'screens', type: 'text', label: 'Screens', schema }],
    });
  assert.ok(one.card && two.card, JSON.stringify([one, two]));
  assert.deepEqual((await agent('artifact_get', { artifact: two.artifact, for: 'look' })).inlets[0].schema, schema);
  assert.deepEqual((await agent('card_howto', { card: two.card })).inlets[0].schema, schema);
  await page.reload();
  await tab(page, 'own').click();
  await card(page, one.card).frameLocator('iframe').getByText('A font').waitFor();
  await card(page, two.card).waitFor();
  await page.waitForTimeout(800);
  const at = (id) => middle(card(page, id).locator('.port[data-port]').first());
  await drag(page, await at(one.card), await at(two.card));
  await page
    .locator('.offline-note')
    .filter({ hasText: 'isn’t in the form Wall takes there: “draw” is missing.' })
    .waitFor();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/form.png` });
  const { layout } = await until(
    'it’s in all the same',
    () => saved('own'),
    (b) => b.layout.cables.length === 1,
  );
  assert.ok(!JSON.stringify(layout).includes('schema'));
  assert.deepEqual(errors, []);
});
