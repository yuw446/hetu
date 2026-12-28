import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { makeKeys, waysOut } from '../../src/people/keys.js';
import { makeKeyCards } from '../../src/cards/keycards.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeLibrary } from '../../src/cards/library.js';
import { merge } from '../../desk/boards/merge.js';
import { foldChain, portsOf, refusal } from '../../desk/cords/patch.js';
import { NO_TRAIL, Unwritten } from '../../src/system/trail.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  KEY = 'sk-ant-secret-0123456789-abcd',
  ENV = 'sk-ant-env-0123456789-wxyz',
  OPENAI = 'sk-openai-0123456789-abcd';
const cord = (from, to) => ({ from, out: 'key-out', to, in: 'key-in' });
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 288, ...more });
const answer = () =>
  new Response(
    [
      '{"type":"message_start","message":{"model":"claude-opus-5-6","usage":{"input_tokens":1000,"output_tokens":0}}}',
      '{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}',
      '{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":100}}',
      '{"type":"message_stop"}',
    ]
      .map((x) => `data: ${x}\n\n`)
      .join(''),
  );

/** The desk as server.js wires it, with a key in .env too. sent: each request to an AI; asked: each a custom card had sent. */
async function boot({
  env = ENV,
  db = new DatabaseSync(':memory:'),
  reply = answer,
  pause = async () => {},
  trail = NO_TRAIL,
} = {}) {
  let keys = null,
    ai = null;
  const sent = [],
    asked = [],
    clock = { at: Date.UTC(2026, 11, 23, 15) },
    now = () => clock.at,
    http = { status: 200 };
  const desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, hostOf: (...a) => keys?.hostOf(...a) || '' }),
    gate = makeKeyCards({ db, desk, trail, stampOf: made.stampOf, art: made.artOf });
  keys = makeKeys({
    db,
    gate,
    trail,
    now,
    secret: crypto.randomBytes(32),
    stampOf: made.stampOf,
    spent: (...a) => ai?.spent(...a),
    send: async (r) => {
      asked.push(r);
      return { status: http.status, type: 'application/json', body: Buffer.from('{}') };
    },
  });
  const out = waysOut({
    keys,
    gate,
    spare: (_, s) => (s === 'anthropic' ? env : ''),
    may: () => true,
    mayAsk: (_, r) => r,
    trail,
  });
  ai = makeAi({
    db,
    desk,
    trail,
    now,
    ...out,
    hasKey: (e, s) => !!env || keys.has(e, s),
    pause,
    readNote: async () => null,
    fetchImpl: async (url, o) => {
      sent.push(o.headers['x-api-key'] || o.headers.authorization);
      return reply(sent.length);
    },
    outFetch: async (url, o) => {
      sent.push(o.headers.authorization);
      return reply(sent.length);
    },
  });
  const patches = makePatches({ db, desk }),
    b = { db, desk, made, gate, keys, ai, out, patches, sent, asked, clock, http };
  b.board = () => desk.list(E)[0];
  /** Save the open board, as the page does. yes: the cords just plugged in, each with a yes. */
  b.save = (change, yes = []) => {
    const x = b.board(),
      layout = structuredClone(x.layout);
    change(layout);
    return gate.put(E, x.id, { ...x, layout, keys: yes }, keys.hostOf);
  };
  b.run = async (id) => {
    ai.save(E, id, { ask: 'Say hi' });
    const r = ai.run(E, b.board().id, id);
    if (r.status !== 200) return r.error;
    for (
      let i = 0;
      i < 200 && ai.state(E, b.board().id).cards.find((c) => c.card === id).state !== 'idle' && i < 199;
      i++
    )
      await new Promise((go) => setTimeout(go, 2));
    return ai.state(E, b.board().id).cards.find((c) => c.card === id).problem;
  };
  b.id = (await keys.add(E, { service: 'anthropic', key: KEY })).id;
  /** A Key card, and a Semantic card it's plugged into with a yes. */
  b.plug = () =>
    b.save(
      (l) => {
        l.panes.push(pane('k', 'key', { key: b.id, service: 'anthropic' }), pane('a', 'ai'), pane('b', 'ai'));
        l.cables.push(cord('k', 'a'));
      },
      [{ via: 'k', card: 'a', key: b.id }],
    );
  asked.length = 0;
  return b;
}
const ONLY = /only where it’s plugged in/;

test('a Semantic card uses the key it’s plugged into, and what it used is counted by card', async () => {
  const b = await boot();
  assert.equal(b.plug().status, 200);
  assert.equal(await b.run('a'), '');
  assert.deepEqual(b.sent, [KEY]);
  const [k] = b.keys.list(E, b.clock.at - 3600e3);
  assert.deepEqual(
    [k.use.calls, k.use.failed, Object.keys(k.use.cards), k.use.cost > 0, k.refusedAt],
    [1, 0, ['a'], true, null],
  );
  assert.equal(b.keys.list(E, b.clock.at + 3600e3)[0].use.calls, 0, 'nothing since later');
  assert.doesNotMatch(
    JSON.stringify([b.keys.list(E, 1), b.gate.state(E), b.board()]),
    /sk-ant/,
    'no key on the board or in a list',
  );
  assert.equal(await b.run('b'), '', 'with the switch off, one without a cord works as before');
  assert.deepEqual(b.sent, [KEY, KEY]);
});

test('with “only where plugged in”, a card without a cord gets no key, the one in .env neither', async () => {
  const b = await boot();
  b.plug();
  b.gate.setOnly(E, 'anthropic', true);
  assert.match(await b.run('b'), ONLY);
  assert.equal(await b.run('a'), '');
  assert.deepEqual(b.sent, [KEY]);
  assert.match(b.ai.state(E, b.board().id).cards.find((c) => c.card === 'b').keyNo, ONLY);
  assert.equal(b.ai.state(E, b.board().id).cards.find((c) => c.card === 'a').keyNo, undefined);
  // The switch is the service's: another key there has it too, and none at all doesn't let the one in .env in.
  const next = await b.keys.add(E, { service: 'anthropic', key: `${KEY}-2` });
  assert.equal(next.id, b.id);
  assert.equal(b.keys.list(E)[0].only, true);
  assert.match(await b.run('b'), ONLY);
  b.keys.remove(E, b.id);
  assert.match(await b.run('b'), ONLY);
  assert.match(await b.run('a'), /removed from Settings/);
  assert.equal(b.sent.length, 1);
  const again = await b.keys.add(E, { service: 'anthropic', key: KEY });
  assert.equal(b.keys.list(E)[0].only, true);
  assert.match(await b.run('a'), /removed from Settings/, 'a key added after that is another one');
  assert.notEqual(again.id, b.id);
});

test('without keys.js the same rules hold for the key in .env', async () => {
  const b = await boot();
  b.plug();
  b.gate.setOnly(E, 'anthropic', true);
  const out = waysOut({ keys: null, gate: b.gate, spare: () => ENV, may: () => true, mayAsk: () => null });
  assert.equal(out.keyFor(E, 'anthropic', { card: 'b' }), '');
  assert.equal(out.keyFor(E, 'anthropic', { card: 'a' }), '');
  assert.equal(out.keyFor(E, 'anthropic'), '', 'nor when nobody says what for');
  b.gate.setOnly(E, 'anthropic', false);
  assert.equal(out.keyFor(E, 'anthropic', { card: 'b' }), ENV);
});

test('the switch stays with the service: replacing or removing the key opens nothing', async () => {
  const b = await boot();
  b.plug();
  b.gate.setOnly(E, 'anthropic', true);
  const again = await b.keys.add(E, { service: 'anthropic', key: `${KEY}2` });
  b.sent.length = 0;
  assert.match(await b.run('b'), ONLY);
  b.keys.remove(E, again.id);
  assert.notEqual(await b.run('a'), '');
  assert.notEqual(await b.run('b'), '');
  assert.deepEqual(b.sent, [], 'the key in .env doesn’t step in');
  assert.deepEqual(b.keys.leftOnly(E), [{ place: 'anthropic', name: 'Anthropic (Claude)' }]);
  assert.match(await b.run('b'), /gone from Settings/);
  b.gate.setOnly(E, 'anthropic', false);
  assert.deepEqual(b.keys.leftOnly(E), []);
  assert.equal(await b.run('b'), '');
  assert.deepEqual(b.sent, [ENV]);
});
test('a key isn’t plugged into a card on another board, by way of a board card', () => {
  const layout = { panes: [pane('k', 'key'), pane('a', 'ai')], cables: [] };
  assert.equal(refusal(layout, cord('k', 'a')), '');
  assert.match(refusal(layout, cord('k', 'x.a')), /board of its own/);
});
test('a paused Key card stops what’s plugged into it, also the switch being off', async () => {
  const b = await boot();
  b.plug();
  assert.equal(b.gate.setPaused(E, 'nope', true).status, 404);
  b.gate.setPaused(E, 'k', true);
  assert.match(await b.run('a'), /paused/);
  assert.equal(b.sent.length, 0);
  b.gate.setPaused(E, 'k', false);
  assert.equal(await b.run('a'), '');
});

test('pausing, or unplugging, while a card waits to ask again: it doesn’t ask', async () => {
  for (const stop of [
    (b) => b.gate.setPaused(E, 'k', true),
    (b) => {
      b.gate.setOnly(E, 'anthropic', true);
      b.save((l) => {
        l.cables = [];
      });
    },
  ]) {
    let b;
    b = await boot({
      reply: () => new Response('{"error":{"message":"busy"}}', { status: 529 }),
      pause: async () => {
        stop(b);
      },
    });
    b.plug();
    assert.match(await b.run('a'), /paused|only where/);
    assert.equal(b.sent.length, 1);
  }
});

test('a cord without a yes opens nothing: from a merge, an older version, or a page that says too little', async () => {
  const b = await boot();
  b.gate.setOnly(E, 'anthropic', true);
  b.save((l) => {
    l.panes.push(pane('k', 'key', { key: b.id, service: 'anthropic' }), pane('a', 'ai'));
    l.cables.push(cord('k', 'a'));
  });
  assert.match(await b.run('a'), /Allow this card on the Key card/);
  // Two changes put together by the page.
  const was = b.board().layout,
    mine = structuredClone(was),
    theirs = structuredClone(was);
  mine.panes.push(pane('c', 'ai'));
  mine.cables.push(cord('k', 'c'));
  theirs.camera.x = 9;
  b.save((l) => Object.assign(l, merge(was, mine, theirs)));
  assert.match(await b.run('c'), /Allow this card/);
  // Its yes goes with the cord, and doesn't come back with an older version of the board.
  assert.equal(b.gate.allow(E, 'desk', { via: 'k', card: 'a', key: b.id }, b.keys.hostOf(E, b.id)).status, 200);
  assert.equal(await b.run('a'), '');
  b.save((l) => {
    l.cables = [];
  });
  assert.match(await b.run('a'), ONLY);
  b.save((l) => {
    l.cables.push(cord('k', 'a'));
  });
  assert.match(await b.run('a'), /Allow this card/);
  // Nor does another key on the same card take it over.
  assert.equal(b.gate.allow(E, 'desk', { via: 'k', card: 'a', key: b.id }, b.keys.hostOf(E, b.id)).status, 200);
  const other = await b.keys.add(E, { service: 'openai', key: OPENAI });
  b.save((l) => {
    l.panes.find((p) => p.id === 'k').key = other.id;
  });
  assert.match(await b.run('a'), /isn’t for what this card asks/);
  b.save((l) => {
    l.panes.find((p) => p.id === 'k').key = b.id;
  });
  assert.match(await b.run('a'), /Allow this card/);
  assert.equal(b.sent.length, 1);
});

test('going back to a version with the cord gives it no yes', async () => {
  const b = await boot();
  b.gate.setOnly(E, 'anthropic', true);
  b.plug();
  assert.equal(await b.run('a'), '');
  b.clock.at += 3600e3;
  b.save((l) => {
    l.cables = [];
  });
  const n = b.db.prepare("SELECT MAX(n) AS n FROM desk_history WHERE email = ? AND board = 'desk'").get(E).n;
  assert.equal(b.desk.goBack(E, 'desk', n - 1).status, 200);
  assert.equal(b.board().layout.cables.length, 1);
  assert.match(await b.run('a'), /Allow this card/);
});

test('a yes is for one board, one Key card, one card and one key, and a wrong one is refused but the board is saved', async () => {
  const b = await boot(),
    layout = (l) => {
      l.panes.push(pane('k', 'key', { key: b.id }), pane('a', 'ai'));
      l.cables.push(cord('k', 'a'));
    };
  const r = b.save(layout, [
    { via: 'k', card: 'a', key: 'key-000000000000' },
    { via: 'k', card: 'zz', key: b.id },
    null,
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.nots.length, 3);
  assert.equal(b.board().layout.cables.length, 1);
  assert.deepEqual(b.gate.state(E).cords, []);
  assert.equal(
    b.gate.put(
      'friend@example.com',
      'desk',
      { ...b.desk.list('friend@example.com')[0], layout: b.board().layout, keys: [{ via: 'k', card: 'a', key: b.id }] },
      b.keys.hostOf,
    ).nots.length,
    1,
    'someone else’s key',
  );
  // The same card on two boards needs both.
  assert.equal(b.gate.allow(E, 'desk', { via: 'k', card: 'a', key: b.id }, b.keys.hostOf(E, b.id)).status, 200);
  b.desk.put(E, 'b-two', { name: 'Two', layout: b.board().layout });
  assert.match(b.out.whyNot(E, { service: 'anthropic' }, { card: 'a' }), /Allow this card/);
  // An old conflict: nothing is kept of a board that isn't saved.
  assert.equal(
    b.gate.put(E, 'desk', { ...b.board(), version: 0, keys: [{ via: 'k', card: 'a', key: b.id }] }, b.keys.hostOf)
      .status,
    409,
  );
});

test('a key for another AI, two keys, or an empty Key card: the card says so', async () => {
  const b = await boot(),
    openai = await b.keys.add(E, { service: 'openai', key: OPENAI });
  b.save(
    (l) => {
      l.panes.push(
        pane('k', 'key', { key: openai.id }),
        pane('e', 'key'),
        pane('a', 'ai'),
        pane('b', 'ai', { who: 'openai' }),
      );
      l.cables.push(cord('k', 'a'), cord('k', 'b'));
    },
    [
      { via: 'k', card: 'a', key: openai.id },
      { via: 'k', card: 'b', key: openai.id },
    ],
  );
  assert.match(await b.run('a'), /isn’t for what this card asks/);
  assert.equal(b.out.whyNot(E, { service: 'openai' }, { card: 'b' }), '');
  b.save((l) => {
    l.cables.push(cord('e', 'b'));
  });
  assert.match(await b.run('b'), /Two keys/);
  b.save((l) => {
    l.cables = [cord('e', 'b')];
  });
  assert.match(await b.run('b'), /Choose a key/);
  assert.equal(b.sent.length, 0);
});

test('a router’s key, a Switch and a Repo card follow the same rules; the list of models needs none', async () => {
  const b = await boot(),
    r = await b.keys.add(E, {
      service: 'router',
      name: 'Mine',
      host: 'https://llm.example.com/v1',
      key: 'router-secret-1234',
    }),
    place = b.keys.placeOf(E, r.id);
  assert.equal(place, 'at llm.example.com');
  b.save((l) => {
    l.panes.push(
      pane('a', 'ai', { who: r.id, model: 'm' }),
      pane('s', 'route', { ways: ['x'], by: 'claude' }),
      pane('r', 'repo'),
    );
  });
  b.gate.setOnly(E, place, true);
  b.gate.setOnly(E, 'anthropic', true);
  assert.match(await b.run('a'), ONLY);
  assert.match(b.ai.state(E, 'desk').cards.find((c) => c.card === 's').keyNo, ONLY);
  assert.match((await b.ai.ask(E, { board: 'desk', card: 'r', system: '', prompt: 'Name it' })).problem, ONLY);
  assert.equal(b.sent.length, 0);
  assert.notEqual((await b.ai.models(E, 'claude')).status, 409);
  b.sent.length = 0;
  b.save(
    (l) => {
      l.panes.push(pane('k', 'key', { key: r.id }), pane('c', 'key', { key: b.id }));
      l.cables.push(cord('k', 'a'), cord('c', 'r'));
    },
    [
      { via: 'k', card: 'a', key: r.id },
      { via: 'c', card: 'r', key: b.id },
    ],
  );
  await b.run('a');
  assert.deepEqual(b.sent, ['Bearer router-secret-1234']);
  assert.equal((await b.ai.ask(E, { board: 'desk', card: 'r', system: '', prompt: 'Name it' })).answer, 'Hi');
});

test('GitHub’s token is only for reading a repo: no card gets it, and no Key card stands for it', async () => {
  const b = await boot(),
    g = await b.keys.add(E, { service: 'github', key: `github_pat_${'a'.repeat(30)}` });
  assert.match(b.keys.keyFor(E, 'github', { repo: true }), /^github_pat/);
  assert.equal(b.keys.keyFor(E, 'github', { card: 'a' }), '');
  assert.equal(b.keys.keyFor(E, 'anthropic', { repo: true }), '');
  assert.deepEqual([b.keys.hostOf(E, g.id), b.keys.placeOf(E, g.id)], ['', '']);
  b.save((l) => {
    l.panes.push(pane('k', 'key', { key: g.id }), pane('a', 'ai'));
    l.cables.push(cord('k', 'a'));
  });
  assert.notEqual(b.gate.allow(E, 'desk', { via: 'k', card: 'a', key: g.id }, b.keys.hostOf(E, g.id)).status, 200);
});

// ---------- custom cards, and keys for anything ----------
const WEATHER = {
  service: 'other',
  name: 'Weather',
  host: 'api.weather.example',
  how: 'bearer',
  key: 'weather-key-0123456789',
};
async function custom(b, code = 'one') {
  const { id } = await b.keys.add(E, WEATHER),
    a = b.made.tool(E, 'artifact_make', { name: 'Forecast', code, hosts: ['api.weather.example'] });
  b.save((l) => {
    l.panes.push(pane('w', 'key', { key: id, service: 'other' }));
    l.cables.push(cord('w', a.card));
  });
  const stamp = () => b.made.get(E, a.artifact).stamp;
  b.asked.length = 0;
  return {
    id,
    a,
    stamp,
    ask: (s = stamp()) => b.keys.send(E, id, { card: a.card, stamp: s, path: '/v1' }),
    allow: (more = {}) =>
      b.gate.allow(
        E,
        'desk',
        { via: 'w', card: a.card, key: id, stamp: stamp(), said: true, ...more },
        b.keys.hostOf(E, id),
      ),
  };
}

test('a custom card with a key for any service: Allow for code they didn’t write, once for each version of it', async () => {
  const b = await boot(),
    c = await custom(b);
  assert.equal(portsOf(b.board().layout.panes.find((p) => p.id === c.a.card)).in.at(-1).name, 'key-in');
  assert.equal((await c.ask()).status, 403);
  assert.match(c.allow({ said: undefined }).error, /Press Allow first/);
  assert.match(c.allow({ stamp: 'x'.repeat(64) }).error, /has changed/);
  assert.equal(c.allow().status, 200);
  assert.equal((await c.ask()).status, 200);
  assert.equal(b.asked.at(-1).host, 'api.weather.example');
  assert.deepEqual(
    [b.keys.list(E, 1).find((k) => k.id === c.id).use.calls, b.keys.list(E, 1).find((k) => k.id === c.id).use.cost],
    [1, 0],
    'calls are counted where there’s no price',
  );
  b.http.status = 401;
  await c.ask();
  assert.ok(b.keys.list(E, 1).find((k) => k.id === c.id).refusedAt);
  b.http.status = 200;
  await c.ask();
  assert.equal(b.keys.list(E, 1).find((k) => k.id === c.id).refusedAt, null);
  b.gate.setPaused(E, 'w', true);
  assert.match((await c.ask()).error, /paused/);
  b.gate.setPaused(E, 'w', false);
  // New code keeps the cord and needs a new yes. Asking another service, it loses both.
  const old = c.stamp();
  assert.equal(
    b.made.tool(E, 'artifact_update', {
      artifact: c.a.artifact,
      from_version: b.made.get(E, c.a.artifact).version,
      code: 'two',
    }).status,
    200,
  );
  assert.equal(b.board().layout.cables.length, 1);
  assert.equal((await c.ask()).status, 403);
  assert.equal((await c.ask(old)).status, 403);
  assert.deepEqual(b.gate.state(E).cords, []);
  assert.equal(c.allow().status, 200);
  assert.equal((await c.ask()).status, 200);
  assert.equal(
    b.made.tool(E, 'artifact_update', {
      artifact: c.a.artifact,
      from_version: b.made.get(E, c.a.artifact).version,
      hosts: ['b.example'],
    }).status,
    200,
  );
  assert.equal(b.board().layout.cables.length, 0);
  assert.equal((await c.ask()).status, 403);
});

test('the older kind of yes still counts for a custom card without a cord, until its key works only where plugged in', async () => {
  const b = await boot(),
    c = await custom(b);
  b.save((l) => {
    l.cables = [];
  });
  b.keys.allow(E, c.id, c.a.card, { title: 'Forecast', stamp: c.stamp() });
  assert.equal((await c.ask()).status, 200);
  b.gate.setOnly(E, b.keys.placeOf(E, c.id), true);
  assert.match((await c.ask()).error, ONLY);
  b.gate.setOnly(E, b.keys.placeOf(E, c.id), false);
  b.save((l) => {
    l.cables.push(cord('w', c.a.card));
  });
  assert.match((await c.ask()).error, /Allow this card/, 'a cord without a yes shuts it, not opens it');
});

test('unplugging a custom card never leaves it with a yes from before its cord, and it gets no such yes while plugged in', async () => {
  const b = await boot(),
    { id } = await b.keys.add(E, WEATHER),
    made = b.made.tool(E, 'artifact_make', {
      name: 'Sky',
      code: '<p>x</p>',
      hosts: ['api.weather.example'],
      place: false,
    });
  b.save((l) => {
    l.panes.push(pane('k', 'key', { key: id }), pane('m', 'made', { made: made.artifact, api: true }));
  });
  const { stamp } = b.made.get(E, made.artifact),
    send = async () => (await b.keys.send(E, id, { card: 'm', stamp, path: '/' })).status;
  assert.equal(b.keys.allow(E, id, 'm', { title: 'Sky', stamp }).status, 200);
  assert.equal(await send(), 200);
  b.save(
    (l) => {
      l.cables.push(cord('k', 'm'));
    },
    [{ via: 'k', card: 'm', key: id, stamp, said: true }],
  );
  assert.equal(await send(), 200);
  assert.equal(b.keys.allow(E, id, 'm', { title: 'Sky', stamp }).status, 409);
  b.gate.setPaused(E, 'k', true);
  assert.equal(await send(), 403);
  b.save((l) => {
    l.cables = [];
  });
  assert.equal(await send(), 403);
});
test('one look at the boards tells about all the cards, and each request still takes its own', async () => {
  const b = await boot();
  b.plug();
  b.save((l) => {
    for (let i = 0; i < 20; i++) l.panes.push(pane(`s${i}`, 'ai'));
  });
  const list = b.desk.list;
  let reads = 0;
  b.desk.list = (...a) => {
    reads++;
    return list(...a);
  };
  b.ai.state(E, 'desk');
  assert.ok(reads <= 3, `${reads} reads`);
});
test('code from a file gets no key before it’s let run, and then only by Allow', async () => {
  const b = await boot(),
    { id } = await b.keys.add(E, WEATHER),
    file = b.made.takeIn(E, {
      name: 'Theirs',
      about: '',
      code: '<p>theirs</p>',
      hosts: ['api.weather.example'],
      inlets: [],
      outlets: [],
    });
  b.save((l) => {
    l.panes.push(pane('k', 'key', { key: id }), pane('m', 'made', { made: file.artifact, api: true }));
    l.cables.push(cord('k', 'm'));
  });
  const { stamp } = b.made.get(E, file.artifact),
    y = { via: 'k', card: 'm', key: id, stamp, said: true },
    host = b.keys.hostOf(E, id);
  b.asked.length = 0;
  assert.match(b.gate.allow(E, 'desk', y, host).error, /Let it run first/);
  assert.equal((await b.keys.send(E, id, { card: 'm', stamp, path: '/' })).status, 403);
  await b.made.letRun(E, file.artifact, stamp);
  assert.equal(
    (await b.keys.send(E, id, { card: 'm', stamp, path: '/' })).status,
    403,
    'a yes to run isn’t one to a key',
  );
  assert.match(b.gate.allow(E, 'desk', { ...y, said: undefined }, host).error, /Press Allow first/);
  assert.equal(b.gate.allow(E, 'desk', y, host).status, 200);
  assert.equal((await b.keys.send(E, id, { card: 'm', stamp, path: '/' })).status, 200);
});

// ---------- agents ----------
test('an agent can’t plug in, unplug, add, change or take off anything about a key, and isn’t told its id', async () => {
  const b = await boot(),
    c = await custom(b);
  b.plug();
  const tool = (name, a) => b.made.tool(E, name, a),
    before = JSON.stringify(b.board().layout);
  assert.match(
    tool('board_cords', { plug: [{ from: 'k', out: 'key-out', to: 'b', in: 'key-in' }] }).message,
    /Only Fran plugs in a key/,
  );
  assert.match(tool('board_cords', { unplug: [cord('w', c.a.card)] }).message, /Only the person/);
  assert.notEqual(tool('board_add_card', { kind: 'key' }).status, 200);
  assert.notEqual(tool('board_remove_card', { card: 'k' }).status, 200);
  assert.notEqual(
    tool('artifact_make', {
      name: 'X',
      code: 'x',
      hosts: ['api.weather.example'],
      cords: [{ from: 'k', out: 'key-out', to: 'this', in: 'key-in' }],
    }).status,
    200,
  );
  for (const name of ['key-in', 'key-out'])
    assert.notEqual(tool('artifact_make', { name: 'X', code: 'x', inlets: [{ name, type: 'text' }] }).status, 200);
  assert.notEqual(tool('artifact_make', { name: 'X', code: 'x', inlets: [{ name: 'k', type: 'key' }] }).status, 200);
  const change = (fn) => b.desk.change(E, 'desk', fn).status;
  assert.equal(
    change((l) => {
      l.panes.find((p) => p.id === 'k').key = 'key-000000000000';
    }),
    400,
  );
  assert.equal(
    change((l) => {
      l.panes.push(pane('z', 'key'));
    }),
    400,
  );
  assert.equal(
    change((l) => {
      l.panes.find((p) => p.id === c.a.card).made = 'aaaaaaa';
    }),
    400,
    'other code in its place',
  );
  assert.equal(
    change((l) => {
      l.panes = l.panes.filter((p) => p.id !== 'a');
      l.cables = l.cables.filter((x) => x.to !== 'a');
    }),
    400,
  );
  assert.equal(JSON.stringify(b.board().layout), before);
  assert.doesNotMatch(JSON.stringify(tool('board_get', {})), /key-[0-9a-f]{12}/);
  assert.match(JSON.stringify(tool('board_get', {})), /"service":"anthropic"/);
  c.allow();
  assert.equal(tool('board_remove_card', { card: c.a.card }).status, 200, 'its own card it may take off');
  assert.deepEqual(
    b.gate.state(E).cords.map((x) => x.card),
    ['a'],
  );
});

// ---------- files and the library ----------
test('a board file and the library carry a Key card without its key, and its cords without a yes', async () => {
  const b = await boot();
  b.plug();
  b.gate.setOnly(E, 'anthropic', true);
  const c = await custom(b);
  c.allow();
  const files = makeBoardFiles({ db: b.db, desk: b.desk, made: b.made, patches: b.patches, ai: b.ai, keys: b.keys }),
    seen = files.look(E, 'desk');
  assert.equal(seen.status, 200, seen.error);
  const { file, error } = files.make(E, 'desk', { stamp: seen.stamp });
  assert.ok(file, error);
  assert.doesNotMatch(file, /key-[0-9a-f]{12}|sk-ant|weather-key/);
  assert.match(file, /"service": "anthropic"/);
  const library = makeLibrary({ db: b.db, desk: b.desk, made: b.made, patches: b.patches, ai: b.ai }),
    kept = library.save(E, { board: 'desk', cards: ['k', 'a', 'b'], name: 'Mine' });
  assert.equal(kept.status, 200, kept.error);
  const got = await library.take(E, kept.id);
  assert.doesNotMatch(JSON.stringify(got), /key-[0-9a-f]{12}/);
  b.save((l) => {
    l.panes.push(...got.panes);
    l.cables.push(...got.cables);
  });
  const to = got.cables.find((x) => x.in === 'key-in')?.to;
  if (to) assert.match(b.out.whyNot(E, { service: 'anthropic' }, { card: to }), /Choose a key|Two keys/);
});

// ---------- the board ----------
test('a page from before Key cards leaves them, and their cords, as they are', async () => {
  const b = await boot();
  b.plug();
  const old = structuredClone(b.board());
  old.layout.v = 20;
  old.layout.cables = [];
  for (const p of old.layout.panes) {
    delete p.key;
    delete p.service;
  }
  b.gate.put(E, 'desk', old, b.keys.hostOf);
  assert.deepEqual(b.board().layout.cables, [cord('k', 'a')]);
  assert.equal(b.board().layout.panes.find((p) => p.id === 'k').key, b.id);
  assert.equal(b.out.whyNot(E, { service: 'anthropic' }, { card: 'a' }), '');
  assert.deepEqual(
    migrate({ panes: [pane('k', 'key', { key: 'sk-ant-not-an-id', service: 'mine' })] }).panes[0],
    pane('k', 'key'),
    'only an id can be there, never a key',
  );
});
test('a chain with a key plugged in isn’t folded away from it', () => {
  const l = migrate({
    panes: [pane('k', 'key'), pane('a', 'ai'), pane('b', 'ai')],
    cables: [cord('k', 'a'), { from: 'a', out: 'text', to: 'b', in: 'text' }],
  });
  let n = 0;
  assert.match(foldChain(l, 'a', () => `n${n++}`).problem, /Unplug it first/);
});
test('someone cut off loses keys, yeses, pauses and switches', async () => {
  const b = await boot();
  b.plug();
  b.gate.setPaused(E, 'k', true);
  b.gate.setOnly(E, 'anthropic', true);
  b.keys.forget(E);
  assert.deepEqual([b.keys.list(E), b.gate.state(E), b.gate.only(E).size], [[], { paused: [], cords: [] }, 0]);
});

test('through the desk: a board saved with its yes, a pause, the switch, and what an owner alone may do', async (t) => {
  const w = await bootAuth(t, { keyed: true }),
    put = (p, body) => w.call(`/desk/api/${p}`, { method: 'PUT', body, headers: { origin: w.base } });
  assert.equal((await put('keys/paused/k', { on: true })).status, 401);
  await w.call('/login?check=open-key');
  const [desk] = (await (await w.call('/desk/api/state')).json()).boards,
    { id } = await w.keys.add(E, { service: 'anthropic', key: KEY });
  const saved = await (
    await put('boards/desk', {
      ...desk,
      layout: { ...desk.layout, panes: [pane('k', 'key', { key: id }), pane('a', 'ai')], cables: [cord('k', 'a')] },
      keys: [
        { via: 'k', card: 'a', key: id },
        { via: 'k', card: 'x', key: id },
      ],
    })
  ).json();
  assert.deepEqual([saved.board.layout.cables.length, saved.nots.map((n) => n.card)], [1, ['x']]);
  assert.equal((await put('keys/paused/k', { on: true })).status, 200);
  assert.equal((await put(`keys/${id}/only`, { on: true })).status, 200);
  assert.equal((await put('keys/key-000000000000/only', { on: true })).status, 404);
  const got = await (await w.call(`/desk/api/keys?since=${Date.now() - 1000}`)).json();
  assert.deepEqual(
    [got.paused, got.cords, got.keys[0].only, got.keys[0].use.calls],
    [['k'], [{ board: 'desk', via: 'k', card: 'a', key: id }], true, 0],
  );
  assert.doesNotMatch(JSON.stringify(got), /sk-ant/);
  assert.equal((await put('keys/cords/k', { board: 'desk', card: 'a', key: id })).status, 200);
  assert.equal((await put('keys/cords/k', { board: 'desk', card: 'zz', key: id })).status, 409);
  // A yes is for what was plugged in on the page: 409 when something else reaches the card by then.
  const now = (await (await w.call('/desk/api/state')).json()).boards.find((x) => x.id === 'desk');
  const more = await put('boards/desk', {
    ...now,
    layout: {
      ...now.layout,
      panes: [...now.layout.panes, pane('n', 'note')],
      cables: [...now.layout.cables, { from: 'n', out: 'text', to: 'a', in: 'text' }],
    },
  });
  assert.equal(more.status, 200);
  const yes = (fed) => put('keys/cords/k', { board: 'desk', card: 'a', key: id, fed }),
    no = await yes([]);
  assert.equal(no.status, 409);
  assert.match((await no.json()).error, /plugged in meanwhile/);
  assert.equal((await yes(['n', 'k'])).status, 200);
});

/** A log that keeps its entries here, and can be made to fail. */
function log() {
  const all = [],
    x = { all, down: false },
    put = (e) => {
      all.push(e);
      return `e${all.length}`;
    };
  x.trail = {
    ...NO_TRAIL,
    act: (e) => {
      if (x.down) throw new Unwritten();
      return put(e);
    },
    tell: (e) => (x.down ? '' : put(e)),
  };
  x.take = () => all.splice(0).map((e) => [e.do, e.card ?? e.via ?? e.service, e.key].filter(Boolean).join(' '));
  return x;
}

test('the log: a use that isn’t allowed leaves no entry, one that is has its entry before the key goes, and without the log no key goes', async () => {
  const x = log(),
    b = await boot({ trail: x.trail });
  b.plug();
  b.gate.setOnly(E, 'anthropic', true);
  x.take();
  assert.match(await b.run('b'), ONLY);
  assert.deepEqual(
    x.take().filter((e) => e.startsWith('key')),
    [],
  );
  assert.equal(b.sent.length, 0);
  assert.equal(await b.run('a'), '');
  assert.deepEqual(
    x.take().filter((e) => e.startsWith('key')),
    [`key a ${b.id}`],
  );
  b.gate.setPaused(E, 'k', true);
  x.take();
  assert.match(await b.run('a'), /paused/);
  assert.deepEqual(
    x.take().filter((e) => e.startsWith('key')),
    [],
  );
  b.gate.setPaused(E, 'k', false);
  x.down = true;
  assert.match(await b.run('a'), /write this down/);
  assert.throws(() => b.out.keyFor(E, 'anthropic', { card: 'a' }), Unwritten);
  assert.equal(b.sent.length, 1);
  // The key in .env the same.
  x.down = false;
  x.take();
  b.gate.setOnly(E, 'anthropic', false);
  b.keys.remove(E, b.id);
  x.take();
  assert.equal(b.out.keyFor(E, 'anthropic', { card: 'b' }), ENV);
  assert.deepEqual(x.take(), ['key b env']);
  x.down = true;
  assert.throws(() => b.out.keyFor(E, 'anthropic', { card: 'b' }), Unwritten);
});

test('the log: a cord’s yes, a pause and the switch are written down; what opens a key waits for the log, what closes it doesn’t', async () => {
  const x = log(),
    b = await boot({ trail: x.trail }),
    yes = { card: 'a', key: b.id, via: 'k' };
  b.plug();
  assert.deepEqual(x.take(), [`key-on a ${b.id}`]);
  b.gate.setPaused(E, 'k', true);
  b.gate.setPaused(E, 'k', false);
  b.gate.setOnly(E, 'anthropic', true);
  b.gate.setOnly(E, 'anthropic', false);
  assert.deepEqual(x.take(), [
    'key-paused k',
    'key-resumed k',
    'key-plugged-only anthropic',
    'key-everywhere anthropic',
  ]);
  x.down = true;
  assert.equal(b.gate.setPaused(E, 'k', true).status, 200);
  assert.throws(() => b.gate.setPaused(E, 'k', false), Unwritten);
  assert.deepEqual(b.gate.state(E).paused, ['k']);
  assert.equal(b.gate.setOnly(E, 'anthropic', true).status, 200);
  assert.throws(() => b.gate.setOnly(E, 'anthropic', false), Unwritten);
  assert.ok(b.gate.only(E).has('anthropic'));
  x.down = false;
  b.save((l) => {
    l.cables = [];
  });
  assert.deepEqual(x.take(), [`key-off a ${b.id}`]);
  // Plugged in again while the log can't be written: the board is saved, the cord has no yes.
  x.down = true;
  const out = b.save(
    (l) => {
      l.cables.push(cord('k', 'a'));
    },
    [yes],
  );
  assert.equal(out.status, 200);
  assert.match(out.nots[0].error, /write this down/);
  assert.equal(b.board().layout.cables.length, 1);
  assert.deepEqual(b.gate.state(E).cords, []);
});
