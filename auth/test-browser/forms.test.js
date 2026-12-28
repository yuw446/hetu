// Sockets that go by what they can do, on a desk in a real browser: two ports drawn as one socket, the form a cord takes, and choosing another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const LETTERS = { kind: 'screen', words: 'hi', type: { glyphs: [['0110', 2]], rows: [[0, 0]] } },
  WORDS = `<main class="card-root"><p>Words</p><canvas id="c" width="32" height="32"></canvas></main><script>
    hetu.send('screen', JSON.stringify(${JSON.stringify(LETTERS)}));
    const c = document.getElementById('c'), g = c.getContext('2d'); let n = 0;
    setInterval(() => { g.fillStyle = n++ % 2 ? '#808080' : '#909090'; g.fillRect(0, 0, 32, 32); hetu.send('video', c); }, 200);
  </script>`,
  TUBE = `<main class="card-root"><p id="text">No letters</p><p id="video">No video</p></main><script>
    hetu.on('screen', (t) => { document.getElementById('text').textContent = t ? 'Letters came' : 'No letters'; });
    hetu.on('video', () => { document.getElementById('video').textContent = 'Video came'; });
  </script>`,
  PICTURES = process.env.PICTURES;

test('a cord takes the best form both cards know, says so, and goes by another when it’s chosen (cords/forms.js)', async (t) => {
  const { page, agent, saved, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true });
  const screen = (...forms) => ({ name: 'screen', type: 'text', label: 'Screen', about: 'The picture', forms }),
    video = { name: 'video', type: 'video', label: 'Video', forms: ['video'] },
    make = async (name, code, inlets, outlets) => {
      const r = await agent('artifact_make', { board: 'own', name, about: name, code, inlets, outlets });
      assert.ok(r.card, JSON.stringify(r));
      return r;
    };
  const bad = await agent('artifact_make', {
    about: 'Bad',
    board: 'own',
    name: 'Bad',
    code: TUBE,
    inlets: [screen('hologram')],
    outlets: [],
  });
  assert.match(JSON.stringify(bad), /drawing, letters, loop/);
  const words = await make('Pixel words', WORDS, [], [screen('letters'), video]),
    tube = await make('Screen CRT', TUBE, [screen('drawing', 'letters', 'loop'), video], []);
  assert.deepEqual((await agent('card_howto', { card: tube.card })).inlets[0].forms, ['drawing', 'letters', 'loop']);
  await page.reload();
  await tab(page, 'own').click();
  await card(page, words.card).frameLocator('iframe').getByText('Words').waitFor();
  await card(page, tube.card).frameLocator('iframe').getByText('No letters').waitFor();
  await page.waitForTimeout(800);

  const out = card(page, words.card).locator('.port.out'),
    into = card(page, tube.card).locator('.port.in');
  assert.deepEqual([await out.count(), await into.count()], [1, 1], 'two ports, one socket');
  await into.hover();
  await page.locator('.port-note').filter({ hasText: 'Moving picture, as drawing, letters, loop or video' }).waitFor();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/forms-socket.png` });

  await drag(page, await middle(out), await middle(into));
  const cables = (want) =>
    until(
      `the cord goes by ${want}`,
      async () => (await saved('own')).layout.cables,
      (x) => x.length === 1 && x[0].out === want && x[0].in === want,
    );
  await cables('screen');
  await card(page, tube.card).frameLocator('iframe').getByText('Letters came').waitFor();
  assert.equal(await page.locator('.offline-note:visible').count(), 0, 'nothing to say about it');
  await page.mouse.move(5, 5);
  await into.hover();
  await page.locator('.port-note').filter({ hasText: 'From Pixel words (letters)' }).waitFor();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/forms-letters.png` });

  // Another form, from the cord's own menu.
  const line = page.locator('.cord .cord-hit').first();
  await line.dispatchEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 });
  await page.getByRole('menuitem', { name: 'Goes as letters' }).click();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/forms-menu.png` });
  await page
    .getByRole('menuitem', { name: /^Video$/ })
    .or(page.getByRole('menuitemcheckbox', { name: /^Video$/ }))
    .first()
    .click();
  await cables('video');
  await card(page, tube.card).frameLocator('iframe').getByText('Video came').waitFor();
  assert.equal(await page.locator('.cord:not(.gone)').count(), 1, 'its line is still drawn, at the same socket');

  // The socket's menu takes it out, whatever it goes by.
  await into.focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('menuitem', { name: /Pixel words/ })
    .or(page.getByRole('menuitemcheckbox', { name: /Pixel words/ }))
    .first()
    .click();
  await until(
    'it’s out',
    async () => (await saved('own')).layout.cables,
    (x) => !x.length,
  );
  assert.deepEqual(errors, []);
});
