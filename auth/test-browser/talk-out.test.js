// A message in a chat stands there as soon as it's sent, and one that wasn't sent stays there (agents/talk-out.js), on a desk in a real browser with a
// pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const slider = (id, name, x) => ({ id, app: 'slider', name, x, y: 0, w: 288, h: 168 });
const TALKS = '**/desk/api/talks';

/** The desk with a card's chat open. hold(): messages wait on their way until the function it answers is called with what's to become of them. */
async function boot(t, how = {}) {
  const d = await openWithMac(
      t,
      [['first', 'First', { panes: [slider('speed', 'Speed', 0), slider('depth', 'Depth', 1200)] }]],
      {
        scale: 2,
        ...how,
      },
    ),
    { page } = d,
    chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    yours = chat.locator('.talk-you');
  const small = how.viewport?.width < 500;
  if (!small) await tab(page, 'first').click();
  const openChat = async (id = 'speed') => {
    if (small) {
      await page.reload();
      await page.locator('body.can-board-talk').waitFor();
      await page.getByRole('button', { name: 'Board settings' }).click();
      await page.getByRole('menuitem', { name: 'Chat', exact: true }).click();
    } else await card(page, id).locator('[data-act="talk"]').click();
    await field.waitFor();
  };
  await openChat();
  const posts = [];
  const hold = async () => {
    let go;
    const free = new Promise((r) => (go = r));
    const on = async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      posts.push(r.request().postDataJSON());
      const how = await free;
      if (how === 'lost') {
        await r.fetch();
        return r.abort();
      }
      return how === 'no' ? r.abort() : r.fallback();
    };
    await page.route(TALKS, on);
    return async (what = 'yes') => {
      go(what);
      if (what === 'yes') await page.unroute(TALKS, on);
      return () => page.unroute(TALKS, on);
    };
  };
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(400);
    await chat.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const said = async () =>
    (await (await page.request.get(`${d.base}/desk/api/talks`)).json()).talks.flatMap((x) =>
      x.said.map((m) => m.words),
    );
  return { ...d, chat, field, yours, openChat, hold, posts, shot, said };
}
const place = (n) => n.evaluate((x) => Math.round(x.getBoundingClientRect().top));

test('a message stands in the chat at once, with what begins where its answer will come, and nothing moves as it arrives', async (t) => {
  const { chat, field, yours, hold, posts, shot, errors, next, say } = await boot(t);
  await shot('0-empty');
  const go = await hold();
  await field.fill('What does this do?');
  await field.press('Enter');
  await field.press('Enter');
  const bubble = yours.locator('> p'),
    live = chat.locator('.talk-live');
  await bubble.getByText('What does this do?').waitFor();
  assert.equal(await field.evaluate((n) => n.value), '', 'the field is empty');
  assert.ok(await field.isEnabled());
  await live.getByText('Sending').waitFor();
  assert.equal(await yours.getByText('Sending').count(), 0, 'it’s said once');
  await shot('1-sending');
  await field.fill('And the next one');
  const was = [await place(bubble), await place(live)];
  await go();
  await live.getByText('Starting Claude Code').waitFor();
  assert.deepEqual([await place(bubble), await place(live)], was, 'nothing moved');
  assert.equal(await field.evaluate((n) => n.value), 'And the next one', 'what’s being written stays');
  assert.equal(await yours.count(), 1);
  assert.equal(posts.length, 1, 'pressed twice, sent once');
  await shot('2-starting');
  // A second one while it works stands under the first, and doesn't take its place.
  await field.press('Enter');
  await yours.nth(1).getByText('In line').waitFor();
  assert.equal(await live.count(), 1);
  await say(await next(0), { took: true }, { text: 'It sets the speed.', new: true });
  await live.getByText('It sets the speed.').waitFor();
  await shot('3-two');
  assert.deepEqual(errors, []);
});

test('a message that wasn’t sent stays with why: it’s sent again once, or goes back in the field, also after a reload', async (t) => {
  const { page, chat, field, yours, hold, openChat, shot, said, base } = await boot(t);
  const failed = chat.locator('.talk-unsent');
  let go = await hold(),
    end = await go('no');
  await field.fill('One');
  await field.press('Enter');
  await failed.getByText('Not sent').waitFor();
  await until(
    'it’s all there',
    () => failed.evaluate((n) => getComputedStyle(n).opacity),
    (x) => x === '1',
  );
  await shot('4-not-sent');
  await field.fill('being written');
  await failed.getByRole('button', { name: 'Put it back' }).click();
  await until(
    'it’s back',
    () => failed.count(),
    (n) => n === 0,
  );
  assert.equal(await field.evaluate((n) => n.value), 'One\n\nbeing written');
  await field.press('Enter');
  await failed.waitFor();
  // Closed, the card's button says so.
  await chat.getByRole('button', { name: 'Close' }).click();
  const sign = card(page, 'speed').locator('[data-act="talk"]');
  assert.equal(await sign.getAttribute('aria-label'), 'Chat: a message wasn’t sent');
  if (process.env.PICTURES)
    await card(page, 'speed').screenshot({ path: path.join(process.env.PICTURES, '5-card.png') });
  await end();
  await page.reload();
  await tab(page, 'first').click();
  await page.locator('.talk-sign.not-sent').waitFor();
  assert.deepEqual(await said(), [], 'it isn’t sent by itself');
  await openChat();
  await failed.getByText('Not sent').waitFor();
  await failed.getByRole('button', { name: 'Try again' }).click();
  await until('it’s sent', said, (x) => x.length === 1);
  await until(
    'one stands there',
    () => yours.count(),
    (n) => n === 1,
  );
  // Its answer is lost on the way: it's there all the same, and there's one of it.
  go = await hold();
  end = await go('lost');
  await field.fill('Two');
  await field.press('Enter');
  await chat.locator('.talk-you', { hasText: 'Two' }).waitFor();
  await until(
    'it’s found there',
    () => chat.locator('[data-out]').count(),
    (n) => n === 0,
  );
  await end();
  assert.deepEqual(
    (await said()).filter((x) => x === 'Two'),
    ['Two'],
  );
  // Signing out leaves nothing of one that waits.
  go = await hold();
  await go('no');
  await field.fill('Three');
  await field.press('Enter');
  await failed.waitFor();
  const kept = () => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.includes(':out:')).length);
  assert.equal(await kept(), 1);
  await page.evaluate(
    (at) => import(at),
    `${base}${await page.evaluate(() => new URL(document.querySelector('script[src*="/desk/v/"]').src).pathname.replace(/[^/]+$/, ''))}settings/signed-out.js`,
  );
  assert.equal(await kept(), 0);
});

test('while Hetu is slow the chat says it’s still sending, and shows no error', async (t) => {
  const { page, chat, field, hold, shot, said, errors } = await boot(t);
  const go = await hold();
  await field.fill('Round the hole');
  await field.press('Enter');
  const live = chat.locator('.talk-live');
  await live.getByText('Sending', { exact: true }).waitFor();
  const was = await place(live);
  await live.getByText('Still sending').waitFor();
  assert.equal(await place(live), was, 'nothing moved');
  assert.equal(await chat.locator('.talk-unsent').count(), 0);
  const words = live.getByText('Still sending');
  assert.ok(await words.evaluate((n) => n.scrollWidth <= n.clientWidth), 'it’s there whole');
  await shot('11-still-sending');
  if (process.env.PICTURES) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('12-still-sending-dark');
  }
  await go();
  await live.getByText('Starting Claude Code').waitFor();
  assert.deepEqual(await said(), ['Round the hole']);
  assert.deepEqual(errors, []);
});

test('while the computer is off, the chat says so where the answer will come', async (t) => {
  const { chat, field, leave, back, yours, shot } = await boot(t);
  leave();
  await field.fill('Are you there?');
  await field.press('Enter');
  const live = chat.locator('.talk-live');
  await live.getByText('Waits for Fran’s Mac').waitFor();
  assert.equal(await yours.getByText('Waits for').count(), 0);
  await shot('6-away');
  await back();
  await live.getByText('Starting Claude Code').waitFor();
});

test('in the board’s panel, dark and on a phone', async (t) => {
  for (const [name, how] of [
    ['board-dark', {}],
    ['phone', { viewport: { width: 390, height: 844 } }],
  ]) {
    const d = await boot(t, how);
    if (name === 'board-dark') {
      await d.page.emulateMedia({ colorScheme: 'dark' });
      await d.chat.getByRole('button', { name: 'Close' }).click();
      await d.page.locator('.board-talk').click();
      await d.field.waitFor();
    }
    const go = await d.hold();
    await d.field.fill('Is it fine?');
    await d.field.press('Enter');
    await d.chat.locator('.talk-live').getByText('Sending').waitFor();
    if (process.env.PICTURES) {
      await d.page.waitForTimeout(400);
      await d.page.screenshot({ path: path.join(process.env.PICTURES, `7-${name}-sending.png`) });
    }
    const end = await go('no');
    await d.chat.locator('.talk-unsent').getByRole('button', { name: 'Try again' }).waitFor({ timeout: 20_000 });
    if (process.env.PICTURES) {
      await d.page.waitForTimeout(400);
      await d.page.screenshot({ path: path.join(process.env.PICTURES, `7-${name}-not-sent.png`) });
    }
    await end();
    await d.chat.getByRole('button', { name: 'Try again' }).click();
    await until('it’s sent', d.said, (x) => x.length === 1);
    assert.deepEqual(
      d.errors.filter((e) => !/ERR_FAILED/.test(e)),
      [],
    );
  }
});

test('one put back brings its links and files, and one whose files are elsewhere by now can only be put back', async (t) => {
  const { page, chat, field, openChat, hold, posts, base, errors } = await boot(t);
  const FILE = 'ab'.repeat(8);
  await page.evaluate(
    ([id]) => {
      const at = Object.keys(sessionStorage)
        .find((k) => k.startsWith('hetu-desk:places:'))
        ?.split(':places:')[1];
      sessionStorage.setItem(
        `hetu-desk:out:${at}`,
        JSON.stringify([
          {
            key: 'c'.repeat(32),
            card: 'speed',
            words: 'Like [[card:depth]]',
            text: 'Like Depth',
            links: [{ start: 5, end: 10, card: 'depth', icon: 'slider' }],
            files: [{ id, name: 'notes.txt', href: `/desk/files/${id}/notes.txt#5`, shown: false }],
            at: Date.now(),
            state: 'going',
            why: '',
          },
        ]),
      );
    },
    [FILE],
  );
  await page.goto(base);
  await tab(page, 'first').click();
  await openChat();
  const left = chat.locator('.talk-unsent');
  await left.getByText('The page closed before it was sent.').waitFor();
  await left.getByText('notes.txt').waitFor();
  await field.fill('with Speed');
  await left.getByRole('button', { name: 'Put it back' }).click();
  assert.equal(await field.evaluate((n) => n.value), 'Like Depth\n\nwith Speed');
  await chat.locator('.talk-tray').getByText('notes.txt').waitFor();
  await field.locator('.talk-card').getByText('Depth').waitFor();
  const go = await hold();
  await field.press('Enter');
  await until('it’s on its way', () => posts.length, Boolean);
  assert.equal(posts[0].words, 'Like [[card:depth]]\n\nwith Speed');
  assert.deepEqual(posts[0].files, [FILE]);
  assert.notEqual(posts[0].key, 'c'.repeat(32));
  await page.route(TALKS, (r) =>
    r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { error: 'Add it again.' } }) : r.fallback(),
  );
  await go('no'); // the next try, which it makes by itself, is the one that's refused
  await left.getByText('Add it again.').waitFor();
  assert.equal(await left.getByRole('button', { name: 'Try again' }).count(), 0);
  assert.equal(await left.getByRole('button', { name: 'Put it back' }).count(), 1);
  assert.deepEqual(errors, []);
});

test('once the day’s answers are used up the chat says so, how many, and where the number is raised', async (t) => {
  const { chat, field, offer, yours, shot, errors, jobs, next } = await boot(t);
  await offer({ day: { card: [20, 20], look: [11, 40], opens: true } });
  await chat.locator('.talk-foot').getByText('20 of 20 answers used today').waitFor();
  await field.fill('Can we reuse it?');
  await field.press('Enter');
  const live = chat.locator('.talk-live');
  await live.getByText('20 of 20 answers used today').waitFor();
  assert.equal(await yours.getByText('Waits').count(), 0);
  await shot('8-limit');
  await live.getByRole('button', { name: 'Show it there' }).click();
  await chat.getByText('Its Settings open there').waitFor();
  assert.ok(
    await live.getByRole('button', { name: 'Show it there' }).isDisabled(),
    'the client opens it once in 30 seconds',
  );
  await shot('9-shown');
  await offer({ day: { card: [2, 0], look: [11, 40], opens: true } });
  await live.getByText('Answers in chats are set to 0 a day').waitFor();
  await live.getByText('The answer comes once you raise the number').waitFor();
  assert.ok(await live.getByRole('button', { name: 'Show it there' }).isDisabled(), 'also once it’s drawn again');
  await shot('10-none');
  assert.equal(jobs.length, 0);
  await offer({ day: { card: [20, 100], look: [11, 40], opens: true } });
  await next(0);
  await live.getByText('Starting Claude Code').waitFor();
  assert.equal(await live.locator('.talk-more').count(), 0);
  assert.deepEqual(errors, []);
});
