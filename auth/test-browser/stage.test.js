// The tag over an AI card that says how far its run is (boards/due-tag.js, agents/stage.js), on a desk in a real browser with a pretend computer that
// answers. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { tab, until } from './use.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** A desk with cards that a model on a pretend computer answers: { page, jobs, say(job, …things) }. */
async function boot(t, panes, { more = {}, cables = [], name = 'Not' } = {}) {
  let token;
  const d = await openDesk(t, [], {
    scale: 2,
    ai: true,
    ...more,
    seed(db, desk) {
      const c = makeClients({ db }),
        pc = c.pair({ code: c.code(ME).code, name, abilities: ['model'] });
      token = pc.token;
      const layout = {
        panes: panes.map((p) => ({ who: 'client', model: `${pc.id}/gemma`, ...p })),
        cables,
        camera: { x: 60, y: 100, scale: 1 },
      };
      assert.equal(desk.put(ME, 'one', { name: 'One', position: 1, layout }).status, 200);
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
        data: { ask: 'Write a sonnet about the sea.' },
        headers: { origin: d.base },
      });
  await d.page.reload();
  const say = (j, ...all) =>
    post('/desk/client/say', { says: all.map((x) => ({ job: j.job, n: (j.n = (j.n ?? -1) + 1), ...x })) });
  const next = (n) => until('the question goes to the computer', () => jobs[n], Boolean);
  const shot = async (what) => {
    if (!process.env.PICTURES) return;
    await d.page.mouse.move(5, 5);
    await pause(400);
    await d.page.screenshot({
      path: path.join(process.env.PICTURES, `${what}.png`),
      clip: { x: 230, y: 40, width: 860, height: 380 },
    });
  };
  return { ...d, jobs, say, next, shot };
}
const tagOf = (page, id) => page.locator(`.pane[data-id="${id}"] > .due-tag:not(.leaving)`);
const run = (page, id) => page.locator(`.pane[data-id="${id}"] .card-bar .card-go`).click();
const told = (page, id) => page.locator(`.pane[data-id="${id}"] .card-said`).textContent();

test('A card says each stage of its run beside its computer’s name, and one behind it that it waits', async (t) => {
  const { page, jobs, say, next, shot, errors } = await boot(t, [
    { id: 'a', app: 'ai', x: 0, y: 0, w: 480, h: 288 },
    { id: 'b', app: 'ai', x: 552, y: 0, w: 240, h: 288 },
  ]);
  await tab(page, 'one').click();
  // The server is slow to take the press: it's said all the same.
  await page.route('**/desk/api/ai/run', async (r) => {
    await pause(1200);
    await r.continue();
  });
  const a = tagOf(page, 'a'),
    seen = [];
  await run(page, 'a');
  await a.getByText('Sending').waitFor({ timeout: 900 });
  assert.equal(await told(page, 'a'), 'Sending…');
  await shot('1-sending');
  const body = await page.locator('.pane[data-id="a"]').boundingBox();
  const job = await next(0);
  await say(job, { took: true });
  await a.getByText('Starting').waitFor();
  assert.match(await a.textContent(), /^Not/);
  await run(page, 'b');
  const second = await next(1);
  await say(second, { took: true });
  await tagOf(page, 'b').getByText('Next in line').waitFor();
  await pause(1500);
  assert.match(await a.locator('.due-time').textContent(), /^\d+ s$/);
  await shot('2-starting');
  await page.evaluate(() => {
    window.said = [];
    const tag = document.querySelector('.pane[data-id="a"]');
    new MutationObserver(() => {
      const is = tag.querySelector(':scope > .due-tag:not(.leaving)')?.dataset.is || '';
      if (window.said.at(-1) !== is) window.said.push(is);
    }).observe(tag, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await say(job, { begins: true });
  await a.getByText('Thinking').waitFor();
  await shot('3-thinking');
  await say(job, { text: 'The tide comes in, and with it comes the light,\n' });
  await a.getByText('Writing').waitFor();
  assert.equal(await told(page, 'a'), 'Writing…');
  await shot('4-writing');
  assert.deepEqual(await page.locator('.pane[data-id="a"]').boundingBox(), body, 'nothing on the card moved');
  await say(job, { text: 'and all the harbour bells are ringing.' }, { done: true, tokens: { in: 1, out: 1 } });
  await a.waitFor({ state: 'detached' });
  seen.push(...(await page.evaluate(() => window.said)));
  assert.deepEqual(
    seen.filter(Boolean),
    ['starting', 'thinking', 'writing'].slice(seen[0] === 'starting' ? 0 : 1),
    'it never goes back',
  );
  await tagOf(page, 'b').getByText('Starting').waitFor();
  await shot('5-next');
  await say(second, { error: 'It ran out of memory.' });
  await tagOf(page, 'b').getByText('Didn’t finish').waitFor();
  await shot('6-failed');
  assert.equal(jobs.length, 2);
  assert.deepEqual(errors, []);
});

test('A press that the server turns down leaves no tag', async (t) => {
  const { page, errors } = await boot(t, [{ id: 'a', app: 'ai', x: 0, y: 0, w: 480, h: 288 }]);
  await tab(page, 'one').click();
  await page.route('**/desk/api/ai/run', (r) => r.fulfill({ status: 409, json: { error: 'Not now.' } }));
  await run(page, 'a');
  await page.locator('.pane[data-id="a"] .card-said.bad').getByText('Not now.').waitFor();
  await tagOf(page, 'a').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
