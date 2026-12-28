// Whether a Hetu client keeps to client/CONTRACT.md, seen from the outside: it's run as a program, by its commands. HETU_CLIENT names
// another one to check in place of the Node one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { makeClients } from '../../src/system/clients.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const CLIENT = process.env.HETU_CLIENT
  ? [process.env.HETU_CLIENT]
  : [process.execPath, fileURLToPath(new URL('../../client/index.js', import.meta.url))];
const E = 'fran@example.com',
  ASK = { system: 'Be brief.', messages: [{ role: 'user', content: 'Hi' }], maxTokens: 50 };
const until = async (f, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail(`it never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const listen = async (t, handler) => {
  const s = http.createServer(handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return { server: s, url: `http://127.0.0.1:${s.address().port}` };
};
const read = async (req) => {
  let body = '';
  for await (const c of req) body += c;
  return body;
};

/** A program on this computer: its commands, each { code, out }, and start(), which goes on. */
function computer(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-')),
    env = { ...process.env, HETU_CLIENT_HOME: home, NO_PROXY: '*', no_proxy: '*' };
  const go = (args) => {
    const p = spawn(CLIENT[0], [...CLIENT.slice(1), ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }),
      it = { p, out: '' };
    p.stdout.on('data', (d) => {
      it.out += d;
    });
    p.stderr.on('data', (d) => {
      it.out += d;
    });
    it.over = new Promise((r) => p.on('close', (code) => r({ code, out: it.out })));
    t.after(() => p.kill('SIGKILL'));
    return it;
  };
  return {
    home,
    run: (...args) => go(args).over,
    start: () => go(['start']),
    file: () => path.join(home, 'client.json'),
  };
}
/** A program that runs models. */
async function models(t, { pieces = ['Hel', 'lo', ' 你好'], hold = null } = {}) {
  const asked = [],
    m = { asked, hungUp: 0 };
  return Object.assign(
    m,
    await listen(t, async (req, res) => {
      const body = await read(req);
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('{"data":[{"id":"small:1b"},{"id":"other:1b"}]}');
      }
      if (req.url !== '/v1/chat/completions') {
        res.writeHead(404);
        return res.end('{}');
      }
      asked.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.on('close', () => {
        if (!res.writableEnded) m.hungUp++;
      });
      const d = (x) => res.write(`data: ${JSON.stringify(x)}\n\n`);
      for (const p of pieces) {
        d({ choices: [{ delta: { content: p } }] });
        if (hold) await hold;
      }
      d({ choices: [{ delta: {}, finish_reason: 'stop' }] });
      d({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } });
      res.end('data: [DONE]\n\n');
    }),
  );
}
/** Hetu itself, with a computer that shares one model and is running. */
async function boot(t, model) {
  const box = {},
    clients = Object.fromEntries(
      ['code', 'pair', 'from', 'open', 'offer', 'say'].map((k) => [k, (...a) => box.c[k](...a)]),
    );
  const site = await bootAuth(t, { clients, env: OPEN_ENV }),
    c = (box.c = makeClients({ db: site.db, grace: 6000 })),
    pc = computer(t);
  const ok = async (...args) => {
    const r = await pc.run(...args);
    assert.equal(r.code, 0, r.out);
    return r;
  };
  await ok('pair', c.code(E).code, '--at', site.base);
  await ok('place', model.url);
  await ok('share', 'small:1b');
  const on = pc.start(),
    id = (await until(() => c.list(E).find((m) => m.on), 'the model is offered')).id;
  return { site, c, pc, on, id, ok };
}
/** A Hetu that does as the test says: down(what) sends a line, says is all it heard, refuse makes the next posts fail. */
async function hostile(t, model) {
  const h = { says: [], posts: [], paths: [], refuse: 0, offers: null };
  let line = null;
  const s = await listen(t, async (req, res) => {
    const p = req.url.split('?')[0],
      body = req.method === 'POST' ? await read(req) : '',
      send = (d, status = 200) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(d));
      };
    h.paths.push(p);
    if (p === '/desk/client/pair') {
      h.paired = JSON.parse(body);
      return send({ id: 'pc-1', name: 'Mac\u001b[31m', token: `hetu_pc_${'a'.repeat(43)}` });
    }
    if (p === '/desk/client/jobs') {
      h.auth = req.headers.authorization;
      line = res;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return h.down({ type: 'hello', contract: 1, name: 'Mac', latest: '0.0.0', more: 1 });
    }
    if (p === '/desk/client/offer') {
      h.offers = JSON.parse(body).offers;
      return send({});
    }
    if (p === '/desk/client/say') {
      h.posts.push(body);
      if (h.refuse > 0) {
        h.refuse--;
        return send({}, 502);
      }
      h.says.push(...JSON.parse(body).says);
      return send({ gone: [] });
    }
    send({}, 404);
  });
  h.down = (what) => line.write(`data: ${JSON.stringify(what)}\n\n`);
  h.end = (job) => until(() => h.says.find((x) => x.job === job && (x.done || x.error)), `an end to ${job}`);
  h.url = s.url;
  h.pc = computer(t);
  h.pair = await h.pc.run('pair', 'ABCD-EFGH', '--at', s.url);
  assert.equal(h.pair.code, 0, h.pair.out);
  for (const args of [
    ['place', model.url],
    ['share', 'small:1b'],
  ]) {
    const r = await h.pc.run(...args);
    assert.equal(r.code, 0, r.out);
  }
  h.on = h.pc.start();
  await until(() => h.offers, 'an offer');
  return h;
}
const opts = { concurrency: 4 };

test('the client keeps to its contract', opts, async (all) => {
  const parts = [];
  const part = (name, f) => parts.push(all.test(name, f));

  part('it pairs once, answers whole and in order, in posts that fit', async (t) => {
    const long = '河图 "quoted"\n'.repeat(12_000),
      model = await models(t, { pieces: long.match(/[^]{1,997}/g) }),
      b = await boot(t, model),
      heard = [];
    const r = await b.c.ask(E, b.id, ASK, { onText: (p) => heard.push(p) });
    assert.equal(r.text, long);
    assert.equal(heard.join(''), long);
    assert.deepEqual(r.tokens, { in: 7, out: 3 });
    assert.equal(r.cut, false);
    assert.deepEqual(
      [model.asked[0].model, model.asked[0].max_tokens, model.asked[0].messages],
      [
        'small:1b',
        50,
        [
          { role: 'system', content: 'Be brief.' },
          { role: 'user', content: 'Hi' },
        ],
      ],
    );
    assert.notEqual((await b.pc.run('pair', b.c.code(E).code, '--at', b.site.base)).code, 0, 'already paired');
    if (process.platform !== 'win32')
      assert.equal(fs.statSync(b.pc.file()).mode & 0o077, 0, 'nobody else can read the token');
  });
  part('one at a time, and stopping a card hangs up on the model', async (t) => {
    const model = await models(t, { hold: new Promise(() => {}) }),
      b = await boot(t, model),
      stop = new AbortController();
    const one = b.c.ask(E, b.id, ASK, { signal: stop.signal }),
      two = b.c.ask(E, b.id, ASK, { signal: AbortSignal.timeout(6000) });
    two.catch(() => {});
    await until(() => model.asked.length, 'the model is asked');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(model.asked.length, 1);
    stop.abort();
    await assert.rejects(one, /Stopped/);
    await until(() => model.hungUp, 'it hangs up');
    await until(() => model.asked.length === 2, 'the next one’s turn');
    await assert.rejects(two);
  });
  part('a dropped line comes back, and the answer under way is neither lost nor doubled', async (t) => {
    let go;
    const model = await models(t, {
        hold: new Promise((r) => {
          go = r;
        }),
      }),
      b = await boot(t, model),
      answer = b.c.ask(E, b.id, ASK);
    await until(() => model.asked.length, 'the model is asked');
    b.site.app.closeAllConnections();
    await until(() => !b.c.list(E)[0].on, 'the line is gone');
    await until(() => b.c.list(E)[0].on, 'the line is back');
    go();
    assert.equal((await answer).text, 'Hello 你好');
    assert.equal(model.asked.length, 1);
  });
  part('unsharing counts while it runs; removed or replaced, it ends', async (t) => {
    const b = await boot(t, await models(t));
    const which = await b.pc.run('share');
    assert.notEqual(which.code, 0, 'two models: say which');
    assert.match(which.out, /share small:1b[^]*share other:1b/);
    await b.ok('unshare', 'small:1b');
    await until(() => !b.c.list(E).length, 'nothing is offered');
    const second = b.pc.start();
    assert.equal((await b.on.over).code, 0, 'replaced');
    await until(() => b.c.computers(E)[0].on, 'the second one is connected');
    b.c.remove(E, b.c.computers(E)[0].id);
    assert.notEqual((await second.over).code, 0, 'removed');
    assert.notEqual((await b.pc.start().over).code, 0, 'its token no longer works');
    await b.ok('forget');
    assert.equal(fs.existsSync(b.pc.file()), false);
  });
  part('a hostile Hetu gets nothing that wasn’t shared', async (t) => {
    const model = await models(t),
      h = await hostile(t, model),
      chat = (content) => ({ messages: [{ role: 'user', content }] });
    assert.ok(h.paired.abilities.includes('model'));
    assert.equal(h.paired.contract, 1);
    assert.match(h.auth, /^Bearer hetu_pc_a+$/);
    assert.ok(!h.pair.out.includes('\u001b'), 'text from Hetu can’t steer the terminal');
    assert.ok(!h.pair.out.includes('hetu_pc_'), 'the token isn’t shown');
    assert.deepEqual(
      h.offers.map((o) => [o.engine, o.id, o.on]),
      [['model', 'small:1b', true]],
    );
    const trap = await listen(t, (req, res) => {
      trap.hit = true;
      res.end();
    });
    h.down({ type: 'nonsense', job: 'z' });
    const bad = {
      shell: { engine: 'shell', id: 'small:1b', request: chat('ls') },
      proto: { engine: '__proto__', id: 'small:1b', request: chat('x') },
      other: { engine: 'model', id: 'other:1b', request: chat('x') },
      address: {
        engine: 'model',
        id: 'small:1b',
        place: trap.url,
        request: { ...chat([{ type: 'image_url', image_url: { url: `${trap.url}/x.jpg` } }]) },
      },
      file: {
        engine: 'model',
        id: 'small:1b',
        request: chat([{ type: 'image_url', image_url: { url: 'file:///etc/passwd' } }]),
      },
      tool: { engine: 'model', id: 'small:1b', request: { messages: [{ role: 'tool', content: 'x' }] } },
      empty: { engine: 'model', id: 'small:1b' },
    };
    for (const [job, d] of Object.entries(bad)) h.down({ type: 'job', job, ...d });
    for (const job of Object.keys(bad)) assert.ok((await h.end(job)).error, job);
    assert.equal(model.asked.length, 0, 'no model was asked');
    assert.equal(trap.hit, undefined);
    h.down({
      type: 'job',
      job: 'good',
      engine: 'model',
      id: 'small:1b',
      place: trap.url,
      model: 'other:1b',
      request: { ...chat('Hi'), tools: [1], model: 'other:1b' },
    });
    assert.ok((await h.end('good')).done);
    assert.deepEqual(
      Object.keys(model.asked[0]).filter((k) => !['model', 'messages', 'stream', 'stream_options'].includes(k)),
      [],
    );
    assert.equal(model.asked[0].model, 'small:1b');
    assert.ok(h.paths.every((p) => p.startsWith('/desk/client/')));
  });
  part('a post that failed is sent again with the same numbers', async (t) => {
    const h = await hostile(t, await models(t));
    h.refuse = 1;
    h.down({ type: 'job', job: 'a', engine: 'model', id: 'small:1b', request: { messages: ASK.messages } });
    await h.end('a');
    assert.equal(h.posts[0], h.posts[1]);
    const a = h.says.filter((x) => x.job === 'a');
    assert.equal(a[0].took, true);
    assert.deepEqual(
      a.map((x) => x.n),
      a.map((_, i) => i),
    );
    assert.equal(a.map((x) => x.text || '').join(''), 'Hello 你好');
  });
  part('it won’t follow Hetu elsewhere, or talk to it in the open', async (t) => {
    const trap = await listen(t, (req, res) => {
        trap.hit = true;
        res.end('{}');
      }),
      moved = await listen(t, (req, res) => {
        res.writeHead(307, { location: `${trap.url}${req.url}` });
        res.end();
      }),
      pc = computer(t);
    assert.notEqual((await pc.run('pair', 'ABCD-EFGH', '--at', moved.url)).code, 0);
    assert.equal(trap.hit, undefined);
    assert.notEqual((await pc.run('pair', 'ABCD-EFGH', '--at', 'http://hetu.example.com')).code, 0);
    assert.notEqual((await pc.run('start')).code, 0, 'not paired');
    assert.notEqual((await pc.run('nonsense')).code, 0);
  });
  part('too far apart in version, pairing fails in words and leaves nothing behind', async (t) => {
    const clients = makeClients({ db: new DatabaseSync(':memory:') }),
      { code } = clients.code(E);
    // The next Hetu, as an older client meets it: the real answer to a contract that this server doesn't know.
    const next = await listen(t, async (req, res) => {
      const { status, ...rest } = clients.pair({ ...JSON.parse(await read(req)), contract: 2 });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(rest));
    });
    const pc = computer(t),
      r = await pc.run('pair', code, '--at', next.url);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /too far apart in version/);
    assert.equal(fs.existsSync(pc.file()), false);
    assert.equal(clients.pair({ code, contract: 1 }).status, 200, 'the code still works for a client that fits');
  });
  await Promise.all(parts);
});
