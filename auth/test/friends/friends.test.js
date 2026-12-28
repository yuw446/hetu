// Showing cards to friends (src/friends/): who gets in, that nothing of a card that isn't shown gets out, and that it ends when it should.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardNews, eventsOf, takeIn, MAX_STATE } from '../../src/friends/filter.js';
import { makeStreams } from '../../src/friends/streams.js';
import { CODE, E, MINUTE, MIRA, PAGE, boot, until } from './boot.js';

test('a friend gets in with the link and the code, sees what the cards hear, and never a trace of another card', async (t) => {
  const w = await boot(t);
  await w.begin({ cards: ['dialdial01', w.lamp.card] });
  assert.equal(w.mails[0].to, MIRA);
  const g = await w.enter();
  const js = await g.get('board.js');
  assert.equal(js.status, 200);
  await g.get('');
  assert.equal((await g.get('card/c1')).status, 200);
  assert.equal((await g.get('card/c2')).status, 404);
  assert.equal(await g.live(), 200);
  await until('the first of it', () => g.raw.includes('"all"'));
  const sent = {
    cards: {
      dialdial01: { value: 0.25, secret: 'SMUGGLED' },
      [w.lamp.card]: {
        hears: {
          words: { text: 'NOCORD', parts: [{ title: 'Diary' }] },
          level: { number: 0.25 },
          other: { text: 'NOINLET' },
        },
        saved: '{"on":true}',
        said: 'SMUGGLED',
      },
      [w.sign.card]: { hears: { words: { text: 'NOTSHOWN' } } },
      'p-0123456789abcdef': { hears: { text: { text: 'DIARYTEXT' } } },
    },
    seen: [w.lamp.card, w.sign.card],
    hand: { card: w.sign.card, x: 0.5, y: 0.5 },
    more: 'SMUGGLED',
  };
  assert.equal(w.say(sent).status, 200);
  await until('the news', () => g.raw.includes('"level":{"number":0.25}'));
  assert.match(g.raw, /"saved":\{"on":true\}/);
  assert.match(g.raw, /"hand":null/);
  for (const no of [
    'SMUGGLED',
    'NOINLET',
    'NOCORD',
    'NOTSHOWN',
    'DIARYTEXT',
    'Diary',
    'Noticeboard',
    E,
    MIRA,
    w.lamp.card,
    w.sign.card,
    w.lamp.artifact,
    w.sign.artifact,
    'dialdial01',
  ])
    assert.ok(!g.raw.includes(no), `${no} reached the friend`);
});

test('a friend says where they point only from the page itself, with their cookie, and it’s in no log', async (t) => {
  const w = await boot(t);
  await w.begin();
  const g = await w.enter();
  assert.equal(await g.live(), 200);
  await until('it’s open', () => g.raw.includes('"all"'));
  const point = (headers) =>
    fetch(`${w.base}/friends/hand`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: w.base, cookie: g.cookie, ...headers },
      body: JSON.stringify({ card: 'c1', x: 0.5, y: 0.5, name: 'Mira' }),
    });
  assert.equal((await point({ origin: 'https://example.com' })).status, 403);
  assert.equal((await point({ cookie: '' })).status, 401);
  assert.deepEqual(await (await point()).json(), { on: true, you: 1, name: 'Mira' });
  await until('all hear it', () => g.raw.includes('"name":"Mira"'));
  assert.equal((await fetch(`${w.base}/desk/api/friends/hands`)).status, 401, 'the owner’s line wants a sign-in');
});

test('what a hidden card leads to is held back, through other cards too, also when it’s plugged in later', async (t) => {
  const w = await boot(t);
  await w.begin();
  const g = await w.enter();
  await g.live();
  w.say({ cards: { [w.sign.card]: { hears: { words: { text: 'BEFORE' } } } } });
  await until('that', () => g.raw.includes('BEFORE'));
  w.change((l) => l.cables.push({ from: 'p-0123456789abcdef', out: 'text', to: w.lamp.card, in: 'words' }));
  w.say({
    cards: {
      [w.lamp.card]: { hears: { words: { text: 'DIARYTEXT' } } },
      [w.sign.card]: { hears: { words: { text: 'DIARYTEXT' } }, saved: '"DIARYTEXT"' },
      dialdial01: { value: 0.75 },
    },
    events: [[w.lamp.card, 'words', { trigger: true }]],
  });
  await until('the slider still goes', () => g.raw.includes('0.75'));
  assert.ok(!g.raw.includes('DIARYTEXT'));
  assert.match(g.raw, /"held":\["c1","c2"\]/);
  assert.deepEqual(w.friends.state(E).held, [w.lamp.card, w.sign.card]);
  // A second page, or one that comes back, starts from what's known: nothing of before is left either.
  g.raw = '';
  await g.live();
  await until('it starts', () => g.raw.includes('"all"'));
  assert.ok(!g.raw.includes('BEFORE'));
  // Its owner may include just that. Another hidden card since holds it back again.
  const seen = await w.friends.offer(E, w.what({ saved: { [w.lamp.card]: true, [w.sign.card]: true } }));
  assert.equal((await w.friends.start(E, seen.chosen, seen.stamp, () => true)).status, 200);
  assert.deepEqual(w.friends.state(E).held, []);
  w.change((l) => {
    l.panes.push({ id: 'newdial001', app: 'slider', value: 0, x: 900, y: 900, w: 288, h: 168 });
    l.cables.push({ from: 'newdial001', out: 'level', to: w.lamp.card, in: 'level' });
  });
  w.say({});
  assert.deepEqual(w.friends.state(E).held, [w.lamp.card, w.sign.card]);
});

test('once held, a card stays held after the cord is pulled, until its owner updates it', async (t) => {
  const w = await boot(t),
    pull = () => w.change((l) => (l.cables = l.cables.filter((x) => x.from !== 'p-0123456789abcdef'))),
    plug = () =>
      w.change((l) => l.cables.push({ from: 'p-0123456789abcdef', out: 'text', to: w.lamp.card, in: 'words' })),
    all = () =>
      w.say({
        cards: {
          [w.lamp.card]: { hears: { words: { text: 'DIARYTEXT' } }, saved: '"DIARYTEXT"' },
          [w.sign.card]: { hears: { words: { text: 'DIARYTEXT' } }, saved: '"DIARYTEXT"' },
          dialdial01: { value: Math.random() },
        },
      });
  const quiet = async (g, how) => {
    pull();
    all();
    w.friends.tick();
    all();
    await g.live(); // and a page that comes later
    await until('the slider', () => g.raw.split('"all"').length > 2);
    assert.ok(!g.raw.includes('DIARYTEXT'), how);
    assert.ok(!(await g.get('board.js')).text.includes('DIARYTEXT'), how);
    assert.deepEqual(w.friends.state(E).held, [w.lamp.card, w.sign.card], how);
    w.friends.stop(E);
  };
  plug();
  w.made.keep(E, w.lamp.card, { state: JSON.stringify('DIARYTEXT') });
  await w.begin();
  let g = await w.enter();
  await g.live();
  await quiet(g, 'there at the start');
  w.made.keep(E, w.lamp.card, { state: 'null' });
  await w.begin();
  g = await w.enter();
  await g.live();
  plug(); // and pulled before the page says anything
  await quiet(g, 'plugged in later');
  await w.begin();
  assert.deepEqual(w.friends.state(E).held, [], 'a press, with what it saved shown, lets it go');
});

test('an inlet whose cord was pulled before keeps what it got to itself', async (t) => {
  const w = await boot(t);
  await w.begin();
  const g = await w.enter();
  await g.live();
  w.say({
    cards: { [w.lamp.card]: { hears: { words: { text: 'OLDWORDS' }, level: { number: 0.375 } } } },
    events: [[w.lamp.card, 'words', { trigger: true }]],
  });
  await until('the other inlet', () => g.raw.includes('0.375'));
  assert.ok(!g.raw.includes('OLDWORDS'));
});

test('values from a board that isn’t saved as the page has it, or from another page, don’t pass', async (t) => {
  const w = await boot(t);
  await w.begin();
  const g = await w.enter();
  await g.live();
  const cards = { [w.lamp.card]: { hears: { words: { text: 'EARLY' } } } };
  w.friends.say(E, { page: PAGE, version: w.board().version - 1, cards });
  assert.equal(w.friends.say(E, { page: 'b'.repeat(24), version: w.board().version, cards }).status, 409);
  w.say({ cards: { dialdial01: { value: 0.125 } } });
  await until('the slider', () => g.raw.includes('0.125'));
  assert.ok(!g.raw.includes('EARLY'));
});

test('a card marked during it leaves at once, and new code waits for its owner', async (t) => {
  const w = await boot(t);
  await w.begin();
  const g = await w.enter();
  await g.live();
  const old = (await g.get('card/c1')).text;
  const up = w.made.tool(E, 'artifact_update', {
    artifact: w.lamp.artifact,
    code: CODE.replace('{}', '{/* NEWER */}'),
  });
  assert.ok(!up.error, JSON.stringify(up));
  assert.equal((await g.get('card/c1')).text, old);
  w.desk.locks.set(E, [w.sign.card], 'private');
  w.say({ cards: { [w.sign.card]: { hears: { words: { text: 'MARKED' } } } } });
  await until('it’s gone', () => g.raw.includes('"gone":["c2"]'));
  assert.equal((await g.get('card/c2')).status, 404);
  assert.ok(!g.raw.includes('MARKED') && !g.raw.includes('NEWER'));
  // Also without a word from the owner's page.
  w.desk.locks.set(E, [w.lamp.card], 'locked');
  w.friends.tick();
  await until('that one too', () => g.raw.includes('"gone":["c2","c1"]'));
  assert.equal((await w.friends.offer(E, w.what())).cards.find((c) => c.name === 'Lamp').on, undefined);
});

test('stopping, its end and signing out close open pages at once, and the cookie leads nowhere then', async (t) => {
  const w = await boot(t),
    log = [];
  for (const [how, end] of [
    ['stop', () => w.friends.stop(E)],
    ['time', () => (w.clock.at += 2 * 60 * MINUTE + 1)],
    ['signed-out', () => (w.still = false)],
    ['signed-out', () => (w.clock.may = false)],
  ]) {
    w.still = true;
    await w.begin({}, () => w.still);
    const g = await w.enter(w.mails.length - 1);
    assert.equal(await g.live(), 200);
    await until('it’s open', () => g.raw.includes('"all"'));
    end();
    w.friends.tick((who, id, why) => log.push([how, why]));
    await until(`closed: ${how}`, () => g.closed);
    assert.match(g.raw, /"end":true/);
    assert.equal((await g.get('board.js')).status, 401);
    assert.equal(w.friends.state(E), null);
  }
  assert.ok(log.every(([a, b]) => a === b) && log.length === 3, JSON.stringify(log));
});

test('one person or card can be taken away, without a check, and the rest goes on', async (t) => {
  const w = await boot(t);
  await w.begin({ people: [MIRA, 'theo@example.com'] });
  const a = await w.enter(0),
    b = await w.enter(1);
  await a.live();
  await b.live();
  const r = await w.call('/desk/api/friends/less', {
    method: 'POST',
    body: { person: MIRA },
    headers: { origin: w.base },
  });
  assert.equal(r.status, 200, await r.text());
  await until('hers is closed', () => a.closed);
  assert.equal((await a.get('board.js')).status, 401);
  assert.equal((await b.get('board.js')).status, 200);
  assert.equal(b.closed, false);
});

test('somebody cut off from Hetu is out of what’s shown at once, whoever shows it', async (t) => {
  const w = await boot(t);
  await w.begin({ people: [MIRA, 'theo@example.com'] });
  const a = await w.enter(0),
    b = await w.enter(1);
  await a.live();
  await b.live();
  w.friends.forget('nobody@example.com');
  assert.equal(await a.live(), 200);
  w.friends.forget('Mira@example.com');
  await until('hers is closed', () => a.closed);
  assert.equal(await a.live(), 401);
  assert.equal((await a.point(w.lamp.card, 'look')).status, 401);
  assert.equal((await a.wish(w.lamp.card, 'hm')).status, 401);
  assert.equal((await w.friends.knock(w.tokenOf(w.mails[0]))).status, 404, 'nor by the link again');
  assert.equal(b.closed, false);
  assert.deepEqual(
    w.friends.state(E).people.map((x) => x.who),
    ['theo@example.com'],
  );
  w.friends.forget('theo@example.com');
  assert.equal(w.friends.state(E), null, 'nobody is left to show it to');
});

test('the link and the code: few tries, few codes, once each, and only from the page itself', async (t) => {
  const w = await boot(t);
  await w.begin();
  const token = w.tokenOf(w.mails[0]);
  assert.equal((await w.friends.knock('x'.repeat(43))).status, 404);
  assert.equal(w.friends.enter(token, '123456').status, 410, 'no code yet');
  await w.friends.knock(token);
  await w.friends.knock(token);
  assert.equal(w.mails.length, 2, 'loading the page again sends no second code');
  const code = w.codeOf(w.mails[1]),
    wrong = code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal(w.friends.enter(token, wrong).status, 403);
  assert.equal(w.friends.enter(token, code).status, 410, 'five wrong ones end it');
  w.clock.at += 2 * MINUTE;
  await w.friends.knock(token);
  assert.equal(w.friends.enter(token, code).status === 200, code === w.codeOf(w.mails[2]));
  const next = w.codeOf(w.mails[2]);
  w.clock.at += 11 * MINUTE;
  assert.equal(w.friends.enter(token, next).status, 410, 'ten minutes');
  for (let i = 0; i < 3; i++) {
    w.clock.at += 2 * MINUTE;
    assert.equal((await w.friends.knock(token)).status, 200);
  }
  w.clock.at += 2 * MINUTE;
  assert.equal((await w.friends.knock(token)).status, 429, 'five codes an hour');
  assert.equal(w.friends.enter(token, w.codeOf(w.mails.at(-1))).status, 200);
  assert.equal(w.friends.enter(token, w.codeOf(w.mails.at(-1))).status, 410, 'a code counts once');
  const r = await fetch(`${w.base}/friends/knock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://elsewhere.example' },
    body: JSON.stringify({ token }),
  });
  assert.equal(r.status, 403);
});

test('the owner’s window can have a friend’s link again, and it’s nowhere else', async (t) => {
  const w = await boot(t);
  const ask = async (person) => {
    const r = await w.call('/desk/api/friends/link', {
      method: 'POST',
      body: { person },
      headers: { origin: w.base },
    });
    return { status: r.status, ...(await r.json()) };
  };
  assert.equal((await ask(MIRA)).status, 404, 'nothing is shown yet');
  await w.begin({ people: [MIRA, 'theo@example.com'] });
  const token = w.tokenOf(w.mails[0]);
  assert.equal(new URL((await ask(MIRA)).link).hash, `#${token}`);
  assert.equal((await ask('eve@example.com')).status, 404);
  assert.ok(!JSON.stringify(w.friends.state(E)).includes(token));
  assert.equal((await w.friends.knock(token)).in, undefined, 'a code is still asked for');
  w.friends.less(E, { person: MIRA });
  assert.equal((await ask(MIRA)).status, 404);
  assert.equal((await w.friends.knock(token)).status, 404);
  w.clock.may = false;
  w.friends.tick();
  assert.equal(w.friends.link(E, 'theo@example.com').status, 404);
});

test('a sign-in to Hetu counts for nothing there, and the pages can’t reach or frame anything else', async (t) => {
  const w = await boot(t);
  await w.begin();
  for (const at of ['board.js', 'card/c1', 'live']) assert.equal((await w.call(`/friends/${at}`)).status, 401);
  const r = await w.call('/friends/');
  const rules = r.headers.get('content-security-policy');
  assert.match(rules, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.match(rules, /frame-src http:\/\/127\.0\.0\.1:\d+\/friends\/card\/;/);
  assert.match(rules, /frame-ancestors 'none'/);
  assert.ok(!rules.includes('unsafe'));
  const g = await w.enter();
  const card = await g.get('card/c1');
  assert.match(card.headers.get('content-security-policy'), /sandbox allow-scripts/);
  assert.ok(!/allow-same-origin/.test(card.headers.get('content-security-policy')));
  // And a friend's cookie counts for nothing in Hetu.
  const desk = await fetch(`${w.base}/desk/api/state`, { headers: { cookie: g.cookie } });
  assert.equal(desk.status, 401);
  const ai = await fetch(`${w.base}/boards/mcp`, {
    method: 'POST',
    headers: {
      cookie: g.cookie,
      authorization: `Bearer ${g.cookie.split('=')[1]}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.ok([401, 404].includes(ai.status), `${ai.status}`);
});

test('only what the window showed can be started, with a fresh check, and only by an owner', async (t) => {
  const w = await boot(t);
  const seen = await w.friends.offer(E, w.what());
  const post = (path, body) =>
    w.call(`/desk/api/friends/${path}`, { method: 'POST', body, headers: { origin: w.base } });
  const r = await post('start', { what: seen.chosen, stamp: seen.stamp });
  assert.equal(r.status, 428, 'a check first');
  assert.equal(w.friends.state(E), null);
  w.change((l) => l.cables.push({ from: 'p-0123456789abcdef', out: 'text', to: w.lamp.card, in: 'words' }));
  const late = await w.friends.start(E, seen.chosen, seen.stamp, () => true);
  assert.equal(late.status, 409);
  assert.equal(late.changed, true);
  const more = await w.friends.start(E, { ...seen.chosen, people: [MIRA, 'eve@example.com'] }, seen.stamp, () => true);
  assert.equal(more.status, 409, 'another person isn’t what was confirmed');
  w.clock.may = false;
  assert.equal((await w.friends.start(E, seen.chosen, seen.stamp, () => true)).status, 403);
  assert.equal(w.mails.length, 0);
  // A note, and a card that's marked, can't be asked for past the window either.
  assert.match((await w.friends.offer(E, w.what({ cards: ['p-0123456789abcdef'] }))).error, /can’t be read/);
});

test('a preview is for its owner alone, with a link that counts once', async (t) => {
  const w = await boot(t);
  const r = await w.friends.preview(E, w.what(), () => true),
    token = r.link.split('#')[1];
  assert.equal(w.mails.length, 0);
  const first = await w.friends.knock(token);
  assert.equal(first.in, true);
  assert.equal((await w.friends.knock(token)).status, 404);
  assert.equal(w.friends.state(E).preview, true);
  w.clock.at += 16 * MINUTE;
  w.friends.tick();
  assert.equal(w.friends.state(E), null);
});

test('pages that never read get nothing more, and are let go after half a minute', () => {
  let at = 1;
  const pages = Array.from({ length: 10 }, () => {
    const on = {};
    return {
      on: (e, f) => (on[e] = f),
      told: on,
      wrote: 0,
      gone: false,
      write() {
        this.wrote++;
        return false;
      },
      destroy() {
        this.gone = true;
      },
      end() {},
    };
  });
  const s = makeStreams({ whole: () => ({ all: {} }), now: () => at });
  for (const p of pages) s.add(p, { who: 'x' });
  at = 1000;
  for (let i = 0; i < 1000; i++) s.send({ i });
  assert.ok(
    pages.every((p) => p.wrote === 1),
    'nothing piles up',
  );
  pages[0].told.drain();
  assert.equal(pages[0].wrote, 2, 'it gets the newest in one piece');
  at = 32_500;
  s.tick();
  assert.equal(pages.filter((p) => p.gone).length, 10);
  assert.equal(s.count(), 0);
});

test('what a card shows live goes out as plain, small data, and only the last of it is kept', async (t) => {
  const w = await boot(t);
  await w.begin({ cards: ['dialdial01', w.lamp.card] });
  const g = await w.enter();
  await g.live();
  w.say({
    cards: {
      [w.lamp.card]: {
        live: [
          [100.4, '{"x":1}'],
          [133, '{"x":2}', true, 'SMUGGLED'],
          [150, 'not json'],
          ['soon', '{"x":3}'],
          [166, JSON.stringify('L'.repeat(1000))],
          { t: 1, state: 'SMUGGLED' },
        ],
      },
      [w.sign.card]: { live: [[1, '"NOTSHOWN"']] },
      dialdial01: { live: [[1, '"ASLIDER"']] },
    },
  });
  await until('it', () => g.raw.includes('"live":[[100,{"x":1}],[133,{"x":2},true]]'));
  g.raw = '';
  await g.live();
  await until('a page that comes later', () => g.raw.includes('"live":[[133,{"x":2},true]]'));
  // Once a hidden card leads to it, what it shows is held back with the rest, and what it showed is forgotten.
  w.change((l) => l.cables.push({ from: 'p-0123456789abcdef', out: 'text', to: w.lamp.card, in: 'words' }));
  g.raw = '';
  w.say({ cards: { [w.lamp.card]: { live: [[200, '"DIARYTEXT"']] }, dialdial01: { value: 0.875 } } });
  await until('the slider', () => g.raw.includes('0.875'));
  for (const no of ['DIARYTEXT', 'NOTSHOWN', 'ASLIDER', 'SMUGGLED', 'LLLL', '{"x":2}'])
    assert.ok(!g.raw.includes(no), no);
});

test('a Slider and an inlet keep the numbers they go between, below 0 and above 1 too', async (t) => {
  const w = await boot(t);
  w.change((l) =>
    Object.assign(
      l.panes.find((p) => p.id === 'dialdial01'),
      { low: -12, high: 300, value: 100 },
    ),
  );
  await w.begin();
  const g = await w.enter();
  await g.live();
  w.say({ cards: { dialdial01: { value: 250 } } });
  await until('as it is', () => g.raw.includes('"value":250'));
  w.say({ cards: { dialdial01: { value: 999 } } });
  await until('never past its end', () => g.raw.includes('"value":300'));
  const card = {
    kind: 'made',
    corded: new Set(['speed']),
    kinds: new Map([['speed', 'number']]),
    ends: new Map([['speed', { low: -10, high: 30 }]]),
  };
  const hears = (n, name = 'speed') => cardNews(card, { hears: { [name]: { number: n } } })?.hears[name];
  assert.deepEqual(hears(20), { number: 20, place: 0.75 });
  assert.deepEqual(hears(-99), { number: -10, place: 0 });
  assert.deepEqual(hears(7, 'at-knob'), { number: 1 }, 'a control in the card goes from 0 to 1');
});

test('two pages a person', async (t) => {
  const w = await boot(t);
  await w.begin();
  const g = await w.enter();
  assert.deepEqual([await g.live(), await g.live(), await g.live()], [200, 200, 429]);
});

test('only what’s named passes the filter, made safe, and a state stays under a megabyte', () => {
  const card = {
    id: 'c1',
    kind: 'made',
    corded: new Set(['level', 'go', 'look']),
    kinds: new Map([
      ['level', 'number'],
      ['go', 'trigger'],
      ['look', 'video'],
    ]),
  };
  assert.deepEqual(
    cardNews(card, {
      hears: { level: { number: 7 }, look: { picture: 'x' }, 'at-knob': { number: 0.5 }, __proto__: null },
    }),
    {
      hears: { level: { number: 1 }, 'at-knob': { number: 0.5 } },
    },
  );
  assert.equal(cardNews(card, { hears: { level: { text: 'words' } }, value: 1 }), null);
  assert.equal(cardNews({ ...card, kind: 'button' }, { value: 1, saved: '1' }), null);
  const find = (id) => (id === 'real' ? card : null);
  assert.deepEqual(
    eventsOf(
      [
        ['real', 'go', { trigger: { from: 'someone' } }],
        ['other', 'go', { trigger: true }],
        ['real', 'level', { trigger: true }],
        null,
      ],
      find,
    ),
    [['c1', 'go', { trigger: true }]],
  );
  const state = new Map();
  let took = 0;
  for (let i = 0; i < 200; i++) took += takeIn(state, `c${i}`, { saved: 'x'.repeat(16_000) }) ? 1 : 0;
  assert.ok(took * 16_000 <= MAX_STATE && took > 50);
});

test('a friend points at a card they’re shown, and hears only whether its owner went there', async (t) => {
  const w = await boot(t);
  await w.begin({ cards: ['dialdial01', w.lamp.card], people: [MIRA, 'bo@example.com'] });
  const g = await w.enter(0),
    other = await w.enter(1);
  await g.live();
  await other.live();
  await until('they’re in', () => g.raw.includes('"all"') && other.raw.includes('"all"'));
  assert.equal((await fetch(`${w.base}/friends/point`, { method: 'POST', headers: { origin: w.base } })).status, 401);
  for (const no of ['c9', w.sign.card, w.lamp.card, null]) assert.equal((await g.point(no, 'x')).status, 404, no);
  assert.deepEqual(w.looks.heard(E), []);
  assert.equal((await g.point('c1', ` It\u202e went\n dark ${'x'.repeat(100)}`)).status, 200);
  const [q] = w.looks.heard(E);
  assert.deepEqual([q.by, q.friend, q.cards, q.board], [MIRA, true, [w.lamp.card], w.board().id]);
  assert.ok(q.why.startsWith('It went dark xx') && q.why.length === 80, q.why);
  assert.equal((await g.point('c2')).status, 429, 'one after another');
  w.clock.at += 61_000;
  assert.equal((await g.point('c2')).status, 200);
  assert.equal(w.looks.heard(E)[0].id, q.id, 'as the same question, so it doesn’t ring again');
  assert.deepEqual(
    w.looks.heard(E).map((x) => x.cards[0]),
    ['dialdial01'],
    'the newer one takes its place',
  );
  assert.equal(w.looks.press(E, { id: w.looks.heard(E)[0].id, what: 'no' }).status, 200);
  await until('they hear so', () => g.raw.includes('"asked":"not now"'));
  assert.ok(!other.raw.includes('asked'), 'nobody else does');
  w.clock.at += 60_000;
  assert.equal((await g.point('c2')).status, 429, 'a no holds for a while');
  assert.equal((await other.point('c2')).status, 200);
  assert.equal(w.looks.heard(E).length, 1);
  // At most ten an hour for each, also when a question was answered, and after leaving and coming back.
  let took = 1;
  for (let i = 0; i < 30; i++) {
    w.clock.at += 61_000;
    for (const x of w.looks.heard(E)) w.looks.press(E, { id: x.id, what: 'go' });
    if ((await other.point('c1')).status === 200) took++;
  }
  assert.equal(took, 10);
  w.friends.less(E, { person: 'bo@example.com' });
  await w.begin({ cards: ['dialdial01', w.lamp.card], people: [MIRA, 'bo@example.com'] });
  const back = await w.enter();
  assert.equal((await back.point('c1')).status, 429, 'also after coming back');
  w.clock.at += 40 * MINUTE;
  assert.equal((await back.point('c1')).status, 200);
  w.friends.stop(E);
  assert.deepEqual(w.looks.heard(E), [], 'it ends with the show');
  assert.equal(w.db.prepare('SELECT count(*) n FROM desk_looks').get().n, 0, 'nothing of it is written down');
});
