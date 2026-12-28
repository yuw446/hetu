// A card's Work chat while Claude Code works on it (agents/talk-steps.js), and links in what's written there (agents/talk-links.js), on a desk in a
// real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const CODE = '<div id="a">one</div>\n<script>/* a dial */</script>';
const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

/** The desk with a custom card whose chat is open, and the computer that answers it. */
async function boot(t, how = {}) {
  const d = await openWithMac(
    t,
    [
      ['first', 'First', { panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 500, y: 0, w: 288, h: 168 }] }],
      [
        'other',
        'Night garden',
        { panes: [{ id: 'wave', app: 'wave', name: 'Slow wave', x: 0, y: 0, w: 288, h: 168 }] },
      ],
    ],
    { scale: 2, ...how },
  );
  const made = await d.agent('artifact_make', { about: 'Breath', name: 'Breath', code: CODE, board: 'first' });
  await d.page.reload();
  await tab(d.page, 'first').click();
  await card(d.page, made.card).locator('[data-act="talk"]').click();
  const chat = d.page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field');
  await field.waitFor();
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await pause(400);
    await chat.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  return { ...d, chat, field, shot, made: made.card };
}

test('Claude Code’s texts stand whole in the chat, and what it does between them is one line that rolls', async (t) => {
  const { chat, field, say, use, next, shot, errors, page } = await boot(t);
  await field.fill('Can it say two?');
  await field.press('Enter');
  const job = await next(0),
    live = chat.locator('.talk-live'),
    rolls = live.locator('.talk-roll'),
    texts = live.locator('.talk-says'),
    now = live.locator('.talk-roll.live .talk-now');
  const high = [];
  const line = async (words) => {
    await now.getByText(words).waitFor();
    high.push(await live.locator('.talk-roll.live > button').evaluate((n) => n.offsetHeight));
  };
  await line('Starting Claude Code');
  await say(job, { took: true }, { text: 'It flashes whenever something goes on, so I’ll read its ', new: true });
  await line('Writing');
  // A tool is called before the end of the sentence is here, as in a real run: the sentence stays whole.
  await use(job, 'card_read');
  await line('Read the card, lines 1 to 2 of 2');
  await say(job, { text: 'code and what its cords carry first.' });
  await texts.getByText('so I’ll read its code and what its cords carry first.').waitFor();
  await use(job, 'card_read', { values: true });
  await line('Looked at what the cords carry');
  assert.equal(await texts.count(), 1, 'one text');
  assert.equal(await rolls.count(), 1, 'and one line');
  const wide = (q) =>
    live
      .locator(q)
      .first()
      .evaluate((n) => n.getBoundingClientRect().width);
  assert.ok((await wide('.talk-says p')) > 0.9 * (await wide('.talk-steps')), 'its words have the whole width');
  await line('Thinking');
  await shot('1-rolling');
  await pause(2300);
  await say(job, { text: 'It stands in the **first** line. I’ll change that and nothing else.', new: true });
  await rolls.first().getByText('2 steps').waitFor();
  const edits = [{ old: 'one', new: 'two' }];
  await use(job, 'card_suggest', { edits: [{ old: 'three', new: 'two' }], changes: 'x' });
  await use(job, 'card_suggest', { edits, changes: 'It says two.' });
  await line('Suggested a change');
  assert.ok(
    high.every((h) => h === high[0]),
    `the line is always as high: ${high}`,
  );
  await rolls.last().locator('> button').click();
  await rolls.last().locator('li.no').getByText('Suggested a change').waitFor();
  await rolls.last().locator('li.done').getByText('Suggested a change').click();
  await live.locator('.chat-more').getByText('− one').waitFor();
  await shot('2-opened');
  // Who scrolled up to read stays there as more comes.
  const log = chat.locator('.talk-log').last();
  await log.evaluate((n) => {
    n.scrollTop = 0;
  });
  await pause(100);
  await say(job, { text: 'It says two now, ', new: true });
  await live.getByText('It says two now').waitFor();
  assert.ok((await log.evaluate((n) => n.scrollTop)) < 5);
  await say(job, { text: 'once you use it.' }, { done: true, tokens: { in: 1, out: 1 } });
  await until(
    'the live block goes',
    () => live.count(),
    (n) => n === 0,
  );
  assert.equal(await chat.getByText('once you use it.').count(), 1, 'the answer is there once');
  const kept = chat.locator('.talk-steps .talk-roll > button');
  assert.deepEqual(
    await kept.evaluateAll((all) => all.map((n) => n.getAttribute('aria-expanded'))),
    ['false', 'true'],
    'what was opened stays open',
  );
  await kept.last().click();
  await shot('3-answered');
  await page.reload();
  await chat.or(page.locator('.pane [data-act="talk"].some')).first().waitFor();
  if (!(await chat.count())) await page.locator('.pane [data-act="talk"].some').first().click();
  await kept.last().getByText('2 steps, 1 of them didn’t work').waitFor();
  await chat.getByText('so I’ll read its code and what its cords carry first.').waitFor();
  await kept.first().click();
  await chat.locator('.talk-roll li').getByText('Read the card, lines').waitFor();
  // A run that's stopped keeps what it did.
  await field.fill('And three?');
  await field.press('Enter');
  const second = await next(1);
  await say(second, { took: true }, { text: 'Let me look first.', new: true });
  await use(second, 'card_read');
  await live.getByText('Let me look first.').waitFor();
  await chat.getByRole('button', { name: 'Stop', exact: true }).click();
  await chat.getByRole('button', { name: 'Ask again' }).waitFor();
  await chat.locator('.talk-you .talk-roll').getByText('Read the card').waitFor();
  await shot('4-stopped');
  assert.deepEqual(errors, []);
});

test('using a version leaves the talk open: a line says so, with Undo, and Claude Code goes on', async (t) => {
  const { chat, field, say, use, next, shot, errors } = await boot(t);
  await field.fill('Can it say two?');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_read');
  await use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'It says two.' });
  await say(job, { text: 'It says two once you use it.', new: true }, { done: true });
  await chat.locator('.talk-ai').getByText('once you use it').waitFor();
  await chat.getByRole('button', { name: 'Use it' }).waitFor();
  await pause(700); // it takes no press for a moment (shared/late.js)
  await chat.getByRole('button', { name: 'Use it' }).click();
  const lines = chat.locator('.talk-used');
  await lines.getByText('Version 2 is in use now').waitFor();
  const all = async () => {
    assert.ok(await chat.locator('.talk-you').getByText('Can it say two?').isVisible());
    assert.ok(await chat.getByText('It says two once you use it.').isVisible());
  };
  await all();
  assert.equal(await chat.getByText('The card has changed since.').count(), 0, 'said once');
  await shot('9-used');
  await field.fill('Lovely. Now three?');
  await field.press('Enter');
  const second = await next(1);
  assert.deepEqual([second.request.fresh, second.request.chat], [false, job.request.chat], 'the same conversation');
  await say(second, { took: true }, { text: 'Sure, what should it say?', new: true }, { done: true });
  await chat.getByText('Sure, what should it say?').waitFor();
  await lines.getByRole('button', { name: 'Undo' }).click();
  await lines.getByText('Went back to version 1').waitFor();
  await lines.getByText('Version 2 was used').waitFor();
  assert.equal(await lines.getByRole('button', { name: 'Undo' }).count(), 0);
  await all();
  await shot('10-undone');
  await field.fill('Leave it at one');
  await field.press('Enter');
  const third = await next(2);
  assert.deepEqual([third.request.fresh, third.request.chat], [false, job.request.chat]);
  assert.deepEqual(errors, []);
});

test('links in the chat’s field: over chosen words, by ⌘K, and @ for a card or board', async (t) => {
  const { chat, field, next, shot, errors, page, made } = await boot(t);
  // The + stands before what's typed, and Send after it.
  const ends = await chat.locator('.talk-write > .icon').evaluateAll((all) =>
    all
      .map((n) => n.getBoundingClientRect())
      .map((r) => [r.left, r.right])
      .sort((x, y) => x[0] - y[0]),
  );
  const text = await field.evaluate(
    (n) => n.getBoundingClientRect().left + parseFloat(getComputedStyle(n).paddingLeft),
  );
  assert.equal(ends.length, 3); // the +, the settings and Send
  assert.ok(text >= ends[1][1] - 1 && text < ends[2][0], `${text} ${JSON.stringify(ends)}`);
  const paste = (text) =>
    field.evaluate((n, x) => {
      const data = new DataTransfer();
      data.setData('text/plain', x);
      n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  const choose = (word) =>
    field.evaluate((n, w) => n.setSelectionRange(n.value.indexOf(w), n.value.indexOf(w) + w.length), word);
  await field.fill('Make it breathe like this video, please');
  await choose('this video');
  await paste('https://example.com/a_(b)?c=1');
  assert.equal(await field.evaluate((n) => n.value), 'Make it breathe like this video, please', 'the words stay');
  await chat.locator('.talk-link').getByText('example.com').waitFor();
  await choose('breathe');
  await field.press('Control+k');
  await chat.locator('.talk-ask input').fill('neotype.home.test');
  await chat.locator('.talk-ask input').press('Enter');
  await field.press('Control+End');
  await field.pressSequentially(', with @spe');
  await chat.locator('.talk-pick').getByText('Speed').waitFor();
  await shot('6-picking');
  await field.press('Enter');
  await field.pressSequentially('from [[nigh');
  await chat.locator('.talk-pick').getByText('Night garden').first().waitFor();
  await field.press('Enter');
  assert.equal(
    await field.evaluate((n) => n.value),
    'Make it breathe like this video, please, with Speed from Night garden ',
  );
  assert.equal(await chat.locator('.talk-link').count(), 2, 'the two addresses');
  await field.press('Control+Home');
  await field.pressSequentially('Hi. ');
  assert.deepEqual((await chat.locator('.talk-link > span').allTextContents()).sort(), ['breathe', 'this video']);
  assert.deepEqual(await field.locator('.talk-card').allTextContents(), ['Speed', 'Night garden']);
  await shot('7-linked');
  await field.press('Enter');
  const { words } = (await next(0)).request;
  assert.match(
    words,
    /Hi\. Make it \[breathe\]\(https:\/\/neotype\.home\.test\) like \[this video\]\(https:\/\/example\.com\/a_%28b%29\?c=1\), please, with \[\[card:speed\]\] from \[Night garden\]\(http.*\/\?board=other\)/,
  );
  const said = chat.locator('.talk-you > p');
  assert.equal(await said.locator('a').count(), 2);
  assert.equal(await said.locator('.talk-card').count(), 2);
  assert.equal(await chat.locator('.talk-link').count(), 0, 'the field begins anew');
  await shot('8-sent');
  // An address by itself, and Hetu's own as the card it leads to.
  await field.fill(`https://example.org/x and ${new URL(page.url()).origin}/?card=${made}`);
  await field.press('Enter');
  await said.nth(1).locator('a[href="https://example.org/x"]').waitFor();
  await said.nth(1).locator('.talk-card').getByText('Breath').waitFor();
  await said.first().locator('.talk-card').getByText('Night garden').hover();
  await page.locator('.quick').getByText('Night garden').waitFor(); // its quick view (notes/quick-look.js)
  await said.first().locator('.talk-card').getByText('Night garden').click();

  await card(page, 'wave').waitFor();
  assert.deepEqual(errors, []);
});

test('with two computers, the settings icon says which one goes on with the chat', async (t) => {
  const d_ = await boot(t, { also: 'Shelf' }),
    { chat, field, say, next, leave, back, other, shot, errors } = d_,
    who = chat.locator('.talk-set'),
    on = (words) => chat.locator(`.talk-set[title="${words}"]`).waitFor(),
    menu = d_.page.locator('.ctx:not(.fading)'),
    hint = async (words) => {
      await until(
        `the menu says: ${words}`,
        async () => {
          await who.click();
          const said = await menu.locator('.ctx-hint').nth(1).textContent();
          await d_.page.keyboard.press('Escape');
          return said;
        },
        (x) => x === words,
      );
      assert.equal(await chat.locator('.talk-foot').isVisible(), false, 'no line of its own for it');
    };
  await on('Claude Code on Fran’s Mac');
  await hint('On your plan.');
  await field.fill('Make it blue');
  await field.press('Enter');
  await say(await next(0), { took: true }, { text: 'It’s blue.' }, { done: true });
  await hint('On your plan. Remembers this chat.');
  const two = await other();
  leave();
  await on('Claude Code on Shelf');
  await hint('On your plan. Begins anew, with the card version history.');
  await shot('two-1-left');
  await field.fill('And rounder');
  await field.press('Enter');
  const job = await two.next(0);
  assert.match(job.request.words, /It’s blue\./);
  await two.say(job, { took: true }, { text: 'Rounder too.' }, { done: true });
  await hint('On your plan. Remembers this chat.');
  await back();
  await on('Claude Code on Shelf');
  await shot('two-2-back');
  assert.deepEqual(errors, []);
});

test('the computer and the model that answer are chosen behind the settings icon, for this chat or for all', async (t) => {
  const { chat, field, page, back, other, shot, errors } = await boot(t, { also: 'basement' }),
    who = chat.locator('.talk-set'),
    menu = page.locator('.ctx:not(.fading)'),
    item = (name) => menu.getByRole('menuitemradio', { name }),
    on = (words) => chat.locator(`.talk-set[title="${words}"]`).waitFor();
  const photo = async (name) => {
    if (!process.env.PICTURES) return;
    await pause(400);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  await back([
    { id: 'claude-sonnet', name: 'Claude Sonnet' },
    { id: 'claude-opus', name: 'Claude Opus' },
  ]);
  const two = await other([{ id: 'claude-sonnet', name: 'Claude Sonnet', on: false, needs: 'signin' }]);
  await on('Sonnet on Fran’s Mac');
  await shot('who-1');
  const lists = async (name) => {
    await who.click();
    const [m, f] = [await menu.first().boundingBox(), await field.boundingBox()];
    assert.ok(m.y + m.height <= f.y, 'the menu stands over the field');
    await menu.getByRole('menuitem', { name }).click();
  };
  await lists(/^Computer/);
  await item('basement').getByText('Not signed in').waitFor();
  assert.equal(await item('Whichever is on').getAttribute('aria-checked'), 'true');
  assert.equal(await menu.getByText('Use this in every chat').count(), 0);
  await photo('who-2-menu');
  await page.keyboard.press('Escape');
  await lists(/^Model/);
  await item('Opus').click();
  await on('Opus on Fran’s Mac');
  // The other computer has no Opus, so the model is left open.
  await lists(/^Computer/);
  await item('basement').click();
  await on('Sonnet on basement');
  await chat.getByText('isn’t signed in with a Claude plan').waitFor();
  await field.fill('Hello');
  await field.press('Enter');
  await pause(300);
  assert.equal(two.jobs.length, 0);
  await shot('who-3-cannot');
  await who.click();
  await photo('who-4-menu');
  await menu.getByText('Use this in every chat').click();
  await chat.getByText('Every chat goes by this now.').waitFor();
  await who.press('Enter');
  assert.equal(await menu.getByText('Use this in every chat').count(), 0);
  await page.keyboard.press('Escape');
  await page.reload();
  await chat.or(page.locator('.pane [data-act="talk"].some')).first().waitFor();
  if (!(await chat.count())) await page.locator('.pane [data-act="talk"].some').first().click();
  await on('Sonnet on basement');
  // What was chosen isn't offered any more: that's said without opening anything, until something is chosen again.
  await other([]);
  const gone = chat.locator('.talk-foot').getByText('What you chose here is gone. Sonnet on Fran’s Mac answers now.');
  await gone.waitFor();
  await shot('who-5-gone');
  await lists(/^Model/);
  await item('Opus').click();
  await on('Opus on Fran’s Mac');
  await gone.waitFor({ state: 'detached' });
  await who.click();
  await menu.getByText('Your computers…').click();
  await page.getByText('basement').last().waitFor();
  await photo('who-6-settings');
  assert.deepEqual(errors, []);
});

test('who scrolled up to the very first message stays there when a new one comes', async (t) => {
  const { chat, field, say, next, page, agent, made, errors } = await boot(t);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await field.fill('Can it say two?');
  await field.press('Enter');
  const job = await next(0);
  await say(
    job,
    { took: true },
    { text: 'Yes, with one change.', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await chat.locator('.talk-ai').getByText('Yes, with one change.').waitFor();
  const log = chat.locator('.talk-log').last(),
    over = () => log.evaluate((n) => n.scrollHeight - n.clientHeight);
  await until(
    'the live block goes',
    () => chat.locator('.talk-live').count(),
    (n) => n === 0,
  );
  assert.ok((await over()) < 2, 'it all fits at first, so nothing was scrolled');
  await log.evaluate((n) => {
    n.style.maxHeight = '4rem'; // as a chat beside a lot else
  });
  // It keeps to the end by itself then, and the scrolling comes after that.
  await until(
    'it doesn’t fit any more',
    () => log.evaluate((n) => n.scrollTop),
    (n) => n > 45,
  );
  await log.evaluate((n) => {
    n.scrollTop = 0;
  });
  await pause(200);
  await agent('card_chat_add', { card: made, answer: 'Something new.' });
  await chat.getByText('Something new.').waitFor({ state: 'attached' });
  await pause(200);
  assert.ok((await log.evaluate((n) => n.scrollTop)) < 5, 'it didn’t jump down');
  assert.deepEqual(errors, []);
});

test('a scroll up counts at once, also when a step is drawn before the browser tells of it', async (t) => {
  const { chat, field, say, use, next, errors } = await boot(t);
  await field.fill('Can it say two?');
  await field.press('Enter');
  const job = await next(0),
    text = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}.`).join('\n\n');
  await say(job, { took: true }, { text, new: true });
  await use(job, 'card_read');
  const live = chat.locator('.talk-live'),
    log = chat.locator('.talk-log').last(),
    top = () => log.evaluate((n) => n.scrollTop);
  await live.getByText('Line 30.').waitFor();
  await until('it follows the end', top, (n) => n > 100);
  await pause(200);
  // The observer of its size runs before the scroll is told of when both come in one frame, and so does whatever is drawn then.
  await log.evaluate(
    (n) =>
      new Promise((r) => {
        requestAnimationFrame(() => {
          n.scrollTop = 0;
          n.style.maxHeight = `${n.clientHeight - 20}px`;
          requestAnimationFrame(() => requestAnimationFrame(r));
        });
      }),
  );
  assert.ok((await top()) < 5, 'it stays where it was scrolled to');
  await say(job, { text: 'And one more.', new: true });
  await live.getByText('And one more.').waitFor({ state: 'attached' });
  assert.ok((await top()) < 5);
  assert.deepEqual(errors, []);
});
