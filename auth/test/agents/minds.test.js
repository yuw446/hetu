import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeKeys, outside } from '../../src/people/keys.js';
import { MINDS, refusal, whyRefused } from '../../desk/agents/minds.js';
import { migrate } from '../../desk/boards/layout.js';
import { priced } from '../../src/agents/usage.js';

const E = 'fran@example.com',
  ROUTER = 'key-0123456789ab';
const sse = (...events) =>
  new Response(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''));
/** What each AI's answer looks like on the wire: "hello there", with a little used. */
const ANSWERS = {
  openai: () =>
    sse(
      { type: 'response.created', response: {} },
      { type: 'response.output_text.delta', delta: 'hello ' },
      { type: 'response.output_text.delta', delta: 'there' },
      {
        type: 'response.completed',
        response: {
          model: 'gpt-6.2-sol-2026-11-01',
          usage: { input_tokens: 1000, output_tokens: 500, input_tokens_details: { cached_tokens: 0 } },
        },
      },
    ),
  gemini: () =>
    sse(
      {
        candidates: [{ content: { parts: [{ text: 'let me think', thought: true }, { text: 'hello ' }] } }],
        usageMetadata: { promptTokenCount: 1000 },
      },
      {
        candidates: [{ content: { parts: [{ text: 'there' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 300 },
      },
    ),
  chat: () =>
    sse(
      { choices: [{ delta: { role: 'assistant', content: 'hello ' } }] },
      { choices: [{ delta: { content: 'there' }, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 500, cost: 0.03 } },
      '[DONE]',
    ),
};
/** One Semantic card set to who, whose AI answers with reply(url, options), and what was sent to it. */
function boot(more, { reply, app = 'ai', hasKey = () => true, ...rest } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    sent = [],
    [b] = desk.list(E);
  desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: { panes: [{ id: 'a', app, x: 0, y: 0, w: 360, h: 360, ...more }] },
  });
  const take = (out) => async (url, o) => {
    sent.push({ out, url, headers: o.headers, body: o.body && JSON.parse(o.body) });
    return reply(url, o);
  };
  const ai = makeAi({
    db,
    desk,
    hasKey,
    keyFor: (_, service) => (hasKey(E, service) ? `${service}-key` : ''),
    pause: async () => {},
    readNote: async () => null,
    fetchImpl: take(false),
    outFetch: take(true),
    routers: {
      list: () => [{ id: ROUTER, name: 'My router', works: true }],
      get: (_, id) => (id === ROUTER ? { name: 'My router', base: 'https://llm.example.com/v1', key: 'rk' } : null),
    },
    ...rest,
  });
  ai.save(E, 'a', { ask: 'Say hello' });
  const card = () => ai.state(E, 'desk').cards[0];
  const go = async () => {
    ai.run(E, 'desk', 'a');
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (card().state === 'idle') return card();
    }
    throw new Error('never settled');
  };
  return { ai, sent, card, go, desk };
}

test('each AI is asked in its own way, and its answer, tokens and cost are read', async () => {
  const ways = [
    [
      { who: 'openai' },
      ANSWERS.openai,
      'OpenAI',
      'https://api.openai.com/v1/responses',
      'authorization',
      'Bearer openai-key',
      0.007,
    ],
    [
      { who: 'gemini', model: 'gemini-3.1-flash-lite' },
      ANSWERS.gemini,
      'Gemini',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:streamGenerateContent?alt=sse',
      'x-goog-api-key',
      'gemini-key',
      0.001,
    ],
    [
      { who: ROUTER, model: 'some/model:free' },
      ANSWERS.chat,
      'My router',
      'https://llm.example.com/v1/chat/completions',
      'authorization',
      'Bearer rk',
      0.03,
    ],
  ];
  for (const [pane, reply, name, url, header, value, cost] of ways) {
    const b = boot(pane, { reply }),
      c = await b.go();
    assert.deepEqual([c.answer, c.problem, c.by], ['hello there', '', name]);
    assert.equal(b.sent[0].url, url);
    assert.equal(b.sent[0].headers[header], value);
    assert.equal(b.sent[0].out, name === 'My router', 'a typed address goes out the guarded way');
    assert.match(JSON.stringify(b.sent[0].body), /one step in a chain/);
    assert.match(JSON.stringify(b.sent[0].body), /Instruction: Say hello/);
    const u = b.ai.state(E, 'desk').usage.total.day;
    assert.deepEqual([u.in, u.out, u.runs, Number(u.cost.toFixed(5))], [1000, 500, 1, cost]);
    assert.equal(b.ai.history(E, 'a')[0].by, name);
  }
});

test("a card with nothing chosen is still Claude's, on the model Hetu is set to", async () => {
  const b = boot(
    {},
    {
      model: 'claude-sonnet-5-6',
      reply: () =>
        sse(
          { type: 'message_start', message: { usage: { input_tokens: 9 } } },
          { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
        ),
    },
  );
  assert.deepEqual([(await b.go()).answer, b.card().by], ['hi', 'Claude']);
  assert.equal(b.sent[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(b.sent[0].body.model, 'claude-sonnet-5-6');
  assert.equal(b.sent[0].headers['x-api-key'], 'anthropic-key');
});

test('a refusal, an answer cut off and one that breaks off say so, whoever answers', async () => {
  const text = { choices: [{ delta: { content: 'half' } }] };
  const cases = [
    [
      { who: 'openai' },
      () => sse({ type: 'response.refusal.delta', delta: 'no' }, { type: 'response.completed', response: {} }),
      /OpenAI declined/,
    ],
    [
      { who: 'openai' },
      () =>
        sse(
          { type: 'response.output_text.delta', delta: 'half' },
          { type: 'response.failed', response: { error: { code: 'server_error' } } },
        ),
      /OpenAI stopped partway/,
    ],
    [
      { who: 'openai' },
      () =>
        sse(
          { type: 'response.output_text.delta', delta: 'half' },
          { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } },
        ),
      /cut off/,
    ],
    [{ who: 'gemini' }, () => sse({ promptFeedback: { blockReason: 'SAFETY' } }), /Gemini declined/],
    [{ who: 'gemini' }, () => sse({ candidates: [{ finishReason: 'MAX_TOKENS' }] }), /length limit before/],
    [{ who: ROUTER, model: 'm' }, () => sse(text), /My router stopped partway/],
    [
      { who: ROUTER, model: 'm' },
      () => sse(text, { error: { code: 502, message: 'x' }, choices: [{ delta: {}, finish_reason: 'error' }] }),
      /stopped partway/,
    ],
    [{ who: ROUTER, model: 'm' }, () => new Response('<html>hello</html>'), /stopped partway/],
  ];
  for (const [pane, reply, want] of cases) assert.match((await boot(pane, { reply }).go()).problem, want);
});

test('an error names the AI and what to do, is tried again only when that can help, and costs no run', async () => {
  const no = (status, error) => () => new Response(JSON.stringify(error), { status });
  for (const [pane, reply, want, times] of [
    [{ who: 'openai' }, no(401, { error: { message: 'x' } }), /OpenAI didn’t accept your OpenAI key/, 1],
    [{ who: 'openai' }, no(429, { error: { code: 'insufficient_quota' } }), /out of credit/, 1],
    [{ who: 'openai' }, no(429, { error: { code: 'rate_limit' } }), /OpenAI is busy/, 3],
    [
      { who: 'gemini' },
      no(400, [{ error: { message: 'API key not valid' } }]),
      /Gemini didn’t accept your Google key/,
      1,
    ],
    [{ who: 'gemini', model: 'gemini-9' }, no(404, {}), /no model called “gemini-9”/, 1],
    [{ who: ROUTER, model: 'm' }, no(402, { error: { message: 'pay' } }), /My router account is out of credit/, 1],
    [
      { who: ROUTER, model: 'm' },
      () => {
        throw new Error('not a public address');
      },
      /private network/,
      1,
    ],
  ]) {
    const b = boot(pane, { reply }),
      was = b.ai.left(E);
    assert.match((await b.go()).problem, want);
    assert.equal(b.sent.length, times);
    assert.equal(b.ai.left(E), was);
  }
});

test('what a card lacks is said before anything is sent', async () => {
  for (const [pane, more, want] of [
    [{ who: 'openai' }, { hasKey: (_, s) => s !== 'openai' }, /Add an OpenAI API key/],
    [{ who: 'gemini' }, { hasKey: () => false }, /Add a Google API key/],
    [{ who: ROUTER }, {}, /Choose which of My router/],
    [{ who: 'key-ffffffffffff', model: 'm' }, {}, /isn’t in Settings any more/],
    [{ who: 'client', model: 'llama' }, {}, /isn’t on your computer/],
  ]) {
    const b = boot(pane, { reply: () => assert.fail('sent'), ...more });
    assert.match((await b.go()).problem, want);
    assert.equal(b.sent.length, 0);
  }
});

test('a model on their own computer answers through the client, for free', async () => {
  let on = true,
    asked = null;
  const clients = {
    list: () => [{ id: 'mac:llama', name: 'Llama', sees: false, on }],
    ask: async (email, id, req, { onText }) => {
      asked = { email, id, req };
      onText('from ');
      onText('home');
      return { text: 'from home', tokens: { in: 40, out: 2 }, cut: false };
    },
  };
  const b = boot({ who: 'client', model: 'mac:llama' }, { clients, reply: () => assert.fail('sent') });
  assert.deepEqual([(await b.go()).answer, b.card().by], ['from home', 'Llama']);
  assert.deepEqual(
    [asked.email, asked.id, asked.req.messages.length, asked.req.messages[0].role],
    [E, 'mac:llama', 1, 'user'],
  );
  const u = b.ai.state(E, 'desk').usage.total.day;
  assert.deepEqual([u.in, u.out, u.cost, u.unpriced], [40, 2, 0, 0]);
  assert.equal(b.ai.state(E, 'desk').minds.find((m) => m.id === 'client').ready, true);
  assert.deepEqual(b.ai.state(E, 'desk').minds.find((m) => m.id === 'client').named, [
    { id: 'mac:llama', name: 'Llama', on: true },
  ]);
  on = false;
  assert.match((await b.go()).problem, /isn’t connected/);
  const gone = boot(
      { who: 'client', model: 'mac:llama' },
      {
        clients: {
          list: () => [{ id: 'mac:llama', name: 'Llama', on: true }],
          ask: async () => {
            throw Object.assign(new Error('Your computer went to sleep.'), { offline: true });
          },
        },
      },
    ),
    was = gone.ai.left(E);
  assert.equal((await gone.go()).problem, 'Your computer went to sleep.');
  assert.equal(gone.ai.left(E), was);
});

test('a Switch can ask any AI too', async () => {
  const b = boot(
    { ways: ['about books'], by: 'claude', who: 'openai' },
    {
      app: 'route',
      reply: () =>
        sse({ type: 'response.output_text.delta', delta: '1' }, { type: 'response.completed', response: {} }),
    },
  );
  assert.equal((await b.go()).way, 'r1');
  assert.equal(b.sent[0].body.reasoning.effort, 'low');
});

test('a Switch can ask a decision model, and one that isn’t sure enough sends it out the last way', async () => {
  const json = (o) => () => new Response(JSON.stringify(o)),
    ways = ['about books', 'about food'];
  const jev = (choice, chance, right = 0.8) =>
    json({
      model: 'jev',
      answers: {
        way: { type: 'choice', choice, probabilities: { [choice]: chance }, confidence: 0.1 },
        fits_1: { type: 'noul', noul: right },
        fits_2: { type: 'noul', noul: right },
      },
      usage: { input_tokens: 700, output_tokens: 1, cost: 0.00002 },
    });
  const luna = (choice, chance, right = 0.8) =>
    json({
      model: 'gpt-6-luna',
      answers: [
        {
          type: 'choice',
          name: 'way',
          choice,
          confidence: 0.1,
          probabilities: [{ value: choice, probability: chance }],
        },
        { type: 'predicate', name: 'fits_1', probability: right },
        { type: 'predicate', name: 'fits_2', probability: right },
      ],
      usage: { input_tokens: 1000, output_tokens: 90 },
    });
  const ask = async (pane, reply) => {
      const b = boot({ ways, by: 'model', ...pane }, { app: 'route', reply });
      return { ...b, got: await b.go() };
    },
    mine = { who: ROUTER, model: 'typesafe/jev-1.16' };
  const a = await ask(mine, jev('about food', 0.97));
  assert.deepEqual([a.got.way, a.got.by], ['r2', 'My router, 97% sure']);
  assert.equal(a.sent[0].url, 'https://llm.example.com/v1/systemone');
  assert.equal(a.sent[0].out, true);
  assert.deepEqual(Object.keys(a.sent[0].body.questions.way.criteria), [...ways, 'None of these']);
  assert.ok(a.sent[0].body.state.came_in);
  const o = await ask({ who: 'openai' }, luna('about books', 0.95));
  assert.equal(o.got.way, 'r1');
  assert.equal(o.sent[0].url, 'https://api.openai.com/v1/decisions');
  assert.equal(o.sent[0].body.model, 'gpt-6-luna');
  assert.equal(o.ai.state(E, 'desk').usage?.total?.day?.cost ?? 0.0001, 0.0001, 'what it writes isn’t charged');
  assert.equal((await ask(mine, jev('about books', 0.89))).got.way, 'else');
  assert.equal((await ask({ ...mine, sure: 0.8 }, jev('about books', 0.89))).got.way, 'r1');
  assert.equal((await ask(mine, jev('None of these', 0.99))).got.way, 'else');
  for (const reply of [
    jev('way_3', 0.99),
    jev('about books', 7),
    jev('about books', 0.99, 7),
    jev('constructor', 0.99),
    json({}),
    json(null),
    () => new Response('<p>hi</p>'),
  ])
    assert.match((await ask(mine, reply)).got.problem, /didn’t pick|can read/);
  assert.match(
    (await ask({ who: 'openai' }, json({ answers: [{ type: 'refusal', name: 'way' }] }))).got.problem,
    /declined/,
  );
  assert.match((await ask({ who: 'gemini' }, json({}))).got.problem, /Choose a decision model/);
  assert.match((await ask({ who: ROUTER }, json({}))).got.problem, /Choose which of/);
});

test('the models on offer come from the AI itself, once an hour, and never those that only draw or speak', async () => {
  const b = boot(
    {},
    {
      reply: () =>
        new Response(
          JSON.stringify({
            data: [{ id: 'gpt-6.2-sol' }, { id: 'gpt-image-3' }, { id: 'text-embedding-4' }, { id: 'bad id!' }],
          }),
        ),
    },
  );
  assert.deepEqual((await b.ai.models(E, 'openai')).models, ['gpt-6.2-sol']);
  await b.ai.models(E, 'openai');
  assert.equal(b.sent.length, 1);
  assert.equal((await b.ai.models(E, 'nobody')).status, 400);
  const g = boot(
    {},
    {
      reply: () =>
        new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/embedding-2', supportedGenerationMethods: ['embedContent'] },
            ],
          }),
        ),
    },
  );
  assert.deepEqual((await g.ai.models(E, 'gemini')).models, ['gemini-3.8-flash']);
});

test("a board keeps who answers and the model, and drops what isn't one", () => {
  const [a, b, c, d] = migrate({
    v: 10,
    panes: [
      { id: 'a', app: 'ai', who: 'openai', model: 'gpt-6-luna' },
      { id: 'b', app: 'ai', who: 'claude' },
      { id: 'c', app: 'ai', who: 'https://evil.example', model: 'a b' },
      { id: 'd', app: 'note', who: 'openai' },
    ],
  }).panes;
  assert.deepEqual([a.who, a.model], ['openai', 'gpt-6-luna']);
  for (const p of [b, c, d]) assert.deepEqual([p.who, p.model], [undefined, undefined]);
});

test('a router is saved by its address, with or without a key, and never one inside a private network', async () => {
  const sent = [],
    db = new DatabaseSync(':memory:');
  let reply = () => ({ status: 200, type: '', body: Buffer.from('{}') });
  const keys = makeKeys({
      db,
      secret: crypto.randomBytes(32),
      send: async (r) => {
        sent.push(r);
        return reply();
      },
    }),
    add = (more) => keys.add(E, { service: 'router', name: 'Mine', ...more });
  const { id } = await add({ host: 'https://LLM.example.com/api/v1/chat/completions/', key: 'router-secret-key-1234' });
  assert.equal(sent[0].path, '/api/v1/models');
  assert.equal(sent[0].headers.authorization, 'Bearer router-secret-key-1234');
  assert.deepEqual(keys.router(E, id), {
    service: 'router',
    name: 'Mine',
    base: 'https://llm.example.com/api/v1',
    key: 'router-secret-key-1234',
  });
  assert.deepEqual(keys.routers(E), [
    { id, service: 'router', name: 'Mine', base: 'https://llm.example.com/api/v1', works: true },
  ]);
  assert.doesNotMatch(JSON.stringify(keys.list(E)), /secret/);
  assert.equal(keys.router('friend@example.com', id), null);
  const other = await add({ name: 'Open', host: 'open.example.com' });
  assert.deepEqual(keys.router(E, other.id), {
    service: 'router',
    name: 'Open',
    base: 'https://open.example.com/v1',
    key: '',
  });
  assert.equal(sent.at(-1).headers.authorization, undefined);
  for (const host of [
    'http://llm.example.com/v1',
    'https://127.0.0.1/v1',
    'https://localhost:11434/v1',
    'https://mac.tail000000.ts.net/v1',
    'https://a@b.example/v1',
    'https://llm.example.com/../v1',
    'https://llm.example.com/v1?x=1',
    '',
  ])
    assert.equal((await add({ name: 'Bad', host })).status, 400, host);
  reply = () => {
    throw new Error('not a public address');
  };
  assert.match((await add({ name: 'Inside', host: 'https://inside.example.com' })).error, /private network/);
  // An edited row can't send the key anywhere else.
  db.prepare("UPDATE desk_keys SET base = '/evil' WHERE id = ?").run(id);
  assert.equal(keys.router(E, id), null);
  for (const url of ['http://llm.example.com/', 'https://127.0.0.1/', 'https://llm.example.com:8080/'])
    await assert.rejects(outside(url), /not a public address/);
});

test("every model listed first has a price, and Google's change of price is kept to", () => {
  for (const id of ['openai', 'gemini'])
    for (const m of MINDS[id].models) assert.ok(priced(m, { all: 10, out: 1 })[0].cost > 0, m);
  const cost = (at) => priced('gemini-3.8-flash', { all: 1e6, out: 0 }, at)[0].cost;
  assert.deepEqual([cost(Date.UTC(2026, 11, 31)), cost(Date.UTC(2027, 0, 1))], [0.75, 1.5]);
});

test('a refusal says the AI’s own reason when Hetu has none that fits, short and without what may be a key', () => {
  const mind = { ...MINDS.gemini, model: 'm' },
    no = (message, code = 'invalid_request', status = 400) => refusal(mind, status, { error: { code, message } });
  assert.deepEqual(no('Unknown name "size"\nat response_format.'), {
    text: 'Gemini couldn’t take that request.',
    again: false,
    said: 'Unknown name ’size’ at response_format.',
  });
  assert.deepEqual(
    [
      no('Billing is not enabled for this project.', 'failed_precondition').fix,
      no('Unable to process input image.').fix,
      no('Request payload size exceeds the limit.').fix,
    ],
    ['billing', 'pictures', 'size'],
  );
  assert.equal(no('Unknown name image_size').fix, undefined);
  assert.equal(no('x', '', 404).said, undefined);
  assert.equal(no('', '', 429).fix, 'busy');
  const safe = whyRefused(
    `Key AIza${'x'.repeat(35)} of project 123456789012 at https://example.com/a?b=c for me@example.com\u202e failed`,
  );
  assert.equal(safe, 'Key … of project … at … for … failed');
  const place = no('User location is not supported for the API use.', 'failed_precondition');
  assert.equal(place.fix, 'place');
  assert.match(place.text, /^Google doesn’t serve the place .* It isn’t your key/);
  assert.equal(place.said, undefined);
  // An AI at an address of one's own: a short key, or a plain address, looks like nothing special.
  const router = { ...MINDS.router, model: 'm', key: 'sk.a-b.9', base: 'https://ai.home.example:8443/v1' };
  assert.equal(
    refusal(router, 400, {
      error: {
        message:
          'Bad key sk.a-b.9 at ai.home.example, via 10.0.0.5:8080, [::1]:11434 and localhost:4000; ratio 16:9 is fine',
      },
    }).said,
    'Bad key … at …, via …, … and …; ratio 16:9 is fine',
  );
  assert.ok(!whyRefused(`${'x '.repeat(996)}secret.key`, ['secret.key']).includes('secret'));
  assert.equal(whyRefused('a b '.repeat(900)).length, 200);
  assert.equal(whyRefused(null), '');
});
