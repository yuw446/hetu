// What runs on a board, in the bar at its top right (desk/agents/doing-bar.js, jobs.js), with a pretend computer that answers. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { tab, until } from './use.js';

/** A desk whose AI cards a pretend computer answers: { page, jobs, say(job, …things), next(n) }. */
async function boot(t, panes, cables = [], more = {}) {
  let token;
  const d = await openDesk(t, [], {
    ai: true,
    scale: process.env.PICTURES ? 1.5 : 1,
    ...more,
    seed(db, desk) {
      const c = makeClients({ db }),
        pc = c.pair({ code: c.code(ME).code, name: 'Studio PC', abilities: ['model'] });
      token = pc.token;
      const layout = {
        panes: panes.map((p) => (p.app === 'ai' ? { who: 'client', model: `${pc.id}/gemma`, ...p } : p)),
        cables,
        camera: { x: 60, y: 100, scale: 0.6 },
      };
      assert.equal(desk.put(ME, 'one', { name: 'One', position: 1, layout }).status, 200);
      assert.equal(desk.put(ME, 'two', { name: 'Two', position: 2, layout: { panes: [], cables: [] } }).status, 200);
    },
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
  const post = (p, body) => fetch(d.base + p, { method: 'POST', headers: H, body: JSON.stringify(body) });
  await post('/desk/client/offer', { offers: [{ engine: 'model', id: 'gemma', name: 'gemma4:26b', on: true }] });
  for (const p of panes)
    if (p.app === 'ai')
      await d.page.request.put(`${d.base}/desk/api/ai/cards/${p.id}`, {
        data: { ask: `Write about ${p.title}.` },
        headers: { origin: d.base },
      });
  await d.page.reload();
  await tab(d.page, 'one').click();
  const say = (j, ...all) =>
    post('/desk/client/say', { says: all.map((x) => ({ job: j.job, n: (j.n = (j.n ?? -1) + 1), ...x })) });
  const next = (n) => until('the question goes to the computer', () => jobs[n], Boolean);
  const shot = async (what) => {
    if (process.env.PICTURES) await d.page.screenshot({ path: path.join(process.env.PICTURES, `${what}.png`) });
  };
  const bar = d.page.locator('.doing-bar:not(.fading)'),
    rows = () =>
      bar
        .locator('.doing-task')
        .evaluateAll((all) => all.map((r) => [r.children[1].textContent, r.className.match(/is-(\w+)/)[1]].join(': ')));
  const run = (id) => d.page.locator(`.pane[data-id="${id}"] .card-bar .card-go`).click();
  return { ...d, jobs, say, next, shot, bar, rows, run };
}
const card = (id, title, x, y = 0) => ({ id, app: 'ai', title, x, y, w: 384, h: 288 });

test('a card at work is in the bar with its computer and Stop, goes on in its place when it’s done, and goes', async (t) => {
  const { bar, rows, run, next, say, page, shot, errors } = await boot(t, [
    card('a', 'The sea', 0),
    card('b', 'The wind', 440),
    { id: 'tick', app: 'timer', x: 0, y: 360, w: 384, h: 200, on: true, every: 60 },
  ]);
  await page.waitForTimeout(1200);
  assert.ok(await bar.isHidden(), 'a timer that’s on doesn’t bring it up');
  await run('a');
  const one = await next(0);
  await bar.waitFor();
  assert.deepEqual(await rows(), ['The sea: doing']);
  assert.match(await bar.innerText(), /Studio PC/);
  await run('b');
  await until('the second waits behind it', rows, (r) => r.join() === 'The sea: doing,The wind: todo');
  assert.match(await bar.innerText(), /Next in line/);
  await shot('cards');
  await say(one, { text: 'Blue.' }, { done: true, usage: {} });
  await until('the first is done', rows, (r) => r.join() === 'The sea: done,The wind: doing');
  await page.waitForTimeout(700);
  await bar.getByRole('button', { name: 'Stop: The wind' }).click();
  await until('it stopped', rows, (r) => !r.includes('The wind: doing'));
  await bar.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('a chain stands in its order, with what’s done and one Stop, and stays on its board', async (t) => {
  const { bar, rows, run, next, say, page, shot, errors } = await boot(
    t,
    [card('a', 'Outline', 0), card('b', 'Draft', 440), card('c', 'Check', 880), card('d', 'Something else', 0, 340)],
    [
      { from: 'a', out: 'text', to: 'b', in: 'text' },
      { from: 'b', out: 'text', to: 'c', in: 'text' },
    ],
  );
  await run('a');
  const one = await next(0);
  await until('all of it is listed', rows, (r) => r.join() === 'Outline: doing,Draft: todo,Check: todo');
  await say(one, { text: 'First, second.' }, { done: true, usage: {} });
  await until('the next is at work', rows, (r) => r.join() === 'Outline: done,Draft: doing,Check: todo');
  assert.match(await bar.locator('.doing-head').innerText(), /Chain\s+1 of 3/);
  await run('d');
  await until(
    'one beside it has a part of its own',
    () => bar.locator('.doing-agent').count(),
    (n) => n === 2,
  );
  await shot('chain');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('chain-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  assert.ok(await page.locator('.halt-pill:not(.held)').first().isHidden(), 'one “Stop all” is enough');
  await bar.locator('.doing-head').click();
  await shot('chain-folded');
  await bar.getByRole('button', { name: 'Stop all that runs or waits' }).waitFor();
  await bar.locator('.doing-head').click();
  await tab(page, 'two').click();
  await bar.waitFor({ state: 'hidden' });
  await tab(page, 'one').click();
  await bar.waitFor();
  await page.waitForTimeout(800);
  await bar.getByRole('button', { name: 'Stop: Chain' }).click();
  await until('the chain is over', rows, (r) => !r.some((x) => /^(Draft|Check): (doing|todo)/.test(x)));
  // The computer is free now, so its turn comes.
  await until('the other goes on', rows, (r) => r.includes('Something else: doing'));
  assert.deepEqual(errors, []);
});
