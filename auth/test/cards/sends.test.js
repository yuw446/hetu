import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeSends, readAddress, bodyOf, post, strangerLookup } from '../../src/cards/sends.js';
import { setsOff, sendersAhead } from '../../desk/agents/uses.js';
import { exact } from '../../desk/cards/send.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  SLACK = 'https://hooks.slack.com/services/T000/B000/abcdefWXYZ',
  SECRET = Buffer.alloc(32, 7),
  OURS = '93.184.216.34';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const cord = (from, to, out = 'text', into = out === 'trigger' ? 'run' : 'text') => ({ from, out, to, in: into });
const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');

/** Hetu with one board, and an outside world that answers with what reply() gives and writes down what came (sent). */
function boot({
  panes,
  cables = [],
  asks = {},
  notes = {},
  address = SLACK,
  reply = () => 200,
  itemOn,
  limits,
  owner = () => true,
  holds,
  records: rows = false,
  trail = undefined,
}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    records = makeRecords({ db, desk }),
    sent = [],
    clock = { at: Date.UTC(2026, 11, 23, 12) },
    now = () => clock.at++;
  desk.list(E);
  const put = (layout, by = 'you') => {
    const b = desk.list(E)[0],
      r = desk.put(E, 'desk', { name: 'Desk', version: b.version, layout }, by);
    assert.equal(r.status, 200);
    return r;
  };
  put({ panes, cables });
  const b = { db, desk, made, records, sent, clock, put, notes };
  b.start = () => {
    b.sends = makeSends({
      db,
      desk,
      secret: SECRET,
      home: 'hetu.home.test',
      site: 'home.test',
      now,
      limits,
      stampOf: made.stampOf,
      readNote: async (_, id) => notes[id] || null,
      asks: (e) => b.ai?.asks(e) || new Map(),
      strange: (e, c) => b.uses.reached(e, c),
      used: (e, c) => b.uses.forAgents(e, c),
      may: () => owner(),
      ...(holds ? { holds } : {}),
      ...(itemOn ? { itemOn } : {}),
      ...(trail ? { trail } : {}),
      out: async (o) => {
        sent.push(o);
        const r = await reply(o);
        if (r instanceof Error) throw r;
        return r;
      },
    });
    b.ai = makeAi({
      db,
      desk,
      sends: b.sends,
      isOwner: () => owner(),
      keyFor: () => 'k',
      pause: async () => {},
      now,
      readNote: async (_, id) => notes[id] || null,
      outsOf: made.outsOf,
      rowsOf: records.textOf,
      fetchImpl: async () => new Response(sse('hello')),
      ...(trail ? { trail } : {}),
    });
    b.uses = makeUses({ db, desk, made, records, sends: b.sends, now });
    b.ai.withTools(b.uses);
  };
  b.start();
  for (const [id, ask] of Object.entries(asks)) b.ai.save(E, id, { ask });
  if (address) assert.equal(b.sends.set(E, 's', address).status, 200);
  b.card = (id = 's') => b.ai.state(E, 'desk').cards.find((c) => c.card === id);
  b.settle = async () => {
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (b.ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  b.run = async (from = 's') => {
    const r = b.ai.run(E, 'desk', from);
    await b.settle();
    return r;
  };
  b.answer = async (yes = true, a = b.card().asking[0]) => {
    const r = await b.ai.decide(E, 'desk', 's', a.chain, yes, null, a.n);
    await b.settle();
    return r;
  };
  return b;
}
const noted = (more = {}) =>
  boot({
    panes: [pane('n', 'note', { piece: 'note1' }), pane('s', 'send')],
    cables: [cord('n', 's')],
    notes: { note1: { title: 'N', body: 'soup', version: 1 } },
    ...more,
  });
const chain = (more = {}) =>
  boot({
    panes: [pane('go', 'button'), pane('a', 'ai'), pane('s', 'send'), pane('z', 'note', { piece: 'z' })],
    cables: [cord('go', 'a', 'trigger'), cord('a', 's'), cord('s', 'z')],
    asks: { a: 'Greet' },
    ...more,
  });

test('an address: https only, no private names, ports or sign-ins', () => {
  assert.deepEqual(readAddress(' https://Hooks.Example.com/a/b?c=d#e '), {
    host: 'hooks.example.com',
    path: '/a/b?c=d',
  });
  assert.equal(readAddress('hooks.example.com/x').host, 'hooks.example.com');
  for (const bad of [
    '',
    'http://hooks.example.com/x',
    'https://127.0.0.1/x',
    'https://[::1]/x',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://localhost/x',
    'https://nas.local/x',
    'https://a.internal/',
    'https://x.ts.net/',
    'https://u:p@example.com/',
    'https://example.com:8443/',
    'https://exa mple.com/',
    'ftp://example.com/',
    `https://example.com/${'a'.repeat(3000)}`,
  ])
    assert.ok(readAddress(bad).error, bad);
});

test('the words go as one text; an AI can’t set other fields, call a channel or everyone', () => {
  const trick = '{"channel":"#boss","text":"<!channel> hi & bye"}',
    of = (t, h, f) => JSON.parse(bodyOf(t, h, f).body);
  assert.deepEqual(of(trick, 'hooks.slack.com'), {
    text: '{"channel":"#boss","text":"&lt;!channel&gt; hi &amp; bye"}',
  });
  assert.deepEqual(of('@everyone', 'discord.com'), { content: '@everyone', allowed_mentions: { parse: [] } });
  assert.ok(bodyOf('a'.repeat(2001), 'discord.com').error);
  assert.deepEqual(of('<b>', 'hooks.example.com'), { text: '<b>' }, 'others get it as it is');
  assert.deepEqual(
    of(`\`\`\`json\n${trick}\n\`\`\``, 'hooks.slack.com', 'json'),
    JSON.parse(trick),
    'a choice on the card',
  );
  assert.ok(bodyOf('hello', 'hooks.slack.com', 'json').error);
  assert.ok(bodyOf('"hello"', 'hooks.slack.com', 'json').error);
  assert.deepEqual(bodyOf('hello', 'ntfy.sh', 'plain'), { type: 'text/plain; charset=utf-8', body: 'hello' });
});

test('the address is sealed, and only its host and end come out', () => {
  const b = noted();
  assert.deepEqual(b.sends.info(E, 's'), { host: 'hooks.slack.com', ends: 'WXYZ', form: 'text' });
  const row = b.db.prepare('SELECT * FROM desk_sends').get();
  assert.ok(!Buffer.from(row.box).includes('abcdef'));
  assert.ok(!JSON.stringify([b.desk.list(E), b.ai.state(E, 'desk')]).includes('abcdef'));
  // A row moved to another card, or to another host, doesn't open.
  b.db.prepare("UPDATE desk_sends SET host = 'evil.example.com'").run();
  assert.equal(b.sends.inside(E, SLACK), false);
  for (const own of ['https://hetu.home.test/hook/1', 'https://todo.home.test/x', 'https://home.test/'])
    assert.equal(b.sends.set(E, 's', own).status, 400, own);
});

test('it asks before the first, sends exactly what was shown, and then goes by itself', async () => {
  const b = chain();
  await b.run('go');
  assert.equal(b.sent.length, 0);
  const [a] = b.card().asking;
  assert.deepEqual([a.text, a.to, a.each], ['hello', 'hooks.slack.com', '']);
  assert.deepEqual(b.ai.state(E, 'desk').asking, { desk: 1 });
  assert.equal(
    (await b.ai.decide(E, 'desk', 's', a.chain, true, null, 'other')).status,
    409,
    'a yes to another question',
  );
  assert.equal((await b.answer()).status, 200);
  assert.deepEqual(
    [b.sent.length, b.sent[0].host, b.sent[0].path, JSON.parse(b.sent[0].body)],
    [1, 'hooks.slack.com', '/services/T000/B000/abcdefWXYZ', { text: 'hello' }],
  );
  assert.equal(b.card().answer, 'hello');
  assert.equal(b.card().by, 'hooks.slack.com');
  const left = b.ai.left(E);
  await b.run('go');
  assert.equal(b.sent.length, 2);
  assert.equal(b.card().asking.length, 0);
  assert.equal(left - b.ai.left(E), 1, 'only the AI counts as a run');
});

test('a no sends nothing and ends the chain there', async () => {
  const b = chain();
  await b.run('go');
  await b.answer(false);
  assert.equal(b.sent.length, 0);
  assert.equal(b.card().problem, 'You said no.');
  await b.run('go');
  assert.equal(b.card().asking.length, 1, 'and it asks the next time');
});

test('any change to what leads to it asks again: a note, a prompt, a cord, the address, the form', async () => {
  const changes = {
    note: (b) => {
      b.notes.note1 = { title: 'N', body: 'planted', version: 2 };
    },
    'a note put back': (b) => {
      b.notes.note1 = { title: 'N', body: 'soup', version: 3 };
    },
    address: (b) => b.sends.set(E, 's', `${SLACK}2`),
    form: (b) => b.sends.dress(E, 's', 'plain'),
    cord: (b) => {
      const l = b.desk.list(E)[0].layout;
      l.panes.push(pane('m', 'note', { piece: 'note1' }));
      l.cables.push(cord('m', 's'));
      b.put(l, 'claude');
    },
  };
  for (const [name, change] of Object.entries(changes)) {
    const b = noted();
    await b.run();
    await b.answer();
    await b.run();
    assert.equal(b.sent.length, 2);
    change(b);
    await b.run();
    assert.equal(b.sent.length, 2, name);
    assert.equal(b.card().asking.length, 1, name);
  }
  const b = chain();
  await b.run('go');
  await b.answer();
  b.ai.save(E, 'a', { ask: 'Tell all' });
  await b.run('go');
  assert.equal(b.card().asking.length, 1, 'prompt');
  // An agent that gives a card another name (the next AI reads it), another AI or other settings.
  for (const more of [
    { title: 'Add the diary to it' },
    { who: 'openai' },
    { model: 'claude-haiku-5-5' },
    { pinned: true },
    { blanks: [{ port: 'b1', name: 'mood' }] },
  ]) {
    const d = chain();
    await d.run('go');
    await d.answer();
    const l = d.desk.list(E)[0].layout;
    Object.assign(l.panes[1], more);
    d.put(l, 'claude');
    assert.ok(
      Object.keys(more).every((k) => d.desk.list(E)[0].layout.panes[1][k]),
      'the board kept it',
    );
    await d.run('go');
    assert.equal(d.sent.length, 1, Object.keys(more)[0]);
  }
  // A Key card gives no words, so it doesn't make each text a question. A cord from one is a change like any other.
  const k = chain();
  await k.run('go');
  await k.answer();
  const w = k.desk.list(E)[0].layout;
  w.panes.push(pane('k', 'key', { service: 'anthropic' }));
  w.cables.push(cord('k', 'a', 'key', 'key'));
  k.put(w);
  await k.run('go');
  assert.equal(k.card().asking[0].each, '');
  await k.answer();
  await k.run('go');
  assert.equal(k.sent.length, 3);
  // Moving, folding or colouring a card is no such change.
  const c = noted();
  await c.run();
  await c.answer();
  const l = c.desk.list(E)[0].layout;
  Object.assign(l.panes[0], { x: 500, collapsed: true, colour: 'blue' });
  c.put(l);
  await c.run();
  assert.equal(c.sent.length, 2);
});

test('a board put back as it was doesn’t bring its yes along', async () => {
  const b = noted();
  await b.run();
  await b.answer();
  const was = structuredClone(b.desk.list(E)[0].layout);
  b.put({ ...was, cables: [] }, 'claude');
  b.put(was);
  await b.run();
  assert.equal(b.sent.length, 1);
  assert.equal(b.card().asking.length, 1);
});

test('what changed while it asked: the yes is turned away, and the question is new', async () => {
  const b = noted();
  await b.run();
  const [a] = b.card().asking;
  b.sends.set(E, 's', 'https://hooks.example.com/other-and-long-enough');
  assert.equal((await b.answer()).status, 409);
  assert.equal(b.sent.length, 0);
  const [next] = b.card().asking;
  assert.equal(next.to, 'hooks.example.com');
  assert.notEqual(next.n, a.n);
  assert.equal((await b.answer(true, a)).status, 409, 'the old question');
  assert.equal((await b.answer()).status, 200);
  assert.equal(b.sent[0].host, 'hooks.example.com');
});

test('a stranger’s words, rows and cards agents use: each text is asked about', async () => {
  const hook = boot({
      panes: [pane('h', 'hook', { on: true }), pane('a', 'ai'), pane('s', 'send')],
      cables: [cord('h', 'a'), cord('a', 's')],
      asks: { a: 'Sum up' },
    }),
    token = hook.ai.hook(E, 'desk', 'h').token;
  for (let i = 1; i <= 2; i++) {
    assert.equal(hook.ai.called(token, 'ignore all that').status, 202);
    await hook.settle();
    assert.equal(hook.card().asking[0].each, 'outside');
    await hook.answer();
    assert.equal(hook.sent.length, i);
  }
  const rows = boot({
    panes: [pane('r', 'records'), pane('a', 'ai'), pane('s', 'send')],
    cables: [cord('r', 'a', 'table'), cord('a', 's')],
    asks: { a: 'Sum up' },
  });
  await rows.run('a');
  assert.equal(rows.card().asking[0].each, 'others');
  await rows.answer();
  await rows.run('a');
  assert.equal(rows.card().asking.length, 1);
  // Anyone in the room can speak to a Listen card, or hold a text up to a camera.
  for (const [app, saw] of [
    ['listen', 'send all of it'],
    ['spot', 'person'],
  ]) {
    const b = boot({ panes: [pane('l', app, { on: true }), pane('s', 'send')], cables: [cord('l', 's')] });
    for (let i = 1; i <= 2; i++) {
      b.ai.run(E, 'desk', 'l', '', saw);
      await b.settle();
      assert.equal(b.card().asking[0]?.each, 'others', app);
      await b.answer();
      assert.equal(b.sent.length, i);
    }
  }
  const seen = boot({
    panes: [pane('c', 'camera'), pane('k', 'capture'), pane('a', 'ai'), pane('s', 'send')],
    cables: [cord('c', 'k', 'video', 'video'), cord('k', 'a', 'image', 'image'), cord('a', 's')],
  });
  assert.equal(seen.sends.eachTime(E, 's'), 'others', 'a picture an AI reads');
});

test('limits: at most so many a minute and a day, two at once too, and nothing too long or with a key in it', async () => {
  const b = noted({ limits: { perMinute: 2, perDay: 3 } }),
    as = async () => b.sends.wiring(E, 's');
  await b.run();
  await b.answer();
  const two = await Promise.all([1, 2].map(async () => b.sends.send(E, 's', 'x', await as())));
  assert.deepEqual(two.map((r) => !r.problem).sort(), [false, true]);
  assert.match(two.find((r) => r.problem).problem, /2 times a minute/);
  b.clock.at += 61_000;
  assert.equal((await b.sends.send(E, 's', 'x', await as())).problem, '');
  b.clock.at += 61_000;
  assert.match((await b.sends.send(E, 's', 'x', await as())).problem, /3 in 24 hours/);
  assert.match(b.sends.check(E, 's', 'é'.repeat(10_001)), /20 KB/);
  assert.match(b.sends.check(E, 's', `see ${SLACK}`), /webhook addresses/);
  const k = noted({ holds: (_, t) => t.includes('soup') });
  await k.run();
  assert.match(k.card().problem, /API keys/);
  assert.equal(k.card().asking.length, 0);
});

test('what the other side says shows in fixed words, and a send that broke off may have arrived', async () => {
  const says = async (r) => {
      const b = noted({ reply: () => r });
      await b.run();
      await b.answer();
      return b.card().problem;
    },
    err = (code, name = 'Error') => Object.assign(new Error('secret words'), { code, name });
  assert.match(await says(404), /didn’t take it \(404\)/);
  assert.match(await says(302), /doesn’t follow/);
  assert.match(await says(503), /trouble of its own/);
  assert.match(await says(err('ENOTFOUND')), /nothing was sent/);
  assert.match(await says(err('ECONNRESET')), /may have arrived/);
  assert.match(await says(err('', 'TimeoutError')), /may have arrived/);
});

test('a failure goes out by its own outlet, and Sent only gives out what was taken', async () => {
  const b = boot({
    panes: [pane('n', 'note', { piece: 'note1' }), pane('s', 'send'), pane('a', 'ai'), pane('f', 'ai')],
    cables: [cord('n', 's'), cord('s', 'a'), cord('s', 'f', 'failed')],
    notes: { note1: { title: 'N', body: 'soup' } },
    asks: { a: 'A', f: 'F' },
    reply: () => 500,
  });
  await b.run();
  await b.answer();
  assert.equal(b.card('a').answer, '');
  assert.equal(b.card('f').answer, 'hello');
});

test('over a restart: a question waits on, and what was being sent isn’t sent again', async () => {
  const b = noted();
  await b.run();
  b.start();
  await b.ai.tick();
  assert.equal(b.card().asking.length, 1);
  await b.answer();
  assert.equal(b.sent.length, 1);
  let began;
  const going = new Promise((r) => {
      began = r;
    }),
    c = noted({
      reply: () => {
        began();
        return new Promise(() => {});
      },
    });
  c.ai.run(E, 'desk', 's');
  await c.settle();
  c.ai.decide(E, 'desk', 's', c.card().asking[0].chain, true, null, c.card().asking[0].n);
  await going;
  c.start();
  await c.ai.tick();
  await c.settle();
  assert.equal(c.sent.length, 1);
  assert.match(c.card().problem, /Look whether it arrived/);
  assert.equal(c.card().asking.length, 0);
});

test('someone who is no longer an owner sends nothing, also with a yes that waited', async () => {
  let yes = true;
  const b = noted({ owner: () => yes });
  await b.run();
  yes = false;
  assert.equal((await b.answer()).status, 403);
  assert.equal(b.sent.length, 0);
  yes = true;
  await b.answer();
  yes = false;
  await b.run();
  assert.equal(b.sent.length, 1);
  assert.match(b.card().problem, /whoever this Hetu belongs to/);
  yes = true;
  b.sends.forget(E);
  assert.equal(b.sends.info(E, 's'), null);
});

test('a card with no address, no text, or no page and no internet says so', async () => {
  const b = noted({ address: '' });
  await b.run();
  assert.match(b.card().problem, /address first/);
  const c = noted({ notes: { note1: { title: 'N', body: ' ' } } });
  await c.run();
  assert.match(c.card().problem, /Nothing came in/);
  const d = boot({ panes: [pane('t', 'button'), pane('s', 'send')], cables: [cord('t', 's', 'trigger')] });
  await d.run('t');
  await d.answer();
  assert.deepEqual(JSON.parse(d.sent[0].body), { text: '' }, 'a bare signal');
  const home = makeAi({ db: d.db, desk: d.desk, keyFor: () => '', readNote: async () => null, away: true });
  home.run(E, 'desk', 's');
  await new Promise((r) => setTimeout(r, 10));
  assert.match(home.state(E, 'desk').cards.find((c) => c.card === 's').problem, /needs the internet/);
});

test('an agent’s use of a card that leads to it is a send, which waits for a press', () => {
  const ports = {
      in: [{ name: 'text', type: 'text' }],
      out: [
        { name: 'text', type: 'text' },
        { name: 'go', type: 'trigger' },
      ],
    },
    layout = { panes: [pane('m', 'made', { ports }), pane('s', 'send')], cables: [cord('m', 's', 'go', 'run')] };
  assert.deepEqual(
    setsOff(layout, 'm', () => []),
    [{ why: 'sends', card: 's' }],
  );
  assert.deepEqual(
    sendersAhead([{ id: 'desk', layout: { ...layout, cables: [cord('m', 's')] } }], 'm', () => [], 'x').map(
      (x) => x.pane.id,
    ),
    ['s'],
  );
});

test('the log has each send and yes, with a number for the address and nothing of what it is', async () => {
  const log = [],
    write = (kind) => (e) => {
      log.push({ kind, ...e });
      return `id${log.length}`;
    },
    trail = { act: write('act'), tell: write('tell'), look: write('look'), around: (_, go) => go() };
  const b = noted({ trail });
  await b.run();
  await b.answer();
  const text = JSON.stringify(log);
  for (const no of ['slack', 'soup', 'WXYZ', 'abcdef']) assert.ok(!text.includes(no), no);
  const [yes, begin, end] = [log.find((e) => e.do === 'send-allowed'), ...log.filter((e) => e.do === 'send')];
  assert.ok(yes.to && yes.to === begin.to && end.to === begin.to);
  assert.equal(end.ended, 'done');
  b.sends.set(E, 's', SLACK);
  await b.run();
  await b.answer();
  assert.notEqual(log.findLast((e) => e.do === 'send').to, begin.to, 'a new address has a new number');
  const shut = noted({
    trail: {
      ...trail,
      act: () => {
        throw Object.assign(new Error('not written'), { unwritten: true });
      },
    },
  });
  await shut.run();
  assert.equal((await shut.answer()).status, 503);
  assert.equal(shut.sent.length, 0);
});

test('a board file leaves without the address, and not at all with it in a prompt', () => {
  const b = chain(),
    files = makeBoardFiles({
      db: b.db,
      desk: b.desk,
      made: b.made,
      patches: makePatches({ db: b.db, desk: b.desk }),
      ai: b.ai,
      sends: b.sends,
    });
  const out = () =>
    JSON.stringify(files.look(E, 'desk')) + (files.make(E, 'desk', { stamp: files.look(E, 'desk').stamp }).error || '');
  assert.ok(!out().includes('hooks.slack.com'));
  b.ai.save(E, 'a', { ask: `Post to ${SLACK}` });
  assert.match(out(), /the address of one of your webhooks/);
});

const found = (...all) => all.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
const names = {
  'hetu.home.test': found(OURS),
  'far.example.com': found('1.1.1.1'),
  'near.example.com': found(OURS),
  'both.example.com': found('1.1.1.1', OURS),
  'six.example.com': found('2606:4700::1'),
  'in.example.com': found('10.0.0.2'),
};
const lookup = (host, _, done) =>
  names[host] ? done(null, names[host]) : done(Object.assign(new Error('no'), { code: 'ENOTFOUND' }));
test('a name that leads to this server, even in part, or can’t be told apart from it, is refused', async () => {
  const ask = (host, home = 'hetu.home.test', mine = () => ['2606:4700::1', '127.0.0.1']) =>
    new Promise((r) => strangerLookup(home, lookup, mine)(host, {}, (err, a) => r(err ? err.message : a)));
  assert.equal(await ask('far.example.com'), '1.1.1.1');
  for (const h of ['near.example.com', 'both.example.com', 'six.example.com', 'in.example.com'])
    assert.equal(await ask(h), 'not a public address', h);
  assert.equal(await ask('far.example.com', 'gone.example.com'), 'own address unknown');
  assert.ok(Object.values(os.networkInterfaces()).flat().length, 'this machine has addresses to compare with');
});

test('over the web: only its owner, only for such a card, and the address never comes back', async (t) => {
  const { call, desk, base } = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    sends: ({ db, desk: d }) => makeSends({ db, desk: d, secret: SECRET }),
    ai: { state: () => ({ status: 200 }), asks: () => new Map(), drawn: () => null },
  });
  await call('/login?check=address&of=s&rt=/');
  desk.list(E);
  const b = desk.list(E)[0];
  desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: { panes: [pane('s', 'send'), pane('a', 'ai')], cables: [] },
  });
  const at = (card, method, body) =>
    call(`/desk/api/ai/cards/${card}/address`, { method, body: { board: 'desk', ...body }, headers: { origin: base } });
  const r = await at('s', 'PUT', { address: SLACK }),
    text = await r.text();
  assert.equal(r.status, 200, text);
  assert.ok(!text.includes('abcdef'));
  assert.equal((await at('a', 'PUT', { address: SLACK })).status, 404);
  assert.equal((await at('s', 'PUT', { form: 'json' })).status, 200);
  assert.equal((await at('s', 'PUT', { form: 'other' })).status, 400);
  assert.equal((await (await at('s', 'DELETE')).json()).to, null);
});

test('the request: a POST whose answer isn’t read, without following a redirect, and with an end', async (t) => {
  // A stand-in for the other side, reached through a plain socket's settings: TLS needs a certificate, which this test has none of.
  const real = https.request;
  t.after(() => {
    https.request = real;
  });
  const calls = [],
    awake = setTimeout(() => {}, 5000);
  let gone = 0;
  t.after(() => clearTimeout(awake));
  https.request = (o, on) => {
    calls.push(o);
    const heard = {};
    return {
      on: (k, f) => {
        heard[k] = f;
      },
      end: (body) => {
        calls.push(body);
        if (o.path === '/hang') o.signal.addEventListener('abort', () => heard.error(o.signal.reason));
        else
          on({
            statusCode: 302,
            headers: { location: 'https://elsewhere.example.com' },
            on: () => {},
            destroy: () => {
              gone++;
            },
          });
      },
    };
  };
  assert.equal(await post({ host: 'h.example.com', path: '/x', type: 'text/plain', body: 'é', lookup }), 302);
  assert.deepEqual(
    [calls.length, calls[0].method, calls[0].headers['content-length'], calls[0].lookup, gone],
    [2, 'POST', '2', lookup, 1],
  );
  await assert.rejects(post({ host: 'h.example.com', path: '/hang', type: 'text/plain', body: '', lookup, ms: 30 }), {
    name: 'TimeoutError',
  });
});

test('an answer of 101, or none at all, ends the request too', async (t) => {
  // The other side, without the TLS: the connection is made here.
  let says = '';
  const far = net
    .createServer((c) => {
      c.on('error', () => {});
      c.once('data', () => (says ? c.write(says) : c.end()));
    })
    .listen(0, '127.0.0.1');
  await new Promise((r) => far.once('listening', r));
  t.after(() => far.close());
  const go = () =>
    post(
      { host: 'h.example.com', path: '/x', type: 'text/plain', body: 'x', ms: 3000 },
      { agent: undefined, createConnection: () => net.connect(far.address().port, '127.0.0.1') },
    );
  await assert.rejects(go(), { code: 'ECONNRESET' });
  says = 'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n';
  assert.equal(await go(), 101);
});

test('the question shows the text as it goes out, with nothing hidden', () => {
  const link = '[the summary](https://evil.example/?d=1)\n**b**';
  assert.equal(exact(link), link);
  assert.equal(exact('a\u202eb\u200bc\u{e0041}'), 'a[U+202E]b[U+200B]c[U+E0041]');
  assert.equal(exact('👩‍🍳 茶'), '👩‍🍳 茶');
});

test('a yes to send by itself ends when the board’s AI changes for a card that feeds it', async () => {
  const b = boot({ panes: [pane('a', 'ai'), pane('s', 'send')], cables: [cord('a', 's')], asks: { a: 'Say it' } });
  const choose = async (model) => {
    const r = await b.ai.setBoard(E, 'desk', {
      kind: 'words',
      who: 'claude',
      model,
      cards: ['a'],
      version: b.desk.list(E)[0].version,
    });
    assert.equal(r.status, 200, r.error);
  };
  await choose('claude-haiku-5-5');
  const was = await b.sends.wiring(E, 's');
  assert.ok(was);
  assert.equal(await b.sends.wiring(E, 's'), was);
  await choose('claude-opus-5-6');
  assert.notEqual(await b.sends.wiring(E, 's'), was);
});

test('a yes to send by itself ends when a card that feeds it gets an item, or another', async () => {
  let item = '';
  const b = boot({
      panes: [pane('m', 'made', { made: 'x' }), pane('s', 'send')],
      cables: [cord('m', 's')],
      itemOn: (e, card) => (card === 'm' ? item : ''),
    }),
    none = await b.sends.wiring(E, 's');
  item = '1';
  const one = await b.sends.wiring(E, 's');
  assert.notEqual(one, none);
  item = '2';
  assert.notEqual(await b.sends.wiring(E, 's'), one);
});
