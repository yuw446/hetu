// Make on a Picture card, again: pressed while the cards after it are still at work, with a pretend PC that makes the pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { tab, until } from './use.js';

const model = 'pc-00000001/klein',
  paint = (id, x) => ({ id, app: 'paint', who: 'client', model, x, y: 0, w: 336, h: 376 });
const FILM = {
  panes: [paint('p1', 0), paint('p2', 420)],
  cables: [{ from: 'p1', out: 'image', to: 'p2', in: 'image' }],
};
const shots = process.env.SHOTS;

test('Make goes again while the card after it is still at work', async (t) => {
  const token = 'hetu_pc_made-up-for-a-test-made-up-for-a-test-0000001';
  let base;
  const d = await openDesk(t, [['film', 'Film', FILM]], {
    env: (b) => ((base = b), { ANTHROPIC_API_KEY: 'not-a-key' }),
    seed: (db) => {
      makeClients({ db });
      db.prepare(
        "INSERT INTO desk_computers (id, email, name, token, system, version, may, added_at) VALUES ('pc-00000001', ?, 'Not', ?, 'Windows', '0.15.0', '[\"model\"]', 1)",
      ).run(ME, crypto.createHash('sha256').update(token).digest('hex'));
    },
  });
  const { page, errors } = d,
    headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    post = (at, body) => fetch(`${base}/desk/client/${at}`, { method: 'POST', headers, body: JSON.stringify(body) });

  // The PC: it's told of its jobs, and each picture is done when the test says so.
  const line = new AbortController(),
    jobs = [];
  t.after(() => line.abort());
  const wire = await fetch(`${base}/desk/client/jobs?run=r1`, { headers, signal: line.signal });
  (async () => {
    let text = '';
    for await (const x of wire.body.pipeThrough(new TextDecoderStream())) {
      const parts = (text + x).split('\n\n');
      text = parts.pop();
      for (const p of parts) if (p.startsWith('data: ')) jobs.push(JSON.parse(p.slice(6)));
    }
  })().catch(() => {});
  await post('offer', {
    offers: [{ id: 'klein', engine: 'picture', name: 'FLUX.2 klein 4B', on: true, joins: 6 }],
    version: '0.15.0',
  });
  await page.reload();
  await tab(page, 'film').click();
  const asked = () => jobs.filter((j) => j.type === 'job'),
    job = (n) =>
      until(
        `picture ${n} is asked for`,
        async () => asked()[n - 1],
        (j) => j,
      );
  const made = async (j, colour) => {
    const text = await page.evaluate((c) => {
      const y = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }),
        g = y.getContext('2d');
      g.fillStyle = c;
      g.fillRect(0, 0, 256, 256);
      return y.toDataURL('image/jpeg').split(',')[1];
    }, colour);
    assert.equal((await post('say', { says: [{ job: j.job, n: 0, text, done: true }] })).status, 200);
  };
  const go = (id) => page.locator(`[data-id="${id}"] .paint-go`),
    says = (id, word) =>
      until(
        `${id} says ${word}`,
        () => go(id).textContent(),
        (s) => s === word,
      );
  for (const [id, words] of [
    ['p1', 'A face'],
    ['p2', 'The same, standing'],
  ]) {
    await page.locator(`[data-id="${id}"] .ai-ask`).fill(words);
    await page.waitForTimeout(900);
  }
  await go('p1').click();
  await made(await job(1), '#c33');
  const second = await job(2);
  await says('p1', 'Make');
  await says('p2', 'Stop');

  await go('p1').click();
  const third = await job(3);
  assert.match(third.request.prompt, /A face/);
  await says('p1', 'Stop');
  if (shots) await page.screenshot({ path: `${shots}/both.png` });
  await made(third, '#36c');
  await says('p1', 'Make');
  await made(second, '#a55');
  await made(await job(4), '#58a');
  await says('p2', 'Make');
  if (shots) await page.screenshot({ path: `${shots}/done.png` });
  assert.equal(asked().length, 4);
  assert.deepEqual(errors, []);
});
