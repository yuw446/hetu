import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { makeBrowsers, inputOf, MOST } from '../../src/cards/browsers.js';
import { addressOf, destination, makeQueue, shown } from '../../desk/cards/browser-rules.js';
import { makeTaken } from '../../src/cards/browser-taken.js';
import { migrate } from '../../src/boards/desk.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { clientBrowser } from '../../src/cards/client-browser.js';
import { ClientTrouble } from '../../src/system/clients.js';
import { eventOf } from '../../src/system/live-event.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  env = { ...POLICY_ENV, OWNER_EMAILS: 'fran@example.com' },
  soon = () => new Promise((r) => setTimeout(r, 5));
/** A stand-in for the browser on their computer: it notes what it's told, and says what a test wants. */
function pretend() {
  const all = [],
    p = {
      there: 'Studio Mac',
      fails: false,
      all,
      where: () => p.there,
      open: async (email, on) => {
        if (p.fails) throw new Error('no Chrome');
        const b = {
          email,
          on,
          did: [],
          closed: false,
          go: async (to) => {
            b.did.push(['go', to]);
            if (/^http/.test(to)) on.onEvent({ kind: 'at', text: to });
          },
          input: async (e) => {
            b.did.push(['input', e]);
          },
          size: async (...s) => {
            b.did.push(['size', ...s]);
          },
          look: async (on) => {
            b.did.push(['look', on]);
          },
          close: async () => {
            b.closed = true;
          },
        };
        all.push(b);
        return b;
      },
    };
  return p;
}
/** Someone looking at a card, without the network. */
function looker(b, card, email = E) {
  const on = {},
    seen = {
      states: [],
      frames: [],
      copied: [],
      full: false,
      close: () => on.close(),
      drain: () => {
        seen.full = false;
        on.drain();
      },
    };
  b.watch(email, card, {
    writeHead() {},
    end() {
      on.close();
    },
    on: (k, f) => {
      on[k] = f;
    },
    write: (t) => {
      if (t.startsWith('data: ')) seen.states.push(JSON.parse(t.slice(6)));
      else if (t.startsWith('event: copied')) seen.copied.push(JSON.parse(t.slice(20)));
      else if (t.startsWith('event: frame')) seen.frames.push(t.slice(19).trim());
      return !seen.full;
    },
  });
  return seen;
}

test('an address, or words to search for', () => {
  assert.equal(addressOf('example.org'), 'https://example.org/');
  assert.equal(addressOf(' http://example.org/a?b=1#c '), 'http://example.org/a?b=1#c');
  assert.equal(addressOf('example.org:8080/x'), 'https://example.org:8080/x');
  assert.equal(addressOf('https://me:secret@example.org/'), 'https://example.org/', 'no password is kept');
  for (const no of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,x',
    'mailto:a@b.co',
    'chrome://settings',
    'haiku',
    'two words',
    '',
    null,
    {},
    'https://',
  ])
    assert.equal(addressOf(no), '', String(no));
  assert.equal(destination('frog pond'), 'https://duckduckgo.com/?q=frog%20pond');
  assert.equal(destination('俳句'), 'https://duckduckgo.com/?q=%E4%BF%B3%E5%8F%A5');
  assert.equal(destination('  '), '');
  assert.deepEqual(
    [shown('https://example.org/'), shown('https://example.org/a/'), shown('http://example.org/')],
    ['example.org', 'example.org/a/', 'http://example.org/'],
  );
});

test('what they do is made safe on its way to the page', () => {
  const size = { w: 800, h: 600 };
  assert.deepEqual(inputOf({ type: 'press', x: 9999, y: -4, count: 40 }, size), {
    type: 'press',
    x: 799,
    y: 0,
    x2: 799,
    y2: 0,
    count: 3,
  });
  assert.deepEqual(inputOf({ type: 'scroll', x: 1, y: 2, dy: 1e9 }, size), {
    type: 'scroll',
    x: 1,
    y: 2,
    dx: 0,
    dy: 5000,
  });
  assert.deepEqual(inputOf({ type: 'key', key: 'Enter', mods: 8 }, size), { type: 'key', key: 'Enter', mods: 8 });
  for (const no of [
    { type: 'key', key: 'F12' },
    { type: 'text', text: '' },
    { type: 'text', text: 4 },
    { type: 'run', code: 'x' },
    null,
  ])
    assert.equal(inputOf(no, size), null);
});

test('a card opens a page, shows it and passes on what they do, in order', async (t) => {
  const p = pretend(),
    b = makeBrowsers({ provider: p });
  t.after(() => b.close());
  const eyes = looker(b, 'c1');
  assert.deepEqual(eyes.states[0], {
    state: 'off',
    url: '',
    taken: null,
    let: null,
    title: '',
    loading: false,
    note: '',
    asks: false,
    field: false,
    ask: null,
    on: 'Studio Mac',
  });
  await b.act(E, 'c1', { do: 'size', w: 700, h: 400, scale: 2 });
  assert.equal((await b.act(E, 'c1', { do: 'open', url: 'example.org' })).status, 200);
  await soon();
  const web = p.all[0];
  assert.deepEqual(web.did, [
    ['size', 700, 400, 2],
    ['go', 'https://example.org/'],
  ]);
  assert.deepEqual([eyes.states.at(-1).state, eyes.states.at(-1).url], ['on', 'https://example.org/']);
  web.on.onFrame('AAA');
  assert.deepEqual(eyes.frames, ['AAA']);
  assert.equal(looker(b, 'c1').frames[0], 'AAA', 'a second window sees it at once');
  await Promise.all([
    b.act(E, 'c1', { do: 'input', events: [{ type: 'text', text: 'ha' }, { type: 'nonsense' }] }),
    b.act(E, 'c1', { do: 'input', events: [{ type: 'key', key: 'Enter' }] }),
  ]);
  assert.deepEqual(
    web.did.slice(2).map(([, e]) => e.text || e.key),
    ['ha', 'Enter'],
  );
  await b.act(E, 'c1', { do: 'go', to: 'back' });
  assert.deepEqual(web.did.at(-1), ['go', 'back']);
  assert.equal(
    (await b.act(E, 'c1', { do: 'go', to: 'https://sneaky.example' })).status,
    400,
    'an address goes by open, where it is checked',
  );
  await b.act(E, 'c1', { do: 'close' });
  assert.ok(web.closed);
  assert.equal(eyes.states.at(-1).state, 'off');
  assert.equal((await b.act(E, 'c1', { do: 'input', events: [] })).status, 409);
  web.on.onFrame('late');
  web.on.onEvent({ kind: 'title', text: 'late' });
  assert.equal(eyes.states.at(-1).title, '', 'nothing more from one that was closed');
});

test('a slow line gets the newest picture, not all of them', async (t) => {
  const p = pretend(),
    b = makeBrowsers({ provider: p });
  t.after(() => b.close());
  const eyes = looker(b, 'c1');
  await b.act(E, 'c1', { do: 'open', url: 'example.org' });
  await soon();
  eyes.full = true;
  for (const f of ['1', '2', '3']) p.all[0].on.onFrame(f);
  assert.deepEqual(eyes.frames, ['1']);
  await new Promise((r) => setTimeout(r, 120));
  eyes.drain();
  assert.deepEqual(eyes.frames, ['1', '3']);
});

test('a page opened again is shown, also when it looks just as it did', async (t) => {
  const p = pretend(),
    b = makeBrowsers({ provider: p });
  t.after(() => b.close());
  const eyes = looker(b, 'c1'),
    open = async () => {
      await b.act(E, 'c1', { do: 'open', url: 'example.org' });
      await soon();
      p.all.at(-1).on.onFrame('same');
      await new Promise((r) => setTimeout(r, 120));
    };
  await open();
  await b.act(E, 'c1', { do: 'close' });
  await open();
  assert.deepEqual(eyes.frames, ['same', 'same']);
});

test('what goes wrong is said on the card', async (t) => {
  const p = pretend(),
    b = makeBrowsers({ provider: p }),
    log = console.error;
  t.after(() => {
    b.close();
    console.error = log;
  });
  const eyes = looker(b, 'c1'),
    note = () => eyes.states.at(-1).note;
  assert.equal((await b.act(E, 'c1', { do: 'open', url: 'file:///etc/passwd' })).status, 400);
  p.fails = true;
  console.error = () => {};
  await b.act(E, 'c1', { do: 'open', url: 'example.org' });
  await soon();
  assert.match(note(), /didn’t start on Studio Mac/);
  assert.equal(eyes.states.at(-1).state, 'off');
  p.fails = false;
  await b.act(E, 'c1', { do: 'open', url: 'http://router.example/' });
  await soon();
  p.all[0].on.onEvent({ kind: 'blocked', host: 'tracker.example', why: 'private' });
  assert.equal(note(), '', 'not about what a page loads for itself');
  p.all[0].on.onEvent({ kind: 'blocked', host: 'router.example', why: 'private' });
  assert.match(note(), /private network/);
  p.all[0].on.onEvent({ kind: 'closed' });
  assert.match(note(), /browser closed/);
  assert.equal(b.open(), 0);
  p.there = null;
  const r = await b.act(E, 'c1', { do: 'open', url: 'example.org' });
  assert.equal(r.status, 409);
  assert.equal(looker(b, 'c1').states[0].on, null);
});

test('closed while it starts, too many at once, and one nobody looks at', async (t) => {
  let at = 0;
  const p = pretend(),
    b = makeBrowsers({ provider: p, now: () => at, idle: 1000 });
  t.after(() => b.close());
  b.act(E, 'c1', { do: 'open', url: 'example.org' });
  await b.act(E, 'c1', { do: 'close' });
  await soon();
  assert.ok(p.all[0].closed);
  assert.equal(b.open(), 0);
  const eyes = looker(b, 'k0');
  for (let i = 0; i < MOST; i++)
    assert.equal((await b.act(E, `k${i}`, { do: 'open', url: 'example.org' })).status, 200);
  assert.equal((await b.act(E, 'one-more', { do: 'open', url: 'example.org' })).status, 409);
  assert.equal(
    (await b.act('friend@example.com', 'k0', { do: 'open', url: 'example.org' })).status,
    200,
    'someone else’s are their own',
  );
  await soon();
  at = 2000;
  b.tidy();
  assert.equal(b.open(), 1);
  assert.equal(eyes.states.at(-1).state, 'on', 'the one they look at stays');
  eyes.close();
  at = 2500;
  b.tidy();
  assert.equal(b.open(), 1, 'a reload doesn’t lose it');
  at = 3100;
  b.tidy();
  assert.equal(b.open(), 0);
});

test('presses go out at once, then in batches the server can take', async () => {
  let at = 0;
  const sent = [],
    timers = [];
  const q = makeQueue(
    async (e) => {
      sent.push([at, e]);
    },
    { now: () => at, later: (f, ms) => timers.push([at + ms, f]) },
  );
  const run = async (until) => {
    for (;;) {
      await soon();
      timers.sort((a, b) => a[0] - b[0]);
      if (!timers.length || timers[0][0] > until) break;
      const [t, f] = timers.shift();
      at = Math.max(at, t);
      f();
    }
    at = until;
  };
  q.add({ type: 'text', text: 'h' });
  q.add({ type: 'text', text: 'a' });
  q.add({ type: 'text', text: 'i' });
  await run(100);
  assert.deepEqual(
    sent.map(([t, e]) => [t, e[0].text]),
    [
      [0, 'h'],
      [60, 'ai'],
    ],
  );
  for (let i = 0; i < 600; i++) {
    q.add({ type: 'scroll', x: 1, y: 1, dx: 0, dy: 1 });
    await run(at + 50);
  }
  await run(at + 3000);
  assert.equal(
    sent.slice(2).reduce((n, [, e]) => n + e[0].dy, 0),
    600,
    'nothing is lost',
  );
  assert.ok(sent.length < 12 + 2 + 33 * 1.5 + 2, `${sent.length} requests in 33 seconds`);
});

test('only for an owner, only from the desk, and not there at all without a browser', async (t) => {
  const w = await bootAuth(t, { env });
  assert.equal((await (await w.call('/login'), w.call('/desk/api/state'))).status, 200);
  assert.equal((await w.call('/desk/api/browser/c1/live')).status, 404);
  const browsers = makeBrowsers({ provider: pretend() });
  t.after(() => browsers.close());
  const w2 = await bootAuth(t, { browsers, env }),
    post = (headers) =>
      w2.call('/desk/api/browser/c1', { method: 'POST', body: { do: 'open', url: 'example.org' }, headers });
  assert.equal((await post({ origin: w2.base })).status, 401);
  await w2.call('/login');
  assert.equal((await post({ origin: 'https://invento.home.test' })).status, 403);
  assert.equal((await post({ origin: w2.base })).status, 200);
  const cookie = [...w2.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const first = await new Promise((ok, no) => {
    const q = http.get(`${w2.base}/desk/api/browser/c1/live`, { headers: { cookie } }, (r) => {
      r.once('data', (d) => {
        ok({ type: r.headers['content-type'], buffer: r.headers['x-accel-buffering'], text: String(d) });
        q.destroy();
      });
    });
    q.on('error', no);
  });
  assert.match(first.type, /event-stream/);
  assert.equal(first.buffer, 'no');
  assert.match(first.text, /"state":"o?n?/);
  const friend = await bootAuth(t, { browsers, env, dev: 'friend@example.com' });
  await friend.call('/login');
  assert.equal((await friend.call('/desk/api/browser/c1/live')).status, 404);
});

test('a board given to someone else doesn’t say where they went', () => assert.deepEqual(KINDS.browser, []));

test('a board keeps the address they typed, and nothing that isn’t one', () => {
  const kept = (url) =>
    migrate({ v: 10, panes: [{ id: 'b', app: 'browser', x: 0, y: 0, w: 720, h: 528, url }] }).panes[0].url;
  assert.equal(kept('https://example.org/a'), 'https://example.org/a');
  assert.equal(kept('https://me:pw@example.org/'), 'https://example.org/');
  assert.equal(kept('javascript:alert(1)'), undefined);
  assert.equal(
    migrate({ v: 10, panes: [{ id: 'n', app: 'note', x: 0, y: 0, w: 1, h: 1, url: 'https://example.org/' }] }).panes[0]
      .url,
    undefined,
  );
});

test('a computer with the Hetu client: chosen by name, asked first, and nothing too long for it', async (t) => {
  const told = [],
    pc = { on: true },
    c = {
      list: () => [
        { id: 'any/browser', on: true },
        { id: 'pc1/browser', on: pc.on },
      ],
      computers: () => [{ id: 'pc1', name: 'Studio Mac' }],
      live: async (email, id, request, o) => {
        Object.assign(pc, { id, o });
        if (pc.no) throw new ClientTrouble('It wasn’t allowed on that computer.');
        o.onAsks();
        await pc.yes;
        return {
          do: (x) => {
            assert.ok(Buffer.byteLength(JSON.stringify(x)) < 16 << 10);
            told.push(x);
            return !pc.slow;
          },
          close: () => {
            pc.closed = true;
          },
        };
      },
    },
    trail = [],
    b = makeBrowsers({ provider: clientBrowser({ clients: c, trail: { tell: (e) => trail.push(e.do) } }) }),
    log = console.error;
  t.after(() => {
    b.close();
    console.error = log;
  });
  const eyes = looker(b, 'c1'),
    is = () => eyes.states.at(-1);
  let yes;
  pc.yes = new Promise((r) => {
    yes = r;
  });
  assert.equal((await b.act(E, 'c1', { do: 'open', url: 'example.org' })).status, 200);
  await soon();
  assert.deepEqual([pc.id, is().on, is().state, is().asks], ['pc1/browser', 'Studio Mac', 'starting', true]);
  yes();
  await soon();
  assert.deepEqual([is().state, is().asks], ['on', false]);
  assert.deepEqual(told, [
    { type: 'size', w: 1024, h: 640, scale: 1 },
    { type: 'go', to: 'https://example.org/' },
  ]);
  await b.act(E, 'c1', { do: 'take' });
  assert.ok(!trail.includes('browser-taken'), 'it has it already');
  await b.act(E, 'c1', { do: 'take', by: 'ipad' });
  await b.act(E, 'c1', { do: 'take' });
  assert.equal(trail.filter((x) => x === 'browser-taken').length, 2);
  await b.act(E, 'c1', { do: 'input', events: [{ type: 'text', text: '\u0001月'.repeat(5000) }] });
  assert.equal(
    told
      .slice(2)
      .filter((x) => x.type === 'input')
      .map((x) => x.event.text)
      .join(''),
    '\u0001月'.repeat(5000),
  );
  assert.equal((await b.act(E, 'c2', { do: 'open', url: 'example.org' })).status, 409, 'one at a time');
  console.error = () => {};
  pc.slow = true;
  assert.equal((await b.act(E, 'c1', { do: 'go', to: 'back' })).status, 503);
  pc.slow = false;
  pc.o.onEnd('Closed at that computer.');
  assert.deepEqual([is().state, is().note], ['off', 'Closed at that computer.']);
  pc.no = true;
  await b.act(E, 'c1', { do: 'open', url: 'example.org' });
  await soon();
  assert.match(is().note, /wasn’t allowed/);
  assert.equal(trail[0], 'browser-opened');
  assert.ok(trail.includes('browser-closed'));
  pc.on = false;
  assert.equal(b.where(E), null);
});

test('only the page of the desk that opened it sees it', async (t) => {
  const p = pretend(),
    b = makeBrowsers({ provider: p });
  t.after(() => b.close());
  const look = (by) => {
    const seen = { states: [], frames: [] };
    b.watch(
      E,
      'c1',
      {
        writeHead() {},
        end() {},
        on() {},
        write: (x) => {
          if (x.startsWith('data: ')) seen.states.push(JSON.parse(x.slice(6)));
          else if (x.startsWith('event: frame')) seen.frames.push(x);
          return true;
        },
      },
      by,
    );
    return seen;
  };
  const mine = look('a'),
    other = look('b');
  await b.act(E, 'c1', { do: 'open', url: 'example.org', by: 'a' });
  await soon();
  p.all[0].on.onFrame('AAA');
  p.all[0].on.onEvent({ kind: 'title', text: 'Private' });
  assert.equal(mine.frames.length, 1);
  assert.equal(other.frames.length, 0);
  assert.equal(other.states.at(-1).state, 'away');
  assert.doesNotMatch(JSON.stringify(other.states), /Private|example/);
  for (const x of [
    { do: 'go', to: 'back' },
    { do: 'input', events: [{ type: 'all' }] },
    { do: 'size', w: 300, h: 300 },
    { do: 'open', url: 'other.example' },
  ])
    assert.equal((await b.act(E, 'c1', { ...x, by: 'b' })).status, 409, x.do);
  assert.equal((await b.act(E, 'c1', { do: 'take', by: 'b' })).status, 200);
  assert.equal(other.frames.length, 1);
  assert.equal(other.states.at(-1).title, 'Private');
  assert.equal(mine.states.at(-1).state, 'away');
});

const opened = async (t, more = {}, still = null) => {
  const p = pretend(),
    b = makeBrowsers({ provider: p, ...more });
  t.after(() => b.close());
  const eyes = looker(b, 'c1');
  await b.act(E, 'c1', { do: 'open', url: 'example.org' }, still);
  await soon();
  return { p, b, eyes, web: p.all[0], is: () => eyes.states.at(-1) };
};
const input = (b, ...events) => b.act(E, 'c1', { do: 'input', events });

test('what a page asks goes to the card, and an answer goes back once', async (t) => {
  const { b, web, is } = await opened(t),
    ask = (more) =>
      web.on.onEvent(eventOf({ kind: 'ask', n: 4, why: 'confirm', host: 'example.org', text: 'Sure?', ...more }));
  ask();
  assert.deepEqual(is().ask, {
    n: 4,
    why: 'confirm',
    host: 'example.org',
    text: 'Sure?',
    first: '',
    choices: [],
    at: 0,
    close: false,
  });
  await input(b, { type: 'answer', n: 4, yes: true, text: 'x'.repeat(5000), pick: 1000 });
  assert.deepEqual(web.did.at(-1), ['input', { type: 'answer', n: 4, yes: true, text: 'x'.repeat(2000) }]);
  assert.equal(is().ask, null);
  ask({ n: 5 });
  web.on.onEvent({ kind: 'asked', n: 4 });
  assert.equal(is().ask.n, 5, 'the end of another one');
  web.on.onEvent({ kind: 'asked', n: 5 });
  assert.equal(is().ask, null);
  ask({ n: 6 });
  web.on.onEvent({ kind: 'at', text: 'https://example.org/b' });
  assert.equal(is().ask, null, 'the page went');
  ask({ n: 7, why: 'run' });
  ask({ n: 0 });
  assert.equal(is().ask, null);
  assert.equal(inputOf({ type: 'answer', n: '4', yes: true }, { w: 9, h: 9 }), null);
});

test('what a page says about itself is cut and cleaned', () => {
  const e = eventOf({
    kind: 'ask',
    n: 1,
    why: 'list',
    host: 'example.org',
    text: 'one\u202e\r\ntwo\u0007' + 'x'.repeat(3000),
    on: 'yes',
    choices: [
      { text: 'a\n\u200fb', no: true },
      null,
      ...Array.from({ length: 900 }, () => ({ text: 'y'.repeat(900) })),
    ],
  });
  assert.match(e.text, /^one\ntwo x/);
  assert.equal(e.text.length, 1000);
  assert.deepEqual([e.on, e.at, e.choices.length, e.choices[2].text.length], [false, 0, 300, 200]);
  assert.deepEqual(e.choices.slice(0, 2), [{ text: 'a b', no: true }, { text: '' }]);
  assert.deepEqual(eventOf({ kind: 'at', text: 'https://example.org/', n: 3, choices: [1] }), {
    kind: 'at',
    text: 'https://example.org/',
    on: false,
    host: '',
    why: '',
  });
});

test('what a page didn’t get is said until something else is done', async (t) => {
  const { b, web, is } = await opened(t);
  web.on.onEvent({ kind: 'said', why: 'download' });
  assert.match(is().note, /Downloads stay off/);
  await input(b, { type: 'scroll', x: 1, y: 1, dy: 5 });
  assert.match(is().note, /Downloads/);
  await input(b, { type: 'press', x: 1, y: 1 });
  assert.equal(is().note, '');
  web.on.onEvent({ kind: 'said', why: '<b>' });
  assert.equal(is().note, '');
});

test('no pictures are made while nobody sees them', async (t) => {
  const { b, web, eyes } = await opened(t),
    looks = () => web.did.filter(([x]) => x === 'look').map(([, on]) => on);
  assert.deepEqual(looks(), []);
  await b.act(E, 'c1', { do: 'look', on: false });
  await b.act(E, 'c1', { do: 'look', on: false });
  await b.act(E, 'c1', { do: 'look', on: true });
  assert.deepEqual(looks(), [false, true]);
  eyes.close();
  assert.deepEqual(looks(), [false, true, false]);
  const again = looker(b, 'c1');
  assert.deepEqual(looks(), [false, true, false, true]);
  again.close();
  await b.act(E, 'c1', { do: 'close' });
  assert.equal((await b.act(E, 'c1', { do: 'look', on: false })).status, 200);
});

test('a sign-in that ends closes the page at once, and so does stopping everything', async (t) => {
  let signedIn = true;
  const { b, web, is } = await opened(t, {}, () => signedIn);
  b.look();
  assert.equal(is().state, 'on');
  signedIn = false;
  b.look();
  assert.ok(web.closed);
  assert.equal(is().state, 'off');
  const two = await opened(t);
  assert.equal(two.b.shutAll('friend@example.com'), 0);
  assert.equal(two.b.shutAll(E), 1);
  assert.ok(two.web.closed);
  assert.match(two.is().note, /stopped everything/);
});

test('what is copied goes once to the page of the desk that asked', async (t) => {
  const { b, web, is, eyes } = await opened(t),
    other = looker(b, 'c1');
  assert.deepEqual(inputOf({ type: 'right', x: 900, y: 5, count: 3 }, { w: 800, h: 600 }), {
    type: 'right',
    x: 799,
    y: 5,
  });
  const says = (n, text = 'One\ntwo') => web.on.onEvent(eventOf({ kind: 'copied', n, text }));
  says(1);
  assert.deepEqual(eyes.copied, [], 'nobody asked');
  await input(b, { type: 'copy', n: 1 });
  says(2);
  says(1);
  says(1, 'more');
  assert.deepEqual(eyes.copied, [{ n: 1, text: 'One\ntwo' }]);
  assert.ok(!JSON.stringify(is()).includes('One'), 'it isn’t kept');
  assert.equal(other.copied.length, 1, 'the same page of the desk');
  const ipad = [];
  b.watch(E, 'c1', { writeHead() {}, end() {}, on() {}, write: (x) => ipad.push(x) }, 'ipad');
  await input(b, { type: 'copy', n: 2 });
  says(2);
  assert.ok(!ipad.join('').includes('copied'), 'not another one');
  assert.equal(eventOf({ kind: 'copied', n: 1, text: 'x'.repeat(50_000) }).text.length, 20_000);
  assert.equal(eventOf({ kind: 'taken', n: 1, text: ' a\u202e\n\tb \u{e0041}' }).text, ' a\n\tb ');
});

test('Take keeps the words and the picture in memory, for that site, until the card or the sign-in goes', async (t) => {
  let here = true;
  const { b, web, eyes } = await opened(t),
    still = () => here,
    pick = (host = 'example.com', by) => b.act(E, 'c1', { do: 'pick', host, by }, still),
    taken = () => eyes.states.at(-1).taken,
    says = async (more, n) => {
      await soon();
      n ??= web.did.at(-1)[1].n;
      for (const e of more) web.on.onEvent(eventOf({ kind: 'taken', n, host: 'example.com', ...e }));
    };
  web.on.onEvent({ kind: 'at', text: 'https://example.com/me?q=1' });
  assert.equal((await pick()).status, 409, 'no picture yet');
  web.on.onFrame('AAAA');
  assert.equal((await pick('other.example')).status, 409, 'another site than the one they saw');
  assert.equal(
    (await b.act(E, 'c1', { do: 'pick', host: 'example.com', by: 'ipad' }, still)).status,
    409,
    'open elsewhere',
  );
  let p = pick();
  await says([{ text: 'lies' }], 999);
  await says([
    { text: 'One\n', on: true },
    { text: 'two', why: 'cut' },
  ]);
  assert.equal((await p).status, 200);
  assert.deepEqual([taken().host, taken().cut, b.taken.text(E, 'c1')], ['example.com', true, 'One\ntwo']);
  assert.deepEqual(b.taken.whole(E, 'c1').picture, 'AAAA');
  assert.ok(!JSON.stringify(eyes.states).includes('two'), 'the words aren’t in what every window is told');
  assert.equal(b.taken.text('guest@example.com', 'c1'), '');
  // Another site came in between.
  p = pick();
  await says([{ host: 'evil.example', text: 'x' }]);
  assert.match((await p).error, /another site/);
  p = pick();
  await soon();
  web.on.onEvent({ kind: 'at', text: 'https://evil.example/' });
  await says([{ text: 'x' }]);
  assert.match((await p).error, /another site/);
  assert.equal(b.taken.text(E, 'c1'), 'One\ntwo', 'what was taken before stays');
  await b.act(E, 'c1', { do: 'close' });
  assert.equal(b.taken.text(E, 'c1'), 'One\ntwo', 'also with the page closed');
  here = false;
  assert.equal(b.taken.text(E, 'c1'), '', 'signed out');
  here = true;
  assert.equal(b.taken.has(E, 'c1'), false, 'and it doesn’t come back');
});

test('what was taken goes with the card, with Stop everything and after a day', () => {
  let clock = 0;
  const c = { email: E, id: 'c1', is: { url: 'https://a.example/' }, frame: 'AAAA', turn: 1 },
    keep = makeTaken({ hostOf: () => 'a.example', changed() {}, now: () => clock }),
    fill = () => {
      c.browser = { input: async (e) => c.taking({ n: e.n, host: 'a.example', text: 'x' }) };
      return keep.take(c, 'a.example', null);
    };
  return (async () => {
    for (const end of [() => keep.drop(E, 'c1'), () => keep.dropAll(E), () => (clock += 24 * 3600_000)]) {
      await fill();
      assert.equal(keep.text(E, 'c1'), 'x');
      end();
      assert.equal(keep.text(E, 'c1'), '');
    }
    // An older app says nothing.
    c.browser = { input: async () => {} };
    const old = makeTaken({ hostOf: () => 'a.example', changed() {}, wait: 5 });
    assert.match((await old.take(c, 'a.example', null)).error, /update/);
  })();
});
