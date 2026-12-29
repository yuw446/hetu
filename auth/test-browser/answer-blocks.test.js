// The blocks of a Semantic card's answer in a real browser: their sockets on its right side, a cord from one, a copy dragged onto the board, and what the card says when one is
// missing. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { portFor } from '../desk/cords/block-ports.js';
import { makeAi } from '../src/agents/ai.js';
import { makePieces } from '../test/pieces.js';
import { ME, openDesk } from './open.js';
import { card, drag, middle, still, tab, until } from './use.js';

const ANSWER = `Three plants do well in a north window.

## What each one needs

| Plant | Water | Light |
| --- | --- | --- |
| Fern | Weekly | Shade |
| Pothos | Every two weeks | Any |
| Snake plant | Monthly | Any |

## To buy

- Two small pots
- Soil for ferns

## Why these

They forgive a missed week and like the shade.`;
const NAME = 'What each one needs, table',
  PORT = portFor(NAME),
  BLOCK = { port: PORT, name: NAME, kind: 'table' },
  GONE = 'Costs, table';
const BOARD = {
  camera: { x: 60, y: 90, scale: 0.85 },
  panes: [
    { id: 'a', app: 'ai', title: 'Plants', x: 0, y: 0, w: 456, h: 480 },
    { id: 'b', app: 'ai', title: 'Shopping', x: 720, y: 0, w: 360, h: 312 },
    { id: 'slim', app: 'ai', title: 'Narrow', x: 1176, y: 0, w: 240, h: 480, sockets: true, blocks: [BLOCK] },
    {
      ...{ id: 'gone', app: 'ai', title: 'Missing', x: 720, y: 408, w: 360, h: 408 },
      blocks: [{ port: portFor(GONE), name: GONE, kind: 'table' }],
    },
    { id: 'z', app: 'ai', title: 'Last', x: 1176, y: 600, w: 336, h: 264 },
  ],
  cables: [{ from: 'gone', out: portFor(GONE), to: 'z', in: 'text' }],
};
const seed = (db, desk) => {
  makeAi({ db, desk, keyFor: () => '', readNote: async () => null });
  for (const id of ['a', 'slim', 'gone'])
    db.prepare('INSERT INTO desk_ai (email, card, ask, answer, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      ME,
      id,
      'Which plants suit a north window?',
      ANSWER,
      Date.now(),
      Date.now(),
    );
};

for (const dark of [false, true])
  test(`a block is plugged in, carried out and missed (${dark ? 'dark' : 'light'})`, async (t) => {
    const pieces = await makePieces().listen(t),
      d = await openDesk(t, [['first', 'First', BOARD]], {
        ...{ seed, pieces, scale: 2, viewport: { width: 1440, height: 900 } },
        env: () => ({ ANTHROPIC_API_KEY: 'not-a-key' }),
      }),
      { page, saved } = d;
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    const shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${dark ? 'dark' : 'light'}-${name}.png`) });
    };
    await tab(page, 'first').click();
    const a = card(page, 'a');
    await a.getByText('Every two weeks').waitFor();
    await card(page, 'gone').getByText(`No “${GONE}” this time`).waitFor();
    await shot('1-closed');
    // Its sockets, and a cord from one.
    await a.getByRole('button', { name: 'Show the sockets of its answer' }).click();
    const socket = a.locator(`.side-sockets [data-port="${PORT}"]`);
    await socket.waitFor();
    await socket.hover();
    await shot('2-open');
    await drag(page, await middle(socket), await middle(card(page, 'b')));
    const l = await until(
      'the cord is kept',
      () => saved('first'),
      (b) => (b.layout || b).cables.some((c) => c.from === 'a' && c.out === PORT && c.to === 'b'),
    );
    assert.deepEqual((l.layout || l).panes.find((p) => p.id === 'a').blocks, [BLOCK]);
    await page.mouse.move(20, 880);
    await shot('3-plugged');
    // The table under the pointer, carried out.
    const cell = await middle(a.getByText('Every two weeks'));
    await page.mouse.move(cell.x, cell.y);
    const grip = a.locator('.block-grip');
    await grip.waitFor();
    await grip.hover();
    await shot('4-handle');
    const from = await middle(grip);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 60, { steps: 4 });
    await page.mouse.move(480, 740, { steps: 6 });
    await shot('5-carried');
    await page.mouse.up();
    const made = await until(
      'a Records card is there',
      () => saved('first'),
      (b) => (b.layout || b).panes.some((p) => p.app === 'records'),
    );
    const r = (made.layout || made).panes.find((p) => p.app === 'records');
    const values = () =>
      card(page, r.id).evaluate((n) =>
        [n.textContent, ...[...n.querySelectorAll('input, textarea')].map((x) => x.value)].join(' '),
      );
    await until('the rows are in it', values, (s) => /Plant.*Snake plant/s.test(s));
    await shot('6-records');
    // A list by its socket's menu: a note beside the card.
    await a.getByRole('button', { name: 'To buy, list: connections' }).press('Enter');
    await shot('7-menu');
    await page.getByRole('menuitem', { name: 'Copy into a new note' }).click();
    const note = await until(
      'a note is there',
      () => saved('first'),
      (b) => (b.layout || b).panes.some((p) => p.app === 'note'),
    );
    await shot('8-note');
    await card(page, (note.layout || note).panes.find((p) => p.app === 'note').id)
      .getByText('Soil for ferns')
      .waitFor();
    await card(page, 'gone')
      .getByRole('button', { name: /^Show the sockets/ })
      .click();
    await shot('8-note');
    assert.deepEqual(d.errors, []);
  });

for (const [size, viewport] of [
  ['pad', { width: 834, height: 1112 }],
  ['phone', { width: 390, height: 844 }],
])
  test(`by finger, a block is touched and copied (${size})`, async (t) => {
    const pieces = await makePieces().listen(t),
      { browser, base, page, saved } = await openDesk(t, [['first', 'First', BOARD]], {
        ...{ seed, pieces, env: () => ({ ANTHROPIC_API_KEY: 'not-a-key' }) },
      }),
      ctx = await browser.newContext({
        ...{ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
        storageState: await page.context().storageState(),
      }),
      pad = await ctx.newPage(),
      errors = [];
    pad.setDefaultTimeout(8000);
    pad.on('pageerror', (e) => errors.push(String(e)));
    const shot = async (name) => {
      if (!process.env.PICTURES) return;
      await pad.waitForTimeout(500);
      await pad.screenshot({ path: path.join(process.env.PICTURES, `${size}-${name}.png`) });
    };
    await pad.goto(`${base}/?board=first`);
    const a = card(pad, 'a');
    await a.getByText('Every two weeks').waitFor();
    await still(a); // a page that has just opened still scrolls to its place, and a tap then is a scroll
    await shot('1');
    await a.getByText('Every two weeks').tap();
    await a.locator('.block-grip').waitFor();
    await shot('2-handle');
    await a.locator('.block-grip').tap();
    await pad.getByRole('menuitem', { name: 'Copy into a new Records card' }).waitFor();
    await shot('3-menu');
    await pad.getByRole('menuitem', { name: 'Copy into a new Records card' }).tap();
    await until(
      'a Records card is there',
      () => saved('first'),
      (b) => (b.layout || b).panes.some((p) => p.app === 'records'),
    );
    await shot('4-records');
    assert.deepEqual(errors, []);
  });
