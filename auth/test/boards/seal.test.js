import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeSeals, sealKey, readProof, covered } from '../../src/boards/seal.js';
import { makeChecked } from '../../src/boards/checked.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { report } from '../../src/proof-check.js';
import { rewritten } from '../../desk/boards/proof.js';

const E = 'fran@example.com',
  MIN = 60_000,
  DAY = 86_400_000;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const folder = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'seal-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
function boot(t, { dir = folder(t), db = new DatabaseSync(':memory:'), clock = { at: Date.UTC(2026, 11, 24) } } = {}) {
  const now = () => clock.at,
    seals = makeSeals({ db, key: sealKey(dir), now });
  const desk = makeDesk({ db, now, seals }),
    made = makeMade({ db, desk, now, seals }),
    ai = makeAi({ db, desk, keyFor: () => 'k', now, readNote: async () => null });
  desk.list(E);
  const checked = makeChecked({ desk, made, seals });
  const put = (fn, id = 'desk') => {
    const next = structuredClone(desk.list(E).find((x) => x.id === id));
    fn(next.layout, next);
    return desk.put(E, id, next);
  };
  const later = (ms = 5 * MIN) => {
    clock.at += ms;
  };
  const problems = async (id = 'desk') => {
    const r = await checked.check(E, id);
    return [r.board, ...r.cards].flatMap((x) => x.problems.map((p) => p.why));
  };
  const entries = (thing = 'board:desk') =>
    db
      .prepare('SELECT body FROM seals WHERE thing = ? ORDER BY i')
      .all(thing)
      .map((r) => JSON.parse(r.body));
  const proof = async (id = 'desk') => JSON.parse(JSON.stringify((await checked.proof(E, id)).proof));
  return { dir, db, clock, seals, desk, made, ai, checked, put, later, problems, entries, proof };
}
const DIAL = { name: 'Dial', about: 'A dial', code: '<main class="card-root"></main>', inlets: [], outlets: [] };
/** A board with a prompt edited a few times, a custom card an AI made and changed, and a change taken back. */
async function busy(t, how) {
  const b = boot(t, how);
  b.later();
  b.put((l) => {
    l.panes.push(pane('a', 'ai'), pane('s', 'slider'));
  });
  b.later();
  for (const ask of ['Write a haiku', 'Write a haiku about rain']) {
    b.ai.save(E, 'a', { ask });
    b.later();
  }
  const { artifact } = await b.made.use(E, 'artifact_make', DIAL, 'claude', 'c-0123456789abcdef');
  b.later();
  await b.made.use(
    E,
    'artifact_update',
    { artifact, from_version: 1, code: '<main class="card-root">2</main>' },
    'claude',
    'c-0123456789abcdef',
  );
  b.later();
  b.put((l) => {
    l.panes.push(pane('w', 'wave'));
  });
  b.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'w');
  });
  b.later();
  return { ...b, artifact };
}

test('every version is signed, linked and says who made it, by ids alone', async (t) => {
  const b = await busy(t);
  assert.deepEqual(await b.problems(), []);
  const all = b.entries(),
    ai = all.filter((e) => e.by.via === 'ai'),
    account = b.seals.accountOf(E);
  assert.equal(ai.length, 2);
  assert.ok(ai.every((e) => e.by.conn === 'c-0123456789abcdef' && e.by.account === account));
  assert.ok(all.every((e, i) => e.i === i + 1 && e.node === b.seals.node && e.whose === account));
  assert.equal(all.at(-1).do, 'undone');
  assert.deepEqual(
    b.entries(`card:${b.artifact}`).map((e) => [e.n, e.by.via]),
    [
      [1, 'ai'],
      [2, 'ai'],
    ],
  );
  const text = JSON.stringify(await b.proof());
  for (const word of [E, 'haiku', 'Dial', 'card-root', 'PRIVATE']) assert.ok(!text.includes(word), word);
  assert.deepEqual(readProof(JSON.parse(text)).problems, []);
});

test('a change made behind Hetu’s back shows, whatever was changed', async (t) => {
  const tricks = {
    'what a version held': (db) => {
      const r = db.prepare('SELECT doc FROM desk_history WHERE n = 3').get(),
        doc = JSON.parse(zlib.gunzipSync(r.doc));
      doc.asks.a = 'Write a limerick';
      db.prepare('UPDATE desk_history SET doc = ? WHERE n = 3').run(zlib.gzipSync(JSON.stringify(doc)));
    },
    'the same with a fingerprint to match': (db) => {
      const r = db.prepare('SELECT doc, salt FROM desk_history WHERE n = 3').get(),
        doc = JSON.parse(zlib.gunzipSync(r.doc));
      doc.asks.a = 'x';
      const text = JSON.stringify(doc);
      db.prepare('UPDATE desk_history SET doc = ? WHERE n = 3').run(zlib.gzipSync(text));
      for (const s of db.prepare("SELECT i, body FROM seals WHERE thing = 'board:desk'").all()) {
        const e = JSON.parse(s.body);
        if (e.n === 3 && e.of)
          db.prepare("UPDATE seals SET body = ? WHERE thing = 'board:desk' AND i = ?").run(
            JSON.stringify({ ...e, of: covered(text, r.salt) }),
            s.i,
          );
      }
    },
    'who made it': (db) => db.exec("UPDATE desk_history SET by = 'you' WHERE by = 'claude'"),
    'when': (db) => db.exec('UPDATE desk_history SET at = at - 1 WHERE n = 2'),
    'a version taken out': (db) => db.exec('DELETE FROM desk_history WHERE n = 2'),
    'its entry with it': (db) =>
      db.exec("DELETE FROM desk_history WHERE n = 2; DELETE FROM seals WHERE thing = 'board:desk' AND i = 2"),
    'the first entries': (db) => db.exec("DELETE FROM seals WHERE thing = 'board:desk' AND i < 3"),
    'a version put in': (db) =>
      db.exec(
        "INSERT INTO desk_history (email, board, n, at, by, said, doc) SELECT email, board, 99, at, 'claude', '', doc FROM desk_history WHERE n = 2",
      ),
    'one blanked without a word': (db) => db.exec("UPDATE desk_history SET doc = NULL, salt = '' WHERE n = 3"),
    'a card’s code': (db) => db.exec("UPDATE desk_made_versions SET code = 'x' WHERE n = 1"),
    'the last signature': (db) =>
      db.exec(
        "UPDATE seals SET sig = 'AAAA' WHERE thing = 'board:desk' AND i = (SELECT MAX(i) FROM seals WHERE thing = 'board:desk')",
      ),
  };
  await Promise.all(
    Object.entries(tricks).map(async ([what, trick]) => {
      const b = await busy(t);
      trick(b.db);
      assert.ok((await b.problems()).length, what);
    }),
  );
});

test('a stranger’s key signs nothing that holds, also when it’s put in the list of keys', async (t) => {
  const b = await busy(t),
    other = boot(t, { dir: folder(t), clock: b.clock });
  const theirs = makeSeals({ db: b.db, key: { ...sealKey(other.dir), fresh: false }, now: () => b.clock.at });
  theirs.seal(E, 'board:desk', { do: 'save', n: 50, text: '{}', by: 'you' });
  assert.ok((await b.problems()).some((w) => /isn’t this Hetu’s/.test(w)));
});

test('what’s deleted is gone, and the history still holds', async (t) => {
  const b = await busy(t),
    before = await b.proof(),
    { doc, salt } = b.db.prepare('SELECT doc, salt FROM desk_history WHERE n = 3').get();
  const of = b.entries().find((e) => e.n === 3 && e.of).of;
  assert.equal(covered(zlib.gunzipSync(doc).toString(), salt), of);
  b.desk.history.blank(E, 'desk', 3);
  assert.equal(
    b.db.prepare('SELECT salt FROM desk_history WHERE n = 3').get().salt,
    '',
    'without it nobody can try what the words were',
  );
  assert.deepEqual(await b.problems(), []);
  assert.deepEqual(rewritten(before, await b.proof()), []);
  // An artifact and a board: one entry stays, saying that it was deleted.
  b.made.remove(E, b.artifact);
  assert.deepEqual(
    b.entries(`card:${b.artifact}`).map((e) => e.do),
    ['gone'],
  );
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  const had = await b.proof('two');
  b.desk.remove(E, 'two');
  b.later(31 * DAY);
  b.put((l) => {
    l.panes.push(pane('z', 'wave'));
  });
  assert.deepEqual(
    b.entries('board:two').map((e) => e.do),
    ['gone'],
  );
  assert.deepEqual(rewritten(had, b.seals.proof([{ email: E, thing: 'board:two' }])), [
    { thing: 'board:two', why: 'deleted' },
  ]);
  // Made again under the same id, it goes on from there.
  b.desk.put(E, 'two', { name: 'Two again', version: 0, layout: {} });
  assert.deepEqual(await b.problems('two'), []);
});

test('a board that comes back, going back to a version, and more versions than are kept all hold', async (t) => {
  const b = await busy(t);
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  b.later();
  b.desk.remove(E, 'two');
  b.later();
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  assert.deepEqual(await b.problems('two'), []);
  b.put((l) => {
    l.panes[0].x = 900;
  });
  b.later();
  assert.equal(b.desk.goBack(E, 'desk', 2).status, 200);
  assert.deepEqual(await b.problems(), []);
  for (let i = 0; i < 55; i++)
    await b.made.use(
      E,
      'artifact_update',
      { artifact: b.artifact, from_version: i + 2, code: `<main class="card-root">v${i}</main>` },
      'claude',
      'c-0123456789abcdef',
    );
  assert.equal((await b.made.checkHistory(E, b.artifact)).versions, 50);
  assert.deepEqual((await b.made.checkHistory(E, b.artifact)).problems, []);
});

test('what was there before signing is signed once, as found, and never again', async (t) => {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    desk = makeDesk({ db, now: () => clock.at });
  desk.list(E);
  clock.at += DAY;
  const b = boot(t, { db, clock });
  assert.deepEqual(
    b.entries().map((e) => [e.do, e.by.via, e.since]),
    [['found', 'person', Date.UTC(2026, 11, 23)]],
  );
  assert.deepEqual(await b.problems(), []);
  db.exec(
    "INSERT INTO desk_history (email, board, n, at, by, said, doc) SELECT email, board, 2, at, 'claude', '', doc FROM desk_history",
  );
  const again = boot(t, { db, clock, dir: b.dir });
  assert.deepEqual(
    await again.problems(),
    ['Nothing was signed for this version.'],
    'a restart signs nothing that was slipped in',
  );
});

test('after a restore without the key, a new one vouches for the old entries and says since when', async (t) => {
  const b = await busy(t);
  b.later(DAY);
  const after = boot(t, { db: b.db, clock: b.clock });
  after.put((l) => {
    l.panes.push(pane('n', 'wave'));
  });
  assert.deepEqual(await after.problems(), []);
  const r = await after.checked.check(E, 'desk');
  assert.deepEqual(
    r.board.signers.map((s) => s.id),
    [b.seals.node, after.seals.node],
  );
  assert.equal(r.board.signers[1].from, b.clock.at);
  assert.equal(report(await after.proof()).ok, true);
});

test('a history that was written anew holds by itself, and an older proof shows it', async (t) => {
  const b = await busy(t),
    old = await b.proof();
  assert.equal(report(old).ok, true);
  b.db.exec("DELETE FROM seals WHERE thing = 'board:desk'; DELETE FROM desk_history");
  b.put((l) => {
    l.panes.push(pane('n', 'wave'));
  });
  assert.deepEqual(await b.problems(), [], 'the one who has the key can do that');
  const now = await b.proof(),
    r = report(now, old);
  assert.equal(r.ok, false);
  assert.ok(r.lines.some((l) => /board:desk was changed/.test(l)));
  // A tail that was cut off shows the same way.
  const c = await busy(t),
    full = await c.proof();
  c.db.exec(
    "DELETE FROM seals WHERE thing = 'board:desk' AND i = (SELECT MAX(i) FROM seals WHERE thing = 'board:desk')",
  );
  assert.deepEqual(rewritten(full, await c.proof()), [{ thing: 'board:desk', why: 'changed' }]);
});

test('a proof that was changed doesn’t hold', async (t) => {
  const b = await busy(t),
    good = await b.proof(),
    bad = (fn) => {
      const p = structuredClone(good);
      fn(p);
      return report(p).ok;
    };
  assert.equal(
    bad(() => {}),
    true,
  );
  assert.equal(
    bad((p) => {
      p.chains[0].entries.pop();
    }),
    false,
  );
  assert.equal(
    bad((p) => {
      p.chains.pop();
    }),
    false,
  );
  assert.equal(
    bad((p) => {
      p.chains[0].entries[1].body = p.chains[0].entries[1].body.replace('"person"', '"ai"');
    }),
    false,
  );
  assert.equal(
    bad((p) => {
      p.chains[0].entries[1].sig = p.chains[0].entries[0].sig;
    }),
    false,
  );
  assert.equal(
    bad((p) => {
      p.says = p.says.replace(/"at":\d/, '"at":9');
    }),
    false,
  );
  for (const x of [
    null,
    {},
    { hetu: 'history-proof-1', says: '{}', chains: [] },
    { hetu: 'history-proof-1', says: 'null', chains: [null] },
  ])
    assert.equal(report(x).ok, false);
});

test('when an entry can’t be signed the board still saves, and no version is kept without one', async (t) => {
  const b = await busy(t),
    said = t.mock.method(console, 'error', () => {}),
    n = () => b.db.prepare('SELECT COUNT(*) AS n FROM desk_history').get().n,
    had = n();
  b.db.exec("CREATE TRIGGER full BEFORE INSERT ON seals BEGIN SELECT RAISE(ABORT, 'full'); END");
  assert.equal(
    b.put((l) => {
      l.panes.push(pane('n', 'wave'));
    }).status,
    200,
  );
  assert.equal(n(), had);
  assert.equal(said.mock.callCount(), 1);
  b.db.exec('DROP TRIGGER full');
  assert.deepEqual(await b.problems(), []);
});

test('the notes on a board are asked of their own service, and one that can’t be read is said', async (t) => {
  const b = await busy(t);
  b.put((l) => {
    l.panes.push(pane('n1', 'note', { piece: 'abcd1234' }), pane('n2', 'note', { piece: 'ffff0000' }));
  });
  const theirs = makeSeals({ db: new DatabaseSync(':memory:'), key: sealKey(folder(t)) }),
    salt = theirs.seal(E, 'note:abcd1234', { do: 'save', n: 1, text: 'x', by: 'you', at: 5 });
  const fetchImpl = async (url, { headers }) =>
    headers['x-pieces-email'] === E && url.endsWith('/abcd1234/check')
      ? new Response(
          JSON.stringify({
            check: await theirs.check(E, 'note:abcd1234', [{ n: 1, at: 5, by: 'you', salt, text: 'x' }]),
            ...theirs.proof([{ email: E, thing: 'note:abcd1234' }]),
          }),
        )
      : new Response('', { status: 500 });
  const c = makeChecked({
      desk: b.desk,
      made: b.made,
      seals: b.seals,
      pieces: { url: 'http://x', token: 't' },
      notesFor: () => true,
      fetchImpl,
    }),
    r = await c.check(E, 'desk');
  assert.deepEqual([r.notes.map((n) => [n.note, n.problems.length]), r.unread], [[['abcd1234', 0]], 1]);
  assert.equal(report((await c.proof(E, 'desk')).proof).ok, true, 'this Hetu’s signature vouches for the notes’ key');
  assert.equal((await c.check('friend@example.com', 'nope')).status, 404);
});

test('the notes’ service has the same file', () => {
  const at = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.equal(at('../../../pieces/src/seal.js'), at('../../src/boards/seal.js'));
});

test('after a board came back, taking out what was before its deletion shows', async (t) => {
  for (const times of [1, 2]) {
    const b = boot(t);
    b.later();
    b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
    b.later();
    const old = await b.proof('two');
    b.desk.remove(E, 'two');
    if (times > 1) b.desk.history.gone(E, 'two');
    b.later();
    b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
    b.later();
    b.put((l) => {
      l.panes.push(pane('z', 'wave'));
    }, 'two');
    assert.deepEqual(await b.problems('two'), []);
    const first = b.entries('board:two').find((e) => e.do === 'gone').i,
      n = b.entries('board:two').at(-1).n;
    b.db.prepare("DELETE FROM seals WHERE thing = 'board:two' AND i < ?").run(first);
    b.db.prepare("DELETE FROM desk_history WHERE board = 'two' AND n < ?").run(n);
    assert.ok((await b.problems('two')).includes('The entries before this one are missing.'));
    assert.equal(report(await b.proof('two'), old).ok, false);
  }
});

test('a board made again after it was deleted for good isn’t called unchanged', async (t) => {
  const b = boot(t);
  b.later();
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  const old = await b.proof('two');
  b.desk.remove(E, 'two');
  b.later(31 * DAY);
  b.put((l) => {
    l.panes.push(pane('z', 'wave'));
  });
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  assert.deepEqual(await b.problems('two'), []);
  const now = await b.proof('two'),
    r = report(now, old);
  assert.deepEqual(rewritten(old, now), [{ thing: 'board:two', why: 'anew' }]);
  assert.equal(r.ok, false);
  assert.ok(!r.lines.some((l) => /still there, unchanged/.test(l) && /^Everything in/.test(l)));
});

test('a version that can’t be read, or a database that can’t be written, doesn’t keep Hetu from starting', async (t) => {
  const quiet = t.mock.method(console, 'error', () => {}),
    db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    desk = makeDesk({ db, now: () => clock.at });
  desk.list(E);
  desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  clock.at += DAY;
  db.exec("UPDATE desk_history SET doc = x'00' WHERE board = 'two'");
  const b = boot(t, { db, clock });
  assert.deepEqual(await b.problems(), []);
  assert.deepEqual(await b.problems('two'), ['Nothing was signed for this version.']);
  assert.equal(quiet.mock.callCount(), 1);
  // When it can't begin at all, boards still save, nothing claims to be checked, and the next start begins.
  const other = new DatabaseSync(':memory:'),
    first = makeDesk({ db: other, now: () => clock.at });
  first.list(E);
  other.exec(
    "CREATE TABLE seal_began (what TEXT PRIMARY KEY, at INTEGER NOT NULL); CREATE TRIGGER no BEFORE INSERT ON seal_began BEGIN SELECT RAISE(ABORT, 'full'); END",
  );
  const c = boot(t, { db: other, clock });
  c.later();
  assert.equal(
    c.put((l) => {
      l.panes.push(pane('z', 'wave'));
    }).status ?? 200,
    200,
  );
  assert.equal(other.prepare('SELECT count(*) AS n FROM desk_history').get().n, 2);
  assert.equal((await c.checked.check(E, 'desk')).status, 404);
  assert.equal(c.entries().length, 0);
  other.exec('DROP TRIGGER no');
  assert.deepEqual(await boot(t, { db: other, clock, dir: c.dir }).problems(), []);
});

test('a board that was deleted before signing began goes the usual way', async (t) => {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    desk = makeDesk({ db, now: () => clock.at });
  desk.list(E);
  desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  desk.remove(E, 'two');
  const b = boot(t, { db, clock });
  assert.deepEqual(
    b.entries('board:two').map((e) => e.do),
    ['found', 'gone'],
  );
  b.later(31 * DAY);
  b.put((l) => {
    l.panes.push(pane('z', 'wave'));
  });
  b.desk.put(E, 'two', { name: 'Two', version: 0, layout: {} });
  assert.deepEqual(await b.problems('two'), []);
});

test('the mark of a blanked version needs the key, and marks from before go', async (t) => {
  const b = boot(t);
  b.later();
  b.put((l) => {
    l.panes.push(pane('z', 'wave'));
  });
  b.later();
  b.desk.history.blank(E, 'desk', 2);
  const mark = () => b.db.prepare('SELECT mark FROM desk_history WHERE n = 2').get().mark,
    count = () => b.db.prepare('SELECT count(*) AS n FROM desk_history').get().n;
  assert.match(mark(), /^s:/);
  b.put((l) => {
    l.panes[0].x += 40;
  });
  assert.equal(count(), 2, 'the same board isn’t a new version');
  b.db.exec("UPDATE desk_history SET mark = 'abc' WHERE n = 2");
  boot(t, { db: b.db, clock: b.clock, dir: b.dir });
  assert.equal(mark(), '');
});
