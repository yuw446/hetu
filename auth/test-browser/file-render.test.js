// "Render" on a File card with a .blend (desk/cards/file-render.js), used on a desk in a real browser. The notes and the Mac are pretended here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const { PICS, PICTURE } = process.env; // a folder for pictures, when someone wants to look, and a JPEG to show as the render
const FILE = '/desk/files/0123456789abcdef/River-Chart.blend',
  SHOWN = '/desk/files/fedcba9876543210/render.jpg',
  J = 'a'.repeat(24);

test('a .blend is rendered from its card, and the picture comes beside it, once', async (t) => {
  const mac = {
      to: [{ id: 'mac/blender', name: 'Blender on Mac-mini-2', on: true }],
      now: null,
      render: { to: [], now: null, why: 'other' },
    },
    asked = [];
  const { page, errors, saved } = await openDesk(t, [
    [
      'own',
      'Own',
      {
        panes: [
          {
            id: 'scene',
            app: 'file',
            piece: 'abcd1234',
            file: 'other',
            title: 'River Chart.blend',
            x: 0,
            y: 0,
            w: 408,
            h: 336,
          },
        ],
      },
    ],
  ]);
  const json = (body) => (route) => route.fulfill({ json: typeof body === 'function' ? body() : body });
  const note = (id, title, body) =>
    page.route(`**/desk/api/notes/${id}`, json({ note: { id, title, body, version: 1 } }));
  await note('abcd1234', 'River Chart.blend', `[River Chart.blend](${FILE})`);
  await note('pict5678', 'River Chart render.jpg', `![River Chart render.jpg](${SHOWN})`);
  await page.route('**/desk/api/filed/*', json({}));
  await page.route(
    '**/desk/api/opened?**',
    json(() => mac),
  );
  await page.route('**/desk/api/rendered**', (route) => {
    const r = route.request();
    asked.push(`${r.method()} ${new URL(r.url()).pathname.split('/api')[1]} ${r.postData() ?? ''}`.trim());
    if (r.method() === 'DELETE') mac.render.now = { ...mac.render.now, state: 'ended', problem: '' };
    else mac.render.now = { job: J, state: 'asking', computer: 'Mac-mini-2', problem: '', placed: false };
    return route.fulfill({ json: { render: mac.render.now } });
  });
  await page.route('**/desk/api/rendered/**', (route) => {
    const r = route.request();
    asked.push(`${r.method()} ${new URL(r.url()).pathname.split('/api')[1]}`);
    if (r.method() === 'DELETE') mac.render.now = { ...mac.render.now, state: 'ended' };
    else mac.render.now = { ...mac.render.now, placed: true };
    return route.fulfill({ json: { render: mac.render.now } });
  });
  await page.route(`**${SHOWN}`, (route) =>
    route.fulfill({ contentType: 'image/jpeg', body: PICTURE ? fs.readFileSync(PICTURE) : Buffer.from('') }),
  );
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), notes: true } });
  });
  await page.reload();
  await tab(page, 'own').click();
  const it = card(page, 'scene'),
    open = it.getByRole('button', { name: 'Open in a program', exact: true }),
    render = it.getByRole('button', { name: 'Render', exact: true });
  const shot = async (name, what = it) => PICS && what.screenshot({ path: `${PICS}/${name}.png` });
  await open.click();
  await it.getByText('Only a file you picked yourself can be rendered').waitFor();
  assert.equal(await render.isDisabled(), true);
  await page.waitForTimeout(500);
  await shot('render-other');

  mac.render = { to: [{ id: 'mac/blender', name: 'Blender on Mac-mini-2' }], now: null };
  await page.reload();
  await open.click();
  await shot('render-ready');
  await render.click();
  await it.getByText('Waiting for a yes at Mac-mini-2').waitFor();
  await it.getByRole('button', { name: 'Cancel' }).click();
  await render.click();
  assert.deepEqual(asked, [
    'POST /rendered {"note":"abcd1234","to":"mac/blender"}',
    `DELETE /rendered/${J}`,
    'POST /rendered {"note":"abcd1234","to":"mac/blender"}',
  ]);
  mac.render.now = { ...mac.render.now, state: 'rendering' };
  await it.getByText('The picture comes beside this card').waitFor();
  await shot('render-going');
  mac.render.now = {
    ...mac.render.now,
    state: 'done',
    at: Date.now(),
    picture: 'pict5678',
    name: 'River Chart render.jpg',
  };
  const made = async () => (await saved('own')).layout.panes.filter((p) => p.piece === 'pict5678');
  await until('the picture has a card', made, (x) => x.length === 1);
  const [p] = await made();
  assert.ok(p.x >= 408 + 24 && p.x < 520 && Math.abs(p.y) < 60, `beside the .blend: ${p.x}, ${p.y}`);
  assert.equal(asked.at(-1), `POST /rendered/${J}`);
  await render.waitFor();
  assert.equal(await it.getByRole('button', { name: 'Show it' }).count(), 0, 'it’s there already');
  await page.waitForTimeout(700);
  await shot('render-done', page);
  await page.reload();
  await open.waitFor();
  await page.waitForTimeout(500);
  assert.equal((await made()).length, 1, 'not a second time');
  assert.deepEqual(errors, []);
});
