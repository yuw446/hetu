// How a board's custom cards wait for a yes and get one, on the card and in Access (desk/custom/made.js, desk/custom/access.js), against a stand-in for the page and the server.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
const onHide = [];
globalThis.document = {
  documentElement: { hasAttribute: () => false },
  hidden: false,
  addEventListener: (type, go) => {
    if (type === 'visibilitychange') onHide.push(go);
  },
};
const heard = [],
  stored = [];
globalThis.addEventListener = (type, go) => {
  if (type === 'message') heard.push(go);
  if (type === 'storage') stored.push(go);
};
const every = globalThis.setInterval;
globalThis.setInterval = (...a) => every(...a).unref(); // the cards' heartbeat would keep this test running
// The cards' pauses run on a clock of their own, which only settle() moves. So nothing here depends on how busy the computer is.
let now = 0,
  last = 0;
const timers = new Map();
globalThis.setTimeout = (go, ms = 0, ...a) => {
  const id = ++last;
  timers.set(id, { at: now + ms, go: () => go(...a) });
  return {
    id,
    unref() {
      return this;
    },
  };
};
globalThis.clearTimeout = (t) => {
  timers.delete(t?.id);
};
performance.now = () => now;
/** Lets what's under way finish: answers from the stand-in server come at once, but each takes a few turns. */
const turns = async () => {
  for (let n = 0; n < 5; n++) await new Promise((go) => setImmediate(go));
};
globalThis.requestAnimationFrame ??= (go) => setTimeout(go, 16).unref();
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
};
const { makeMade } = await import('../../desk/custom/made.js'),
  { accessPart } = await import('../../desk/custom/access.js');

class Node_ {
  constructor(tag, props = {}, ...kids) {
    Object.assign(this, {
      tag,
      props: props || {},
      kids: kids.flat(),
      hidden: false,
      disabled: false,
      dataset: {},
      style: { setProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
    });
  }
  closest() {
    return null;
  }
  setAttribute() {}
  removeAttribute() {}
  contains() {
    return false;
  }
  focus() {}
  addEventListener() {}
  getBoundingClientRect() {
    return { x: 0, y: 0, width: 80, height: 32 };
  }
  remove() {
    this.gone = true;
  }
  append(...k) {
    this.kids.push(...k);
  }
  querySelector() {
    return null;
  }
  querySelectorAll(tag) {
    return this.all.filter((n) => n !== this && n.tag === tag);
  }
  get all() {
    return [this, ...this.kids.flatMap((k) => (k instanceof Node_ ? k.all : []))];
  }
  get text() {
    return this.textContent ?? this.kids.map((k) => (k instanceof Node_ ? k.text : (k ?? ''))).join(' ');
  }
}
const el = (tag, props, ...kids) => new Node_(tag, props, ...kids);
const fill = (n, ...kids) => {
  n.kids = kids.flat().filter(Boolean);
};
const iconButton = (icon, label, onclick) => el('button', { label, onclick });
/** Lets this much time pass. What waits is gathered for a quarter second, and a question's buttons take no press for 0.6. */
async function settle(ms = 900) {
  const until = now + ms;
  for (;;) {
    await turns();
    const next = [...timers].filter(([, t]) => t.at <= until).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
    if (!next) break;
    timers.delete(next[0]);
    now = Math.max(now, next[1].at);
    next[1].go();
  }
  now = until;
}

/** A board of cards { id: artifact }, on a server that has these artifacts. */
async function board(
  cards,
  artifacts,
  {
    sealed = true,
    cables = [],
    others = [],
    trust = null,
    kept = {},
    beside = [],
    site = null,
    settled,
    out = [],
    start = async () => '',
    wait,
    away = new Set(),
    ended = [],
    sounds = null,
  } = {},
) {
  store.clear();
  Object.defineProperty(globalThis.navigator, 'userAgentData', {
    configurable: true,
    value: { brands: [{ brand: sealed ? 'Chromium' : 'Other', version: '159' }] },
  });
  const runs = [],
    feds = [];
  globalThis.fetch = async (path, { method, body } = {}) => {
    const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
    const [, id, run] = /\/desk\/api\/made\/([^/]+)(\/run|\/back)?$/.exec(path) || [];
    if (id === 'backs')
      return reply(200, {
        backs: Object.fromEntries(
          Object.entries(artifacts)
            .filter(([, a]) => a.backs)
            .map(([k, a]) => [k, a.backs]),
        ),
      });
    if (run === '/back') {
      const a = artifacts[id];
      a.backs = (a.backs || 0) + 1;
      a.held = !!a.given;
      return reply(200, {});
    }
    if (run) {
      const a = artifacts[id],
        { stamp, fed } = JSON.parse(body);
      runs.push([id, stamp]);
      feds.push(fed);
      if (stamp !== a.stamp) return reply(409, { error: 'Its code has changed since.' });
      a.held = false;
      return reply(200, {});
    }
    if (site && path.startsWith('/desk/api/sites')) return reply(...site(path, body && JSON.parse(body)));
    if (path === '/desk/api/keys') return reply(200, { keys: [] });
    return artifacts[id]
      ? reply(200, { name: id, edition: 1, inlets: [], outlets: [], ...artifacts[id] })
      : reply(200, kept);
  };
  const panes = Object.entries(cards)
    .map(([id, made]) => ({ id, app: 'made', made, title: made, ports: { in: [{ name: 'text', type: 'text' }], out } }))
    .concat(others);
  let part = null;
  const pane = (id) => panes.find((p) => p.id === id);
  const made = makeMade(
    { el, fill, iconButton, icon: () => el('svg') },
    {
      layout: () => ({ panes, cables }),
      boards: () => [{ id: 'b', layout: { panes, cables } }, ...beside],
      trust,
      pane,
      changed() {},
      addKey() {},
      start,
      freeze: async () => false,
      numberInto: () => null,
      video: { tap() {}, picture() {} },
      away: (id) => away.has(id),
      ended: (id) => ended.push(id),
      sounds,
      asked: () => part?.changed(),
      see: () => {},
      settled: settled || (async () => true),
    },
  );
  const nameOf = (id) => pane(id)?.title || id;
  part = accessPart(
    { open() {}, close() {}, small: () => false },
    {
      el,
      fill,
      iconButton,
      icon: () => el('svg'),
      board: { name: 'Board' },
      panes: () => panes,
      about: made.accessOf,
      does: made.access,
      nameOf,
      badgeOf: () => el('span'),
      kindOf: () => 'Card',
      feeds: () => [],
    },
  );
  const roots = Object.fromEntries(panes.filter((p) => p.app === 'made').map((p) => [p.id, made.view(p)]));
  part.load();
  await settle(wait);
  const bar = part.panel,
    open = () => Object.keys(roots).filter((id) => roots[id].all.some((n) => n.tag === 'iframe'));
  const press = async (text, inside = bar) => {
    const b = inside.all.find((n) => n.tag === 'button' && (n.text.trim() === text || n.props.label === text));
    assert.ok(b, `no "${text}"`);
    b.props.onclick({ currentTarget: b, timeStamp: now });
    await settle();
  };
  const choose = async (id) => {
    part.list.all.find((n) => n.props['data-id'] === id).props.onclick();
    await settle();
  };
  return { bar, open, press, runs, feds, roots, made, cables, choose };
}

test('one press runs every waiting card, each piece of code once and by the stamp that was shown', async () => {
  const b = await board(
    { x: 'A', y: 'A', z: 'B' },
    {
      A: { version: 1, stamp: 'a1', held: true },
      B: { version: 1, stamp: 'b1', held: true, hosts: ['api.weather.example'] },
    },
  );
  assert.deepEqual(b.open(), []);
  assert.match(b.bar.text, /3 cards wait/);
  assert.equal(b.made.count(), 3);
  assert.match(b.bar.text, /api\.weather\.example/);
  assert.doesNotMatch(b.bar.text, /fully seal/);
  await b.press('Allow all');
  assert.deepEqual(b.runs, [
    ['A', 'a1'],
    ['B', 'b1'],
  ]);
  assert.deepEqual(b.open(), ['x', 'y', 'z']);
  assert.equal(b.made.count(), 1, 'one still asks for its site');
  assert.doesNotMatch(b.bar.text, /wait to run/);
});

test('code that changed after the list was drawn doesn’t run, and goes on waiting', async () => {
  const artifacts = { A: { version: 1, stamp: 'a1', held: true }, B: { version: 1, stamp: 'b1', held: true } },
    b = await board({ x: 'A', y: 'B' }, artifacts);
  Object.assign(artifacts.A, { version: 2, stamp: 'a2' });
  await b.press('Allow all');
  assert.deepEqual(b.open(), ['y']);
  assert.equal(b.made.count(), 1);
  assert.match(b.bar.text, /A card waits/);
  assert.match(b.bar.text, /changed since/);
});

test('in a browser that can’t seal cards, a yes is for the version that was asked about', async () => {
  for (const how of ['bar', 'card']) {
    const artifacts = { A: { version: 1, stamp: 'a1' }, B: { version: 1, stamp: 'b1' } },
      b = await board({ x: 'A', y: 'A', z: 'B' }, artifacts, { sealed: false });
    assert.match(b.bar.text, /seal/);
    Object.assign(artifacts.A, { version: 2, stamp: 'a2' });
    if (how === 'bar') await b.press('Allow all');
    else await b.press('Open it here', b.roots.x);
    assert.deepEqual(b.open(), how === 'bar' ? ['z'] : [], how);
    await b.press('Open it here', b.roots.x);
    assert.deepEqual(b.open(), how === 'bar' ? ['x', 'y', 'z'] : ['x', 'y'], `${how}, asked again`);
  }
});

test('“Not now” leaves the count, keeps its place on the list and runs nothing, until it’s another question', async () => {
  const b = await board(
    { x: 'A', y: 'B' },
    { A: { version: 1, stamp: 'a1', held: true }, B: { version: 1, stamp: 'b1', held: true } },
  );
  await b.choose('x');
  await b.press('Not now');
  assert.equal(b.made.count(), 1);
  assert.match(b.bar.text, /Let it run/);
  assert.deepEqual(b.open(), []);
  assert.deepEqual(b.runs, []);
});

/** A trust as desk/agents/trust.js keeps it, and the versions its agent wrote. */
const trusting = () => {
  const t = {
    given: [],
    mine: (ids) => ids.some((id) => t.given.includes(id)),
    give: async () => {
      t.given.push('t1');
      return { ok: true };
    },
  };
  return t;
};
/** The cards say they run, which their frames would. */
const answered = () => {
  for (const k of [...store.keys()]) if (k.startsWith('hetu-made-start:')) store.delete(k);
};
const agent = { id: 'c-1', name: 'Claude' },
  note = { id: 'n', app: 'note', title: 'Groceries' },
  slider = { id: 's', app: 'slider' },
  camera = { id: 'c', app: 'camera', title: 'Camera' };
const plug = (from) => ({ from, out: from === 's' ? 'level' : 'text', to: 'x', in: 'text' });

test('an agent is trusted in two presses, and then its next version opens by itself, and no other agent’s', async () => {
  const trust = trusting(),
    A = { version: 1, stamp: 'a1', agent, trusts: [] },
    b = await board({ x: 'A' }, { A }, { sealed: false, trust });
  assert.deepEqual(b.open(), []);
  assert.doesNotMatch(b.roots.x.text, /Trust “/, 'the card has its one yes, and the rest is in Access');
  await b.press('Trust “Claude”…');
  assert.deepEqual([b.open(), trust.given], [[], []], 'the first press only says what it means');
  assert.match(b.bar.text, /30 days/);
  await b.press('Trust it');
  assert.deepEqual(b.open(), ['x']);
  const next = async (more) => {
    Object.assign(A, { version: A.version + 1, trusts: undefined }, more);
    answered();
    b.made.versions({ A: A.version });
    await settle();
    return b.open();
  };
  assert.deepEqual(await next({ trusts: ['t1'] }), ['x']);
  assert.deepEqual(await next({ trusts: [] }), [], 'after it ended');
  assert.deepEqual(await next({ trusts: ['t2'] }), [], 'trusted in another browser');
});

test('“Trust it” that waits its turn leaves out a card that got “Not now” since', async () => {
  const trust = trusting(),
    X = { version: 1, stamp: 'x1', agent, trusts: [] },
    Y = { version: 1, stamp: 'y1', agent, trusts: [] };
  let go;
  const gate = new Promise((r) => {
    go = r;
  });
  const b = await board(
    { h: 'H', x: 'X', y: 'Y' },
    { H: { version: 1, stamp: 'h1', held: true }, X, Y },
    { sealed: false, trust, settled: () => gate.then(() => true) },
  );
  await b.choose('h');
  await b.press('Let it run');
  await b.choose('x');
  await b.press('Trust “Claude”…');
  await b.press('Trust it');
  assert.deepEqual([b.open(), trust.given], [[], []], 'the first yes is still on its way');
  await b.press('Back');
  await b.press('Not now');
  go();
  await settle();
  assert.deepEqual([b.open(), trust.given], [['h'], []]);
});

test('a trust that ends while a card waits its turn to start no longer opens it', async () => {
  const trust = trusting(),
    ids = ['a', 'b', 'c', 'd', 'e'], // four start at a time, and none of these ever comes up
    arts = Object.fromEntries(ids.map((id) => [id, { version: 1, stamp: id, agent, trusts: ['t1'] }]));
  trust.given.push('t1');
  const b = await board(Object.fromEntries(ids.map((id) => [id, id])), arts, { sealed: false, trust, wait: 600 });
  assert.equal(b.open().length, 4);
  const last = ids.find((id) => !b.open().includes(id));
  trust.given.length = 0;
  for (const id of ids) arts[id].trusts = [];
  b.made.trusts([]);
  await settle(6000);
  assert.ok(!b.open().includes(last));
  assert.match(b.roots[last].text, /Open it here/, 'it asks');
  assert.equal(store.has(`hetu-made-ok:${last}:1`), false);
});

test('all of a board’s cards from one agent: Access can trust it too', async () => {
  const trust = trusting(),
    A = { version: 1, stamp: 'a1', agent },
    B = { version: 1, stamp: 'b1', agent },
    b = await board({ x: 'A', y: 'B' }, { A, B }, { sealed: false, trust });
  await b.press('Trust “Claude”…');
  await b.press('Trust it');
  assert.deepEqual([b.open(), trust.given], [['x', 'y'], ['t1']]);
  B.agent = { ...agent, id: 'c-2' };
  const c = await board({ x: 'A', y: 'B' }, { A, B }, { sealed: false, trust: trusting() });
  assert.doesNotMatch(c.bar.text, /Trust/, 'not two of them');
});

test('a card that opened on trust asks when something of hers is plugged in', async () => {
  const trust = trusting(),
    A = { version: 1, stamp: 'a1', agent, trusts: ['t1'] };
  trust.given.push('t1');
  const b = await board({ x: 'A' }, { A }, { sealed: false, trust, others: [note, slider], cables: [plug('s')] });
  assert.deepEqual(b.open(), ['x'], 'a slider holds nothing of hers');
  b.cables.push(plug('n'));
  answered();
  b.made.flow(
    () => 'milk',
    (id) => (id === 'n' ? 'Groceries' : ''),
  );
  await settle();
  assert.deepEqual(b.open(), []);
  assert.match(b.roots.x.text, /“Groceries” was plugged in/);
  assert.doesNotMatch(b.roots.x.text, /Trust “/);
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), ['x']);
  Object.assign(A, { version: 2 });
  answered();
  b.made.versions({ A: 2 });
  await settle();
  assert.deepEqual(b.open(), ['x'], 'they know of the note now');
});

test('a card that holds what agents can’t see asks for each version, and so does one from a file', async () => {
  const trust = trusting();
  trust.given.push('t1');
  const b = await board(
    { x: 'A' },
    { A: { version: 2, stamp: 'a2', agent, trusts: ['t1'] } },
    { sealed: false, trust, kept: { closed: true } },
  );
  assert.deepEqual(b.open(), []);
  assert.match(b.roots.x.text, /asks each time/);
  const c = await board({ x: 'A' }, { A: { version: 2, stamp: 'a2', held: true, agent, trusts: ['t1'] } }, { trust });
  assert.deepEqual(c.open(), []);
  assert.match(c.roots.x.text, /Someone else/);
});

test('a web app put away while a card was starting, as an iPad does, doesn’t say the card hung', async () => {
  const b = await board({ x: 'A' }, { A: { version: 1, stamp: 'a1' } });
  b.roots.x.isConnected = true;
  const noted = () => store.has('hetu-made-start:x'),
    hide = (hidden) => {
      document.hidden = hidden;
      onHide.at(-1)();
    };
  assert.equal(noted(), true, 'still starting');
  hide(true);
  assert.equal(noted(), false);
  hide(false);
  assert.equal(noted(), true, 'back again: one that hangs now is still noted');
  await settle(12_500); // as long as a card may take
  hide(true);
  assert.equal(noted(), true, 'one that was taking long stays noted');
  document.hidden = false;
});

test('right after “Trust it”, something plugged in asks', async () => {
  const trust = trusting(),
    b = await board(
      { x: 'A' },
      { A: { version: 1, stamp: 'a1', agent, trusts: [] } },
      { sealed: false, trust, others: [note, camera] },
    );
  await b.press('Trust “Claude”…');
  await b.press('Trust it');
  assert.deepEqual(b.open(), ['x']);
  b.cables.push(plug('n'));
  answered();
  b.made.flow(
    () => 'milk',
    () => '',
  );
  await settle();
  assert.deepEqual(b.open(), []);
  assert.match(b.roots.x.text, /“Groceries” was plugged in/);
});

test('a yes covers what its question named, not what was plugged in while it stood there', async () => {
  const trust = trusting();
  trust.given.push('t1');
  const b = await board(
    { x: 'A' },
    { A: { version: 1, stamp: 'a1', agent, trusts: ['t1'] } },
    { sealed: false, trust, others: [note, camera], cables: [plug('n')] },
  );
  assert.match(b.roots.x.text, /“Groceries” was/);
  b.cables.push(plug('c'));
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), []);
  assert.match(b.roots.x.text, /“Camera” was/);
  assert.doesNotMatch(b.roots.x.text, /Groceries/);
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), ['x']);
});

test('a yes on one card doesn’t cover what’s plugged into another card of the same code', async () => {
  const trust = trusting();
  trust.given.push('t1');
  const b = await board(
    { x: 'A', y: 'A' },
    { A: { version: 1, stamp: 'a1', agent, trusts: ['t1'] } },
    { sealed: false, trust, others: [note, camera], cables: [plug('n'), { ...plug('c'), to: 'y' }] },
  );
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), ['x']);
  assert.match(b.roots.y.text, /“Camera” was/);
  // Access takes each card's own question.
  const c = await board(
    { x: 'A', y: 'A' },
    { A: { version: 1, stamp: 'a1', agent, trusts: ['t1'] } },
    { sealed: false, trust, others: [note, camera], cables: [plug('n'), { ...plug('c'), to: 'y' }] },
  );
  assert.match(c.bar.text, /fully seal/);
  c.cables.push(plug('c'));
  await c.press('Allow all');
  assert.deepEqual(c.open(), ['y']);
  assert.match(c.roots.x.text, /“Camera” was/);
});

test('what’s plugged in behind a folded chain is seen, on its own board and on the one it runs', async () => {
  const trust = trusting(),
    chain = { id: 'ch', app: 'chain', title: 'Sums', board: 'in' },
    A = { version: 1, stamp: 'a1', agent, trusts: ['t1'] };
  trust.given.push('t1');
  const inside = {
    panes: [{ id: 'e', app: 'enter' }, { id: 'l', app: 'leave' }, camera],
    cables: [{ from: 'e', out: 'text', to: 'l', in: 'text' }],
  };
  const b = await board(
    { x: 'A' },
    { A },
    { sealed: false, trust, others: [chain], cables: [plug('ch')], beside: [{ id: 'in', layout: inside }] },
  );
  assert.match(b.roots.x.text, /“Sums” was/);
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), ['x']);
  inside.cables.push({ from: 'c', out: 'text', to: 'l', in: 'text' });
  answered();
  b.made.flow(
    () => '',
    () => '',
  );
  await settle();
  assert.deepEqual(b.open(), []);
  assert.match(b.roots.x.text, /“Camera” was/);
});

test('a card that holds what agents can’t see opens after a yes, and names what else came', async () => {
  const trust = trusting();
  trust.given.push('t1');
  const A = { version: 1, stamp: 'a1', agent, trusts: ['t1'] },
    b = await board(
      { x: 'A' },
      { A },
      { sealed: false, trust, kept: { closed: true }, others: [note], cables: [plug('n')] },
    );
  assert.match(b.roots.x.text, /asks each time.*“Groceries” was/s);
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), ['x']);
  A.version = 2;
  answered();
  b.made.versions({ A: 2 });
  await settle();
  assert.deepEqual(b.open(), []);
  assert.match(b.roots.x.text, /asks each time/);
});

test('a card asked about again while it was starting opens with that one press', async () => {
  const trust = trusting();
  trust.given.push('t1');
  const b = await board(
    { x: 'A' },
    { A: { version: 1, stamp: 'a1', agent, trusts: ['t1'] } },
    { sealed: false, trust, others: [note] },
  );
  assert.equal(store.has('hetu-made-start:x'), true, 'still starting');
  b.cables.push(plug('n'));
  b.made.flow(
    () => 'milk',
    () => '',
  );
  await settle();
  assert.match(b.roots.x.text, /“Groceries” was/);
  await b.press('Open it here', b.roots.x);
  assert.deepEqual(b.open(), ['x']);
});

test('a card without a yes of its own asks a site only once the server knows every cord', async () => {
  const H = 'api.weather.example',
    state = { mode: 'any', alone: [], open: [], blocked: [], used: [], cards: [] };
  let saved = false;
  const sent = [],
    order = [];
  const site = (path, body) => {
    if (!path.endsWith('/send')) return [200, structuredClone(state)];
    sent.push(body);
    order.push('send');
    return state.alone.includes(body.card) && !state.cards.length
      ? [403, { error: 'No.' }]
      : [200, { reply: { status: 200, type: 'text/plain', body: 'ok' } }];
  };
  const b = await board(
    { x: 'A' },
    { A: { version: 1, stamp: 'a1', hosts: [H] } },
    {
      site,
      settled: async () => {
        order.push('save');
        return saved;
      },
    },
  );
  const frame = b.roots.x.all.find((n) => n.tag === 'iframe'),
    said = [];
  let port = null;
  frame.contentWindow = {};
  port = {
    postMessage: (m) => {
      if (m.reply) said.push(m.reply);
    },
    close() {},
  };
  heard.at(-1)({ origin: 'null', data: { hetu: 'hello' }, ports: [port], source: frame.contentWindow });
  const ask = async (n) => {
    port.onmessage({ data: { ask: { n, url: `https://${H}/x`, method: 'GET' } } });
    await settle();
  };
  await ask(1);
  assert.deepEqual([sent.length, order], [0, ['save']]);
  assert.match(said[0].error, /isn’t saved yet/);
  saved = true;
  await ask(2);
  assert.deepEqual(order, ['save', 'save', 'send']);
  assert.equal(said[1].body, 'ok');
  assert.equal(sent[0].lean, false);
  // The save told the server of a cord that brings rows: it refuses, the card asks, and what was refused goes after the yes.
  state.alone = ['x'];
  await ask(3);
  assert.equal(said.length, 2);
  assert.match(b.roots.x.text, /Let “A” read and change things at api\.weather\.example/);
  order.length = 0;
  state.cards = [{ card: 'x', host: H, stamp: 'a1' }];
  await b.press('Allow', b.roots.x);
  assert.equal(said.length, 3);
  assert.equal(said[2].body, 'ok');
  assert.deepEqual(order, ['save', 'send'], 'the yes waits for the save, and what goes by it doesn’t');
});

test('a trigger tells the card why no Semantic card started, and the line under it goes once Start is pressed', async () => {
  const { WAITS } = await import('../../desk/cords/patch.js');
  let no = WAITS;
  const went = [];
  const b = await board(
    { x: 'A' },
    { A: { version: 1, stamp: 'a1' } },
    {
      out: [{ name: 'look', type: 'trigger' }],
      others: [{ id: 'm', app: 'ai' }],
      cables: [{ from: 'x', out: 'look', to: 'm', in: 'run' }],
      start: async (id, out) => {
        went.push([id, out]);
        return no;
      },
    },
  );
  const frame = b.roots.x.all.find((n) => n.tag === 'iframe'),
    said = [];
  frame.contentWindow = {};
  const port = {
      postMessage: (m) => {
        if (m.reply) said.push(m.reply.value);
      },
      close() {},
    },
    line = () => b.roots.x.all.find((n) => n.props.class === 'made-said').textContent || '';
  heard.at(-1)({ origin: 'null', data: { hetu: 'hello' }, ports: [port], source: frame.contentWindow });
  let n = 0;
  const look = async (wait = 3000) => {
    port.onmessage({ data: { out: 'look', n: ++n } });
    await settle(wait);
  };
  await look();
  assert.deepEqual([said, line(), went], [[WAITS], WAITS, [['x', 'look']]]);
  b.made.started();
  assert.equal(line(), '');
  no = 'That’s today’s runs.';
  await look();
  assert.equal(line(), no);
  b.made.started();
  assert.equal(line(), no, 'something else stays');
  no = '';
  await look(1000);
  assert.equal(line(), '', 'it goes once the trigger gets through');
  await look();
  assert.match(said.at(-1), /too soon/);
  assert.equal(went.length, 3);
});

test('trusting an agent on one card opens its others too, but not one that something of hers is plugged into', async () => {
  const trust = trusting(),
    of = (stamp) => ({
      version: 1,
      stamp,
      agent,
      get trusts() {
        return [...trust.given];
      },
    });
  const other = { version: 1, stamp: 'd1', agent: { id: 'c-2', name: 'Claude' }, trusts: [] };
  const b = await board(
    { x: 'A', y: 'B', z: 'C', w: 'D' },
    { A: of('a1'), B: of('b1'), C: of('c1'), D: other },
    { sealed: false, trust, others: [note], cables: [{ ...plug('n'), to: 'z' }] },
  );
  await b.choose('x');
  await b.press('Trust “Claude”…');
  await b.press('Trust it');
  assert.deepEqual(b.open(), ['x', 'y']);
  assert.match(b.roots.z.text, /“Groceries” was plugged in/);
  await b.choose('w');
  assert.match(b.bar.text, /Trust “Claude”/);
});

test('what they had let open before they confirmed it’s them is noted when they’re back', async () => {
  const trust = trusting();
  trust.given.push('t1');
  trust.resumed = () => [{ id: 'x', made: 'A', version: 1, fed: ['n'] }];
  const b = await board(
    { x: 'A' },
    { A: { version: 1, stamp: 'a1', agent, trusts: ['t1'] } },
    { sealed: false, trust, others: [note], cables: [plug('n')] },
  );
  assert.deepEqual(b.open(), ['x']);
});

test('a card is blocked out until its page has loaded, and never blank before that', async () => {
  const b = await board(
      { x: 'A', y: 'B' },
      { A: { version: 1, stamp: 'a1' }, B: { version: 1, stamp: 'b1', held: true } },
    ),
    waits = (id) => b.roots[id].all.find((n) => !n.gone && /pane-wait/.test(n.props?.class || n.className || ''));
  assert.ok(waits('x'), 'its page is on its way');
  assert.equal(waits('y'), undefined, 'one that asks something shows that');
  b.roots.x.all.find((n) => n.tag === 'iframe').props.onload();
  await settle(300);
  assert.equal(waits('x'), undefined);
});

test('a card that draws with the graphics card starts after the others in view, but doesn’t wait for one that never comes', async () => {
  const art = (code) => ({ version: 1, stamp: code, code }),
    three = { room: 'R', x: 'A', y: 'A' },
    arts = () => ({ R: art("c.getContext('webgl2')"), A: art('plain') }),
    load = (b, id) => b.roots[id].all.find((n) => n.tag === 'iframe').props.onload();
  const b = await board(three, arts(), { wait: 200 });
  assert.deepEqual(b.open(), ['x', 'y']);
  load(b, 'x');
  await settle(100);
  assert.deepEqual(b.open(), ['x', 'y']);
  load(b, 'y');
  await settle(100);
  assert.deepEqual(b.open(), ['room', 'x', 'y']);
  const c = await board(three, arts(), { wait: 200 });
  assert.deepEqual(c.open(), ['x', 'y']);
  await settle(4500);
  assert.deepEqual(c.open(), ['room', 'x', 'y']);
  assert.deepEqual((await board({ room: 'R' }, arts(), { wait: 1 })).open(), ['room'], 'alone it waits for nothing');
});

test('a card that waits its turn doesn’t start once its board was left, and starts as it is by then', async () => {
  const arts = () => ({
    R: { version: 1, stamp: 'r1', code: "c.getContext('webgl2')" },
    A: { version: 1, stamp: 'a', code: 'plain' },
  });
  const left = await board({ room: 'R', x: 'A' }, arts(), { wait: 200 });
  assert.deepEqual(left.open(), ['x']);
  left.made.keep(new Set());
  await settle(6000);
  assert.ok(!left.open().includes('room'));
  assert.deepEqual(
    [...store.keys()].filter((k) => k.startsWith('hetu-made-start')),
    [],
  );
  const now = arts(),
    b = await board({ room: 'R', x: 'A' }, now, { wait: 200 });
  Object.assign(now.R, { version: 2, stamp: 'r2' });
  await settle(6000);
  assert.match(b.roots.room.all.find((n) => n.tag === 'iframe').props.src, /\/R\/2\?/);
});

test('taking back stops a card at once, and one that was opened in this browser asks again', async () => {
  const A = { version: 1, stamp: 'a1', given: true },
    b = await board({ x: 'A', y: 'A', z: 'B' }, { A, B: { version: 1, stamp: 'b1' } });
  assert.deepEqual(b.open(), ['x', 'y', 'z']);
  await b.choose('x');
  await b.press('Take back');
  assert.deepEqual(b.open(), ['z'], 'every card of that code');
  assert.equal(b.made.count(), 2);
  assert.match(b.bar.text, /Taken back/);
  const c = await board({ x: 'C' }, { C: { version: 1, stamp: 'c1' } }, { sealed: false });
  await c.press('Open it here', c.roots.x);
  assert.deepEqual(c.open(), ['x']);
  c.made.heardBacks({ A: 1, C: 1 });
  assert.deepEqual(c.open(), [], 'before anything else is asked');
  await settle();
  assert.deepEqual(c.open(), []);
  assert.match(c.roots.x.text, /Open it here/);
});

test('a yes sends along what was shown to reach the cards of that code, and a cord pulled meanwhile asks anew', async () => {
  const b = await board(
    { x: 'A', y: 'A' },
    { A: { version: 1, stamp: 'a1', held: true } },
    { others: [note, camera], cables: [{ ...plug('c'), to: 'y' }] },
  );
  assert.match(b.roots.x.text, /Plugged in now: Camera/, 'one yes runs both, so each says what reaches either');
  b.cables.push(plug('n'));
  b.made.flow(
    () => '',
    () => '',
  );
  await settle();
  assert.match(b.roots.x.text, /Camera and Groceries/);
  await b.press('Let it run', b.roots.x);
  assert.deepEqual(b.feds, [['c', 'n']]);
  assert.deepEqual(b.open(), ['x', 'y']);
});

test('before “Let all run”, every card that’s plugged in is named, however many, and how many share a name', async () => {
  const many = ['A', 'B', 'C', 'D', 'E', 'F', 'F'].map((t, i) => ({ id: `n${i}`, app: 'note', title: `Note ${t}` }));
  const b = await board(
    { x: 'A', y: 'B' },
    { A: { version: 1, stamp: 'a1', held: true }, B: { version: 1, stamp: 'b1', held: true } },
    { others: many, cables: many.map((n) => ({ from: n.id, out: 'text', to: 'x', in: 'text' })) },
  );
  assert.match(b.bar.text, /Plugged in: Note A, Note B, Note C, Note D, Note E, Note F \(2\)\./);
  assert.match(b.roots.x.text, /Note E and Note F \(2\)/);
});

test('taking back reaches a card that runs in the background: it ends there, and asks only once they’re back', async () => {
  const away = new Set(),
    ended = [],
    arts = { D: { version: 1, stamp: 'd1', given: true }, E: { version: 1, stamp: 'e1', given: true } };
  const b = await board({ x: 'D', y: 'D', z: 'E' }, arts, { away, ended });
  assert.deepEqual(b.open(), ['x', 'y', 'z']);
  away.add('x');
  away.add('z');
  arts.D.held = true;
  arts.D.backs = 1;
  b.made.heardBacks({ D: 1 });
  assert.deepEqual([b.open(), ended], [['z'], ['x']], 'at once, and nothing else in the background');
  await settle();
  assert.deepEqual(b.open(), ['z']);
  assert.equal(b.made.count(), 1, 'the count is for the board they see');
  assert.match(b.roots.y.text, /Someone else/);
});

test('a yes for sound stands in Access, ends there, and ends with the one for the code', async () => {
  const strip = {
    join() {},
    leave() {},
    set() {},
    stop() {},
    start() {},
    feed() {},
    canPick: () => false,
    now: () => ({ is: 'off', problem: '', rate: 0, delay: 0 }),
  };
  const sounds = { synth: { come: async () => {}, here: { strip } }, mixing: { take() {}, letGo() {} }, menu() {} },
    F = { version: 1, stamp: 'f1', given: true };
  const b = await board({ x: 'F' }, { F }, { out: [{ name: 'out', type: 'sound' }], sounds }),
    yes = (stamp) => store.set('hetu-made-hears:x', JSON.stringify(`${stamp} text:text>out:sound`));
  await b.choose('x');
  assert.doesNotMatch(b.bar.text, /Uses the microphone/);
  assert.match(b.bar.text, /Microphone/, 'its label, before any yes');
  yes('f1');
  assert.ok(b.made.accessOf('x').allowed.some((a) => a.id === 'sound'));
  await b.made
    .accessOf('x')
    .allowed.find((a) => a.id === 'sound')
    .back();
  assert.ok(!b.made.accessOf('x').allowed.some((a) => a.id === 'sound'));
  assert.ok(!store.has('hetu-made-hears:x'));
  yes('f1');
  b.made.heardBacks({ F: 1 });
  await settle();
  assert.ok(!b.made.accessOf('x').allowed.some((a) => a.id === 'sound'), 'it was for the code as it was allowed then');
});

test('taking back a card’s sound turns its microphone off', async () => {
  const { makeMadeSound } = await import('../../desk/custom/made-sound.js'),
    track = {
      label: 'Desk mic',
      stopped: false,
      stop() {
        this.stopped = true;
      },
      addEventListener() {},
    },
    stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => stream },
  });
  let on = false;
  const fed = [],
    row = el('div'),
    asks = el('div'),
    sent = [],
    p = { id: 'q', app: 'made', ports: { in: [], out: [{ name: 'out', type: 'sound' }] } };
  const strip = {
    join() {},
    leave() {},
    set() {},
    start() {
      on = true;
    },
    stop() {
      on = false;
      fed
        .at(-1)
        ?.getTracks()
        .forEach((t) => t.stop());
    },
    feed: (id, s) => fed.push(s),
    canPick: () => false,
    now: () => ({ is: on ? 'on' : 'off', problem: '', rate: 48000, delay: 0 }),
  };
  let asked = 0;
  const heard = makeMadeSound(
    { el, fill, icon: () => el('svg'), iconButton },
    {
      layout: () => ({ panes: [p], cables: [] }),
      pane: () => p,
      synth: { come: async () => {}, here: { strip } },
      mixing: { take() {}, letGo() {} },
      menu() {},
      sealed: () => true,
      late: (go) => go,
      asked: () => asked++,
    },
  );
  store.clear();
  heard.join({
    id: 'q',
    name: () => 'Q',
    stamp: () => 's1',
    trial: () => false,
    may: () => true,
    pressed: () => true,
    send: (m) => sent.push(m.sound),
    row,
    asks,
    why: () => 'Hears how loud the room is',
  });
  await turns();
  heard.take('q', 'start');
  assert.deepEqual([heard.asks('q'), heard.has('q', 's1'), asked], [true, false, 1]);
  assert.ok(asks.all.some((n) => n.text === 'Its maker says: “Hears how loud the room is”'));
  asks.all.find((n) => n.tag === 'button' && n.text === 'Allow').props.onclick();
  await turns();
  assert.deepEqual(
    [heard.asks('q'), heard.has('q', 's1'), heard.listens('q'), track.stopped],
    [false, true, true, false],
  );
  heard.refuse('q');
  assert.deepEqual([heard.has('q', 's1'), heard.listens('q'), track.stopped], [false, false, true]);
  assert.equal(sent.at(-1).is, 'off');
  // The same card in another tab: what's said there reaches this one.
  const key = 'hetu-made-hears:q',
    elsewhere = (k) => stored.at(-1)({ key: k }),
    again = async () => {
      track.stopped = false;
      heard.take('q', 'start');
      asks.all.find((n) => n.tag === 'button' && n.text === 'Allow').props.onclick();
      await turns();
      assert.equal(heard.listens('q'), true);
    };
  await again();
  store.delete(key);
  elsewhere('hetu-made-hears:other');
  assert.equal(track.stopped, false, 'another card’s yes');
  elsewhere(key);
  assert.deepEqual([heard.listens('q'), track.stopped, heard.asks('q')], [false, true, false]);
  await again();
  store.clear();
  elsewhere(null);
  assert.deepEqual([heard.listens('q'), track.stopped], [false, true], 'all that this browser kept was cleared');
  heard.take('q', 'start');
  assert.equal(heard.asks('q'), true);
  store.set(key, JSON.stringify('s1 >out:sound'));
  elsewhere(key);
  assert.deepEqual(
    [heard.asks('q'), heard.listens('q')],
    [false, false],
    'allowed there: no question here, and no microphone by itself',
  );
});
