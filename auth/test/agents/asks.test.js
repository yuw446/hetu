// The life that every kind of question shares (src/agents/asks.js), with pretend kinds, and what a pause or a disconnect ends (endings.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LONGEST, MOST_ALL, MOST_EACH, makeAsks } from '../../src/agents/asks.js';
import { endFor } from '../../src/agents/endings.js';
import { oldSave, GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  C = (n) => `c-${String(n).padStart(16, '0')}`,
  MIN = 60_000,
  tick = () => new Promise((ok) => setImmediate(ok));

/** Three pretend kinds: 'plain' is used by the same call again, 'sends' has an input and does it at the yes, 'other' is like the first. */
function world() {
  const w = { at: 1e12, thing: 'as it was', log: [], paused: new Set(), gone: new Set(), acted: [], full: false };
  const trail = {
    act(e) {
      if (w.full) throw Object.assign(new Error('The log can’t be written.'), { unwritten: true });
      w.log.push(e);
    },
    tell: (e) => w.log.push(e),
  };
  w.db = new DatabaseSync(':memory:');
  w.boot = () =>
    (w.asks = makeAsks({
      db: w.db,
      trail,
      now: () => w.at,
      there: (_e, c) => !w.gone.has(c),
      paused: (_e, c) => w.paused.has(c),
    }));
  w.spec = (name, more = {}) => ({
    name,
    table: `desk_${name}`,
    words: (_e, want) => (want.id === 'never' ? null : { stamp: w.thing, asks: `Do ${want.id}?`, does: 'It’s done.' }),
    waits: 5 * MIN,
    lasts: 5 * MIN,
    noFor: 10 * MIN,
    most: 20,
    each: 5,
    anHour: 100,
    check: 'press',
    signOut: 'ends',
    ...more,
  });
  w.kinds = () => {
    w.boot();
    w.plain = w.asks.kind(w.spec('plain'));
    w.other = w.asks.kind(w.spec('other', { signOut: 'stays' }));
    w.sends = w.asks.kind(
      w.spec('sends', {
        check: undefined,
        input: true,
        longest: 2000,
        same: (want) => want.id,
        words: (_e, want, input) => ({
          stamp: w.thing,
          asks: `Send ${want.id}?`,
          does: 'x',
          to: 'example.com',
          was: { text: `old ${input.text.length}` },
        }),
        act: (want, ctx) => new Promise((ok, no) => w.acted.push({ want, ctx, ok, no })),
      }),
    );
  };
  w.kinds();
  w.yes = (id, checked) => w.asks.answer(FRAN, { id, yes: true }, checked);
  w.is = (kind, id, conn = C(1)) => w[kind].stands(FRAN, conn, id)?.state;
  return w;
}

test('a kind that leaves something out, or adds something unknown, doesn’t load', () => {
  const w = world();
  const whole = w.spec('fresh');
  for (const k of Object.keys(whole).filter((x) => x !== 'check'))
    assert.throws(() => w.asks.kind({ ...whole, [k]: undefined }), /has to say its/, k);
  assert.throws(() => w.asks.kind({ ...whole, check: 'none' }), /this check/);
  assert.throws(() => w.asks.kind({ ...whole, chekc: 'press' }), /this chekc/);
  assert.throws(() => w.asks.kind({ ...whole, input: true }), /its same/);
  assert.throws(() => w.asks.kind({ ...whole, input: true, same: (x) => x }), /its longest/);
  assert.throws(() => w.asks.kind({ ...whole, longest: LONGEST + 1 }), /this longest/);
  assert.throws(() => w.asks.kind(w.spec('plain')), /two kinds/);
  assert.throws(() => w.asks.kind({ ...whole, table: 'desk_plain' }), /two kinds/);
});

test('a yes is for its kind, connection, thing and stamp, and once', () => {
  const w = world(),
    want = { id: 'a' },
    allow = () => {
      const { id } = w.plain.ask(FRAN, C(1), want);
      assert.equal(w.yes(id).status, 200);
      return id;
    };
  allow();
  assert.equal(w.other.use(FRAN, C(1), want), false, 'another kind');
  assert.equal(w.plain.use(FRAN, C(2), want), false, 'another connection');
  assert.equal(w.plain.use(FRAN, C(1), { id: 'b' }), false, 'another thing');
  assert.equal(w.plain.use('friend@example.com', C(1), want), false, 'another person');
  assert.equal(w.asks.allowed(FRAN).length, 1);
  assert.equal(w.plain.use(FRAN, C(1), want), true);
  assert.equal(w.plain.use(FRAN, C(1), want), false, 'twice');
  allow();
  w.thing = 'changed';
  assert.deepEqual(w.asks.allowed(FRAN), []);
  assert.equal(w.plain.use(FRAN, C(1), want), false, 'another stamp');
  allow();
  w.at += 5 * MIN;
  assert.equal(w.plain.use(FRAN, C(1), want), false, 'too late');
  const id = allow();
  w.asks.takeBack(FRAN, id);
  assert.equal(w.plain.use(FRAN, C(1), want), false, 'taken back');
  assert.equal(w.is('plain', id), 'gone');
});

test('only true is a yes, the first answer counts, and there’s none that isn’t in the trail', () => {
  const w = world(),
    { id } = w.plain.ask(FRAN, C(1), { id: 'a' });
  assert.equal(w.asks.answer('friend@example.com', { id, yes: true }).status, 404);
  w.full = true;
  assert.equal(w.yes(id).status, 503);
  assert.equal(w.is('plain', id), 'waits');
  w.full = false;
  assert.equal(w.asks.answer(FRAN, { id, yes: 'true' }).status, 200);
  assert.equal(w.is('plain', id), 'no');
  assert.deepEqual(w.yes(id), { status: 404, error: 'You answered that already.' });
  assert.equal(w.plain.use(FRAN, C(1), { id: 'a' }), false);
  assert.equal(w.plain.ask(FRAN, C(2), { id: 'a' }).no, 'said no', 'whichever AI asks');
  w.at += 10 * MIN;
  assert.ok(w.plain.ask(FRAN, C(2), { id: 'a' }).id);
});

test('a fresh check unless the kind says a press, and never less than that', () => {
  const w = world(),
    { id } = w.sends.ask(FRAN, C(1), { id: 'a' }, { input: { text: 'x' } }),
    press = w.plain.ask(FRAN, C(1), { id: 'a' });
  assert.equal(w.asks.fresh(FRAN, id), true);
  assert.equal(w.asks.fresh(FRAN, press.id), false);
  assert.equal(w.yes(id).status, 403);
  assert.equal(w.acted.length, 0);
  assert.equal(w.is('sends', id), 'waits');
  assert.equal(w.asks.answer(FRAN, { id, yes: false }).status, 200, 'a no needs none');
});

test('what would be sent is shown whole, bound to the yes, and never in the trail or the tables', async () => {
  const w = world(),
    input = { text: 'secret\u200bwords' },
    { id } = w.sends.ask(FRAN, C(1), { id: 'a' }, { input });
  input.text = 'something else';
  const [q] = w.asks.list(FRAN);
  assert.deepEqual(q.input, [['text', 'secret[U+200B]words', 'old 12']]);
  assert.equal(q.to, 'example.com');
  w.yes(id, true);
  await tick();
  assert.equal(w.acted[0].ctx.input.text, 'secret\u200bwords');
  assert.equal(w.is('sends', id), 'runs', 'used up as it starts');
  assert.equal(w.yes(id, true).error, 'You answered that already.');
  assert.deepEqual(w.sends.result(FRAN, C(1), id), { running: true });
  w.acted[0].ok('done');
  await tick();
  assert.equal(w.sends.result(FRAN, C(2), id), null, 'only for the one that asked');
  assert.deepEqual(w.sends.result(FRAN, C(1), id), { ok: true, value: 'done' });
  assert.equal(w.sends.result(FRAN, C(1), id), null, 'once');
  assert.ok(!JSON.stringify([w.log, w.db.prepare('SELECT * FROM desk_sends').all()]).includes('words'));
  const no = w.sends.ask(FRAN, C(1), { id: 'b' }, { input: { text: 'x' } });
  w.asks.answer(FRAN, { id: no.id, yes: false });
  assert.equal(w.sends.ask(FRAN, C(1), { id: 'b' }, { input: { text: 'x.' } }).no, 'said no', 'one more letter');
});

test('an input that’s too long is refused, and not cut', () => {
  const w = world(),
    ask = (n) => w.sends.ask(FRAN, C(1), { id: `${n}` }, { input: { text: 'x'.repeat(n) } });
  assert.equal(ask(1997).no, 'long');
  assert.deepEqual(w.asks.list(FRAN), []);
  assert.ok(ask(1996).id);
  assert.equal(w.asks.list(FRAN)[0].input[0][1].length, 1996);
});

test('a restart while it runs: the AI hears that it may have been done, once', async () => {
  const w = world(),
    { id } = w.sends.ask(FRAN, C(1), { id: 'a' }, { input: { text: 'x' } });
  w.yes(id, true);
  await tick();
  w.kinds();
  assert.equal(w.sends.result(FRAN, C(2), id), null);
  assert.match(w.sends.result(FRAN, C(1), id).why, /may have been done/);
  assert.equal(w.sends.result(FRAN, C(1), id), null);
  assert.equal(w.acted.length, 1, 'and it isn’t done again');
});

test('after a restart a question whose input is lost is gone, and the others wait on', () => {
  const w = world(),
    a = w.sends.ask(FRAN, C(1), { id: 'a' }, { input: { text: 'x' } }),
    b = w.plain.ask(FRAN, C(1), { id: 'a' });
  w.kinds();
  assert.deepEqual(
    w.asks.list(FRAN).map((x) => x.id),
    [b.id],
  );
  assert.equal(w.yes(a.id, true).status, 404);
});

test('a full list refuses the next one and pushes none out, over all kinds', () => {
  const w = world();
  for (let i = 0; i < MOST_EACH; i++) assert.ok(w[i % 2 ? 'plain' : 'other'].ask(FRAN, C(1), { id: `${i}` }).id);
  assert.equal(w.plain.ask(FRAN, C(1), { id: 'x' }).no, 'full');
  for (let i = MOST_EACH; i < MOST_ALL; i++) assert.ok(w.plain.ask(FRAN, C(i), { id: `${i}` }).id);
  assert.equal(w.other.ask(FRAN, C(99), { id: 'x' }).no, 'full');
  assert.equal(w.asks.list(FRAN).length, MOST_ALL);
  assert.ok(w.other.ask(FRAN, C(1), { id: '0' }).id, 'the same again is the same question');
  assert.equal(w.asks.list(FRAN).length, MOST_ALL);
});

test('what a yes does at once: used up by it, and when it fails the question still waits', () => {
  const w = world();
  let fails = true;
  const kind = w.asks.kind(
    w.spec('atonce', {
      atOnce: (want) =>
        want.id === 'room' ? (fails ? { status: 409, error: 'No.' } : { status: 200, said: 'Made.' }) : null,
    }),
  );
  const { id } = kind.ask(FRAN, C(1), { id: 'room' });
  assert.equal(w.yes(id).status, 409);
  assert.equal(kind.stands(FRAN, C(1), id).state, 'waits');
  fails = false;
  assert.equal(w.yes(id).said, 'Made.');
  assert.deepEqual(kind.stands(FRAN, C(1), id), { state: 'used', want: { id: 'room' } });
  assert.equal(kind.use(FRAN, C(1), { id: 'room' }), false);
  const other = kind.ask(FRAN, C(1), { id: 'a' });
  w.yes(other.id);
  assert.equal(kind.use(FRAN, C(1), { id: 'a' }), true, 'the others as ever');
});

test('a pause leaves nothing: no question, no yes, nothing that runs, no result', async () => {
  const w = world(),
    yes = w.plain.ask(FRAN, C(1), { id: 'a' }),
    ran = w.sends.ask(FRAN, C(1), { id: 'a' }, { input: { text: 'x' } }),
    waits = w.other.ask(FRAN, C(1), { id: 'a' }),
    theirs = w.other.ask(FRAN, C(2), { id: 'b' });
  w.yes(yes.id);
  w.yes(ran.id, true);
  await tick();
  w.asks.stopFor(FRAN, C(1));
  assert.equal(w.acted[0].ctx.signal.aborted, true);
  w.acted[0].ok('late');
  await tick();
  assert.equal(w.sends.result(FRAN, C(1), ran.id), null);
  assert.equal(w.plain.use(FRAN, C(1), { id: 'a' }), false);
  assert.equal(w.is('other', waits.id), 'gone');
  assert.deepEqual(
    w.asks.list(FRAN).map((x) => x.id),
    [theirs.id],
  );
  for (const set of [w.paused, w.gone]) {
    set.add(C(2));
    assert.equal(w.other.ask(FRAN, C(2), { id: 'c' }).no, 'changed');
    set.clear();
  }
});

test('signing out ends what the kind says it ends', () => {
  const w = world(),
    [a, b] = [w.plain, w.other].map((k) => k.ask(FRAN, C(1), { id: 'a' }).id);
  [a, b].forEach((id) => w.yes(id));
  w.asks.signedOut(FRAN);
  assert.deepEqual(
    w.asks.allowed(FRAN).map((x) => x.id),
    [b],
  );
});

test('every real kind is tried through the desk, and a disconnect ends its yes', async (t) => {
  const w = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: FRAN } });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const { conn } = w.auth.connections(FRAN)[0],
    board = w.desk.list(FRAN)[0].id;
  const ask = {
    files: () => {
      w.fetchers.ask(FRAN, conn);
      return w.asks.list(FRAN).find((x) => /fetch files/.test(x.asks))?.id;
    },
    history: () => {
      const { card, artifact } = w.made.tool(FRAN, 'artifact_make', {
        name: 'Old',
        code: '<p>x</p>',
        about: 'x',
        board,
      });
      oldSave(w.db, { email: FRAN, card, made: artifact });
      assert.equal(w.histories.ask(FRAN, conn, card, 'x').waiting, true);
      return w.asks.list(FRAN).find((x) => /had in it before/.test(x.asks))?.id;
    },
    access: () => {
      const refusal = w.access.refused(FRAN, conn, { rule: 'place', board, kind: 'happen' });
      return w.access.tool(FRAN, { refusal, why: 'x' }, conn).asked;
    },
    ...Object.fromEntries(
      ['live', 'livecord'].map((rule) => [
        rule,
        () => {
          const refusal = w.access.refused(FRAN, conn, { rule, live: ['out'], cards: [], input: { What: rule } });
          return w.access.tool(FRAN, { refusal, why: 'x' }, conn).asked;
        },
      ]),
    ),
  };
  const b = w.desk.list(FRAN)[0];
  b.layout.panes.push({ id: 'out', app: 'send', x: 0, y: 0, w: 300, h: 300 });
  assert.equal(w.desk.put(FRAN, b.id, b).status, 200);
  assert.deepEqual(w.asks.names(), Object.keys(ask), 'a new kind is asked here too');
  for (const [name, go] of Object.entries(ask)) {
    const id = go();
    assert.ok(id, name);
    assert.equal(w.asks.answer(FRAN, { id, yes: true }, true).status, 200, name);
  }
  // A yes to files, and one to older content, counts from then on and isn't used up, so each is kept in a list of its own (fetchers.js, histories.js).
  assert.equal(w.asks.allowed(FRAN).length, Object.keys(ask).length - 2);
  assert.equal(w.histories.list(FRAN).length, 1);
  assert.deepEqual(
    w.fetchers.list(FRAN).map((x) => x.conn),
    [conn],
  );
  w.trust.give(FRAN, conn);
  const out = await w.call('/disconnect', {
    method: 'POST',
    form: { app: 'hetu' },
    headers: { origin: w.base },
  });
  assert.equal(out.status, 200);
  assert.deepEqual(w.asks.allowed(FRAN), []);
  assert.deepEqual(w.fetchers.list(FRAN), []);
  assert.deepEqual(w.histories.list(FRAN), []);
  for (const table of [
    'desk_fetchers_asked',
    'desk_histories_asked',
    'desk_access',
    'desk_live_asks',
    'desk_live_cords',
  ])
    assert.equal(w.db.prepare(`SELECT count(*) n FROM ${table} WHERE state IN ('waits', 'yes')`).get().n, 0);
  assert.deepEqual(w.trust.list(FRAN), []);
});

test('one ending that fails doesn’t keep the others from ending', (t) => {
  const ended = [],
    it = (name, bad) => ({
      stopFor: () => {
        if (bad) throw new Error('broken');
        ended.push(name);
      },
    });
  t.mock.method(console, 'error', () => {});
  endFor(
    {
      uses: it('uses', true),
      auth: { asked: it('asked') },
      more: it('more', true),
      sent: it('sent'),
      asks: it('asks'),
      trust: { endFor: (_e, _c, why) => ended.push(`trust ${why}`) },
    },
    FRAN,
    C(1),
    'paused',
  );
  assert.deepEqual(ended, ['asked', 'sent', 'asks', 'trust paused']);
});
