// What the owner called things the last time they shared (src/friends/last-time.js): filled in the next time, for them alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLastTime } from '../../src/friends/last-time.js';
import { boot, E, MIRA } from './stays-boot.js';

test('a board goes by its own name until its owner calls it something else for friends', async (t) => {
  const w = await boot(t),
    last = makeLastTime({ db: w.db, desk: w.desk }),
    named = (name) => {
      const b = w.board();
      assert.equal(w.desk.put(E, b.id, { name, version: b.version, layout: b.layout }).status, 200);
    };
  named('Pumpkin Rush');
  assert.deepEqual(last.names(E, w.id), { by: '', title: 'Pumpkin Rush' });
  last.shared(E, { board: w.id, by: ' Fran ', title: 'Pumpkin Rush' });
  named('Pumpkin Rush 2');
  assert.deepEqual(last.names(E, w.id), { by: 'Fran', title: 'Pumpkin Rush 2' }, 'its own name isn’t kept');
  last.shared(E, { board: w.id, by: 'Fran', title: 'Our story' });
  named('Pumpkin Rush 3');
  assert.deepEqual(last.names(E.toUpperCase(), w.id), { by: 'Fran', title: 'Our story' });
  const hers = last.names(MIRA, w.id);
  assert.equal(hers.by, '', 'nobody else gets it');
  assert.doesNotMatch(hers.title, /Our story|Pumpkin/);
  last.shared(E, { board: w.id, by: '', title: 'Pumpkin Rush 3' });
  assert.deepEqual(last.names(E, w.id), { by: '', title: 'Pumpkin Rush 3' }, 'and it can be taken back');
  last.shared(E, { board: w.id, by: 'Fran', title: 'Our story' });
  const later = makeLastTime({ db: w.db, desk: { list: () => [] } }),
    kept = () => w.db.prepare("SELECT count(*) AS n FROM desk_share_names WHERE board <> ''").get().n;
  last.tick();
  assert.equal(kept(), 1, 'the board is there still');
  later.tick();
  assert.equal(kept(), 0, 'a board that’s gone takes what it was called along');
  assert.equal(later.names(E, w.id).by, 'Fran');
  last.forget(E);
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM desk_share_names').get().n, 0);
});

test('names of boards that are gone don’t stay', async (t) => {
  const w = await boot(t),
    last = makeLastTime({ db: w.db, desk: w.desk });
  last.shared(E, { board: 'b-00000000000000ff', by: 'Fran', title: 'Gone' });
  assert.equal(last.names(E, 'b-00000000000000ff').title, '');
});

test('the window starts with the names of the last time, only after something was really shared', async (t) => {
  const w = await boot(t),
    look = async () => {
      const { title, by } = await w.friends.offer(E, { board: w.id });
      return { title, by };
    },
    name = w.board().name;
  assert.deepEqual(await look(), { title: name, by: '' });
  await w.friends.offer(E, { ...w.what, title: 'Typed, not shared', by: 'F' });
  assert.deepEqual(await look(), { title: name, by: '' });
  await w.start();
  w.friends.stays.change(E, w.share().id, { do: 'end' });
  assert.deepEqual(await look(), { title: 'Our story', by: 'Fran' });
});

test('each card that stays out says in a word why', async (t) => {
  const w = await boot(t),
    box = { x: 0, w: 300, h: 200 };
  w.change((l) =>
    l.panes.push(
      { id: 'chaincard1', app: 'chain', y: 2000, ...box },
      { id: 'webcam0001', app: 'camera', y: 2300, ...box },
      { id: 'emptynote1', app: 'note', y: 2600, ...box },
    ),
  );
  const { cards } = await w.friends.offer(E, { board: w.id }),
    out = Object.fromEntries(cards.filter((c) => c.why).map((c) => [c.id, c.out]));
  assert.equal(out.chaincard1, 'ai');
  assert.equal(out.webcam0001, 'kind');
  assert.equal(out.emptynote1, 'other');
});
