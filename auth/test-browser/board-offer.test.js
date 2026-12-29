// Changes to the board that Claude Code suggests in a card's Work chat (agents/board-offer.js), on a desk in a real browser with a pretend Hetu
// client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const slider = (id, name, y) => ({ id, app: 'slider', name, x: 0, y, w: 288, h: 168 }),
  wave = (id, name, y) => ({ id, app: 'wave', name, x: 480, y, w: 288, h: 168 });

test('suggested changes to the board show in the chat, and Apply does all of them', async (t) => {
  let token = '';
  const d = await openDesk(
    t,
    [
      [
        'first',
        'First',
        {
          panes: [slider('speed', 'Speed', 0), slider('depth', 'Depth', 264), wave('slow', 'Slow wave', 0)],
          cables: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }],
        },
      ],
    ],
    {
      ai: true,
      passkey: true,
      scale: 2,
      seed(db) {
        const c = makeClients({ db });
        token = c.pair({ code: c.code(ME).code, name: 'Fran’s Mac', abilities: ['model', 'agent'] }).token;
      },
    },
  );
  const made = await d.agent('artifact_make', {
    about: 'Breath',
    name: 'Breath',
    code: '<div>one</div>',
    board: 'first',
    inlets: [{ name: 'pace', type: 'number', label: 'Pace' }],
  });
  const jobs = [],
    line = new AbortController(),
    H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  t.after(() => line.abort());
  const res = await fetch(`${d.base}/desk/client/jobs?run=r`, { headers: H, signal: line.signal });
  (async () => {
    let text = '';
    try {
      for await (const c of res.body) {
        text += Buffer.from(c);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const x = /^data: (.*)$/m.exec(text.slice(0, i));
          if (x && JSON.parse(x[1]).type === 'job') jobs.push(JSON.parse(x[1]));
        }
      }
    } catch {}
  })();
  const post = async (p, body, headers = H) =>
    (await fetch(d.base + p, { method: 'POST', headers, body: JSON.stringify(body) })).json();
  await post('/desk/client/offer', {
    offers: [{ engine: 'agent', id: 'claude-sonnet-5-6', name: 'Claude Code', on: true, away: true, plan: true }],
  });
  await d.page.route('**/desk/api/notes/ab12cd34ef567890', (x) =>
    x.fulfill({ json: { note: { title: 'Rain in May' } } }),
  );
  await d.page.reload();
  await tab(d.page, 'first').click();
  await card(d.page, made.card).locator('[data-act="talk"]').click();
  const chat = d.page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    asks = chat.locator('.talk-board:not(.talk-done, .talk-past)');
  await field.fill('Let Speed set this one instead of the wave');
  await field.press('Enter');
  let job = await until('the message goes to the computer', () => jobs[0], Boolean);
  const say = (...all) =>
    post('/desk/client/say', { says: all.map((x) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...x })) });
  const use = (name, args) =>
    post(
      `/desk/client/live/agent/${job.job}`,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { ...H, authorization: `Bearer ${job.request.pass}` },
    );
  const suggest = async (...steps) => {
    const r = await use('card_suggest', {
      board: steps.map((s) => (s.tool ? s : { tool: 'board_cords', args: s })),
      why: 'Speed then sets the breath alone.',
    });
    assert.ok(!r.result.isError, r.result.content[0].text);
  };
  /** For the pictures. A suggestion may be drawn anew just after it came, and Playwright's own way gives up when that happens under it. */
  const toView = (what) => what.evaluate((n) => n.scrollIntoView({ block: 'nearest' }));
  const shot = async (name, what = chat) => {
    if (!process.env.PICTURES) return;
    await pause(400);
    await what.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const cut = { from: 'speed', out: 'level', to: 'slow', in: 'speed' },
    plug = { from: 'speed', out: 'level', to: made.card, in: 'pace' };
  const cords = async () => {
    const { boards } = await (await d.page.request.get(`${d.base}/desk/api/state`, { maxRetries: 2 })).json(); // the server may just be closing a line left idle
    return boards.find((b) => b.id === 'first').layout.cables.map((c) => `${c.from}>${c.to}`);
  };
  /** The socket as the open page has it. */
  const socket = () =>
    card(d.page, made.card)
      .locator('[data-port="pace"]')
      .first()
      .evaluate((n) => n.outerHTML);
  const bare = await socket();
  await say({ took: true });
  await use('card_read', { board: true });
  // A longer batch, with what the agent wrote in it, and what it had been.
  await suggest(
    {
      tool: 'board_add_card',
      args: { kind: 'semantic', title: 'Poet', prompt: 'Write a haiku about what comes in.\nNo title.' },
    },
    { tool: 'board_add_card', args: { kind: 'button' } },
    { tool: 'board_set_card', args: { card: 'step1', prompt: 'Write two lines.' } },
    { unplug: [cut] },
    { tool: 'board_stack', args: { cards: ['step1', 'step2'], name: 'Poems' } },
    { tool: 'board_look', args: { colour: 'teal' } },
    { tool: 'board_add_card', args: { kind: 'note', note: 'ab12cd34ef567890' } },
  );
  await asks.locator('.talk-note', { hasText: '“Rain in May”' }).waitFor();
  await asks.getByText('Write a haiku about what comes in.').first().waitFor();
  assert.equal(
    await asks.locator('li.does-set').getByText('Write a haiku about what comes in.').count(),
    1,
    'what it was',
  );
  await asks.evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await shot('4-a-batch', asks);
  await asks.getByRole('button', { name: 'Cancel', exact: true }).scrollIntoViewIfNeeded();
  await pause(700);
  await asks.getByRole('button', { name: 'Cancel', exact: true }).click();
  await until(
    'it goes',
    () => asks.count(),
    (n) => n === 0,
  );
  // New code says it too, by its own switch.
  await use('card_read', {});
  await use('card_suggest', { edits: [{ old: 'one', new: 'three' }], changes: 'It says three.' });
  const next = chat.getByLabel('A suggested change', { exact: true });
  await next.getByText('It asks because “Use new card versions at once” is off.').waitFor();
  await toView(next);
  await shot('1-new-version', next);
  await next.getByRole('button', { name: 'Turn it on', exact: true }).click();
  await d.page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ }).click();
  await chat.getByText('New versions go in by themselves now. This one still waits.').waitFor();
  await pause(700);
  await next.getByRole('button', { name: 'Leave it', exact: true }).click();
  await until(
    'the new version goes',
    () => next.count(),
    (n) => n === 0,
  );
  await suggest({ unplug: [cut] }, { plug: [plug] });
  await asks.getByText('Claude Code suggested 2 changes').waitFor();
  assert.deepEqual(await asks.locator('li').allTextContents(), [
    'Cut Speed Level → Slow wave Speed',
    'Plug Speed Level → Breath “Pace”',
  ]);
  await say(
    { text: 'I’ve suggested to plug Speed in here and take it off the wave. Apply it when it looks right.', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await chat.getByText('Apply it when it looks right').waitFor();
  await pause(700);
  await asks.getByText('It asks because Auto allow is off.').waitFor();
  await toView(asks);
  await shot('1-suggested', asks);
  // The switch beside the reason is the tab's, and what waits goes on waiting.
  const box = chat.getByLabel('Auto allow board changes'),
    check = d.page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ });
  await asks.getByRole('button', { name: 'Turn it on', exact: true }).click();
  await check.click();
  await asks.getByText('This came before you turned Auto allow on, so it still asks.').waitFor();
  await until('the switch is on', () => box.isChecked(), Boolean); // it's drawn a moment after the words
  await toView(asks);
  await shot('1-turned-on', asks);
  // A level that the board has of its own counts there instead of the switch, and the line says that, without the switch.
  const set = await d.page.request.put(`${d.base}/desk/api/ais/users`, {
    data: { board: 'first', who: 'agents', level: 'suggest' },
    headers: { origin: d.base },
  });
  assert.equal(set.status(), 200, await set.text());
  await asks.getByText('Changes to this board wait for you, as set behind its shield, under Users.').waitFor();
  assert.equal(await asks.getByRole('button', { name: 'Turn it on' }).count(), 0);
  assert.ok(!(await box.isChecked()));
  await toView(asks);
  await shot('1-the-boards-level', asks);
  await shot('1-the-boards-level-chat');
  const db = new DatabaseSync(path.join(d.dir, 'auth.db'), { timeout: 5000 });
  db.exec('DELETE FROM desk_board_users'); // the window asks for the passkey to do that, which board-users.test.js tries
  db.close();
  await asks.getByText('This came before you turned Auto allow on').waitFor();
  await box.click();
  await asks.getByText('It asks because Auto allow is off.').waitFor();
  await pause(700);
  await shot('2-with-the-board', d.page);
  assert.deepEqual(await cords(), ['speed>slow']);
  await asks.getByRole('button', { name: 'Apply', exact: true }).click();
  await until('the cords', cords, (c) => c.join() === `speed>${made.card}`);
  await until(
    'the suggestion goes',
    () => asks.count(),
    (n) => n === 0,
  );
  await until('the open board has it', socket, (x) => x !== bare);
  await shot('3-applied', d.page);
  // What was applied can be undone there, and with the switch on the next one needs no press.
  const did = chat.locator('.talk-done');
  await did.locator('summary').click();
  await shot('5-done');
  await did.getByRole('button', { name: 'Undo', exact: true }).click();
  await until('the cords as before', cords, (c) => c.join() === 'speed>slow');
  await box.click();
  await check.waitFor();
  await d.page.mouse.move(5, 5);
  await shot('6-check', d.page);
  await check.click();
  await chat.getByText('It changes the board by itself now.').waitFor();
  assert.ok(await box.isChecked());
  await field.fill('And now nothing on the wave');
  await field.press('Enter');
  job = await until('the next message goes to the computer', () => jobs[1], Boolean);
  await say({ took: true });
  await use('card_read', { board: true });
  await suggest({ unplug: [cut] });
  await until('it’s done without a press', cords, (c) => c.length === 0);
  await chat.getByText('Made 1 change').waitFor();
  assert.equal(await asks.count(), 0);
  await shot('7-auto');
  // Put away, it's a line in the conversation, after the answer that made it, also after a reload, and Undo goes on there.
  await say(
    { text: 'I took the cord off the wave. Nothing feeds it now.', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await chat.getByText('Nothing feeds it now').waitFor();
  await did.getByRole('button', { name: 'Put this away. It stays in the conversation' }).click();
  await until(
    'the notice goes',
    () => did.count(),
    (n) => n === 0,
  );
  const past = chat.locator('.talk-past'),
    order = () =>
      chat.locator('.talk-log > *').evaluateAll((all) => all.map((n) => n.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(await past.count(), 2, 'the one before it stands there too');
  const said = await order(),
    at = said.findIndex((x) => x.includes('Nothing feeds it now'));
  assert.match(said[at + 1], /^Made 1 change.*Undo$/);
  assert.ok(said.findIndex((x) => x.startsWith('Made 2 changes, undone since')) < at);
  await shot('11-put-away');
  await past.last().locator('summary').click();
  await shot('12-put-away-open');
  if (process.env.PICTURES) {
    await d.page.emulateMedia({ colorScheme: 'dark' });
    await shot('13-dark');
    await d.page.emulateMedia({ colorScheme: 'light' });
    await d.page.setViewportSize({ width: 390, height: 780 });
    await past.last().scrollIntoViewIfNeeded();
    await shot('14-phone');
    await d.page.setViewportSize({ width: 1440, height: 900 });
  }
  await d.page.reload();
  await tab(d.page, 'first').click();
  if (!(await chat.count())) await card(d.page, made.card).locator('[data-act="talk"]').click();
  await past.last().waitFor();
  assert.equal(await past.count(), 2);
  assert.equal(await did.count(), 0);
  await past.last().getByRole('button', { name: 'Undo', exact: true }).click();
  await until('the cord is back', cords, (c) => c.join() === 'speed>slow');
  await chat.getByText('Made 1 change, undone since').waitFor();
  await field.fill('Take it off again');
  await field.press('Enter');
  job = await until('the message after goes to the computer', () => jobs[2], Boolean);
  await say({ took: true });
  await use('card_read', { board: true });
  await suggest({ unplug: [cut] });
  await until('it’s off again', cords, (c) => c.length === 0);
  // Once text from outside Hetu reaches the card, it asks all the same, and says why.
  const news = await d.agent('artifact_make', {
    about: 'News',
    reasons: { 'news.example.com': 'Asks it for the figures' },
    name: 'News',
    code: '<div>news</div>',
    place: false,
    hosts: ['news.example.com'],
    outlets: [{ name: 'n', type: 'number' }],
  });
  // Away from the chat, which a new card may land on.
  const put = await d.agent('board_add_card', {
    board: 'first',
    kind: 'artifact',
    artifact: news.artifact,
    at: { x: 0, y: 960 },
    cords: [{ from: 'this', out: 'n', to: made.card, in: 'pace' }],
  });
  assert.ok(put.card, put.message);
  await suggest({ plug: [cut] });
  await asks.getByText('This chat has read text from outside Hetu').waitFor();
  await shot('8-asks-all-the-same');
  // The line for one that Hetu was too busy to put in. The server's side of it is in test/agents/own-cards.test.js.
  await d.page.route('**/desk/api/talks', async (x) => {
    const got = await x.fetch(),
      is = await got.json();
    for (const b of is.boards || []) if (b.asks) b.asks = { why: 'busy' };
    await x.fulfill({ response: got, json: is });
  });
  await box.click();
  await chat.getByText('It asks before it changes the board.').waitFor();
  await asks.getByText('Hetu couldn’t put this in by itself just now, so it asks you.').waitFor();
  await toView(asks);
  await shot('8-busy', asks);
  if (process.env.PICTURES) {
    await shot('8-busy-chat');
    await d.page.emulateMedia({ colorScheme: 'dark' });
    await shot('8-busy-dark', asks);
    await d.page.emulateMedia({ colorScheme: 'light' });
    await d.page.setViewportSize({ width: 390, height: 780 });
    await toView(asks);
    await shot('8-busy-phone');
    await d.page.setViewportSize({ width: 1440, height: 900 });
  }
  await d.page.unroute('**/desk/api/talks');
  // A cord to a socket that only its new code has waits for that code.
  await use('card_read', {});
  const code = await use('card_suggest', {
    edits: [{ old: 'one', new: 'two' }],
    outlets: [{ name: 'breath', type: 'number', label: 'Breath' }],
    changes: 'It gives out the breath.',
    why: 'So the wave can follow it.',
  });
  assert.ok(!code.result.isError, code.result.content[0].text);
  await suggest({ plug: [{ from: made.card, out: 'breath', to: 'slow', in: 'speed' }] });
  await asks.getByText('It goes with the new code above. Once you’ve used it, you can apply it.').waitFor();
  assert.equal(await asks.getByRole('button', { name: 'Apply', exact: true }).count(), 0);
  await asks.scrollIntoViewIfNeeded();
  await shot('9-with-the-code', asks);
  await next.getByText('It asks because the AI read text from outside Hetu, or another board.').waitFor();
  await shot('9-new-version', next);
  await pause(700);
  await chat.getByRole('button', { name: 'Use it', exact: true }).click();
  await asks.getByRole('button', { name: 'Apply', exact: true }).waitFor();
  await asks.scrollIntoViewIfNeeded();
  await shot('10-code-used');
  await pause(700);
  await asks.getByRole('button', { name: 'Apply', exact: true }).click();
  await until('the cord to the new socket', cords, (c) => c.includes(`${made.card}>slow`));
  assert.deepEqual(d.errors, []);
});
