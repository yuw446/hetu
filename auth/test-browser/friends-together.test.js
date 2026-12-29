// A friend works together with the owner on a board (src/friends/together.js, desk/friends/visiting.js): Hetu's own desk in the friend's browser, and each change on both sides. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ME, openDesk } from './open.js';
import { atRest, card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';
import { BOARD_TOOLS } from '../../src/boards.js';
import { DETAILS } from '../src/people/terms.js';

test('a friend moves a card, sets a slider, writes in a note, adds one and plugs it in, and the owner has it all', async (t) => {
  const pieces = makePieces(),
    note = pieces.store.createNote(ME, {
      text: '# Day 1\n\nThe bell rings.\n\n[Portrait](/desk/api/files/1)\n\n**Pip:** Soup?',
      by: 'Fran',
    });
  let mails;
  const { page, errors, browser, saved, agent } = await openDesk(
    t,
    [
      [
        'b',
        'Secret board name',
        {
          camera: { x: 80, y: 90, scale: 1 },
          panes: [
            { id: 'daynote01', app: 'note', piece: note.id, title: 'Day 1', x: 0, y: 0, w: 384, h: 312 },
            { id: 'speed0001', app: 'slider', name: 'Text speed', value: 0.2, x: 432, y: 0, w: 264, h: 120 },
            {
              id: 'hidden001',
              app: 'page',
              title: 'Hidden page',
              url: 'https://example.com',
              x: 0,
              y: 400,
              w: 264,
              h: 120,
            },
          ],
          cables: [],
        },
      ],
    ],
    {
      passkey: true,
      ai: true,
      scale: 2,
      pieces: await pieces.listen(t),
      env: (at, dir) => {
        mails = path.join(dir, 'mails.jsonl');
        return {
          FRIENDS_HOST: `${at}/friends`,
          SITES_HOST: 'hetu.example.com',
          SMTP2GO_API_KEY: 'api-0123456789abcdef',
          ...Object.fromEntries(Object.values(DETAILS).map((name) => [name, 'x'])), // so there's a privacy notice
          NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(`import fs from 'node:fs';const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(!String(u).includes('smtp2go'))return f(u,o);const b=JSON.parse(o.body);fs.appendFileSync(${JSON.stringify(mails)},JSON.stringify({text:b.text_body})+'\\n');return new Response(JSON.stringify({data:{succeeded:1,email_id:'x'}}),{status:200,headers:{'content-type':'application/json'}});};`)}`,
        };
      },
    },
  );
  const mail = async (n) => {
    const got = () => (fs.existsSync(mails) ? fs.readFileSync(mails, 'utf8').trim().split('\n').map(JSON.parse) : []);
    await until('the email', got, (x) => x.length >= n);
    return got()[n - 1].text;
  };
  const shot = async (p, name) => {
    if (!process.env.SHOTS) return;
    for (const look of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: look });
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${process.env.SHOTS}/${name}-${look}.png` });
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const lamp = await agent('artifact_make', {
    ...{ board: 'b', name: 'Lamp', about: 'Shines', width: 312, height: 200, x: 760, y: 0 },
    code: `<main><p id="said">Dark</p></main><script>let n = 0;
      hetu.on('level', (x) => (said.textContent = 'Shines at ' + Math.round(x * 100)));
      hetu.on('go', () => (said.textContent = 'Pressed ' + ++n));</script>`,
    inlets: [
      { name: 'level', type: 'number', label: 'Level' },
      { name: 'go', type: 'trigger', label: 'Go' },
    ],
  });
  assert.ok(lamp.card, JSON.stringify(lamp));
  await tab(page, 'b').click();
  await card(page, lamp.card).frameLocator('iframe').getByText('Dark').waitFor();
  await page.waitForTimeout(1500); // Hetu hears that its code ran
  await card(page, 'speed0001').locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByRole('radio', { name: /Work together/ }).check();
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  await win.getByLabel('Board name they see').fill('Fran’s board'); // the board's own name is filled in, and doesn't go out once it's changed
  await win.getByRole('radio', { name: 'Edit all' }).check();
  await win.getByText('Live, and friends may write in it').waitFor();
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await shot(page, 'window');
  await win.getByRole('button', { name: 'Show live' }).click();
  await page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  await win.getByText('Nobody is watching yet').waitFor();
  await win.getByRole('button', { name: 'Close' }).click();

  const friend = await (
      await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 })
    ).newPage(),
    got = [];
  friend.setDefaultTimeout(8000);
  friend.on('pageerror', (e) => errors.push(`friend: ${e.stack || e}`));
  friend.on('console', (m) => m.type() === 'error' && console.log('friend says', m.text(), m.location().url));
  friend.on('response', async (r) => {
    if (r.status() >= 400) console.log('friend got', r.status(), r.url());
    if (/\/(room|do|me|write)$/.test(r.url())) got.push(await r.text().catch(() => ''));
  });
  await friend.goto(/http\S+#\S+/.exec(await mail(1))[0]);
  await friend.getByText('Hetu sent a code').waitFor();
  await friend.getByLabel('Code').fill(/code is (\d{6})/.exec(await mail(2))[1]);
  await friend.getByRole('button', { name: 'Open' }).click();
  await friend.getByText('The bell rings.').waitFor();
  await friend.locator('.pane-bar', { hasText: 'Day 1' }).waitFor(); // called what the owner calls it
  const notice = friend.getByRole('link', { name: 'Privacy' });
  assert.match(await notice.getAttribute('href'), /^http:\/\/localhost:\d+\/privacy$/);
  await shot(friend, 'friend');
  await friend.setViewportSize({ width: 390, height: 844 });
  await notice.waitFor();
  await shot(friend, 'friend-phone');
  await friend.setViewportSize({ width: 1100, height: 760 });
  const pane = (text) => friend.locator('.pane', { hasText: text }).first(),
    board = async () => (await saved('b')).layout,
    of = async (id) => (await board()).panes.find((p) => p.id === id);

  // They move a card: it's moved on the owner's board, on the page too.
  await pane('Text speed').locator('.pane-bar').waitFor(); // the board is back, after the phone's list
  const bar = await atRest(pane('Text speed').locator('.pane-bar')); // and has glided to its place
  await friend.mouse.move(bar.x + 60, bar.y + 12);
  await friend.mouse.down();
  await friend.mouse.move(bar.x + 160, bar.y + 180, { steps: 8 });
  await friend.mouse.up();
  await until(
    'moved',
    () => of('speed0001'),
    (p) => p.y > 100,
  );
  await until(
    'moved on the owner’s page',
    async () => (await card(page, 'speed0001').boundingBox()).y,
    (y) => y > 180,
  );

  // They set the slider.
  await pane('Text speed').getByRole('slider').focus();
  await friend.keyboard.press('End');
  await until(
    'set',
    () => of('speed0001'),
    (p) => p.value === 1,
  );

  // They plug the slider into the custom card, and it answers there.
  const mid = async (x) => {
      const b = await x.boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    },
    plug = async (from, to) => {
      await friend.mouse.move(...(await mid(from)));
      await friend.mouse.down();
      await friend.mouse.move(...(await mid(to)), { steps: 12 });
      await friend.mouse.up();
    },
    theirLamp = pane('Lamp'),
    into = (name) => theirLamp.locator(`.port[data-port="${name}"]`).first();
  await plug(pane('Text speed').locator('.port[data-side="out"]').first(), into('level'));
  await until('the cord', board, (b) => b.cables.some((c) => c.from === 'speed0001' && c.to === lamp.card));
  await theirLamp.frameLocator('iframe').getByText('Shines at 100').waitFor();
  await card(page, lamp.card).frameLocator('iframe').getByText('Shines at 100').waitFor();

  // They write in the note.
  await friend.getByText('The bell rings.').click();
  await friend.locator('.notes.writing [contenteditable=true]').first().waitFor();
  await friend.getByText('The bell rings.').click();
  await friend.keyboard.press('End');
  await friend.keyboard.type(' Twice.');
  await until(
    'written',
    () => pieces.store.get(ME, note.id).content,
    (x) => x.includes('The bell rings. Twice.'),
  );
  assert.ok(pieces.store.get(ME, note.id).content.includes('[Portrait](/desk/api/files/1)'));
  await shot(friend, 'friend-wrote');

  // They add a note and write in it, and a slider.
  await friend.locator('.stage').click({ position: { x: 30, y: 400 } });
  const add = async (name) => {
    await friend.locator('button.add').click();
    await friend.locator('.panel').getByRole('button', { name }).click();
  };
  await add('Note');
  await friend.locator('.pane[data-id^="p-"] [contenteditable=true]').waitFor();
  await friend.locator('.pane[data-id^="p-"] [contenteditable=true]').click();
  await friend.keyboard.type('Ideas for day 2');
  await until(
    'the new note',
    async () => {
      const p = (await board()).panes.find((x) => x.app === 'note' && x.id !== 'daynote01');
      return p?.piece ? pieces.store.get(ME, p.piece)?.content : '';
    },
    (x) => x?.includes('Ideas for day 2'),
  );
  await friend.locator('.stage').click({ position: { x: 30, y: 400 } });
  await add('Slider');
  await until('the new slider', board, (b) => b.panes.filter((p) => p.app === 'slider').length === 2);
  await page.getByText('Ideas for day 2').waitFor();
  // On their own slider they write a label and a unit. On the owner's they only choose how it stands and looks.
  const theirs = friend.locator('.pane[data-id^="p-"]', { has: friend.locator('.card-row') });
  await theirs.locator('[data-open]').click();
  for (const [k, text] of [
    ['label', 'Zebra say go'],
    ['unit', 'gnu'],
  ]) {
    await theirs.locator(`[data-set="${k}"]`).fill(text);
    await theirs.locator(`[data-set="${k}"]`).press('Enter');
  }
  await shot(friend, 'friend-label');
  await theirs.locator('[data-open]').click();
  await pane('Text speed').locator('[data-open]').click();
  for (const [k, shows] of Object.entries({ label: false, unit: false, step: false, upright: true, look: true }))
    assert.equal(await pane('Text speed').locator(`[data-set="${k}"]`).isVisible(), shows, k);
  await shot(friend, 'friend-ticked');
  await pane('Text speed').locator('[data-open]').click();
  const { id: hers } = await until(
      'the label',
      async () => (await board()).panes.find((p) => p.dial?.unit) || {},
      (p) => p.dial?.label === 'Zebra say go',
    ),
    here = card(page, hers);
  await here.locator('[data-label]', { hasText: 'Zebra say go' }).waitFor();
  const mark = (at) => here.locator(at).evaluate((e) => getComputedStyle(e, '::after').content);
  assert.equal(await mark('[data-label]'), '" · visitor"');
  if (process.env.SHOTS) await here.screenshot({ path: `${process.env.SHOTS}/card-face.png` });
  await here.locator('[data-open]').click();
  await shot(page, 'owner-label-sets');
  if (process.env.SHOTS) await here.screenshot({ path: `${process.env.SHOTS}/card-sets.png` });
  // No tool that reads gives an agent those words, whatever it's asked with.
  const b = (await saved('b')).id || 'b',
    asks = [{ board: b }, { card: hers }, { board: b, card: hers }, { card: hers, live: true }, { find: 'zebra' }, {}];
  for (const { name, annotations } of BOARD_TOOLS)
    if (annotations?.readOnlyHint)
      for (const args of asks)
        assert.doesNotMatch(
          JSON.stringify(await agent(name, args)),
          /zebra say|gnu"/i,
          `${name} ${JSON.stringify(args)}`,
        );
  assert.match(JSON.stringify(await agent('board_get', { board: b })), /A visitor wrote its label and unit/);
  // What the owner types anew is the owner's, and an agent may read it.
  await here.locator('[data-set="label"]').fill('Tide');
  await here.locator('[data-set="label"]').press('Enter');
  await until(
    'the owner’s label',
    () => of(hers),
    (p) => p.dial?.label === 'Tide' && String(p.dial.theirs) === 'unit',
  );
  assert.equal(await mark('[data-label]'), 'none');
  await until(
    'it on their page',
    () => theirs.locator('[data-label]:not([data-gone])').textContent(),
    (x) => x === 'Tide',
  );
  await here.locator('[data-open]').click();
  await friend.waitForTimeout(1500);
  await shot(friend, 'friend-added');
  await shot(page, 'owner-added');
  // A button of theirs, plugged in, works in their own page.
  await friend.locator('.stage').click({ position: { x: 30, y: 600 } });
  await add('Button');
  await until('the button', board, (b) => b.panes.some((p) => p.app === 'button'));
  await friend.getByRole('button', { name: /^Undo: added/ }).click();
  await until('no button', board, (b) => !b.panes.some((p) => p.app === 'button'));
  // The owner changed their slider since, so it's closed and not undone.
  await theirs.locator('[data-act="close"]').click();
  await until('closed', board, (b) => b.panes.filter((p) => p.app === 'slider').length === 1);

  // What the owner does shows there.
  const own = await card(page, 'daynote01').locator('.pane-bar').boundingBox(),
    before = (await pane('The bell rings').boundingBox()).x;
  await page.mouse.move(own.x + 200, own.y + 14); // the board moved along with their slider, so its left end is out of sight
  await page.mouse.down();
  await page.mouse.move(own.x + 320, own.y + 14, { steps: 6 });
  await page.mouse.up();
  await until(
    'the owner’s own save',
    () => of('daynote01'),
    (p) => p.x > 60,
  );
  await until(
    'the owner’s move',
    async () => (await pane('The bell rings').boundingBox()).x,
    (x) => x > before + 60,
  );

  // On a phone, whose column hides the board, a new card still lands beside the others.
  await friend.setViewportSize({ width: 390, height: 844 });
  await friend.reload();
  await friend.getByText('The bell rings.').waitFor();
  const had = (await board()).panes;
  await add('Slider');
  await until('a slider from a phone', board, (b) => b.panes.length === had.length + 1);
  const put = (await board()).panes.find((p) => !had.some((x) => x.id === p.id)),
    gap = (p) => Math.max(p.x - put.x - put.w, put.x - p.x - p.w, p.y - put.y - put.h, put.y - p.y - p.h);
  assert.ok(Math.min(...had.map(gap)) < 400, `it landed at ${put.x}, ${put.y}`);
  await shot(friend, 'friend-phone-added');
  await friend.setViewportSize({ width: 1100, height: 760 });
  await friend.reload();
  await friend.getByText('The bell rings.').waitFor();

  // The owner sees what they did, takes one thing back, and lets them only look from now on.
  await page.locator('.show-pill').click();
  await win.locator('.show-did summary').click();
  await shot(page, 'window-did');
  const all = await win.locator('.show-did ul li').count();
  await win.getByRole('button', { name: 'Take back: Moved Text speed' }).click();
  await until(
    'one less',
    () => win.locator('.show-did ul li').count(),
    (n) => n === all - 1,
  );
  assert.equal((await of('speed0001')).y, 0);
  await win.locator('.show-people select').first().selectOption('look');
  await friend.getByText('You can look here').waitFor();
  assert.equal(await friend.locator('button.add').isVisible(), false);
  await shot(friend, 'friend-looks');
  await win.getByRole('button', { name: 'Stop showing' }).click();
  await friend.getByText('This has ended', { exact: true }).waitFor();
  assert.ok(!got.join('').includes('Secret board name'));
  assert.ok(!got.join('').includes('Hidden page'));
  assert.ok(!got.join('').includes('daynote01'));
  assert.deepEqual(errors, []);
});
