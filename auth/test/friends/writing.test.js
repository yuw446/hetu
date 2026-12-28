// Friends writing in a note during a live show (src/friends/writing.js), over HTTP as their page does: who may, whose turn it is, and that nothing anyone wrote is lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { makeShows } from '../../src/friends/shows.js';
import { makeWriting, LIMITS } from '../../src/friends/writing.js';
import { makeVisitors } from '../../src/friends/visitors.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { makePieces } from '../pieces.js';

const E = 'fran@example.com',
  MIRA = 'mira@example.com',
  NOA = 'noa@example.com',
  PAGE = 'a'.repeat(24),
  BODY =
    'The bell rings.\n\n**Alicia:** Is the kitchen open? See https://hetu.example.com/?card=x for more.\n\n**Pip:** Always.';

async function boot(t, { limits, people = [MIRA], writes = ['alicianote'], body = BODY } = {}) {
  let friends, visitors;
  const mails = [],
    told = [],
    clock = { at: Date.now() },
    now = () => clock.at,
    pieces = makePieces(),
    note = pieces.store.saveNote ? pieces.store.createNote(E, { text: `# Alicia\n\n${body}`, by: 'Fran' }) : null;
  const get = async (e, id) => {
    const p = pieces.store.get(e, id);
    return p && (await pieces.call(e, id, 'get')).note;
  };
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    friends: ({ db, desk, made, auth, base }) => {
      const site = makeSite({ db, desk, made, host: 'hetu.example.com', readNote: get, may: () => true });
      visitors = makeVisitors({ db, desk, now, editNote: pieces.call });
      return (friends = makeShows({
        desk,
        made,
        boards: site.boards,
        writing: makeWriting({
          host: 'hetu.example.com',
          boards: site.boards,
          visitors,
          readNote: get,
          editNote: pieces.call,
          tell: (x) => told.push(x),
          now,
          limits,
        }),
        origin: `${base}/friends`,
        send: async (to, subject, text) => (mails.push({ to, text }), ''),
        may: (e) => auth.isOwner(e),
        now,
      }));
    },
  });
  t.after(() => friends.stop(E));
  await w.call('/login?rd=/');
  const board = () => w.desk.list(E)[0],
    change = (fn) => {
      const b = board(),
        layout = structuredClone(b.layout);
      fn(layout);
      const r = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
      assert.equal(r.status, 200, r.error);
    };
  change((l) => {
    l.panes.push(
      { id: 'alicianote', app: 'note', piece: note.id, title: 'Alicia', x: 0, y: 0, w: 360, h: 480 },
      { id: 'dialdial01', app: 'slider', name: 'Dial', value: 0.5, x: 0, y: 900, w: 288, h: 168 },
    );
  });
  const what = { board: board().id, cards: ['alicianote'], writes, by: 'Fran', people },
    seen = await friends.offer(E, what),
    r = await friends.start(E, seen.chosen, seen.stamp, () => true);
  assert.equal(r.status, 200, JSON.stringify([r, seen]));
  friends.lead(E, PAGE);
  const enter = async (who) => {
    const post = async (path, body, cookie = '', origin = w.base) => {
      const a = await fetch(`${w.base}/friends/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, cookie },
        body: JSON.stringify(body),
      });
      return { status: a.status, cookie: a.headers.getSetCookie()[0]?.split(';')[0], ...(await a.json()) };
    };
    const token = /#([\w-]+)/.exec(mails.find((m) => m.to === who).text)[1];
    await post('knock', { token });
    const { cookie } = await post('enter', { token, code: /code is (\d{6})/.exec(mails.at(-1).text)[1] });
    return { cookie, post, write: (b, origin) => post('write', { card: 'c1', ...b }, cookie, origin) };
  };
  /** The lines a page would send for these parts, with one more at the end. */
  const lines = (n, more) => [...n.parts.map((x) => (typeof x === 'string' ? x : x.cut)), ...(more ? ['', more] : [])];
  const text = () => pieces.store.get(E, note.id).content;
  return Object.assign(w, {
    friends,
    visitors,
    pieces,
    note,
    seen,
    what,
    clock,
    told,
    enter,
    lines,
    text,
    change,
    board,
  });
}

test('a friend writes: it’s a version of theirs on the note, private lines stay as they were, and it’s in the log without a word of it', async (t) => {
  const b = await boot(t),
    mira = await b.enter(MIRA),
    got = await mira.write({ do: 'take' });
  assert.equal(got.status, 200, got.error);
  assert.ok(!JSON.stringify(got.note).includes('hetu.example.com'));
  const cut = got.note.parts.filter((x) => typeof x !== 'string');
  assert.equal(cut.length, 1);
  const r = await mira.write({ do: 'save', pen: got.pen, v: got.note.v, lines: b.lines(got.note, '**Pip:** Soup?') });
  assert.equal(r.status, 200, r.error);
  assert.match(b.text(), /card=x for more\.\n\n\*\*Pip:\*\* Always\.\n\n\*\*Pip:\*\* Soup\?/);
  assert.match(b.pieces.store.history(E, b.note.id).versions[0].by, /^visitor:[0-9a-f]{12}$/);
  assert.deepEqual(b.visitors.onNote(E, b.note.id).who, [MIRA]);
  await mira.write({ do: 'done', pen: got.pen });
  assert.deepEqual([b.told[0].do, b.told[0].whom, b.told[0].from, b.told[0].to], ['friend-wrote', MIRA, 1, 2]);
  assert.ok(!JSON.stringify(b.told).includes('Soup'));
  assert.equal(b.friends.state(E).writes[b.note.id], '');
});

test('without the second tick, a sign-in, the page’s own address or the pen nobody writes; taking the tick away counts at once', async (t) => {
  const b = await boot(t, { writes: [] }),
    mira = await b.enter(MIRA);
  assert.equal((await mira.write({ do: 'take' })).status, 403);
  assert.equal((await mira.post('write', { card: 'c1', do: 'take' })).status, 401);
  assert.equal((await mira.write({ do: 'take' }, 'https://evil.example')).status, 403);
  const seen = await b.friends.offer(E, { ...b.what, writes: ['alicianote'] });
  assert.notEqual(seen.stamp, b.seen.stamp); // it's asked about again
  await b.friends.start(E, seen.chosen, seen.stamp, () => true);
  const got = await mira.write({ do: 'take' });
  assert.equal(got.status, 200);
  assert.equal((await mira.write({ do: 'save', pen: 'x', v: 1, lines: ['x'] })).status, 409);
  b.friends.less(E, { writes: ['alicianote'] });
  assert.equal((await mira.write({ do: 'save', pen: got.pen, v: 1, lines: ['x'] })).status, 403);
  assert.equal(b.pieces.store.get(E, b.note.id).version, 1);
});

test('one at a time, and the owner can always take over: the last words still arrive', async (t) => {
  const b = await boot(t, { people: [MIRA, NOA] }),
    mira = await b.enter(MIRA),
    noa = await b.enter(NOA),
    got = await mira.write({ do: 'take' });
  const no = await noa.write({ do: 'take' });
  assert.equal(no.status, 409);
  assert.ok(!JSON.stringify(no).includes(MIRA)); // friends don't learn each other's address
  const taken = b.friends.pen(E, b.note.id, 'take');
  const last = await mira.write({
    do: 'save',
    done: true,
    pen: got.pen,
    v: 1,
    lines: b.lines(got.note, 'my last words'),
  });
  assert.equal(last.status, 200, last.error);
  assert.equal((await taken).version, 2);
  assert.match(b.text(), /my last words/);
  assert.equal((await mira.write({ do: 'take' })).status, 409);
  await b.friends.pen(E, b.note.id, 'free');
  assert.equal((await mira.write({ do: 'take' })).status, 429); // not at once again
  assert.equal((await noa.write({ do: 'take' })).status, 200);
  b.clock.at += LIMITS.rest + 1;
  assert.equal((await mira.write({ do: 'take' })).status, 200); // Noa's was let go by then
});

test('when the note changed meanwhile nothing is written over, and the friend gets the newest', async (t) => {
  const b = await boot(t),
    mira = await b.enter(MIRA),
    got = await mira.write({ do: 'take' });
  b.pieces.store.saveNote(E, b.note.id, { text: '# Alicia\n\nAll new.', by: 'Fran' });
  const r = await mira.write({ do: 'save', pen: got.pen, v: 1, lines: b.lines(got.note, 'mine') });
  assert.deepEqual([r.status, r.changed, r.note.v, r.note.parts[0]], [409, true, 2, 'All new.']);
  assert.match(b.text(), /All new\.\s*$/);
});

test('a line that can’t be changed can’t go either, and the limits hold', async (t) => {
  const b = await boot(t, { limits: { long: 400, takes: 3 } }),
    mira = await b.enter(MIRA),
    got = await mira.write({ do: 'take' }),
    save = (lines, more) => mira.write({ do: 'save', pen: got.pen, v: 1, lines, ...more });
  assert.equal((await save(['only mine'])).refused, true);
  b.clock.at += 1000;
  assert.equal((await save(b.lines(got.note, 'x'.repeat(500)))).status, 413);
  assert.equal((await mira.write({ do: 'take' })).status, 200);
  assert.equal((await mira.write({ do: 'take' })).status, 200);
  assert.equal((await mira.write({ do: 'take' })).status, 429);
  assert.equal(b.pieces.store.get(E, b.note.id).version, 1);
});

test('a card that’s locked or gone, or a show that ended, takes the note away at once', async (t) => {
  const b = await boot(t),
    mira = await b.enter(MIRA),
    got = await mira.write({ do: 'take' });
  b.change((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'alicianote');
  });
  assert.equal((await mira.write({ do: 'save', pen: got.pen, v: 1, lines: ['x'] })).status, 404);
  b.friends.stop(E);
  assert.equal((await mira.write({ do: 'take' })).status, 401);
});

test('going back brings the version before their words, and says so when someone wrote after them', async (t) => {
  const b = await boot(t),
    mira = await b.enter(MIRA),
    got = await mira.write({ do: 'take' });
  await mira.write({ do: 'save', done: true, pen: got.pen, v: 1, lines: b.lines(got.note, 'hers') });
  b.pieces.store.saveNote(E, b.note.id, { text: `${b.text()}\nand mine`, by: 'Fran' });
  const first = await b.visitors.back(E, b.note.id, false);
  assert.deepEqual([first.status, first.since], [409, true]);
  const r = await b.visitors.back(E, b.note.id, true);
  assert.equal(r.status, 200, r.error);
  assert.ok(!/hers|and mine/.test(b.text()));
  assert.match(b.pieces.store.version(E, b.note.id, 3).content, /and mine/); // still there
  assert.equal(b.visitors.state(E), null);
});

test('where a friend’s caret is counts only in a note they may write in, and not in a long one', async (t) => {
  const b = await boot(t, { people: [MIRA] }),
    mira = await b.enter(MIRA),
    at = (more) => mira.write({ do: 'at', at: [0, 3], ...more });
  assert.equal((await at()).status, 200);
  assert.equal((await at({ card: 'c9' })).status, 404);
  assert.equal((await at({ at: null })).status, 200);
  const long = await boot(t, { limits: { long: 40 } });
  assert.equal((await (await long.enter(MIRA)).write({ do: 'at', at: [0, 3] })).status, 409);
  const reads = await boot(t, { writes: [] });
  assert.equal((await (await reads.enter(MIRA)).write({ do: 'at', at: [0, 3] })).status, 403);
});
