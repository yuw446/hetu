// The note for the next agent in a card's chat (agents/talk-note.js), on a desk in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

test('a note stands folded under its answer, opens with the owner’s words as theirs, and is taken out with two presses', async (t) => {
  const { agent, page, say, use, next, errors } = await openWithMac(
    t,
    [['first', 'First', { panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 500, y: 0, w: 288, h: 168 }] }]],
    { scale: 2 },
  );
  const made = await agent('artifact_make', { about: 'Breath', name: 'Breath', code: '<p>one</p>', board: 'first' });
  await page.reload();
  await tab(page, 'first').click();
  await card(page, made.card).locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await pause(400);
      await chat.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  await field.fill('Can the breath fade out more slowly? But leave the range alone.');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_read');
  await use(job, 'card_suggest', {
    note: {
      tried: 'A longer fade. The test still showed the jump at the end.',
      decided: [
        { what: 'Keep the slider’s range as it is.', fran: 'leave the range alone' },
        { what: 'No library for the easing.' },
      ],
      left: 'The jump comes from [[card:speed]], not from this card. Look there next.',
    },
  });
  await say(
    job,
    { text: 'I made the fade longer, but the jump at the end stays. It comes from [[card:speed]].', new: true },
    { done: true },
  );
  const note = chat.locator('.talk-note'),
    line = note.getByRole('button', { name: 'Note for the next agent' });
  await line.waitFor();
  assert.equal(await line.getAttribute('aria-expanded'), 'false');
  assert.equal(await note.getByText('A longer fade').isVisible(), false);
  await shot('1-folded');
  if (process.env.PICTURES)
    await chat.evaluate((n) => {
      n.style.height = '640px';
    });
  await line.click();
  await note.getByText('A longer fade').waitFor();
  assert.equal(
    await note.locator('q').textContent(),
    'Can the breath fade out more slowly? But leave the range alone.',
  );
  assert.equal(await note.locator('dd .card-chip, dd button').filter({ hasText: 'Speed' }).count(), 1);
  assert.ok(await note.evaluate((n) => n.scrollWidth <= n.clientWidth));
  await shot('2-open');
  if (process.env.PICTURES) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('3-dark');
    await page.emulateMedia({ colorScheme: 'light' });
  }
  // The next message stands at once under it, with what begins, and the note stays as it was.
  let send;
  const free = new Promise((r) => (send = r)),
    late = async (r) => (r.request().method() === 'POST' && (await free), r.fallback()),
    live = chat.locator('.talk-live');
  await page.route('**/desk/api/talks', late);
  await line.click();
  await field.fill('Then look at that one');
  await field.press('Enter');
  await live.getByText('Sending').waitFor();
  await line.waitFor();
  const under = async () => (await live.boundingBox()).y - (await note.boundingBox()).y,
    was = await under();
  await shot('4-next-sending');
  send();
  await live.getByText('Starting Claude Code').waitFor();
  await line.waitFor();
  assert.ok(Math.abs((await under()) - was) < 2, 'nothing moves as it arrives');
  await shot('5-next-starting');
  const more = await next(1);
  await say(more, { took: true });
  await say(more, { text: 'It’s the range of Speed.', new: true }, { done: true });
  await chat.getByText('It’s the range of Speed.').waitFor();
  await until(
    'the run is over',
    () => live.count(),
    (n) => !n,
  );
  await shot('6-next-answered');
  assert.equal(await note.count(), 1, 'a plain answer leaves it');
  await line.click();
  const out = note.getByRole('button', { name: 'Take the note out' });
  await out.click();
  assert.equal(await note.count(), 1);
  await out.click();
  await until(
    'the note goes',
    () => note.count(),
    (n) => n === 0,
  );
  assert.ok(await chat.getByText('I made the fade longer').isVisible(), 'the answer stays');
  assert.deepEqual(errors, []);
});
