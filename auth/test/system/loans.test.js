// Lending a computer to a friend for pictures (src/system/loans.js): who may ask, what goes to the computer, what a friend reads, and when it ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { pressedOn } from '../../src/agents/ai-draw.js';
import { makeHalt, makeHalted } from '../../src/agents/halt.js';
import { makePictures } from '../../src/cards/pictures.js';
import { makeClients } from '../../src/system/clients.js';
import { LASTS, NotLent, WORDS, makeLoans } from '../../src/system/loans.js';
import { Unwritten } from '../../src/system/trail.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  ANA = 'ana@example.com',
  BEN = 'ben@example.com',
  ODD = 'Zork-9000',
  MODEL = 'flux2-klein-4b',
  DAY = 24 * 3600_000;
const JPEG = Buffer.alloc(200, 7);
JPEG.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 4, 0, 4, 0]);
const PICTURE = JPEG.toString('base64');
const settle = () => new Promise((r) => setTimeout(r, 2));

/** Fran's computer, paired with the real clients.js, and what it was sent. says: what it answers a job with, null for nothing yet. */
function world({ says = { text: PICTURE, done: true }, room } = {}) {
  const at = { t: 1e12 },
    db = new DatabaseSync(':memory:'),
    log = [],
    inn = new Set([FRAN, ANA, BEN]),
    sent = [],
    w = { at, db, log, inn, sent, says, writes: true };
  const trail = {
    act(x) {
      if (!w.writes) throw new Unwritten();
      log.push(x);
    },
    tell: (x) => void log.push(x),
  };
  const now = () => at.t,
    isOwner = (e) => e === FRAN,
    c = makeClients({ db, now, allowed: isOwner });
  const pc = c.pair({ code: c.code(FRAN).code, name: ODD, system: 'Windows', abilities: ['model'] }),
    row = c.from(`Bearer ${pc.token}`);
  const answer = (job, x = w.says) => {
    const { text, ...rest } = x;
    c.say(row, {
      says: [{ job, n: 0, took: true }, ...(text ? [{ job, n: 1, text }] : []), { job, n: text ? 2 : 1, ...rest }],
    });
  };
  const line = {
    writeHead() {},
    end() {},
    on() {},
    write(s) {
      const x = s.startsWith('data: ') && JSON.parse(s.slice(6));
      if (!['job', 'stop'].includes(x?.type)) return;
      sent.push(x);
      if (x.type === 'job' && w.says) setImmediate(() => answer(x.job));
    },
  };
  c.open(row, line, 'r');
  const offer = (term = 'a'.repeat(32), more = {}) =>
    c.offer(row, {
      offers: [
        { id: MODEL, engine: 'picture', name: 'FLUX.2 klein 4B' },
        ...(term
          ? [{ id: MODEL, engine: 'picture-lent', name: 'FLUX.2 klein 4B', term, joins: 3, used: 0, most: 30, ...more }]
          : []),
      ],
    });
  offer();
  const loans = makeLoans({ db, clients: c, isOwner, may: (e) => inn.has(e), trail, now, ...(room ? { room } : {}) });
  c.onBack(loans.look);
  const lend = (more = {}) =>
    loans.lend(FRAN, { computer: row.id, model: MODEL, to: ANA, called: 'Ana', most: 10, adds: true, ...more });
  const ask = (id, more = {}, email = ANA) => loans.draw(email, id, { words: 'A red kite', frame: 'wide', ...more });
  const lent = (more) => {
    const { id } = lend(more);
    assert.equal(loans.agree(ANA, id, WORDS).status, 200);
    return id;
  };
  return Object.assign(w, {
    c,
    row,
    answer,
    offer,
    loans,
    lend,
    lent,
    ask,
    jobs: () => sent.filter((x) => x.type === 'job'),
  });
}
const refused = (why) => (err) => {
  assert.ok(err instanceof NotLent, String(err.stack));
  assert.equal(err.why, why);
  assert.doesNotMatch(err.message, new RegExp(`${ODD}|FLUX|klein|undefined`));
  return true;
};

test('a friend agrees first, and then the computer gets the few fields it may have', async () => {
  const w = world(),
    { id } = w.lend();
  assert.match(id, /^ln-[0-9a-f]{16}$/);
  await assert.rejects(w.ask(id), refused('agree'));
  assert.equal(w.loans.agree(BEN, id, WORDS).status, 404, 'nobody else can say yes');
  assert.equal(w.loans.agree(FRAN, id, WORDS).status, 404, 'nor whoever lends it');
  assert.equal(w.loans.agree(ANA, id, WORDS - 1).status, 409, 'nor to words they didn’t read');
  assert.equal(w.jobs().length, 0);
  assert.equal(w.loans.agree(ANA, id, WORDS).status, 200);
  assert.deepEqual(await w.ask(id, { pictures: [PICTURE], evil: 'x' }), { text: PICTURE });
  const [job] = w.jobs();
  assert.deepEqual([job.engine, job.id], ['picture-lent', MODEL]);
  assert.deepEqual(job.request, {
    loan: id,
    term: 'a'.repeat(32),
    called: 'Ana',
    words: 'A red kite',
    frame: 'wide',
    pictures: [PICTURE],
  });
  await assert.rejects(w.ask(id, {}, BEN), refused('gone'));
  await assert.rejects(w.ask(id, {}, FRAN), refused('gone'));
  assert.equal(w.loans.borrowed(ANA)[0].left, 9);
  assert.doesNotMatch(JSON.stringify(w.loans.borrowed(ANA)), new RegExp(`${ODD}|FLUX|klein|pc-`));
  assert.deepEqual(w.loans.borrowed(BEN), []);
  assert.equal(w.loans.state(FRAN).loans[0].today, 1);
  assert.deepEqual(w.loans.state(ANA), { computers: [], loans: [] });
});

test('the log has the loan’s id, and never what the friend is called or wrote', async () => {
  const w = world(),
    id = w.lent();
  await w.ask(id);
  w.loans.stop(FRAN, id);
  assert.deepEqual(
    w.log.map((x) => x.do),
    ['loan', 'loan-agreed', 'lent-picture', 'loan-ended'],
  );
  assert.ok(w.log.every((x) => x.loan === id));
  assert.doesNotMatch(JSON.stringify(w.log), /"Ana"|kite/);
  assert.doesNotMatch(
    JSON.stringify(w.log.filter((x) => x.who === FRAN)),
    /ana@/,
    'nor whose it is, in Fran’s own entries',
  );
  assert.ok(
    w.c.present(FRAN)[0].recent.every((x) => x.guest === id && !x.card),
    'the list of work says it’s a guest’s',
  );
});

test('without an entry in the log there’s no loan, no yes and no picture', async () => {
  const w = world(),
    { id } = w.lend();
  w.writes = false;
  assert.equal(w.lend({ to: BEN }).status, 503);
  assert.equal(w.loans.agree(ANA, id, WORDS).status, 503);
  w.writes = true;
  w.loans.agree(ANA, id, WORDS);
  w.writes = false;
  await assert.rejects(w.ask(id), refused('busy'));
  assert.equal(w.jobs().length, 0);
});

test('whatever the computer says of a failure, the friend reads the same sentence, and Fran reads why', async () => {
  const w = world(),
    id = w.lent();
  for (const [error, how] of [
    ['game', 'game'],
    ['needed', 'needed'],
    [`${ODD}: C:\\Users\\fran\\secret broke`, 'failed'],
  ]) {
    w.says = { error };
    await assert.rejects(w.ask(id), refused('busy'));
    assert.equal(w.loans.state(FRAN).loans[0].runs[0].how, how);
  }
  assert.equal(w.loans.borrowed(ANA)[0].left, 10, 'only finished ones count');
});

test('after 20 presses in a day that brought no picture, whatever the reason, the computer isn’t asked any more', async () => {
  for (const error of ['game', 'failed', 'needed', 'picture', 'stopped', 'something odd']) {
    const w = world(),
      id = w.lent({ most: 3 });
    w.says = { text: PICTURE, done: true };
    assert.ok(await w.ask(id));
    w.says = { error };
    for (let i = 0; i < 40; i++) await assert.rejects(w.ask(id), refused('busy'));
    w.says = { text: PICTURE, done: true };
    await assert.rejects(w.ask(id), refused('busy'));
    assert.equal(w.jobs().length, 21, error);
    w.at.t += DAY + 1;
    w.offer(); // it's still there
    assert.ok(await w.ask(id));
  }
});

test('stopping one’s own picture again and again counts too', async () => {
  const w = world({ says: null }),
    id = w.lent();
  for (let i = 0; i < 30; i++) {
    const stop = new AbortController(),
      over = assert.rejects(
        w.loans.draw(ANA, id, { words: 'A red kite', frame: 'wide' }, { signal: stop.signal }),
        refused('busy'),
      );
    await settle();
    stop.abort();
    await over;
  }
  assert.equal(w.jobs().length, 20);
});

test('one at a time, the day’s number, too many words, and pictures where only words were agreed', async () => {
  const w = world(),
    id = w.lent({ most: 2, adds: false });
  await assert.rejects(w.ask(id, { pictures: [PICTURE] }), refused('pictures'));
  await assert.rejects(w.ask(id, { words: 'x'.repeat(4001) }), refused('words'));
  const both = await Promise.allSettled([w.ask(id), w.ask(id)]);
  assert.deepEqual(both.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  await w.ask(id);
  await assert.rejects(w.ask(id), refused('used'));
  assert.equal(w.jobs().length, 2);
  const more = w.lent({ adds: true });
  await assert.rejects(w.ask(more, { pictures: Array(4).fill(PICTURE) }), refused('pictures'));
  const small = world({ room: 100 }),
    one = small.lent();
  await small.ask(one);
  await assert.rejects(small.ask(one), refused('busy'), 'all friends together have a limit too');
});

test('a loan that ends while its picture is made stops it, and the picture doesn’t arrive', async () => {
  for (const end of [
    (w, id) => w.loans.stop(FRAN, id),
    (w) => w.loans.forget(ANA),
    (w) => w.offer(null),
    (w) => w.lend({ most: 3 }),
  ]) {
    const w = world({ says: null }),
      id = w.lent(),
      made = w.ask(id),
      over = assert.rejects(made, refused('gone'));
    await settle();
    const [job] = w.jobs();
    end(w, id);
    w.answer(job.job, { text: PICTURE, done: true });
    await over;
    assert.ok(w.sent.some((x) => x.type === 'stop' && x.job === job.job));
  }
  // One who may not sign in any more, which nothing told us of.
  const w = world({ says: null }),
    id = w.lent(),
    over = assert.rejects(w.ask(id), refused('gone'));
  await settle();
  w.inn.delete(ANA);
  w.answer(w.jobs()[0].job, { text: PICTURE, done: true });
  await over;
  assert.equal(w.loans.state(FRAN).loans.length, 0);
});

test('stopping one picture keeps the loan', async () => {
  const w = world({ says: null }),
    id = w.lent(),
    over = assert.rejects(w.ask(id), refused('busy'));
  await settle();
  assert.equal(w.loans.stopPicture(ANA, id).status, 404);
  assert.equal(w.loans.stopPicture(FRAN, id).status, 200);
  await over;
  assert.equal(w.loans.state(FRAN).loans[0].runs[0].how, 'stopped');
  assert.equal(w.loans.stopPicture(FRAN, id).status, 404);
});

test('lending switched off and on again at the computer brings no loan back, and nor does anything else that ended one', () => {
  const w = world(),
    has = () => w.loans.borrowed(ANA).length;
  w.lent();
  w.offer(null);
  assert.equal(has(), 0);
  w.offer();
  assert.equal(has(), 0, 'the same term, but the loan has ended');
  w.lent();
  w.offer('b'.repeat(32));
  assert.equal(has(), 0, 'switched off and on while Hetu didn’t look');
  assert.equal(w.lend().status, 200);
  assert.equal(w.loans.borrowed(ANA)[0].agreed, false, 'a new one asks again');
  w.at.t += LASTS;
  assert.equal(has(), 0);
  w.lent();
  w.inn.delete(ANA);
  assert.equal(has(), 0);
  w.inn.add(ANA);
  assert.equal(has(), 0, 'let back in, they have to be lent it again');
  w.lent();
  w.c.remove(FRAN, w.row.id);
  w.loans.look(FRAN);
  assert.equal(has(), 0);
});

test('one friend has one loan of a computer, and a change is a new one', () => {
  const w = world(),
    first = w.lent(),
    { id } = w.lend({ most: 5 });
  assert.notEqual(id, first);
  assert.deepEqual(
    w.loans.state(FRAN).loans.map((l) => [l.id, l.most, l.agreed]),
    [[id, 5, false]],
  );
  w.lend({ to: BEN, called: 'Ben' });
  assert.equal(w.loans.state(FRAN).loans.length, 2);
  w.loans.stop(FRAN);
  assert.equal(w.loans.state(FRAN).loans.length, 0);
});

test('what can’t be lent, and to whom', () => {
  const w = world();
  for (const more of [
    { to: FRAN },
    { to: 'nobody' },
    { to: 'stranger@example.com' },
    { called: ' \n ' },
    { called: 'x'.repeat(41) },
    { most: 0 },
    { most: 101 },
    { most: '10' },
    { adds: 'yes' },
    { computer: 'pc-00000000' },
    { model: 'flux3-klein' },
  ])
    assert.ok(w.lend(more).error, JSON.stringify(more));
  assert.equal(w.loans.lend(ANA, { to: BEN }).status, 403);
  assert.equal(w.loans.lend(FRAN, null).status, 400);
  assert.deepEqual(w.log, []);
});

test('Stop everything ends every loan', () => {
  const w = world();
  w.lent();
  const halted = makeHalted({ db: w.db });
  makeHalt({
    halted,
    begun: [w.loans],
    live: { state: () => ({ connections: [] }), poke() {} },
    desk: { list: () => [] },
  }).stop(FRAN);
  assert.deepEqual([w.loans.borrowed(ANA), w.loans.state(FRAN).loans], [[], []]);
});

test('an app from before this offers nothing to lend, and what it lends is in no list of models', () => {
  const w = world();
  assert.deepEqual(
    w.c.list(FRAN, 'picture').map((m) => m.id),
    [`${w.row.id}/${MODEL}`],
  );
  assert.equal(w.c.computers(FRAN)[0].models.length, 1);
  w.offer('not a term');
  assert.deepEqual(w.loans.state(FRAN).computers[0].offers, []);
  assert.deepEqual(w.c.lending(ANA), []);
});

test('only a press on the card itself', () => {
  const chain = (more) => ({ pressed: true, from: 'a', out: {}, loops: new Map(), ...more });
  assert.equal(pressedOn(chain(), 'a'), true);
  for (const more of [
    { pressed: undefined },
    { from: 'b' },
    { parent: { chain: 1 } },
    { again: true },
    { ticket: 'fb-1' },
    { loops: new Map([['l', {}]]) },
    { out: { a: 'image' } },
  ])
    assert.equal(pressedOn(chain(more), 'a'), false, JSON.stringify(more));
});

/** Ana's board with a Picture card set to Fran's computer, and a Button that sets off another. */
function board(t, w, id) {
  const desk = makeDesk({ db: w.db }),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loans-')),
    [b] = desk.list(ANA),
    pane = (x, i) => ({ x: i * 700, y: 0, w: 480, h: 360, ...x });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = desk.put(ANA, b.id, {
    name: b.name,
    version: b.version,
    layout: {
      panes: [
        { id: 'a', app: 'paint', who: 'lent', model: id, frame: 'tall' },
        { id: 'go', app: 'button' },
        { id: 'far', app: 'paint', who: 'lent', model: id },
      ].map(pane),
      cables: [{ from: 'go', out: 'done', to: 'far', in: 'run' }],
    },
  });
  assert.equal(r.status, 200, r.error);
  const ai = makeAi({
    db: w.db,
    desk,
    pictures: makePictures({ db: w.db, dir }),
    keyFor: () => '',
    hasKey: () => false,
    isOwner: (e) => e === FRAN,
    pause: async () => {},
    waitPicture: 20,
    readNote: async () => null,
    clients: { ...w.c, loans: w.loans },
  });
  const card = (x) => ai.state(ANA, b.id).cards.find((c) => c.card === x);
  const go = async (x) => {
    const r = ai.run(ANA, b.id, x, 'you', '', null);
    assert.equal(r.status, 200, r.error);
    for (let i = 0; i < 400; i++) {
      await settle();
      if (ai.state(ANA, b.id).cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  for (const x of ['a', 'far']) ai.save(ANA, x, { ask: 'A red kite' });
  return { ai, board: b.id, desk, card, go };
}

test('a friend’s Picture card: made with no key of their own, and nothing of the computer shows anywhere', async (t) => {
  const w = world(),
    { id } = w.lend(),
    g = board(t, w, id);
  const quiet = t.mock.method(console, 'error', () => {});
  await g.go('a');
  assert.match(g.card('a').problem, /^Agree on the card first/);
  w.loans.agree(ANA, id, WORDS);
  await g.go('a');
  assert.equal(g.card('a').problem, '');
  assert.match(g.card('a').answer, /^[0-9a-f]{32}$/);
  assert.deepEqual([w.jobs()[0].request.frame, w.jobs()[0].request.words], ['tall', 'A red kite']);
  w.says = { error: `${ODD} C:\\secret` };
  await g.go('a');
  assert.equal(g.card('a').problem, 'Fran’s computer isn’t free just now. Try again later.');
  await g.go('go');
  assert.match(g.card('far').problem, /only when you press Make on this card yourself/);
  assert.equal(w.jobs().length, 2, 'a card that something else set off isn’t sent');
  const seen = JSON.stringify([
    g.ai.state(ANA, g.board),
    g.ai.history(ANA, 'a'),
    g.ai.check(ANA, g.board, 'a'),
    g.desk.list(ANA),
    quiet.mock.calls.map((x) => x.arguments.map(String)),
    w.db.prepare("SELECT * FROM desk_ai_runs WHERE email = 'ana@example.com'").all(),
  ]);
  assert.doesNotMatch(seen, new RegExp(`${ODD}|secret|pc-[0-9a-f]{8}|klein`));
  assert.equal(g.ai.check(ANA, g.board, 'a').can, true);
  assert.ok(!g.ai.state(FRAN, 'desk')?.painters?.some((p) => p.id === 'lent'), 'Fran has no loan of their own');
});

test('the desk’s addresses: a fresh check to lend, none to stop, and a friend reaches only their yes', async (t) => {
  const w = world();
  const site = await bootAuth(t, {
    clients: { ...w.c, loans: w.loans },
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN, SIGNIN_EMAILS: `${FRAN},${ANA}` },
    dev: ANA,
  });
  await site.call('/login?rd=/');
  const call = async (p, method = 'GET', body) => {
    const r = await site.call(`/desk/api${p}`, {
      method,
      body,
      headers: { origin: site.base },
    });
    return { code: r.status, ...(await r.json()) };
  };
  const { id } = w.lend();
  assert.equal((await call('/lending')).code, 404);
  assert.equal((await call('/lending', 'DELETE')).code, 404);
  assert.equal((await call(`/lending/${id}`, 'DELETE')).code, 404);
  assert.equal((await call(`/lent/${id}`, 'POST', { words: 99 })).code, 409);
  assert.equal((await call(`/lent/ln-${crypto.randomBytes(8).toString('hex')}`, 'POST', { words: WORDS })).code, 404);
  assert.equal((await call(`/lent/${id}`, 'POST', { words: WORDS })).code, 200);
  assert.equal(w.loans.borrowed(ANA)[0].agreed, true);
});

test('lending asks for a fresh check, for that friend and that computer, and stopping doesn’t', async (t) => {
  const w = world(),
    site = await bootAuth(t, {
      clients: { ...w.c, loans: w.loans },
      env: { ...POLICY_ENV, OWNER_EMAILS: FRAN, SIGNIN_EMAILS: `${FRAN},${ANA}` },
    });
  await site.call('/login?rd=/');
  const call = async (method, body, p = '') => {
    const r = await site.call(`/desk/api/lending${p}`, { method, body, headers: { origin: site.base } });
    return { code: r.status, ...(await r.json()) };
  };
  const want = { computer: w.row.id, model: MODEL, to: ANA, called: 'Ana', most: 10, adds: true };
  assert.equal((await call('POST', { ...want, most: 0 })).code, 400, 'what can’t be lent asks for no check');
  const r = await call('POST', want);
  assert.equal(r.code, 428);
  assert.match(JSON.stringify(r.check), /lend/);
  assert.equal(w.loans.borrowed(ANA).length, 0);
  const { id } = w.lend();
  assert.equal((await call('GET')).loans[0].id, id);
  assert.equal((await call('DELETE', undefined, `/${id}/picture`)).code, 404);
  assert.equal((await call('DELETE', undefined, `/${id}`)).code, 200);
  w.lend();
  assert.equal((await call('DELETE')).code, 200);
  assert.equal(w.loans.borrowed(ANA).length, 0);
});
