// The card a file opens in (desk/cards/opening.js), in a real browser: by itself when it's let go, by "Open with" in the menu, by a choice in Settings, and in a
// custom card once the person said yes. The file is the same all along.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../src/boards/desk.js';
import { makePieces } from '../test/pieces.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';
import { wavOf } from '../desk/sound/sample.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const base = (s) => Buffer.from(s).toString('base64');
const tone = (seconds) =>
  Buffer.from(
    wavOf(
      Float32Array.from({ length: 8000 * seconds }, (_, i) => Math.sin(i / 3) * Math.exp((-3 * i) / 8000 / seconds)),
      8000,
    ),
  ).toString('base64');
const FILES = {
  'plan.md': base('# Plan\n\nBuy **wood**.\n'),
  'kick.wav': tone(1),
  'long.wav': tone(70),
  'voice.pd': base('#N canvas 0 0 200 200 12;\n#X obj 10 10 osc~ 220;\n#X obj 10 60 outlet~;\n#X connect 0 0 1 0;\n'),
  'song.pd': base(
    '#N canvas 0 0 300 300 12;\n#X obj 20 20 voice;\n#X obj 20 60 dac~;\n#X obj 90 20 hsl 128 15 0 127 0 0 empty empty Pitch -2 -8 0 10 -1 -1 -1 0 1;\n#X connect 0 0 1 0;\n',
  ),
  'a.ttf': base('letters'),
  'app.js': base('let a = 1;\n'),
};

async function opening(t, options = {}, panes = []) {
  const g = await openDesk(t, [['own', 'Own', { panes }]], {
    viewport: { width: 1700, height: 1000 },
    ...options,
    pieces: await makePieces().listen(t),
  });
  await tab(g.page, 'own').click();
  await g.page.locator('.stage').waitFor();
  const drop = (names, [x, y] = [500, 200]) =>
    g.page.evaluate(
      ({ files, x, y }) => {
        const data = new DataTransfer();
        for (const [name, d] of files)
          data.items.add(new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], name));
        for (const type of ['dragover', 'drop'])
          document
            .elementFromPoint(x, y)
            .dispatchEvent(
              new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y }),
            );
      },
      { files: names.map((n) => [n, FILES[n]]), x, y },
    );
  const layout = async () => (await g.saved('own')).layout;
  /** The card a file is on, once it's this kind. */
  const shownIn = (name, app) =>
    until(
      `${name} is in ${app}`,
      async () => (await layout()).panes.find((p) => p.app === app && (p.opened?.title === name || p.title === name)),
      Boolean,
      12_000,
    );
  const openWith = async (id, name) => {
    await card(g.page, id).locator('.pane-bar').click({ button: 'right' });
    await g.page.getByRole('menuitem', { name: 'Open with' }).click();
    if (name) await g.page.getByRole('menuitemradio', { name }).click();
  };
  return { ...g, drop, layout, shownIn, openWith };
}
const outs = (page, id) =>
  card(page, id)
    .locator('.port.out')
    .evaluateAll((all) => all.map((x) => x.dataset.port).join(' '));

test('files open in the card for their type, and each still gives its file', async (t) => {
  const { page, drop, layout, shownIn, errors } = await opening(t);
  await drop(['plan.md', 'kick.wav', 'long.wav', 'voice.pd', 'song.pd', 'app.js']);
  const note = await shownIn('plan.md', 'note');
  await card(page, note.id).getByText('wood').waitFor();
  assert.match(await outs(page, note.id), /file$/);
  assert.notEqual(note.piece, note.opened.piece);

  const kick = await shownIn('kick.wav', 'sample');
  assert.equal(kick.piece, undefined, 'the sound isn’t kept a second time');
  await card(page, kick.id).locator('.sample-full').waitFor();
  await shownIn('long.wav', 'file');
  await shownIn('app.js', 'file');

  const song = await shownIn('song.pd', 'pd');
  await card(page, song.id).locator('.card-row').first().waitFor();
  await shownIn('voice.pd', 'file'); // the patch uses it, so it's a part of that one
  assert.equal((await layout()).panes.filter((p) => p.app === 'pd').length, 1);
  if (PICS) await page.screenshot({ path: `${PICS}/dropped.png` });

  await page.reload();
  await card(page, kick.id).locator('.sample-full').waitFor();
  await card(page, song.id).locator('.card-row').first().waitFor();
  assert.deepEqual(errors, []);
});

test('“Open with” changes one file and “Always” its type, and what was written goes in the file', async (t) => {
  const { page, drop, layout, shownIn, openWith, errors } = await opening(t);
  await drop(['plan.md']);
  const note = await shownIn('plan.md', 'note');
  await card(page, note.id).locator('.notes-view > p').click();
  await card(page, note.id).locator('.notes.writing').waitFor();
  await page.keyboard.press('End');
  await page.keyboard.type(' And nails.');
  await page.mouse.click(1500, 900);
  await openWith(note.id);
  if (PICS) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${PICS}/menu.png` });
  }
  await page.getByRole('menuitemradio', { name: 'File card' }).click();
  const file = await shownIn('plan.md', 'file');
  assert.equal(file.id, note.id);
  assert.equal(file.piece, note.opened.piece, 'the same file');
  await card(page, note.id).getByText('And nails').waitFor();

  await openWith(note.id);
  await page.getByRole('menuitem', { name: 'Always for text and Markdown' }).click();
  await page.getByText('Text and Markdown open in File card from now on.').waitFor();
  await drop(['plan.md'], [1200, 300]);
  await until(
    'the next one stays a file',
    async () => (await layout()).panes.filter((p) => p.app === 'file' && p.title === 'plan.md').length,
    (n) => n === 2,
  );
  await openWith(note.id, 'Note');
  const again = await shownIn('plan.md', 'note');
  assert.equal(again.piece, note.piece, 'its note from before, not another');
  assert.deepEqual(errors, []);
});

test('a custom card opens files once the person allows it, and gets only that file', async (t) => {
  const { page, agent, drop, shownIn, openWith, errors, saved } = await opening(t, { ai: true });
  const type = await agent('artifact_make', {
    board: 'own',
    width: 312,
    height: 216,
    name: 'Type',
    about: 'Reads a font',
    inlets: [{ name: 'font', type: 'file', label: 'Font', takes: 'one', opens: ['.ttf', '.otf'] }],
    code: `<p id="said">-</p><script>
      hetu.on('font', async (files) => {
        const f = files[0] && (await hetu.file(files[0].id));
        document.getElementById('said').textContent = f ? f.name + ' ' + (await f.text()) : 'none';
      });
    </script>`,
  });
  assert.ok(type.card, JSON.stringify(type));
  await card(page, type.card).waitFor();
  await drop(['a.ttf']);
  const first = await shownIn('a.ttf', 'file'); // not by itself
  await page.getByText('Type can open this').waitFor();
  await openWith(first.id, 'Type');
  const own = await shownIn('a.ttf', 'made');
  const said = (id) => card(page, id).frameLocator('iframe').locator('#said');
  await until(
    'the code gets it',
    () => said(own.id).textContent(),
    (x) => x === 'a.ttf letters',
  );
  assert.equal(await outs(page, own.id), 'file');
  // What's in the file is the person's: an agent can't lead it on, nor read the card.
  const no = await agent('board_cords', {
    board: 'own',
    plug: [{ from: own.id, out: 'file', to: type.card, in: 'font' }],
  });
  assert.match(JSON.stringify(no), /Fran/);
  assert.equal((await saved('own')).layout.cables.length, 0);

  await openWith(own.id);
  await page.getByRole('menuitem', { name: 'Files open in…' }).click();
  await page.getByText('Type wants to open .ttf and .otf files.').waitFor();
  if (PICS) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${PICS}/settings.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${PICS}/settings-phone-dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1700, height: 1000 });
  }
  await page.getByRole('button', { name: 'Allow' }).click();
  await until(
    'it’s the one for fonts',
    () => page.getByLabel('Fonts').inputValue(),
    (v) => v.startsWith('made:'),
  );
  await page.keyboard.press('Escape');
  await drop(['a.ttf'], [1300, 300]);
  await until(
    'the next font opens there',
    async () => (await saved('own')).layout.panes.filter((p) => p.opened?.title === 'a.ttf').length,
    (n) => n === 2,
  );
  assert.deepEqual(errors, []);
});

test('a card that asks a site or for a key names the file it’s open with, also where all cards are let at once', async (t) => {
  const host = 'api.open-meteo.com',
    { page, agent, drop, shownIn, openWith, errors, saved } = await opening(t, { ai: true }),
    type = await agent('artifact_make', {
      board: 'own',
      width: 432,
      height: 432,
      name: 'Type',
      about: 'Reads a font',
      hosts: [host],
      reasons: { [host]: 'The weather' },
      inlets: [{ name: 'font', type: 'file', label: 'Font', takes: 'one', opens: ['.ttf'] }],
      code: `<main class="card-root"><p>runs</p></main><script>hetu.fetch('https://${host}/v1').catch(() => {});</script>`,
    });
  assert.ok(type.card, JSON.stringify(type));
  await card(page, type.card)
    .getByRole('button', { name: /Allow|Only this card/ })
    .waitFor();
  assert.doesNotMatch(await card(page, type.card).innerText(), /open in it/);
  await drop(['a.ttf']);
  await openWith((await shownIn('a.ttf', 'file')).id, 'Type');
  const own = await shownIn('a.ttf', 'made');
  await card(page, own.id).getByText('That includes a.ttf, which is open in it.').waitFor();
  if (PICS) await page.screenshot({ path: `${PICS}/asks.png` });
  await page.locator('.board-access').click();
  const panel = page.locator('.board-cards .v-panel');
  await panel.getByText('Open or plugged in: a.ttf.').waitFor();
  await panel.getByText('Nothing of yours is plugged in.').waitFor(); // the other one
  assert.equal(await panel.getByText('Nothing of yours is plugged into these cards.').count(), 0);
  if (PICS) await page.screenshot({ path: `${PICS}/asks-all.png` });
  const send = (fed) =>
    page.evaluate(
      async ([path, body]) =>
        (
          await fetch(path, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).status,
      [`/desk/api/sites/cards/${own.id}/${host}`, { stamp: 'x', fed }],
    );
  assert.equal(await send([]), 409, 'a yes that didn’t name the file');
  assert.ok((await saved('own')).layout.panes.some((p) => p.opened?.title === 'a.ttf'));
  assert.deepEqual(errors, []);
});

test('a private file isn’t opened as a note, by itself or from the menu', async (t) => {
  const { page, drop, shownIn, openWith, errors, layout, dir } = await opening(
      t,
      {
        seed: (_, desk) => desk.locks.set(ME, ['box'], 'private'),
      },
      [
        { id: 'box', app: 'folder', title: 'Box', x: 0, y: 0, w: 360, h: 240 },
        { id: 'in', app: 'slider', folder: 'box', x: 40, y: 60, w: 240, h: 120 },
      ],
    ),
    notes = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/desk\/api\/notes$/.test(r.url())) notes.push(r.postDataJSON().body);
  });
  const wrote = () => notes.filter((x) => /wood/.test(x)).length;
  const at = await card(page, 'box').boundingBox();
  await drop(['plan.md'], [Math.round(at.x + at.width / 2), Math.round(at.y + at.height / 2)]);
  const file = await shownIn('plan.md', 'file');
  await page.waitForTimeout(1500);
  assert.equal((await layout()).panes.find((p) => p.id === file.id).folder, 'box');
  assert.ok((await layout()).panes.every((p) => p.app !== 'note'));
  assert.equal(wrote(), 0, 'no note with its words was made');

  await drop(['plan.md'], [1200, 300]);
  const note = await shownIn('plan.md', 'note');
  assert.equal(wrote(), 1);
  await openWith(note.id, 'File card');
  await until(
    'it’s a file again',
    async () => (await layout()).panes.find((p) => p.id === note.id).app,
    (x) => x === 'file',
  );
  const db = new DatabaseSync(path.join(dir, 'auth.db'), { timeout: 5000 });
  makeDesk({ db }).locks.set(ME, [note.id], 'private');
  db.close();
  await page.reload();
  await card(page, note.id).locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem').first().waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Open with' }).count(), 0);
  if (PICS) await page.screenshot({ path: `${PICS}/private.png` });
  assert.deepEqual(errors, []);
});
