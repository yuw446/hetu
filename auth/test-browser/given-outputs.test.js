// The outputs a Semantic card always gives, in a real browser: made of a block of its answer, made before it has one, changed, and taken away. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { portFor } from '../desk/cords/block-ports.js';
import { makeAi } from '../src/agents/ai.js';
import { ME, openDesk } from './open.js';
import { card, drag, middle, still, tab, until } from './use.js';

const ANSWER = `The light falls from the left, and the face is close to the one asked for.

## Score

7

## Pass

No

## Faults

- The left hand has six fingers
- The collar changes colour

## What to change

Ask for one hand behind the back.`;
const output = (name, is, more = {}) => ({ port: portFor(name), name, kind: 'output', is, ...more });
const SCORE = output('Score', 'number', { from: 0, to: 10 }),
  PASS = output('Pass', 'yesno'),
  MOOD = output('Mood', 'choice', { of: ['Calm', 'Tense'] }),
  FAULTS = output('Faults', 'list');
const LIST = portFor('Faults, list');
const BOARD = {
  camera: { x: 60, y: 90, scale: 0.85 },
  panes: [
    { id: 'a', app: 'ai', title: 'Check the picture', x: 0, y: 0, w: 432, h: 528, sockets: true, blocks: [SCORE] },
    { id: 'b', app: 'ai', title: 'Mend it', x: 720, y: 0, w: 336, h: 288 },
    { id: 'm', app: 'scope', title: 'Scores', x: 720, y: 336, w: 336, h: 240 },
    {
      id: 'slim',
      app: 'ai',
      title: 'Narrow',
      x: 1176,
      y: 0,
      w: 240,
      h: 432,
      sockets: true,
      blocks: [SCORE, PASS, MOOD],
    },
    { id: 'new', app: 'ai', title: 'Empty', x: 1176, y: 528, w: 240, h: 288 },
  ],
  cables: [],
};
const seed = (db, desk) => {
  makeAi({ db, desk, keyFor: () => '', readNote: async () => null });
  for (const id of ['a', 'slim'])
    db.prepare('INSERT INTO desk_ai (email, card, ask, answer, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      ME,
      id,
      'Does this picture show what was asked for?',
      ANSWER,
      Date.now(),
      Date.now(),
    );
};
const of = (b, id) => (b.layout || b).panes.find((p) => p.id === id);

for (const dark of [false, true])
  test(`a block becomes an output, and one is there before any answer (${dark ? 'dark' : 'light'})`, async (t) => {
    const d = await openDesk(t, [['first', 'First', BOARD]], {
        ...{ seed, scale: 2, viewport: { width: 1760, height: 900 } },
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
    const a = card(page, 'a'),
      socket = (c, port) => c.locator(`.side-sockets [data-port="${port}"]`),
      window = page.locator('dialog.keep');
    await a.getByText('six fingers').waitFor();
    await card(page, 'slim').getByText('“Mood” is missing in this answer').waitFor();
    await socket(a, LIST).waitFor();
    assert.equal(await socket(a, portFor('Score')).count(), 1, 'the section of that name is the output');
    await page.mouse.move(20, 880);
    await shot('1-sockets');
    // A number goes where numbers go.
    await drag(page, await middle(socket(a, SCORE.port)), await middle(card(page, 'm')));
    await until(
      'the score is plugged in',
      () => saved('first'),
      (b) => (b.layout || b).cables.some((c) => c.out === SCORE.port && c.to === 'm'),
    );
    // A list is plugged in as a block, then always given: its cord comes along.
    await drag(page, await middle(socket(a, LIST)), await middle(card(page, 'b')));
    await until(
      'the list is plugged in',
      () => saved('first'),
      (b) => (b.layout || b).cables.some((c) => c.out === LIST),
    );
    await socket(a, LIST).press('Enter');
    await shot('2-block-menu');
    await page.getByRole('menuitem', { name: 'Always give this output…' }).click();
    await window.waitFor();
    assert.equal(await window.getByLabel('Name').inputValue(), 'Faults');
    assert.equal(await window.getByLabel('Kind').inputValue(), 'list');
    await shot('3-window');
    await window.getByRole('button', { name: 'Add' }).click();
    const made = await until(
      'it’s an output',
      () => saved('first'),
      (b) => of(b, 'a').blocks?.some((x) => x.port === FAULTS.port),
    );
    assert.deepEqual(of(made, 'a').blocks, [SCORE, FAULTS]);
    assert.ok((made.layout || made).cables.some((c) => c.out === FAULTS.port && c.to === 'b'));
    await page.mouse.move(20, 880);
    await shot('4-output');
    // Changed by its own menu.
    await socket(a, SCORE.port).press('Enter');
    await shot('5-output-menu');
    await page.getByRole('menuitem', { name: 'Change this output…' }).click();
    await window.getByLabel('Highest').fill('100');
    await shot('6-number');
    await window.getByLabel('Lowest').fill('200');
    await window.getByRole('button', { name: 'Save' }).click();
    await window.getByText('has to be below').waitFor();
    await shot('7-refused');
    await window.getByLabel('Lowest').fill('0');
    await window.getByRole('button', { name: 'Save' }).click();
    await until(
      'its ends are kept',
      () => saved('first'),
      (b) => of(b, 'a').blocks.find((x) => x.port === SCORE.port)?.to === 100,
    );
    // And taken away.
    await socket(a, FAULTS.port).press('Enter');
    await page.getByRole('menuitem', { name: 'Stop always giving it' }).click();
    await until(
      'it’s a block again',
      () => saved('first'),
      (b) => of(b, 'a').blocks.every((x) => x.port !== FAULTS.port),
    );
    await socket(a, LIST).waitFor();
    // A card that has never answered: from its own menu, and then from the plus.
    await card(page, 'new')
      .locator('.pane-bar')
      .click({ button: 'right', position: { x: 60, y: 10 } });
    await shot('8-card-menu');
    await page.getByRole('menuitem', { name: /^Connect/ }).click();
    await shot('8-connect');
    await page.getByRole('menuitem', { name: 'Add an output…' }).click();
    await window.getByLabel('Name').fill('Verdict');
    await window.getByLabel('Kind').selectOption('choice');
    await window.getByLabel(/^Choices/).fill('Keep, redo');
    await shot('9-choice');
    await window.getByRole('button', { name: 'Add' }).click();
    await socket(card(page, 'new'), portFor('Verdict')).waitFor();
    await window.waitFor({ state: 'detached' });
    await card(page, 'new').getByRole('button', { name: 'Add an output' }).click();
    await window.getByLabel('Name').fill('verdict');
    await window.getByRole('button', { name: 'Add' }).click();
    await window.getByText('already').waitFor();
    await window.getByRole('button', { name: 'Close' }).click();
    await page.mouse.move(20, 880);
    await shot('10-before-any-answer');
    assert.deepEqual(d.errors, []);
  });

for (const [size, viewport] of [
  ['pad', { width: 834, height: 1112 }],
  ['phone', { width: 390, height: 844 }],
])
  test(`by finger, a tap on a socket makes and changes an output (${size})`, async (t) => {
    const { browser, base, page, saved } = await openDesk(t, [['first', 'First', BOARD]], {
        ...{ seed, env: () => ({ ANTHROPIC_API_KEY: 'not-a-key' }) },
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
    const a = card(pad, 'a'),
      window = pad.locator('dialog.keep');
    await a.getByText('six fingers').waitFor();
    await still(a);
    await shot('1');
    if (size === 'pad') await a.locator(`.side-sockets [data-port="${LIST}"]`).tap();
    else {
      // The phone shows no sockets: the handle on the answer has the same line.
      await a.getByText('six fingers').tap();
      await a.locator('.block-grip').tap();
    }
    await shot('2-menu');
    await pad.getByRole('menuitem', { name: 'Always give this output…' }).tap();
    await window.waitFor();
    await window.getByLabel('Kind').selectOption('number');
    await shot('3-window');
    await window.getByLabel('Kind').selectOption('list');
    await window.getByRole('button', { name: 'Add' }).tap();
    await until(
      'it’s an output',
      () => saved('first'),
      (b) => of(b, 'a').blocks?.some((x) => x.port === FAULTS.port),
    );
    await window.waitFor({ state: 'detached' });
    await shot('4-output');
    if (size === 'pad') {
      await a.getByRole('button', { name: 'Add an output' }).tap();
      await window.waitFor();
    }
    assert.deepEqual(errors, []);
  });
