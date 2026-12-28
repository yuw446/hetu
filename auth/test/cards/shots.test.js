import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeShots, costOf, estimate, rangeOf, MODEL } from '../../src/cards/shots.js';
import { makeCopies } from '../../src/boards/copies.js';
import { makeMoves } from '../../src/boards/moves.js';
import { readSpilling } from '../../src/cards/spill.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { STEPS, nextInLine, portsOf, refusal, setOff } from '../../desk/cords/patch.js';

const E = 'fran@example.com',
  KEY = 'the-key-itself';
const jpeg = (n = 0, w = 640, h = 360) => {
  const b = Buffer.alloc(200 + n, n);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255]);
  return b;
};
const clip = (size = 400_000) => {
  const b = crypto.randomBytes(size);
  b.write('ftypisom', 4, 'latin1');
  return b;
};
const folder = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const whole = async (body) => {
  if (!body) return '';
  if (typeof body === 'string') return body;
  const all = [];
  for await (const x of body) all.push(x);
  return Buffer.concat(all).toString();
};
const USED = { total_input_tokens: 1000, total_output_tokens: 35000 };
const done = (video) => ({
  id: 'v1_job',
  status: 'completed',
  steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', ...video }] }],
  usage: USED,
});
const uri = 'https://generativelanguage.googleapis.com/v1beta/files/abc123:download?alt=media';

/** Hetu with Video cards a, b and c, and a pretend Google: google(method, path, body, n) answers each request. */
function boot(t, google, more = {}) {
  const db = more.db || new DatabaseSync(':memory:'),
    dir = more.dir || folder(t),
    desk = makeDesk({ db }),
    sent = [],
    spent = [],
    counted = [];
  if (!more.db) {
    const [b] = desk.list(E);
    assert.equal(
      desk.put(E, 'desk', {
        name: 'Desk',
        version: b.version,
        layout: {
          panes: ['a', 'b', 'c'].map((id, i) => ({ id, app: 'shot', x: i * 500, y: 0, w: 480, h: 400 })),
          cables: [],
        },
      }).status,
      200,
    );
  }
  const shots = makeShots({
    db,
    dir,
    desk,
    every: 1,
    keyFor: () => KEY,
    spent: (...a) => spent.push(a),
    counted: (...a) => counted.push(a),
    fetchImpl: async (url, o) => {
      const u = new URL(url),
        text = await whole(o.body),
        x = {
          method: o.method || 'GET',
          host: u.host,
          path: u.pathname + u.search,
          headers: o.headers || {},
          body: text && JSON.parse(text),
        };
      if (text && o.headers['content-length'])
        assert.equal(o.headers['content-length'], String(Buffer.byteLength(text)));
      sent.push(x);
      return google(x.method, x.path, x.body, sent.length, o);
    },
    ...more,
  });
  const ready = (card = 'a', ask = 'A hand turns a dial') => assert.equal(shots.save(E, card, { ask }).status, 200);
  const last = (card = 'a') => shots.state(E, card).runs[0];
  const picture = (card, bytes, id = crypto.randomBytes(16).toString('hex')) =>
    shots.addRef(E, card, id, 0, bytes.length, bytes);
  return {
    db,
    dir,
    desk,
    shots,
    sent,
    spent,
    counted,
    ready,
    last,
    picture,
    posts: () => sent.filter((x) => x.method === 'POST' && x.path === '/v1beta/interactions'),
  };
}

test('a clip is asked for once, waited for, fetched and kept, with what it cost', async (t) => {
  const film = clip();
  let polls = 0;
  const g = boot(t, (m, p) =>
    m === 'POST'
      ? Response.json({ id: 'v1_job', status: 'in_progress' })
      : p.includes('/interactions/')
        ? Response.json(++polls < 3 ? { id: 'v1_job', status: 'in_progress' } : done({ uri }))
        : p.endsWith('/files/abc123')
          ? Response.json({ state: 'ACTIVE' })
          : p.includes(':download')
            ? new Response(null, { status: 302, headers: { location: 'https://storage.googleapis.com/x?sig=1' } })
            : new Response(film),
  );
  assert.equal(g.picture('a', jpeg(1)).done, true);
  g.picture('a', jpeg(2));
  g.ready('a', 'They <IMAGE_REF_0> turns the dial <IMAGE_REF_1>');
  assert.equal(g.shots.make(E, 'a').status, 200);
  assert.equal(g.shots.make(E, 'a').status, 409, 'one at a time');
  assert.ok(Math.abs(g.shots.state(E, 'a').spent - 0.42) < 1e-9, 'counts from the moment it’s asked for');
  await g.shots.quiet();
  assert.equal(g.posts().length, 1);
  const [{ body, headers }] = g.posts();
  assert.equal(headers['x-goog-api-key'], KEY);
  assert.deepEqual(
    [body.model, body.background, body.response_format, body.generation_config.video_config.task],
    [
      MODEL.id,
      true,
      { type: 'video', aspect_ratio: '16:9', resolution: '720p', duration: '6s', delivery: 'uri' },
      'reference_to_video',
    ],
  );
  assert.deepEqual(
    body.input.map((x) => x.data || x.text),
    [jpeg(1).toString('base64'), jpeg(2).toString('base64'), 'They <IMAGE_REF_0> turns the dial <IMAGE_REF_1>'],
  );
  const away = g.sent.find((x) => x.host === 'storage.googleapis.com');
  assert.equal(away.headers['x-goog-api-key'], undefined, 'the key goes nowhere else');
  const r = g.last(),
    s = g.shots.state(E, 'a');
  assert.deepEqual([r.state, r.size, r.refs, s.shown, s.runs.length], ['done', film.length, 2, r.id, 1]);
  assert.ok(Math.abs(r.cost - 0.4215) < 1e-9);
  assert.ok(Math.abs(s.spent - r.cost) < 1e-9);
  assert.deepEqual(fs.readFileSync(g.shots.file(E, r.id).path), film);
  assert.equal(g.shots.file('someone@example.com', r.id), null);
  assert.deepEqual([g.spent.length, g.counted.length, g.spent[0][2].uses[0].cost], [1, 1, r.cost]);
  assert.ok(!JSON.stringify(s).includes(KEY));
  assert.ok(!fs.readdirSync(g.dir).some((f) => /new|part/.test(f)));
});

test('a clip inside the answer goes to a file, not through memory, and background is dropped only when Google minds it', async (t) => {
  const film = clip(3_000_000);
  const g = boot(t, (m, p, b) =>
    b.background
      ? Response.json({ error: { message: 'background is not supported for this model' } }, { status: 400 })
      : new Response(
          JSON.stringify(done({ data: film.toString('base64') }))
            .replaceAll('=', '\\u003d')
            .replaceAll('/', '\\/'),
        ),
  );
  g.ready();
  g.shots.make(E, 'a');
  await g.shots.quiet();
  assert.equal(g.posts().length, 2);
  assert.deepEqual(fs.readFileSync(g.shots.file(E, g.last().id).path), film);
  assert.equal(fs.readdirSync(g.dir).length, 1);
  const far = boot(t, () =>
    Response.json({ error: { message: 'User location is not supported for the API use.' } }, { status: 400 }),
  );
  far.ready();
  far.shots.make(E, 'a');
  await far.shots.quiet();
  assert.match(JSON.stringify(far.shots.state(E, 'a')), /Google doesn’t serve the place .* Nothing was spent/);
  assert.equal(far.posts().length, 1);
  const no = boot(t, () => Response.json({ error: { message: 'Bad prompt' } }, { status: 400 }));
  no.ready();
  no.shots.make(E, 'a');
  await no.shots.quiet();
  assert.equal(no.posts().length, 1);
  assert.match(no.last().problem, /Bad prompt/);
  assert.equal(no.shots.state(E, 'a').spent, 0, 'turned away costs nothing');
});

test('when it isn’t clear whether Google has it, nothing asks again by itself', async (t) => {
  for (const how of [
    () => {
      throw new TypeError('fetch failed');
    },
    () => new Response('', { status: 503 }),
    () => new Response('{"id":'),
    () => new Response(''),
  ]) {
    const g = boot(t, how);
    g.ready();
    g.shots.make(E, 'a');
    await g.shots.quiet();
    const r = g.last();
    assert.deepEqual([g.posts().length, r.state, r.again], [1, 'unsure', undefined]);
    assert.match(r.problem, /may have cost/);
    assert.deepEqual([g.counted.length, g.counted[0][2].uses[0].cost], [1, 0.42]);
    assert.equal(g.shots.state(E, 'a').spent, 0.42);
    assert.equal(g.shots.again(E, 'a', r.id).status, 404);
  }
  const away = boot(t, () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  });
  away.ready();
  away.shots.make(E, 'a');
  await away.shots.quiet();
  assert.deepEqual([away.last().state, away.shots.state(E, 'a').spent], ['failed', 0]);
});

test('a restart goes on with the same clip, and one that got lost can be looked for without paying again', async (t) => {
  const film = clip();
  let up = false;
  const google = (m, p) =>
    m === 'POST'
      ? Response.json({ id: 'v1_job', status: 'in_progress' })
      : p.includes('/interactions/')
        ? Response.json(up ? done({ uri }) : { status: 'in_progress' })
        : p.includes(':download')
          ? new Response(up === 'broken' ? 'not a film, sorry' : film)
          : Response.json({ state: 'ACTIVE' });
  const g = boot(t, google, { patience: 30 });
  g.ready();
  g.shots.make(E, 'a');
  await g.shots.quiet();
  assert.deepEqual([g.last().state, g.last().again], ['unsure', true]);
  up = 'broken';
  assert.equal(g.shots.again(E, 'a', g.last().id).status, 200);
  await g.shots.quiet();
  assert.match(g.last().problem, /didn’t arrive/);
  // As if it had stopped in the middle, with another that Google never answered.
  up = true;
  g.db.exec("UPDATE desk_shot_runs SET state = 'working'");
  g.db.exec(
    "INSERT INTO desk_shot_runs SELECT 'x', email, 'b', at, ask, secs, shape, res, refs, 'asking', '', about, NULL, '', 0, 0, 0, '', 0, 0 FROM desk_shot_runs",
  );
  const h = boot(t, google, { db: g.db, dir: g.dir });
  h.shots.start();
  await h.shots.quiet();
  assert.deepEqual([h.last().state, h.last('b').state, h.posts().length, g.posts().length], ['done', 'unsure', 0, 1]);
  assert.deepEqual(
    [g.counted.length, h.counted.length],
    [1, 1],
    'each clip counts once, however often it’s looked for',
  );
});

test('the limit, the room, the key and the prompt are looked at before anything is asked', async (t) => {
  const film = clip(1000);
  let full = false;
  const g = boot(t, () => Response.json(done({ data: film.toString('base64') })), {
    noRoom: (_, n) => (full && n > 1e6 ? 'Your room is used up.' : ''),
  });
  assert.match(g.shots.make(E, 'a').error, /Write/);
  assert.equal(g.shots.make(E, 'nowhere').status, 404);
  g.ready('a', 'They <IMAGE_REF_0>');
  assert.match(g.shots.make(E, 'a').error, /isn’t here/);
  g.picture('a', jpeg());
  g.ready('a', '<IMAGE_REF_0> and <IMAGE_REF_10>');
  assert.match(g.shots.make(E, 'a').error, /isn’t here/);
  g.picture('a', jpeg(1));
  g.ready('a', 'They <IMAGE_REF_0>');
  assert.match(g.shots.make(E, 'a').error, /name each/);
  g.shots.dropRef(E, 'a', g.shots.state(E, 'a').refs[1].id);
  g.shots.save(E, 'a', { ask: 'x, one picture needs no tag', secs: 15 }); // $1.05 each, of $2; it came to $0.42
  assert.equal(g.shots.setLimit(E, 1).limit, 1);
  assert.match(g.shots.make(E, 'a').error, /\$1\.05.*\$1\.00/);
  assert.equal(g.posts().length, 0);
  assert.equal(g.shots.setLimit(E, 1000).status, 400);
  g.shots.setLimit(E, 2);
  g.shots.make(E, 'a');
  await g.shots.quiet();
  assert.equal(g.last().state, 'done');
  const first = g.last().id;
  assert.equal(g.shots.remove(E, 'a', first).status, 200);
  assert.equal(g.shots.file(E, first), null);
  assert.ok(g.shots.state(E, 'a').spent > 0.4, 'deleting one doesn’t give the money back');
  assert.deepEqual([g.shots.state(E, 'a').runs.length, g.shots.state(E, 'a').shown], [0, '']);
  full = true;
  g.shots.setLimit(E, 9);
  const before = g.posts().length;
  assert.match(g.shots.make(E, 'a').error, /used up/);
  assert.equal(g.posts().length, before, 'nothing was asked, so nothing was paid');
  const shut = boot(
    t,
    () => {
      throw new Error('asked');
    },
    { whyNot: () => 'Plug a key in.' },
  );
  shut.ready();
  assert.equal(shut.shots.make(E, 'a').error, 'Plug a key in.');
  const none = boot(
    t,
    () => {
      throw new Error('asked');
    },
    { keyFor: () => '' },
  );
  none.ready();
  assert.match(none.shots.make(E, 'a').error, /needs your Google/);
  assert.equal(none.sent.length, 0);
  const mute = boot(
    t,
    () => {
      throw new Error('asked');
    },
    {
      keyFor: () => {
        throw new Error('no trail');
      },
    },
  );
  mute.ready();
  assert.equal(mute.shots.make(E, 'a').status, 503);
  assert.equal(mute.sent.length, 0);
});

test('one that comes to nothing says so, and only a film is kept', async (t) => {
  const g = boot(t, () => Response.json({ id: 'v1_job', status: 'failed', error: { message: 'Blocked for safety' } }));
  g.ready();
  g.shots.make(E, 'a');
  await g.shots.quiet();
  assert.deepEqual([g.last().state, g.last().cost], ['failed', null]);
  assert.match(g.last().problem, /Blocked for safety/);
  assert.equal(g.shots.state(E, 'a').spent, 0.42);
  const bad = boot(t, (m) =>
    m === 'POST' ? Response.json(done({ uri: 'https://evil.example/files' })) : Response.json({}),
  );
  bad.ready();
  bad.shots.make(E, 'a');
  await bad.shots.quiet();
  assert.equal(bad.last().state, 'unsure');
  assert.ok(bad.sent.every((x) => x.host === 'generativelanguage.googleapis.com'));
  const off = boot(t, (m, p) =>
    m === 'POST'
      ? Response.json(done({ uri }))
      : p.includes(':download')
        ? new Response(null, { status: 302, headers: { location: 'https://googleapis.com.evil.example/x' } })
        : Response.json({ state: 'ACTIVE' }),
  );
  off.ready();
  off.shots.make(E, 'a');
  await off.shots.quiet();
  assert.equal(off.last().state, 'unsure');
  assert.ok(off.sent.every((x) => x.host === 'generativelanguage.googleapis.com'));
});

test('Stop ends the wait and tells Google, and what it may have cost stays counted', async (t) => {
  const g = boot(t, (m, p) =>
    Response.json({ id: 'v1_job', status: p.endsWith('/cancel') ? 'cancelled' : 'in_progress' }),
  );
  g.ready();
  g.shots.make(E, 'a');
  while (g.last().state !== 'working') await new Promise((r) => setTimeout(r, 1));
  await g.shots.stop(E, 'a');
  assert.deepEqual([g.last().state, g.last().again], ['unsure', true]);
  assert.ok(g.sent.at(-1).path.endsWith('/v1_job/cancel'));
  assert.equal(g.shots.state(E, 'a').spent, 0.42);
  assert.equal(g.counted.length, 1);
});

test('pictures come in pieces, in order, and only pictures are taken', (t) => {
  const g = boot(t, () => {}),
    id = 'a'.repeat(32),
    all = jpeg(7),
    put = (from, to, card = 'a', who = E) => g.shots.addRef(who, card, id, from, all.length, all.subarray(from, to));
  assert.equal(put(50, 60).status, 409);
  assert.equal(put(0, 100).size, 100);
  assert.equal(put(0, 100).size, 100, 'sent twice');
  assert.equal(put(100, 150, 'a', 'x@example.com').status, 409);
  assert.equal(put(100, 207).done, true);
  assert.deepEqual(g.shots.state(E, 'a').refs, [{ id, size: 207 }]);
  assert.deepEqual(fs.readFileSync(g.shots.file(E, id).path), all);
  assert.equal(g.shots.addRef(E, 'a', '../../x', 0, 10, Buffer.alloc(10)).status, 400);
  assert.equal(g.shots.addRef(E, 'a', 'b'.repeat(32), 0, 5e6, Buffer.alloc(10)).status, 413);
  assert.equal(g.picture('a', Buffer.from('<svg>'.padEnd(200))).status, 415);
  assert.equal(g.picture('a', jpeg(1, 9000, 10)).status, 415);
  for (let i = 1; i < 6; i++) assert.equal(g.picture('a', jpeg(i)).status, 200);
  assert.equal(g.picture('a', jpeg(6)).status, 409);
  assert.equal(g.shots.dropRef(E, 'b', id).status, 404);
  assert.equal(g.shots.dropRef(E, 'a', id).status, 200);
  assert.equal(fs.readdirSync(g.dir).length, 5);
});

test('a card that’s gone keeps its clips for a week, and while it’s among the board’s closed cards', async (t) => {
  let at = Date.now();
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), { now: () => at });
  g.picture('a', jpeg());
  g.ready('a', '<IMAGE_REF_0>');
  g.shots.make(E, 'a');
  await g.shots.quiet();
  const b = g.desk.list(E)[0];
  g.desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: { ...b.layout, panes: b.layout.panes.filter((p) => p.id !== 'a') },
  });
  at += 3 * 86400e3;
  g.shots.state(E, 'b');
  assert.equal(fs.readdirSync(g.dir).length, 2);
  at += 8 * 86400e3;
  g.shots.state(E, 'b');
  assert.equal(fs.readdirSync(g.dir).length, 2);
  g.desk.closed.forget(E, 'desk', ['a']);
  at += 86400e3;
  g.shots.state(E, 'b');
  assert.equal(fs.readdirSync(g.dir).length, 0);
});

test('the week starts when a card is first found missing, and starts over when it comes back', async (t) => {
  const D = 86400e3;
  let at = Date.now();
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), { now: () => at });
  g.ready();
  g.shots.make(E, 'a');
  await g.shots.quiet();
  const panes = g.desk.list(E)[0].layout.panes,
    put = (ids) => {
      const b = g.desk.list(E)[0];
      assert.equal(
        g.desk.put(E, 'desk', {
          name: 'Desk',
          version: b.version,
          layout: { ...b.layout, panes: panes.filter((p) => ids.includes(p.id)) },
        }).status,
        200,
      );
    };
  const kept = () => {
    g.shots.state(E, 'b');
    return fs.readdirSync(g.dir).length;
  };
  at += 9 * D;
  put(['b', 'c']);
  at += 60_000;
  assert.equal(kept(), 1, 'no Video card was opened for nine days before it went');
  at += 6 * D;
  assert.equal(kept(), 1);
  put(['a', 'b', 'c']);
  assert.equal(g.last().state, 'done');
  put(['b', 'c']); // back and gone again before the next sweep
  g.desk.closed.forget(E, 'desk', ['a']);
  at += 2 * D;
  assert.equal(kept(), 1);
  at += 6 * D;
  assert.equal(kept(), 1);
  at += 2 * D;
  assert.equal(kept(), 0);
});

test('an agent fills in a card it added, and only that', async (t) => {
  let at = Date.now();
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), {
      now: () => at,
      base: 'https://hetu.example',
    }),
    made = makeMade({ db: g.db, desk: g.desk, clips: () => g.shots });
  const use = (tool, a) => made.use(E, tool, a, 'claude', 'c1', 'Claude'),
    send = (to, n, bytes, from = 0, of = bytes.length) =>
      g.shots.sentIn(to.split('/').at(-1).split(' ')[0], n, from, of, bytes);
  const r = await use('board_add_card', {
    kind: 'video',
    prompt: 'They <IMAGE_REF_0> see him <IMAGE_REF_1>',
    seconds: 5,
    shape: 'tall',
    sharpness: '360p',
    pictures: 2,
  });
  assert.equal(r.status, 200, r.message);
  const card = r.card,
    { costs_about, send_pictures } = r.video[card],
    to = /shot-pictures\/[0-9a-f]{48}/.exec(send_pictures.to)[0];
  assert.match(costs_about, /^\$0\.1[12] for 5 seconds/);
  assert.ok(send_pictures.to.startsWith('https://hetu.example/shot-pictures/'));
  let s = g.shots.state(E, card);
  assert.deepEqual(
    [s.ask, s.secs, s.shape, s.res, s.waits, s.byAgent],
    ['They <IMAGE_REF_0> see him <IMAGE_REF_1>', 5, '9:16', '360p', 2, true],
  );
  assert.equal(g.desk.list(E)[0].layout.panes.find((p) => p.id === card).title, 'They see him');
  const one = jpeg(3);
  assert.equal(send(to, 1, one).status, 409, 'in order');
  assert.equal(send(to, 0, Buffer.from('<svg>'.padEnd(200))).status, 415);
  assert.equal(send(to, 0, one.subarray(0, 100), 0, one.length).left, 2);
  assert.equal(send(to, 0, one.subarray(100), 100, one.length).left, 1);
  assert.equal(send(to, 1, jpeg(4)).left, 0);
  assert.equal(send(to, 1, jpeg(4)).status, 404, 'closed once they’re all here');
  s = g.shots.state(E, card);
  assert.deepEqual([s.refs.length, s.waits, g.sent.length], [2, undefined, 0], 'and nothing was asked of Google');
  assert.ok(g.shots.stamp(E));
  // What's pressed is what was seen.
  const seen = () => {
      const x = g.shots.state(E, card);
      return { ask: x.ask, secs: x.secs, shape: x.shape, res: x.res, refs: x.refs.map((y) => y.id) };
    },
    was = seen();
  const next = await use('board_set_card', { card, seconds: 15, sharpness: '1080p' });
  assert.equal(next.status, 200, next.message);
  assert.match(g.shots.make(E, card, was).error, /changed just before/);
  assert.match(g.shots.make(E, card, {}).error, /changed just before/);
  assert.equal(g.posts().length, 0);
  assert.equal(
    (await use('board_set_card', { card, seconds: 5, prompt: 'Rain on <IMAGE_REF_0>', pictures: 1 })).prompt_before,
    was.ask,
  );
  assert.equal(g.shots.state(E, card).refs.length, 0, 'the ones it sent before make room');
  assert.equal(g.shots.state(E, card).waits, 1);
  at += 31 * 60_000;
  assert.equal(g.shots.state(E, card).waits, undefined, 'the address is shut after half an hour');
  assert.equal((await use('board_set_card', { card, frames: true })).status, 200);
  assert.equal(g.shots.state(E, card).frames, true);
  assert.equal((await use('board_set_card', { card, frames: 'yes' })).status, 400);
  await use('board_set_card', { card, frames: false });
  // Their cards and their pictures stay theirs, and so do the limit and the clips.
  g.ready('a', 'Mine');
  assert.match((await use('board_set_card', { card: 'a', prompt: 'x' })).message, /only Fran changes/);
  assert.equal(g.shots.state(E, 'a').ask, 'Mine');
  g.picture(card, jpeg(5));
  assert.match((await use('board_set_card', { card, pictures: 1 })).message, /Fran put pictures/);
  for (const a of [
    { limit: 50 },
    { seconds: 16 },
    { seconds: 2.5 },
    { shape: 'square' },
    { sharpness: '4k' },
    { pictures: 7 },
    { prompt: ' ' },
    {},
  ])
    assert.equal((await use('board_set_card', { card, ...a })).status, 400, JSON.stringify(a));
  assert.equal((await use('board_add_card', { kind: 'video' })).status, 400);
  const b = await use('board_make', {
    name: 'Shots',
    cards: [
      { key: 'one', kind: 'video', prompt: 'Snow', pictures: 1 },
      { key: 'two', kind: 'video', prompt: 'Rain' },
    ],
  });
  assert.equal(b.status, 200, b.message);
  assert.deepEqual([!!b.video[b.cards.one].send_pictures, !!b.video[b.cards.two].send_pictures], [true, false]);
  assert.equal(g.posts().length, 0);
  assert.equal(g.shots.make(E, card, seen()).status, 200);
  await g.shots.quiet();
  assert.equal(g.posts().length, 1);
});

test('an agent’s Video card is Fran’s alone once it leads to real lamps', async (t) => {
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), {
      base: 'https://hetu.example',
    }),
    made = makeMade({ db: g.db, desk: g.desk, clips: () => g.shots });
  const use = (tool, a) => made.use(E, tool, a, 'claude', 'c1', 'Claude'),
    r = await use('board_add_card', { kind: 'video', prompt: 'Slow waves', pictures: 1 });
  assert.equal(r.status, 200, r.message);
  const token = /shot-pictures\/([0-9a-f]{48})/.exec(r.video[r.card].send_pictures.to)[1],
    b = g.desk.list(E)[0],
    one = jpeg(3);
  b.layout.panes.push({ id: 'c-l', app: 'lights', x: 0, y: 900, w: 288, h: 240 });
  b.layout.cables.push({ from: r.card, out: 'video', to: 'c-l', in: 'video' });
  assert.equal(g.desk.put(E, b.id, b).board.layout.cables.length, 1);
  assert.equal((await use('board_set_card', { card: r.card, seconds: 5 })).status, 200, 'a pretend room');
  g.desk.lamps(() => new Set(['c-l']));
  const was = JSON.stringify(g.shots.state(E, r.card));
  for (const a of [{ prompt: 'Slow waves, then a strobe' }, { seconds: 6 }, { pictures: 1 }])
    assert.match((await use('board_set_card', { card: r.card, ...a })).message || '', /real lamps/, JSON.stringify(a));
  const sent = g.shots.sentIn(token, 0, 0, one.length, one);
  assert.equal(sent.status, 403);
  assert.match(sent.error, /real lamps/, 'nor through an address from before');
  assert.equal(JSON.stringify(g.shots.state(E, r.card)), was);
});

test('an agent makes a clip only with leave, within its amount and its time, and never the same one twice by accident', async (t) => {
  const A = 'c-0123456789abcdef',
    B = 'c-fedcba9876543210';
  let at = Date.now(),
    here = [
      { conn: A, name: 'Claude' },
      { conn: B, name: 'Other' },
      { conn: 'token', name: 'Many' },
    ],
    written = true;
  const said = [];
  const trail = {
    act: (x) => {
      if (!written) throw new Error('unwritten');
      said.push(x);
    },
    tell: (x) => said.push(x),
  };
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), {
      now: () => at,
      base: 'https://hetu.example',
      agents: () => here,
      trail,
    }),
    made = makeMade({ db: g.db, desk: g.desk, clips: () => g.shots });
  const { card } = await made.use(E, 'board_add_card', { kind: 'video', prompt: 'Rain', seconds: 5 }),
    press = (conn = A, a = {}) => g.shots.tool(E, 'video_make', { card, ...a }, conn),
    set = (a) => made.use(E, 'board_set_card', { card, ...a });
  const give = (more = {}) => g.shots.leave.give(E, { conn: A, most: 1, hours: 1, ...more }, { checked: 'x' }),
    made1 = () => g.posts().length;
  assert.match(press().message, /hasn’t given you leave/);
  for (const conn of [undefined, '', 'token']) assert.equal(press(conn).status, 403);
  assert.equal(made1(), 0);
  for (const b of [{ most: 0 }, { most: 101 }, { most: '1' }, { most: NaN }, { hours: 25 }, { hours: undefined }])
    assert.equal(give(b).status, 400, JSON.stringify(b));
  for (const conn of ['token', 'c-0000000000000000', undefined]) assert.equal(give({ conn }).status, 409);
  written = false;
  assert.throws(() => give());
  written = true;
  assert.equal(g.shots.state(E, card).leave, null, 'it’s written down first');
  assert.equal(give().status, 200);
  assert.deepEqual(
    [said.at(-1).do, said.at(-1).to, said.at(-1).dollars, said.at(-1).checked],
    ['clips-leave', A, 1, 'x'],
  );
  assert.equal(give({ conn: B }).status, 409, 'one at a time');
  assert.equal(press(B).status, 403, 'only the one it was given to');
  g.ready('a', 'Mine');
  assert.match(g.shots.tool(E, 'video_make', { card: 'a' }, A).message, /Fran put that/);
  assert.equal(g.shots.tool(E, 'video_get', { card: 'a' }, A).status, 403);
  assert.equal(g.shots.tool(E, 'video_make', { card: 'no' }, A).status, 404);
  written = false;
  assert.equal(press().status, 503);
  written = true;
  assert.equal(made1(), 0, 'nor is a clip made that isn’t written down');
  assert.equal(press().status, 200);
  assert.equal(said.at(-1).do, 'clip-by-agent');
  assert.match(press().message, /making one already/);
  await g.shots.quiet();
  assert.equal(made1(), 1);
  assert.match(press().message, /made already/);
  assert.equal(made1(), 1);
  assert.deepEqual([g.last(card).state, g.last(card).byAgent], ['done', true]);
  assert.ok(g.shots.state(E, card).leave.spent > 0.4);
  // The clip can be fetched, by its address and for half an hour.
  const got = g.shots.tool(E, 'video_get', { card }, B),
    token = got.download.from.split('/').at(-1);
  assert.equal(got.leave, undefined);
  assert.equal(got.clips[0].state, 'done');
  assert.equal(g.shots.taken(token).kind, 'video/mp4');
  assert.equal(g.shots.taken('0'.repeat(48)), null);
  at += 31 * 60_000;
  assert.equal(g.shots.taken(token), null);
  assert.equal(press(A, { again: true }).status, 200);
  await g.shots.quiet();
  assert.equal(made1(), 2);
  assert.match(press(A, { again: true }).message, /\$0\.1\d is left of the \$1\.00/);
  assert.equal(made1(), 2);
  await set({ pictures: 1 });
  assert.match(press().message, /waits for pictures/);
  await set({ pictures: 0 });
  // Its person's own limit holds too, and it ends with time, a pause, or their word.
  const again = (more) => {
    assert.equal(give(more).status, 200);
  };
  g.shots.leave.end(E);
  assert.equal(press(A, { again: true }).status, 403);
  again({ most: 50 });
  g.shots.setLimit(E, 1);
  assert.match(press(A, { again: true }).message, /your \$1\.00 for 24 hours/);
  g.shots.setLimit(E, 9);
  at += 61 * 60_000;
  assert.equal(press(A, { again: true }).status, 403);
  assert.equal(said.at(-1).why, 'time');
  again();
  const all = here;
  here = here.slice(1);
  assert.equal(press(A, { again: true }).status, 403);
  here = all;
  assert.equal(press(A, { again: true }).status, 403, 'and doesn’t come back');
  again();
  g.shots.leave.end(E, { conn: B, why: 'paused' });
  assert.ok(g.shots.state(E, card).leave);
  g.shots.leave.end(E, { conn: A, why: 'paused' });
  assert.equal(g.shots.state(E, card).leave, null);
  assert.equal(made1(), 2);
  assert.deepEqual([g.shots.raises(E, 10), g.shots.raises(E, 8), g.shots.raises(E, '10')], [true, false, false]);
  for (const tool of ['video_leave', 'leave', 'shots_leave'])
    assert.notEqual((await made.use(E, tool, { conn: A, most: 1, hours: 1 }, 'claude', A)).status, 200);
});

test('a picture of hers stays out of an agent’s hands, and a pause shuts the addresses it has', async (t) => {
  const A = 'c-0123456789abcdef';
  let on = true;
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), {
      base: 'https://hetu.example',
      agents: () => [{ conn: A, name: 'Claude' }],
      still: (e, conn) => on && conn === A,
    }),
    made = makeMade({ db: g.db, desk: g.desk, clips: () => g.shots });
  const use = (tool, a) => made.use(E, tool, a, 'claude', A),
    token = (r) => /shot-pictures\/([0-9a-f]{48})/.exec(JSON.stringify(r.video))[1],
    ask = (name, a = {}) => g.shots.tool(E, name, { card, ...a }, A),
    send = (k) => g.shots.sentIn(k, 0, 0, jpeg().length, jpeg());
  const { card } = await use('board_add_card', { kind: 'video', prompt: 'Rain' }),
    page = () => {
      const x = g.shots.state(E, card);
      return g.shots.make(E, card, {
        ask: x.ask,
        secs: x.secs,
        shape: x.shape,
        res: x.res,
        refs: x.refs.map((y) => y.id),
      });
    };
  g.shots.setLimit(E, 50);
  assert.equal(g.shots.leave.give(E, { conn: A, most: 40, hours: 1 }).status, 200);
  g.picture(card, jpeg(1));
  assert.match(ask('video_make').message, /Fran put a picture/);
  assert.equal(g.posts().length, 0);
  assert.equal(page().status, 200);
  await g.shots.quiet();
  let got = ask('video_get');
  assert.equal(got.download, undefined);
  assert.match(got.next, /only Fran can give/);
  g.shots.dropRef(E, card, g.shots.state(E, card).refs[0].id);
  assert.equal(ask('video_get').download, undefined, 'also once the picture is gone');
  assert.equal(ask('video_make').status, 200);
  await g.shots.quiet();
  got = ask('video_get');
  const clipAt = () => ask('video_get').download.from.split('/').at(-1);
  // An address goes for good with a pause, a connection that ended, and signing out, and only that agent's do.
  for (const end of [
    () => g.shots.shut(E, A, 'paused'),
    () => g.shots.shut(E, undefined, 'signed-out'),
    () => {
      on = false;
    },
  ]) {
    const file = clipAt(),
      door = token(await use('board_set_card', { card, pictures: 1 }));
    g.shots.shut(E, 'c-1111111111111111', 'paused');
    g.shots.shut('ana@example.com', undefined, 'signed-out');
    assert.ok(g.shots.taken(file));
    end();
    assert.equal(g.shots.taken(file), null);
    assert.equal(send(door).status, 404);
    on = true;
    assert.equal(g.shots.taken(file), null);
    assert.equal(send(door).status, 404);
    assert.equal(g.shots.state(E, card).refs.length, 0);
  }
  assert.equal(g.shots.leave.on(E), null);
  // Whose address it is comes from the call, never from what an agent writes.
  const b = await use('board_make', {
    name: 'S',
    cards: [{ key: 'x', kind: 'video', prompt: 'Snow', pictures: 1, conn: 'c-1111111111111111' }],
  });
  assert.equal(send(token(b)).status, 200);
});

test('reading a long answer: cut anywhere, and nothing is left behind when it breaks', async (t) => {
  const dir = folder(t),
    put = () => path.join(dir, crypto.randomUUID()),
    film = clip(300_001),
    text = JSON.stringify({ a: 'say "hi" \\', v: film.toString('base64'), z: [1, 'é'] })
      .replaceAll('=', '\\u003d')
      .replaceAll('/', '\\/');
  for (const size of [1000, 4099, 65_536, 1e7]) {
    const bytes = Buffer.from(text),
      parts = [];
    for (let i = 0; i < bytes.length; i += size) parts.push(bytes.subarray(i, i + size));
    const { json, files } = await readSpilling(parts, put, 1e6);
    assert.equal(json.a, 'say "hi" \\');
    assert.deepEqual(json.z, [1, 'é']);
    assert.deepEqual(fs.readFileSync(files.get(json.v).path), film);
  }
  const n = fs.readdirSync(dir).length;
  await assert.rejects(readSpilling([Buffer.from(text)], put, 1000), /too big/);
  await assert.rejects(readSpilling([Buffer.from(text.slice(0, 250_000))], put, 1e6), /broke off/);
  await assert.rejects(readSpilling([Buffer.from(JSON.stringify({ a: 'no base64! '.repeat(20_000) }))], put, 1e6));
  assert.equal(fs.readdirSync(dir).length, n);
  assert.equal((await readSpilling(null, put, 1)).json, null);
});

test('prices and stretches of a file', () => {
  assert.equal(estimate({ res: '720p', secs: 6 }), 0.42);
  assert.equal(costOf(undefined), null);
  assert.equal(costOf({ total_output_tokens: 1e6 }), 12);
  assert.deepEqual(
    [
      rangeOf('bytes=0-1', 10),
      rangeOf('bytes=5-', 10),
      rangeOf('bytes=-3', 10),
      rangeOf('bytes=4-99', 10),
      rangeOf('bytes=10-', 10),
      rangeOf('', 10),
      rangeOf('bytes=0-1,3-4', 10),
    ],
    [{ from: 0, to: 1 }, { from: 5, to: 9 }, { from: 7, to: 9 }, { from: 4, to: 9 }, false, null, null],
  );
});

test('two pictures can be how the clip starts and ends', async (t) => {
  const g = boot(t, () => Response.json({ error: { message: 'no' } }, { status: 400 })),
    one = '1'.repeat(32),
    two = '2'.repeat(32);
  g.ready('a', 'The light comes on');
  assert.equal(g.shots.save(E, 'a', { frames: true, secs: 12 }).status, 200);
  assert.equal(g.shots.save(E, 'a', { frames: 1 }).status, 400);
  assert.match(g.shots.make(E, 'a').error, /Add the picture it starts with/);
  g.picture('a', jpeg(1), one);
  g.picture('a', jpeg(2), two);
  assert.match(g.shots.make(E, 'a').error, /10 seconds at most/);
  g.shots.save(E, 'a', { secs: 10, ask: '<IMAGE_REF_0> comes on' });
  assert.match(g.shots.make(E, 'a').error, /no tags/);
  g.ready('a', 'The light comes on');
  for (const order of [[two], [two, two], [two, one, one], 'x'])
    assert.equal(g.shots.save(E, 'a', { order }).status, 409);
  assert.equal(g.shots.save(E, 'a', { order: [two, one] }).status, 200);
  const s = g.shots.state(E, 'a'),
    seen = { ask: s.ask, secs: s.secs, shape: s.shape, res: s.res, refs: [two, one] };
  assert.equal(g.shots.make(E, 'a', seen).status, 409, 'a page that shows them as references');
  assert.equal(g.shots.make(E, 'a', { ...seen, frames: true }).status, 200);
  await g.shots.quiet();
  const [{ body }] = g.posts();
  assert.equal(body.generation_config.video_config.task, 'image_to_video');
  assert.deepEqual(
    body.input.map((x) => x.data || x.text),
    [jpeg(2).toString('base64'), jpeg(1).toString('base64'), 'The light comes on'],
  );
  assert.equal(g.last().frames, true);
  g.picture('a', jpeg(3));
  assert.match(g.shots.make(E, 'a').error, /Take the others out/);
  assert.equal(g.shots.save(E, 'a', { passed: '12 345' }).status, 200);
  assert.equal(g.shots.state(E, 'a').passed, '12 345');
  assert.equal(g.shots.save(E, 'a', { passed: 'words' }).status, 400);
});

test('a cord into a Video card only offers: nothing starts it, and it is no step of a chain', () => {
  const P = (id, app) => ({ id, app, x: 0, y: 0, w: 360, h: 288 }),
    panes = [P('v', 'shot'), P('n', 'note'), P('ai', 'ai'), P('p', 'paint'), P('b', 'button'), P('t', 'timer')];
  const cables = [
      ['n', 'text', 'text'],
      ['ai', 'text', 'text'],
      ['p', 'image', 'image'],
    ].map(([from, out, inn]) => ({ from, out, to: 'v', in: inn })),
    l = migrate({ v: LAYOUT_VERSION, panes, cables });
  assert.equal(l.cables.length, 3);
  assert.deepEqual(
    portsOf(l.panes[0]).in.filter((x) => x.type === 'trigger'),
    [],
  );
  assert.ok(!STEPS.has('shot'));
  for (const id of ['n', 'ai', 'p', 'b', 't'])
    assert.ok(!setOff(l, id).includes('v') && !nextInLine(l, id).includes('v'), id);
  for (const id of ['b', 't'])
    for (const inn of ['text', 'image'])
      assert.ok(refusal(l, { from: id, out: 'trigger', to: 'v', in: inn }), 'no trigger goes in');
  const many = {
    ...l,
    panes: [...l.panes, ...Array.from({ length: 6 }, (_, i) => P(`q${i}`, 'paint'))],
    cables: Array.from({ length: 6 }, (_, i) => ({ from: `q${i}`, out: 'image', to: 'v', in: 'image' })),
  };
  assert.match(refusal(many, { from: 'p', out: 'image', to: 'v', in: 'image' }), /6 pictures at most/);
  assert.equal(keepLook({ ...l, v: 44, cables: [] }, l).cables.length, 3, 'a page from before doesn’t unplug them');
  assert.equal(keepLook({ ...l, cables: [] }, l).cables.length, 0);
});

test('a clip made where private data can reach is Fran’s alone', async (t) => {
  const A = 'c-0123456789abcdef',
    words = 'Three spools of copper wire in box F-001',
    none = { a: 0 };
  let made,
    broken = false;
  const g = boot(
    t,
    () =>
      broken
        ? Response.json({ error: { message: `Not allowed: ${words}` } }, { status: 400 })
        : Response.json(done({ data: clip(500).toString('base64') })),
    {
      base: 'https://hetu.example',
      agents: () => [{ conn: A, name: 'Claude' }],
      closed: (...a) => made.isClosed(...a),
    },
  );
  made = makeMade({ db: g.db, desk: g.desk, clips: () => g.shots });
  const use = async (name, a) => await made.tool(E, name, { board: 'desk', ...a, conn: A }),
    ask = (name, card, a = none) => g.shots.tool(E, name, { card, ...a }, A),
    at = (x) => x.download.from.split('/').at(-1);
  const put = (change) => {
    const b = g.desk.list(E).find((x) => x.id === 'desk');
    change(b.layout);
    assert.equal(g.desk.put(E, 'desk', { name: b.name, version: b.version, layout: b.layout }).status, 200);
  };
  g.shots.setLimit(E, 50);
  assert.equal(g.shots.leave.give(E, { conn: A, most: 40, hours: 1 }).status, 200);
  for (const [i, [app, out, inn]] of [
    ['items', 'text', 'text'],
    ['paint', 'image', 'image'],
  ].entries()) {
    const { card } = await use('board_add_card', { kind: 'video', prompt: `Rain ${i}` }),
      from = `q${i}`;
    assert.equal(ask('video_make', card).status, 200);
    await g.shots.quiet();
    const before = at(ask('video_get', card));
    assert.ok(g.shots.taken(before));
    // The items go in by themselves, or by way of a Picture card that drew them.
    put((l) => {
      l.panes.push({ id: from, app, x: 0, y: 900 + i * 400, w: 360, h: 288 });
      if (app === 'paint') {
        l.panes.push({ id: 'far', app: 'items', x: 500, y: 1300, w: 360, h: 288 });
        l.cables.push({ from: 'far', out: 'text', to: from, in: 'text' });
      }
      l.cables.push({ from, out, to: card, in: inn });
    });
    assert.ok(made.isClosed(E, card), app);
    assert.equal(g.shots.taken(before), null, 'an address from before, too');
    assert.equal(ask('video_get', card).download, undefined);
    assert.equal(g.shots.save(E, card, { ask: words, passed: '40 1' }).status, 200);
    const paid = g.posts().length;
    assert.match(ask('video_make', card, { again: true }).message, /only Fran makes clips on it/);
    assert.equal(g.posts().length, paid);
    assert.equal(g.shots.make(E, card).status, 200);
    await g.shots.quiet();
    broken = true;
    assert.equal(g.shots.make(E, card).status, 200);
    await g.shots.quiet();
    broken = false;
    assert.match(g.last(card).problem, /copper/);
    // Pulling the cord gives nothing back, and changing a setting doesn't name the card after what's in it.
    put((l) => {
      l.cables = l.cables.filter((c) => c.to !== card);
    });
    const set = await use('board_set_card', { card, seconds: 5 }),
      got = ask('video_get', card);
    assert.equal(got.download, undefined);
    assert.match(got.next, /only Fran can give/);
    assert.equal(ask('video_make', card, { again: true }).status, 403);
    assert.doesNotMatch(
      JSON.stringify([
        set,
        got,
        await use('board_get', {}),
        await use('board_get', { card }),
        await use('board_set_card', { card, prompt: 'Snow' }),
      ]),
      /copper|F-001/,
    );
  }
});

test('a copied or moved Video card is as closed to agents as it was, with its clips', async (t) => {
  const A = 'c-0123456789abcdef',
    words = 'Three spools of copper wire';
  let made;
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), {
    base: 'https://hetu.example',
    agents: () => [{ conn: A, name: 'Claude' }],
    closed: (...a) => made.isClosed(...a),
  });
  made = makeMade({ db: g.db, desk: g.desk, clips: () => g.shots });
  const copies = makeCopies({ db: g.db, desk: g.desk, made, shots: g.shots }),
    moves = makeMoves({ db: g.db, desk: g.desk, made }),
    board = (id = 'desk') => g.desk.list(E).find((x) => x.id === id);
  const use = (name, a) => made.tool(E, name, { board: 'desk', ...a, conn: A }),
    ask = (name, card) => g.shots.tool(E, name, { card, again: true }, A);
  const put = (change) => {
    const b = board();
    change(b.layout);
    assert.equal(g.desk.put(E, 'desk', b).status, 200);
  };
  g.shots.setLimit(E, 50);
  assert.equal(g.shots.leave.give(E, { conn: A, most: 40, hours: 1 }).status, 200);
  const { card } = await use('board_add_card', { kind: 'video', prompt: 'Rain', frames: true });
  assert.equal(g.picture(card, jpeg(1)).status, 200);
  put((l) => {
    l.panes.push({ id: 'q', app: 'items', x: 0, y: 900, w: 360, h: 288 });
    l.cables.push({ from: 'q', out: 'text', to: card, in: 'text' });
  });
  g.shots.save(E, card, { ask: words, passed: '27 1' });
  assert.equal(g.shots.make(E, card).status, 200);
  await g.shots.quiet();
  assert.ok(g.last(card).size);

  // The copy has the words, the picture and how it's used, none of the clips, and is Fran's own.
  const c = copies.copy(E, { board: 'desk', cards: [card] });
  assert.equal(c.status, 200, c.error);
  const [copy] = Object.keys(c.from);
  put((l) => {
    l.panes.push(...c.panes);
  });
  const s = g.shots.state(E, copy);
  assert.deepEqual(
    [s.ask, s.frames, s.passed, s.refs.length, s.runs.length, s.byAgent],
    [words, true, '27 1', 1, 0, undefined],
  );
  assert.ok(made.isClosed(E, copy));
  assert.equal(g.shots.make(E, copy).status, 200);
  await g.shots.quiet();
  assert.ok(g.last(copy).size);
  for (const name of ['video_get', 'video_make']) assert.equal(ask(name, copy).status, 403);

  // Moved without the card its words came from, it takes its clips along and gives none to an agent.
  const m = moves.move(E, { board: 'desk', cards: [card, copy], name: 'Films', version: board().version });
  assert.equal(m.status, 200, m.error);
  assert.equal(m.to.layout.cables.length, 0);
  assert.ok(made.isClosed(E, card) && made.isClosed(E, copy));
  assert.equal(g.last(card).state, 'done');
  assert.equal(g.shots.state(E, card).frames, true);
  const paid = g.posts().length,
    got = ask('video_get', card);
  assert.equal(got.status, 200);
  assert.equal(got.download, undefined);
  assert.match(got.next, /only Fran can give/);
  g.shots.dropRef(E, card, g.shots.state(E, card).refs[0].id);
  assert.match(ask('video_make', card).message, /only Fran makes clips on it/);
  for (const name of ['video_get', 'video_make']) assert.equal(ask(name, copy).status, 403);
  assert.equal(g.posts().length, paid);
  assert.doesNotMatch(
    JSON.stringify([
      got,
      await use('board_get', { board: m.to.id }),
      await use('board_get', { board: m.to.id, card }),
      await use('board_get', { board: m.to.id, card: copy }),
    ]),
    /copper/,
  );
});

test('clips on a closed board are kept', async (t) => {
  const D = 86400e3;
  let at = Date.now();
  const g = boot(t, () => Response.json(done({ data: clip(500).toString('base64') })), { now: () => at });
  g.ready();
  g.shots.make(E, 'a');
  await g.shots.quiet();
  g.desk.put(E, 'b-2', {
    name: 'Other',
    position: 2,
    layout: { panes: [{ id: 'z', app: 'shot', x: 0, y: 0, w: 480, h: 400 }] },
  });
  g.desk.close(E, 'desk');
  const kept = () => {
    g.shots.state(E, 'z');
    return fs.readdirSync(g.dir).length;
  };
  at += D;
  assert.equal(kept(), 1);
  at += 20 * D;
  assert.equal(kept(), 1);
  g.desk.forget(E, 'desk');
  at += D;
  kept();
  at += 8 * D;
  assert.equal(kept(), 0);
});
