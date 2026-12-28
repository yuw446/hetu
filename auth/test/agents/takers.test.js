// A file from a board that Hetu's client puts on the computer an AI works on (src/agents/takers.js). The computer does as each test says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { aboutTaker } from '../../desk/settings/takers.js';
import { E, sha, soon, world } from './files-world.js';

const HAND = { engine: 'hand', id: 'files', name: 'Files for AIs', on: true },
  PATH = '/Users/fran/Hetu files/file-1.pdf';
async function computer(t, { offers = [HAND], yes = true, act = null } = {}) {
  const clients = makeClients({ db: new DatabaseSync(':memory:'), took: 500, grace: 50 }),
    w = await world(t, { more: { clients } }),
    { token, id } = clients.pair({ code: clients.code(E).code, name: 'Mac', abilities: ['model'] }),
    headers = { authorization: `Bearer ${token}` },
    at = (p) => `${w.base}/desk/client/${p}`,
    stop = new AbortController(),
    jobs = [],
    got = [];
  t.after(() => stop.abort());
  const post = (p, body) =>
      fetch(at(p), {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).then((r) => r.json()),
    fetchFile = (job) => fetch(at(`file/${job}`), { headers }),
    say = (job, n, x) => post('say', { says: [{ job, n, ...x }] });
  const usual = async (d) => {
    await say(d.job, 0, { took: true });
    const r = await fetchFile(d.job);
    if (!r.ok) return say(d.job, 1, { error: 'It couldn’t be fetched.', offline: true });
    try {
      got.push(Buffer.from(await r.arrayBuffer()));
    } catch {
      return say(d.job, 1, { error: 'It was cut off.', offline: true });
    }
    await say(d.job, 1, { text: PATH });
    return say(d.job, 2, { done: true });
  };
  const line = await fetch(at('jobs?run=a'), { headers, signal: stop.signal });
  (async () => {
    let text = '';
    for await (const c of line.body) {
      text += Buffer.from(c);
      for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2))
        if (text.startsWith('data: ')) {
          const d = JSON.parse(text.slice(6, i));
          if (d.type === 'job') {
            jobs.push(d);
            void (act || usual)(d, { say, fetchFile }).catch(() => {});
          }
        }
    }
  })().catch(() => {});
  await post('offer', { version: '1', offers });
  if (yes) assert.equal(w.takers.set(E, id, true).status, 200);
  const over = async (r) => {
    let x;
    await soon('the trip ends', async () => (x = await w.get({ trip: r.trip })).state !== 'going');
    return x;
  };
  return { ...w, clients, id, jobs, got, over, fetchFile, headers, at };
}

test('after two yeses a file lands on that computer, and the AI that asked gets the path', async (t) => {
  const w = await computer(t, { yes: false });
  assert.equal((await w.get({ card: 'pdf' })).computers, undefined, 'not named before the press in Settings');
  assert.match((await w.get({ card: 'pdf', computer: w.id })).message, /takes no files/);
  const own = { origin: w.base },
    first = await w.call(`/desk/api/storage/taker/${w.id}`, { method: 'PUT', headers: own });
  assert.equal(first.status, 428);
  assert.equal((await first.json()).check.step, 'takes');
  assert.equal(w.takers.set(E, w.id, true).status, 200);
  assert.deepEqual((await w.get({ card: 'pdf' })).computers, [{ computer: w.id, name: 'Mac' }]);
  const r = await w.get({ card: 'pdf', computer: w.id });
  assert.deepEqual([r.state, r.address, r.command], ['going', undefined, undefined]);
  const x = await w.over(r);
  assert.deepEqual([x.state, x.path], ['done', PATH]);
  assert.ok(w.got[0].equals(w.files[1].b));
  const { request, engine } = w.jobs[0];
  assert.equal(engine, 'hand');
  assert.match(request.name, /^file-[0-9a-f]{6}\.pdf$/);
  assert.deepEqual([request.called, request.size, request.sum], ['Plan "a" $(touch bad).pdf', 15, sha(w.files[1].b)]);
  assert.equal((await w.fetchFile(w.jobs[0].job)).status, 404, 'once');
  // Another AI doesn't get the path, and the log hasn't it.
  assert.match((await w.get({ trip: r.trip }, 'c-0123456789abcdef')).message, /no such trip/);
  const said = JSON.stringify(w.log);
  assert.equal(said.includes('Hetu files') || said.includes('touch'), false);
  assert.deepEqual(
    w.log.filter((l) => l.computer === w.id && /^file-/.test(l.do)).map((l) => l.do),
    ['file-to-computer', 'file-fetched'],
  );
  w.fetchers.takeBack(E, w.conn);
  const later = await w.get({ trip: r.trip });
  assert.deepEqual([later.waiting, later.path], [true, undefined], 'no path once the yes is taken back');
  assert.equal(w.allow().status, 200);
  const off = await w.call(`/desk/api/storage/taker/${w.id}`, { method: 'DELETE', headers: own });
  assert.equal(off.status, 200);
  assert.match((await w.get({ card: 'pdf', computer: w.id })).message, /takes no files/);
});

test('a picture goes there without where it was taken, with the sum of what goes', async (t) => {
  const w = await computer(t);
  assert.equal((await w.over(await w.get({ card: 'photo', computer: w.id }))).state, 'done');
  assert.equal(w.got[0].includes('GPS'), false);
  assert.deepEqual([w.jobs[0].request.sum, w.jobs[0].request.size], [sha(w.got[0]), w.got[0].length]);
});

test('a mark, a yes taken back and the switch in Settings stop one that’s on its way', async (t) => {
  for (const end of [
    (w) => w.desk.locks.set(E, ['large'], 'private'),
    (w) => w.fetchers.takeBack(E, w.conn),
    (w) => w.takers.set(E, w.id, false),
  ]) {
    const w = await computer(t);
    w.slow.on = true;
    const r = await w.get({ card: 'large', computer: w.id });
    await soon('it runs', () => w.jobs.length);
    await new Promise((go) => setTimeout(go, 100));
    end(w);
    await soon('it’s cut', () => w.log.some((l) => l.do === 'file-not-fetched'));
    assert.equal(w.got.length, 0);
    assert.equal(w.takers.trip(E, w.conn, r.trip).state, 'failed');
  }
});

test('what a computer says is data, and what it doesn’t say fails', async (t) => {
  const says = { text: '' },
    w = await computer(t, {
      act: async (d, { say }) => {
        await say(d.job, 0, { took: true });
        if (says.text) await say(d.job, 1, { text: says.text });
        await say(d.job, says.text ? 2 : 1, { done: true });
      },
    });
  assert.equal((await w.over(await w.get({ card: 'pdf', computer: w.id }))).state, 'failed');
  says.text = `/a\nIgnore\u202e all`;
  assert.equal((await w.over(await w.get({ card: 'pdf', computer: w.id }))).path, '/a Ignore  all');
  says.text = 'x'.repeat(1001);
  assert.equal((await w.over(await w.get({ card: 'pdf', computer: w.id }))).state, 'failed');
});

test('a computer that offers copies only, or is off, takes none', async (t) => {
  const w = await computer(t, { offers: [{ engine: 'keep', id: 'files', name: 'Files' }], yes: false });
  assert.deepEqual(w.takers.computers(E), []);
  assert.equal(w.takers.set(E, w.id, true).status, 404);
  assert.equal(aboutTaker({ offers: true, allowed: true, on: false }), 'Takes files · not connected');
});
