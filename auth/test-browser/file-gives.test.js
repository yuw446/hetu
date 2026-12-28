// What File cards give out by their sockets (desk/cards/file-gives.js), on a desk in a real browser: a picture that a Semantic card
// gets, and a video and a sound that go on while they play on their own card. The files, their notes and the AI are pretended here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const CLIP = fs.readFileSync(new URL('./media/red.webm', import.meta.url)); // six seconds of red, with a tone
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGNgYPj/n+E/AwAH/gH/Hf3yRQAAAABJRU5ErkJggg==',
  'base64',
);

/** A desk with these cards; files: card id → [kind, name, type, bytes]. */
async function given(t, files, cards, cables, options) {
  const names = Object.keys(files),
    piece = (id) => `piece${String(names.indexOf(id)).padStart(3, '0')}`,
    url = (id) => `/desk/files/${String(names.indexOf(id)).repeat(16)}/${files[id][1]}`;
  const got = await openDesk(
      t,
      [
        [
          'own',
          'Own',
          {
            panes: [
              ...names.map((id, i) => ({
                id,
                app: 'file',
                piece: piece(id),
                file: files[id][0],
                title: files[id][1],
                x: 0,
                y: i * 408,
                w: 408,
                h: 336,
              })),
              ...cards,
            ],
            cables,
          },
        ],
      ],
      options,
    ),
    { page } = got;
  for (const id of names) {
    await page.route(`**/desk/api/notes/${piece(id)}`, (r) =>
      r.fulfill({
        json: { note: { id: piece(id), title: files[id][1], body: `[${files[id][1]}](${url(id)})`, version: 1 } },
      }),
    );
    await page.route(`**/desk/api/filed/${piece(id)}`, (r) => r.fulfill({ json: {} }));
    await page.route(`**${url(id)}`, (r) => r.fulfill({ contentType: files[id][2], body: files[id][3] }));
  }
  await page.route('**/desk/api/state', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), notes: true } });
  });
  const open = async () => {
    await page.reload();
    await tab(page, 'own').click();
    await card(page, names[0]).waitFor();
  };
  return { ...got, open, shot: (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` }) };
}
/** The middle pixel of what a video card draws. */
const pixel = (it) =>
  it
    .locator('.video-screen canvas')
    .first()
    .evaluate((c) => {
      const to = new OffscreenCanvas(1, 1).getContext('2d');
      to.drawImage(c, c.width / 2, c.height / 2, 1, 1, 0, 0, 1, 1);
      return [...to.getImageData(0, 0, 1, 1).data];
    });

test('a picture in a File card goes to a Semantic card, and as video to a Filter', async (t) => {
  const { page, errors, open, shot } = await given(
    t,
    { pic: ['image', 'red.png', 'image/png', PNG] },
    [
      { id: 'ask', app: 'ai', prompt: 'write a sonnet about the image', x: 528, y: 0, w: 480, h: 336 },
      { id: 'soft', app: 'filter', filter: { kind: 'invert', amount: 1 }, x: 528, y: 408, w: 408, h: 336 },
    ],
    [
      { from: 'pic', out: 'image', to: 'ask', in: 'image' },
      { from: 'pic', out: 'video', to: 'soft', in: 'video' },
    ],
  );
  const sent = [];
  let run = null;
  await page.route('**/desk/api/ai/pictures/**', (r) => {
    sent.push(r.request().postDataBuffer());
    return r.fulfill({ json: { ok: true } });
  });
  await page.route('**/desk/api/ai/run', (r) => {
    run = r.request().postDataJSON();
    return r.fulfill({ json: { ok: true } });
  });
  await open();
  await until(
    'the Filter draws it',
    () => pixel(card(page, 'soft')).catch(() => []),
    (p) => p[3] === 255,
  );
  await card(page, 'pic').getByRole('button', { name: 'Show only its essentials' }).click(); // also from a card that's folded
  await card(page, 'ask').getByRole('button', { name: 'Run', exact: true }).click();
  await until('it was asked', () => run, Boolean);
  assert.match(run.pictures['ask pic'], /^[0-9a-f]{24}$/);
  assert.equal(sent[0].subarray(0, 2).toString('hex'), 'ffd8', 'a JPEG');
  await shot('picture');
  assert.deepEqual(errors, []);
});

test('a video in a File card gives its picture and its sound while it plays there', async (t) => {
  const { page, errors, open, shot } = await given(
    t,
    { clip: ['video', 'red.webm', 'video/webm', CLIP], tune: ['audio', 'tune.ogg', 'audio/webm', CLIP] },
    [
      { id: 'soft', app: 'filter', filter: { kind: 'soft', amount: 0 }, x: 528, y: 0, w: 408, h: 336 },
      { id: 'loud', app: 'volume', knobs: { level: 1 }, x: 528, y: 408, w: 336, h: 264 },
    ],
    [
      { from: 'clip', out: 'video', to: 'soft', in: 'video' },
      { from: 'tune', out: 'sound', to: 'loud', in: 'sound' },
    ],
  );
  await open();
  const red = ([r, g, b]) => r > 150 && g < 90 && b < 90;
  await until('its first picture is there before it plays', () => pixel(card(page, 'soft')).catch(() => []), red);
  await shot('video');
  const at = (id) =>
    card(page, id)
      .locator('video, audio')
      .first()
      .evaluate((v) => ({ t: v.currentTime, paused: v.paused }));
  assert.equal((await at('clip')).paused, true, 'nothing plays by a cord alone');
  await page.mouse.click(1300, 850); // the browser lets a sound start once someone pressed
  await card(page, 'tune')
    .locator('audio')
    .evaluate((a) => a.play());
  await card(page, 'clip')
    .locator('video')
    .evaluate((v) => v.play());
  await until(
    'the video goes on',
    () => at('clip'),
    (x) => x.t > 0.5,
  );
  const loud = card(page, 'loud'),
    level = async () =>
      loud.locator('.card-fill').evaluate((x) => x.getBoundingClientRect().width / x.parentElement.clientWidth);
  await loud.getByRole('button', { name: 'Play', exact: true }).click();
  await until('the Volume card hears it', level, (x) => x > 0.05);
  await shot('playing');
  await card(page, 'tune')
    .locator('audio')
    .evaluate((a) => a.pause());
  await until('and not once it’s paused', level, (x) => x < 0.02);
  assert.deepEqual(errors, []);
});
