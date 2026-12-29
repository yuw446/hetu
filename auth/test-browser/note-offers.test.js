// Changes to a note that Claude Code suggests in a Work chat (desk/agents/note-offer.js), and a note that an agent changed shown anew on its card, in a
// real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makePieces } from '../test/pieces.js';
import { joinNote, splitNote } from '../../pieces/src/store.js';
import { openWithMac } from './mac.js';
import { ADMIN_TOKEN, ME } from './open.js';
import { card, tab, until } from './use.js';

const BODY = `Pack it the evening before, and leave the bag by the door.

- [ ] Sunscreen
- [ ] Two towels
- [ ] Water, five bottles
- [ ] Bluetooth speaker

## Getting there

The 9:40 train from Penn Station. Tickets are on the phone, and the seats are not reserved, so be there by twenty past nine.

## Food

Sandwiches from the corner place.`;
const EDITS = [
  { old: 'Water, five bottles', new: 'Water, six bottles' },
  { add: '- [ ] Book for the train', after: 'Bluetooth speaker' },
  { old: '- [ ] Two towels', new: '' },
  { tick: 'Sunscreen' },
  {
    old: 'The 9:40 train from Penn Station. Tickets are on the phone, and the seats are not reserved, so be there by twenty past nine.',
    new: 'The 10:10 train from Penn Station. Tickets are on the phone. Seats 14A and 14B in the third car are reserved, so ten to ten is early enough.',
  },
  { add: 'Buy peaches at the station.', at: 'end' },
];

for (const [size, dark] of [
  ['wide', false],
  ['phone', true],
])
  test(`a change to a note waits in the chat, is applied and undone, and the card shows it (${size})`, async (t) => {
    const pieces = makePieces(),
      { store } = pieces,
      { id: note } = store.createNote(ME, { text: joinNote('Beach day', BODY), by: 'Fran' }),
      url = await pieces.listen(t),
      d = await openWithMac(
        t,
        [
          [
            'first',
            'Trips',
            {
              panes: [{ id: 'a', app: 'note', piece: note, title: 'Beach day', x: 0, y: 0, w: 440, h: 560 }],
              cables: [],
            },
          ],
        ],
        { scale: 2, pieces: url },
      ),
      { page, say, use, next } = d,
      body = () => splitNote(store.get(ME, note).content).body;
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    const shot = async (name, of = page) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await of.screenshot({ path: path.join(process.env.PICTURES, `note-${size}-${name}.png`) });
    };
    await tab(page, 'first').click();
    const it = card(page, 'a');
    await it.getByText('Water, five bottles').waitFor();
    await it.locator('[data-act="talk"]').click();
    const chat = page.locator('.talk'),
      field = chat.locator('.chat-field');
    await field.fill('We take the later train now, and one bottle more. Towels are there.');
    await field.press('Enter');
    const job = await next(0);
    await say(job, { took: true });
    const got = await use(job, 'card_suggest', {
      edit_note: { title: 'Beach day, Saturday', edits: EDITS },
      why: 'The later train has seats.',
    });
    assert.ok(!got.result.isError, got.result.content[0].text);
    await say(
      job,
      { text: 'I’d change the train, the water and the list. It waits below.', new: true },
      { done: true, tokens: { in: 1, out: 1 } },
    );
    if (size === 'phone') await page.setViewportSize({ width: 390, height: 844 });
    const box = page.getByRole('region', { name: 'Suggested changes to Beach day' });
    await box.waitFor();
    assert.equal(await box.locator('li').count(), 7);
    assert.equal(await box.locator('li').nth(1).locator('del').innerText(), 'five');
    assert.equal(await box.locator('li').nth(1).locator('ins').innerText(), 'six');
    await box.evaluate((el) => el.scrollIntoView({ block: 'nearest' })); // in one step: the chat may draw it anew for its new size
    await shot('1-waits');
    await shot('1-whole', box);
    await page.waitForTimeout(700);
    await box.getByRole('button', { name: 'Apply' }).click();
    const did = chat.locator('.talk-done');
    await did.getByText('Made 7 changes').waitFor();
    assert.match(body(), /six bottles[^]*Book for the train[^]*10:10[^]*peaches/);
    assert.equal(await box.count(), 0);
    await it.getByText('Water, six bottles').waitFor({ state: 'attached' });
    await shot('2-applied');
    await did.locator('summary').click();
    await shot('3-open');
    if (size === 'phone') await did.getByRole('button', { name: /Put this away/ }).click();
    else {
      await did.getByRole('button', { name: 'Undo' }).click();
      await until('the note is as it was', body, (b) => /five bottles/.test(b) && !/peaches/.test(b));
      await it.getByText('Water, five bottles').waitFor({ state: 'attached' });
    }
    await until(
      'nothing of it stays in the chat',
      () => did.count(),
      (n) => n === 0,
    );
    assert.deepEqual(d.errors ?? [], []);
  });

test('a note that an agent changed over the MCP shows anew, and one that’s being written in stays', async (t) => {
  const pieces = makePieces(),
    { store } = pieces,
    { id: note } = store.createNote(ME, { text: joinNote('Beach day', 'Sunscreen.'), by: 'Fran' }),
    d = await openWithMac(
      t,
      [['first', 'Trips', { panes: [{ id: 'a', app: 'note', piece: note, x: 0, y: 0, w: 440, h: 400 }], cables: [] }]],
      { pieces: await pieces.listen(t) },
    ),
    { page } = d,
    it = card(page, 'a');
  await tab(page, 'first').click();
  await it.getByText('Sunscreen.').waitFor();
  /** Claude's tool changes it, and the graph reports the call (src/trail.js there). */
  let n = 0;
  const wrote = async (text) => {
    store.saveNote(ME, note, { text: joinNote('Beach day', text), by: 'Claude' });
    const call = { trace: 'a'.repeat(32), id: String(++n).repeat(16), conn: `c-${'1'.repeat(16)}` };
    for (const more of [
      { phase: 'begin', who: ME, effect: 'changes', on: [note] },
      { phase: 'end', ended: 'done', made: [note, `v${n + 1}`] },
    ]) {
      const r = await fetch(`${d.straight}/admin/trail`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ...call, tool: 'pieces_edit_note', title: 'Change part of a note', ...more }),
      });
      assert.equal(r.status, 200);
    }
  };
  await wrote('Sunscreen, and a hat.');
  await it.getByText('Sunscreen, and a hat.').waitFor();
  await until(
    'the text before has faded',
    () => it.locator('.notes-view').count(),
    (x) => x === 1,
  );
  await it.locator('.notes-view').click({ position: { x: 200, y: 200 } });
  await page.keyboard.type(' Mine');
  await wrote('All else.');
  await page.waitForTimeout(400);
  assert.equal(await it.getByText('All else.').count(), 0);
  await page.keyboard.type(' and more');
  await it.getByText('Changed elsewhere.').waitFor();
});

test('in the board’s chat it says which note, and one that doesn’t fit any more has only Cancel', async (t) => {
  const pieces = makePieces(),
    { store } = pieces,
    { id: note } = store.createNote(ME, { text: joinNote('Beach day', BODY), by: 'Fran' }),
    d = await openWithMac(
      t,
      [['first', 'Trips', { panes: [{ id: 'a', app: 'note', piece: note, x: 0, y: 0, w: 440, h: 560 }], cables: [] }]],
      { scale: 2, pieces: await pieces.listen(t) },
    ),
    { page, say, use, next } = d;
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  const chat = page.locator('.board-panel'),
    field = chat.locator('.chat-field');
  await field.fill('Six bottles.');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_suggest', { edit_note: { card: 'a', edits: EDITS.slice(0, 2) }, why: 'You asked for six.' });
  await say(job, { text: 'It waits below.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const box = page.getByRole('region', { name: 'Suggested changes to Beach day' });
  await box.getByRole('button', { name: 'Go to Beach day' }).waitFor();
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(process.env.PICTURES, `note-board-${name}.png`) });
  };
  await shot('1-waits');
  store.saveNote(ME, note, { text: joinNote('Beach day', 'We stay home.'), by: 'Fran' });
  await page.waitForTimeout(700);
  await box.getByRole('button', { name: 'Apply' }).click();
  await box.getByText('The note is different now').waitFor();
  assert.equal(await box.getByRole('button', { name: 'Apply' }).count(), 0);
  assert.equal(await page.getByText('The note changed since').count(), 0, 'it’s said once');
  await shot('2-broken');
  await page.waitForTimeout(700);
  await box.getByRole('button', { name: 'Cancel' }).click();
  await until(
    'it’s gone',
    () => box.count(),
    (n) => n === 0,
  );
});
