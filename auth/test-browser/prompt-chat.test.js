// Writing a Picture card's prompt together with Claude Code in its Work chat (agents/apply-go.js, prompt-changed.js, past-prompt.js), on a desk in a real browser with
// a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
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
const WAS =
  'A tall red flower in an empty field at dusk, seen from low down. The stem bends a little in the wind.\n\nSoft light from the left, long shadows, a pale sky with one thin cloud. Muted colours, nothing glossy, the grain of old film.';

test('a prompt is written together: passages struck and lit, Apply and make, what changed, and an older one back', async (t) => {
  let token = '';
  const d = await openDesk(
    t,
    [['first', 'First', { panes: [{ id: 'flower', app: 'paint', x: 0, y: 0, w: 760, h: 520 }] }]],
    {
      ai: true,
      scale: 2,
      seed(db) {
        const c = makeClients({ db });
        token = c.pair({ code: c.code(ME).code, name: 'Fran’s Mac', abilities: ['model', 'agent'] }).token;
      },
    },
  );
  const inDb = (fn) => {
    const db = new DatabaseSync(path.join(d.dir, 'auth.db'), { timeout: 5000 });
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  inDb((db) => {
    db.prepare('INSERT INTO desk_ai (email, card, ask, updated_at) VALUES (?, ?, ?, ?)').run(ME, 'flower', WAS, 1);
    db.prepare(
      "INSERT INTO desk_ai_runs (email, card, at, why, ask, came_in, ended) VALUES (?, ?, ?, 'you', ?, '[]', ?)",
    ).run(ME, 'flower', Date.now() - 86_400_000, 'A red flower.\nNothing else.', Date.now() - 86_390_000);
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
  // Nothing is made for real: what the page asks for is kept, with whether the card may run by then.
  const runs = [];
  await d.page.route('**/desk/api/ai/run', async (x) => {
    runs.push({ from: x.request().postDataJSON().from, ...now() });
    await x.fulfill({ json: { ok: true } });
  });
  const now = () =>
    inDb((db) => ({
      ask: db.prepare("SELECT ask FROM desk_ai WHERE card = 'flower'").get().ask,
      waits: !!JSON.parse(db.prepare("SELECT layout FROM desk_boards WHERE id = 'first'").get().layout).panes[0].wait,
    }));
  await d.page.reload();
  await tab(d.page, 'first').click();
  const paint = card(d.page, 'flower'),
    ask = paint.locator('.ai-ask');
  await until(
    'the prompt shows',
    () => ask.inputValue(),
    (v) => v === WAS,
  );
  await paint.locator('[data-act="talk"]').click();
  const chat = d.page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    asks = chat.locator('.talk-board:not(.talk-done, .talk-past)');
  const shot = async (name, what = chat) => {
    if (!process.env.PICTURES) return;
    await pause(400);
    await what.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const send = async (words) => {
    await field.fill(words);
    await field.press('Enter');
    const job = await until('the message goes to the computer', () => jobs[send.n ?? 0], Boolean);
    send.n = (send.n ?? 0) + 1;
    let n = -1;
    const say = (...all) => post('/desk/client/say', { says: all.map((x) => ({ job: job.job, n: ++n, ...x })) });
    await say({ took: true });
    return {
      job,
      suggest: async (edits, why) => {
        const r = await post(
          `/desk/client/live/agent/${job.job}`,
          {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'card_suggest', arguments: { edit_prompt: { edits }, why } },
          },
          { ...H, authorization: `Bearer ${job.request.pass}` },
        );
        assert.ok(!r.result.isError, r.result.content[0].text);
      },
      ends: (text) => say({ text, new: true }, { done: true, tokens: { in: 1, out: 1 } }),
    };
  };
  const press = async (name) => {
    await pause(700);
    await asks.getByRole('button', { name, exact: true }).click();
    await until(
      'the suggestion goes',
      () => asks.count(),
      (n) => n === 0,
    );
  };

  let run = await send('It looks too gloomy. Make it a morning');
  await run.suggest(
    [
      { old: 'at dusk', new: 'just after sunrise' },
      { old: 'Soft light from the left, long shadows', new: 'Warm, low light from the left, long soft shadows' },
    ],
    'Dusk made the sky and the field dark.',
  );
  await run.ends('I moved it to just after sunrise and warmed the light. The rest of your prompt stays.');
  await chat.getByText('The rest of your prompt stays').waitFor();
  assert.equal(await asks.locator('li').count(), 1, 'that it would wait for Start isn’t said beside Apply and make');
  assert.equal(await asks.locator('del').first().textContent(), 'at dusk');
  assert.equal(await asks.locator('ins').first().textContent(), 'just after sunrise');
  await shot('1-suggested');
  await shot('1-suggested-board', d.page);
  if (process.env.PICTURES) {
    await d.page.emulateMedia({ colorScheme: 'dark' });
    await shot('2-dark');
    await d.page.emulateMedia({ colorScheme: 'light' });
    await d.page.setViewportSize({ width: 390, height: 780 });
    await asks.evaluate((n) => n.scrollIntoView({ block: 'end' }));
    await shot('3-phone', d.page);
    await d.page.setViewportSize({ width: 1440, height: 900 });
  }
  const dawn = WAS.replace('at dusk', 'just after sunrise').replace(
    'Soft light from the left, long shadows',
    'Warm, low light from the left, long soft shadows',
  );
  // The cursor is in the prompt: the words from before aren't saved over the new ones.
  await ask.focus();
  await press(/^Apply and make/);
  await until('it’s made', () => runs[0], Boolean);
  assert.deepEqual(runs, [{ from: 'flower', ask: dawn, waits: false }]);
  assert.equal(await ask.inputValue(), dawn);
  await chat.getByText('Made 1 change').waitFor();
  await chat.locator('.talk-done summary').click();
  await shot('4-made');

  // Fran writes in it, and with the next message it hears that.
  await ask.fill(`${dawn} No people.`);
  await until('it’s saved', now, (x) => x.ask.endsWith('No people.'));
  run = await send('Better. A little more wind');
  assert.match(run.job.request.words, /"prompt_before"/);
  const heard = chat.locator('.talk-heard');
  await heard.locator('summary').click();
  assert.equal((await heard.locator('ins').textContent()).trim(), 'No people.');
  await run.suggest(
    [{ old: 'bends a little in the wind', new: 'bends far over in the wind' }],
    'You asked for more wind.',
  );
  await run.ends('The stem bends far over now.');
  await chat.getByText('The stem bends far over now').waitFor();
  await shot('5-heard');
  if (process.env.PICTURES) {
    await d.page.emulateMedia({ colorScheme: 'dark' });
    await heard.evaluate((n) => n.scrollIntoView({ block: 'center' }));
    await shot('5-heard-dark');
    await d.page.emulateMedia({ colorScheme: 'light' });
  }
  await press('Apply');
  await until('it’s applied', now, (x) => x.waits && x.ask.includes('far over') && x.ask.endsWith('No people.'));
  assert.equal(runs.length, 1, 'Apply alone makes nothing');
  await until(
    'the card shows it',
    () => ask.inputValue(),
    (v) => v.includes('far over'),
  );
  await shot('6-applied', d.page);

  // An older prompt, from the clock.
  await chat.getByRole('button', { name: 'Close' }).first().click();
  await paint.getByRole('button', { name: 'Content version history' }).click();
  await paint.locator('.paint-run summary').first().click();
  await shot('7-past', paint);
  if (process.env.PICTURES) {
    await d.page.emulateMedia({ colorScheme: 'dark' });
    await shot('7-past-dark', paint);
    await d.page.emulateMedia({ colorScheme: 'light' });
    const wide = await paint.evaluate((n) => {
      const was = n.style.width;
      n.style.width = '240px';
      return was;
    });
    await shot('7-past-narrow', paint);
    await paint.evaluate((n, w) => {
      n.style.width = w;
    }, wide);
  }
  await paint.getByRole('button', { name: 'Use this prompt' }).click();
  assert.equal(await ask.inputValue(), 'A red flower.\nNothing else.');
  await until('it’s saved too', now, (x) => x.ask === 'A red flower.\nNothing else.');
  assert.equal(runs.length, 1, 'and nothing runs');
  await shot('8-older-back', paint);
  assert.deepEqual(d.errors, []);
});
