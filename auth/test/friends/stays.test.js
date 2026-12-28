// Boards that stay shared until their owner ends it (src/friends/stays.js): who gets in and how, what a restart leaves, taking somebody out, and what waits for the owner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHAT } from '../../src/agents/histories.js';
import { boot, DAY, E, HIDDEN, MIRA, NOA } from './stays-boot.js';

const JO = 'jo@example.com', // has no account
  P = 'p-0123456789abcdef';

test('only for people with an account here, never by a key, and they come by a ticket that counts once', async (t) => {
  const w = await boot(t);
  assert.match((await w.start({ people: [JO] })).hold, /no account here/);
  const r = await w.start({ key: true });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.now, null, 'today’s show isn’t on');
  assert.equal(w.share().people.length, 1);
  assert.ok(!w.mails.some((m) => m.text.includes('#')), 'no way in goes by email');
  assert.deepEqual(w.friends.stays.shared(MIRA)[0].title, 'Our story');
  assert.deepEqual(w.friends.stays.shared(NOA), []);
  assert.equal((await w.enter(NOA)).status, 404);
  const mira = await w.enter(MIRA);
  assert.equal(mira.room.title, 'Our story');
  assert.equal(mira.room.until, 0);
  assert.equal((await mira.post('knock', { token: mira.token })).status, 404, 'a second time');
  const late = w.friends.stays.enter(MIRA, w.share().id, () => true).link.split('#')[1];
  w.clock.at += 61_000;
  assert.equal((await mira.post('knock', { token: late })).status, 404, 'after a minute');
  assert.ok(!mira.raw.includes(HIDDEN));
});

test('what a friend does is kept over a restart, with who did it, and can still be taken back', async (t) => {
  const w = await boot(t);
  await w.start();
  let mira = await w.enter(MIRA);
  w.clock.at += 1000;
  assert.deepEqual((await mira.do({ do: 'set', card: mira.id('Dial'), value: 0.6 })).refused, []);
  await mira.do({ do: 'add', card: P, app: 'slider', x: 500, y: 0, w: 264, h: 120 });
  w.friends.tick();
  assert.equal(w.share().news, 2);
  const row = JSON.stringify(w.db.prepare('SELECT * FROM desk_stays').all());
  assert.ok(!row.includes(MIRA) && !row.includes('bell rings'), 'neither an address nor a note is in what’s kept');
  await w.restart();
  assert.equal(await mira.open(), 401, 'their cookie went with it');
  assert.equal(w.share().why, undefined);
  assert.equal(w.share().did.length, 2);
  assert.equal(w.share().did[0].who, MIRA);
  mira = await w.enter(MIRA);
  assert.equal(mira.room.board.panes.length, 4);
  assert.deepEqual((await mira.do({ do: 'close', card: P })).refused, [], 'it’s still theirs to close');
  const got = w.friends.stays.change(E, w.share().id, { do: 'back', person: MIRA });
  assert.equal(got.status, 200);
  assert.equal(w.pane('dialdial01').value, 0.2);
});

test('a restart brings no more than was approved: new code and a shut card stay out', async (t) => {
  const w = await boot(t);
  await w.start();
  w.friends.tick();
  const up = w.made.tool(E, 'artifact_update', {
    artifact: w.lamp.artifact,
    from_version: 1,
    code: '<main>new</main>',
  });
  assert.ok(!up.error && !up.message, JSON.stringify(up));
  w.made.went(E, w.lamp.artifact, 2, 'ran');
  w.desk.locks.set(E, ['dialdial01'], 'private');
  await w.restart();
  assert.deepEqual(w.share().cards, ['daynote001']);
  assert.deepEqual(w.share().left.sort(), ['dialdial01', w.lamp.card].sort());
  w.desk.locks.set(E, ['dialdial01'], '');
  await w.restart();
  assert.deepEqual(w.share().cards, ['daynote001'], 'open again, it still waits for an Update');
});

test('a hidden card that was plugged in while Hetu was away holds back what it feeds', async (t) => {
  const w = await boot(t);
  await w.start();
  w.friends.tick();
  const { friends } = w;
  w.change((l) => l.cables.push({ from: 'diarynote1', out: 'text', to: w.lamp.card, in: 'words' }));
  assert.deepEqual(friends.stays.list(E)[0].held, [w.lamp.card], 'at once');
  await w.restart();
  assert.deepEqual(w.share().held, [w.lamp.card], 'and after a restart');
});

test('over HTTP, a person sees only what’s shared with them, and only an owner changes a share', async (t) => {
  const w = await boot(t);
  await w.start();
  const json = async (path, body) => {
    const r = await w.call(path, body ? { method: 'POST', body, headers: { origin: w.base } } : {});
    return { status: r.status, ...(await r.json()) };
  };
  assert.deepEqual((await json('/desk/api/friends/shared')).shared, []);
  assert.equal((await json('/desk/api/friends/shared', { id: w.share().id })).status, 404);
  const { stays, shared } = await json('/desk/api/changes');
  assert.equal(stays[0].id, w.share().id);
  assert.equal(shared, undefined);
  assert.deepEqual((await json('/desk/api/friends/stay', { share: w.share().id, do: 'end' })).stays, []);
});

test('taking somebody off ends their page, ticket, cookie and level in one step, also while a change is on its way', async (t) => {
  const w = await boot(t);
  await w.start({ people: [MIRA, NOA] });
  const mira = await w.enter(MIRA),
    noa = await w.enter(NOA),
    wait = w.friends.stays.enter(MIRA, w.share().id, () => true).link.split('#')[1],
    live = await fetch(`${w.base}/friends/live`, { headers: { cookie: mira.cookie } }),
    card = mira.id('Day 1'),
    pen = await mira.post('write', { do: 'take', card }),
    // A new note is asked for first, which is waited for: they're taken off in between.
    call = w.pieces.store.createNote;
  let asked;
  w.pieces.store.createNote = (...a) => {
    asked = w.friends.stays.change(E, w.share().id, { do: 'off', person: MIRA });
    return call.apply(w.pieces.store, a);
  };
  const r = await mira.do({ do: 'add', card: P, app: 'note', x: 500, y: 0, w: 300, h: 200 });
  w.pieces.store.createNote = call;
  assert.equal(asked.status, 200);
  assert.equal(r.status, 403);
  assert.equal(w.board().layout.panes.length, 4);
  assert.equal(await mira.open(), 401);
  assert.equal((await mira.post('knock', { token: wait })).status, 404);
  assert.equal((await mira.post('write', { do: 'save', card, pen: pen.pen, v: 1, lines: [] })).status, 401);
  let end = '';
  for await (const x of live.body) end += new TextDecoder().decode(x);
  assert.match(end, /"end":true/);
  assert.equal(w.boardPeople.ofPerson(E, w.id, { address: MIRA }).change, false);
  assert.equal(await noa.open(), 200);
  assert.equal((await w.enter(MIRA)).status, 404);
});

test('whoever is cut off or signs out is out, and an invitation later doesn’t bring them back', async (t) => {
  const w = await boot(t);
  let signed = true;
  await w.start({ people: [MIRA, NOA] });
  const mira = await w.enter(MIRA, () => signed),
    noa = await w.enter(NOA);
  signed = false;
  assert.equal(await mira.open(), 401, 'signed out of their own Hetu');
  w.auth.sharing.cutOff(NOA, null, 'test', E);
  assert.equal(await noa.open(), 401);
  w.friends.tick();
  assert.deepEqual(
    w.share().people.map((p) => p.who),
    [MIRA],
  );
  w.auth.sharing.unblock(NOA);
  w.auth.sharing.admit(E, NOA, 'hetu', []);
  assert.deepEqual(w.friends.stays.shared(NOA), []);
  w.clock.at += 13 * 3600_000;
  signed = true;
  assert.equal(await mira.open(), 401, 'after 12 hours they open it from their Hetu again');
});

test('what an agent wrote in a shared note waits for its owner, who writes on or lets it be seen', async (t) => {
  const w = await boot(t);
  await w.start();
  const mira = await w.enter(MIRA),
    card = mira.id('Day 1'),
    words = async () => {
      await mira.open();
      return JSON.stringify(mira.room.notes[card]);
    };
  w.pieces.store.saveNote(E, w.day.id, { text: '# Day 1\n\nFrom my mail: Bluebeard', by: 'Claude' });
  w.clock.at += 60_000;
  await words();
  w.clock.at += 60_000;
  assert.match(await words(), /bell rings/);
  assert.deepEqual(w.share().waits, [w.day.id]);
  assert.match((await mira.post('write', { do: 'take', card })).error, /look at it first/);
  await w.restart();
  const again = await w.enter(MIRA);
  assert.ok(!JSON.stringify(again.room.notes).includes('Bluebeard'));
  await w.friends.stays.show(E, w.day.id);
  await again.open();
  assert.match(JSON.stringify(again.room.notes), /Bluebeard/);
  assert.deepEqual(w.share().waits, []);
});

test('nobody writes in a note that’s in another show with other people', async (t) => {
  const w = await boot(t);
  await w.start();
  const mira = await w.enter(MIRA),
    card = mira.id('Day 1'),
    show = { ...w.what, people: [JO], stays: false, together: false, cards: ['daynote001'] };
  assert.match((await w.friends.offer(E, show)).hold, /other people too/);
  const seen = await w.friends.offer(E, { ...show, writes: [] });
  assert.equal((await w.friends.start(E, seen.chosen, seen.stamp, () => true)).status, 200);
  assert.equal((await mira.post('write', { do: 'take', card })).status, 403);
  w.friends.stop(E);
  assert.equal((await mira.post('write', { do: 'take', card })).status, 200);
  assert.equal(w.friends.stays.list(E).length, 1, 'ending the show leaves the share');
});

test('cutting somebody off ends their page and level on every shared board in that moment, not at the next look', async (t) => {
  const w = await boot(t);
  await w.start({ people: [MIRA, NOA] });
  const noa = await w.enter(NOA),
    mira = await w.enter(MIRA);
  assert.equal(await noa.open(), 200);
  w.friends.forget(NOA.toUpperCase());
  assert.deepEqual(
    w.share().people.map((p) => p.who),
    [MIRA],
  );
  assert.equal(await noa.open(), 401);
  assert.equal(await mira.open(), 200);
  w.friends.forget(MIRA);
  assert.equal(w.share(), undefined, 'nobody is left, so it’s over');
  // The server says so when somebody is cut off.
  const server = fs.readFileSync(new URL('../../src/server.js', import.meta.url), 'utf8'),
    blocked = server.slice(server.indexOf('onBlocked: ('), server.indexOf('onOut: ('));
  assert.match(blocked, /\bfriends\b[^;]*\.forget\(email\)/s);
});

test('a shared board says which cards friends may see, also while it’s paused, until it ends', async (t) => {
  const w = await boot(t);
  assert.equal(w.friends.seenBy(E, w.id), '');
  await w.start();
  assert.equal(w.friends.seenBy(E, w.id), 'stays');
  assert.equal(w.friends.seenBy(E, w.id, 'diarynote1'), 'stays', 'the whole board, not only what’s ticked');
  assert.equal(w.friends.seenBy(E, 'b-0123456789abcdef'), '');
  assert.equal(w.friends.seenBy(NOA, w.id), '');
  w.clock.at += 31 * DAY;
  w.friends.tick();
  assert.equal(w.friends.stays.shared(MIRA)[0].ready, false);
  assert.equal(w.friends.seenBy(E, w.id), 'stays');
  w.friends.stays.change(E, w.share().id, { do: 'end' });
  assert.equal(w.friends.seenBy(E, w.id), '');
});

test('nobody leaves a wish on a board that stays shared: its limits count for one show', async (t) => {
  const w = await boot(t);
  await w.start({ wishes: true });
  const mira = await w.enter(MIRA),
    r = await mira.post('wish', { card: mira.id('Dial'), words: 'Make it blue', show: w.share().id });
  assert.equal(r.status, 404);
  assert.ok(!mira.room.wishes, 'their page doesn’t offer it either');
  assert.deepEqual(w.left.list(E), []);
});

test('it pauses when its owner is away for 30 days, and a day has a most of new cards', async (t) => {
  const w = await boot(t);
  await w.start();
  let mira = await w.enter(MIRA);
  const add = (i) => ({
    do: 'add',
    card: `p-${String(i).padStart(16, '0')}`,
    app: 'button',
    x: i * 10,
    y: 0,
    w: 200,
    h: 96,
  });
  const r = await mira.do(...Array.from({ length: 41 }, (_, i) => add(i)));
  assert.match(r.refused[0], /today/);
  w.clock.at += DAY;
  w.friends.tick();
  mira = await w.enter(MIRA);
  assert.deepEqual((await mira.do(add(50))).refused, []);
  w.clock.at += 31 * DAY;
  w.friends.tick();
  assert.equal(w.friends.stays.shared(MIRA)[0].ready, false);
  assert.equal((await w.enter(MIRA)).status, 409);
  w.friends.stays.about(E); // they open Hetu
  w.friends.tick();
  assert.equal((await w.enter(MIRA)).status, 200);
  assert.equal(w.share().did.length, 0, 'what was done long ago isn’t taken back from the list any more');
});

test('ending it leaves nothing behind but the board', async (t) => {
  const w = await boot(t);
  await w.start();
  const mira = await w.enter(MIRA);
  assert.equal(w.friends.stays.change(NOA, w.share().id, { do: 'end' }).status, 404);
  assert.equal(w.friends.stays.change(E, w.share().id, { do: 'end' }).status, 200);
  assert.equal(await mira.open(), 401);
  assert.deepEqual(w.friends.stays.shared(MIRA), []);
  await w.restart();
  assert.deepEqual(w.friends.stays.list(E), []);
  assert.ok(w.pane('daynote001'));
});

test('it stops while its owner may not show anything, and a page left behind neither points nor asks on another board', async (t) => {
  const w = await boot(t);
  await w.start();
  const mira = await w.enter(MIRA);
  for (const path of ['hand', 'point', 'wish', 'do', 'write'])
    assert.equal((await mira.post(path, { card: 'c1', show: 'another' })).status, 409, path);
  assert.equal((await mira.get('live?show=another')).status, 409);
  w.owners.delete(E);
  assert.equal(await mira.open(), 401);
  w.friends.tick();
  assert.deepEqual(w.friends.stays.shared(MIRA)[0].ready, false);
  w.owners.add(E);
  assert.equal(await mira.open(), 200, 'and goes on when they may again');
});

test('an address isn’t kept after somebody is taken off or it ends, unless they wrote in a note', async (t) => {
  const w = await boot(t),
    kept = () =>
      w.db
        .prepare('SELECT address FROM desk_friends ORDER BY address')
        .all()
        .map((r) => r.address);
  await w.start({ people: [MIRA, NOA] });
  const mira = await w.enter(MIRA),
    noa = await w.enter(NOA);
  await mira.do({ do: 'set', card: mira.id('Dial'), value: 0.6 });
  await noa.do({ do: 'add', card: P, app: 'slider', x: 500, y: 0, w: 264, h: 120 });
  w.friends.tick();
  assert.deepEqual(kept(), [MIRA, NOA]);
  w.friends.stays.change(E, w.share().id, { do: 'off', person: NOA });
  w.clock.at += 1000;
  w.friends.tick();
  assert.deepEqual(kept(), [MIRA]);
  await w.restart();
  assert.equal(w.share().cards.length, 4, 'what they added stays on the board');
  const card = (await w.enter(MIRA)).id('Day 1'),
    again = await w.enter(MIRA),
    pen = await again.post('write', { do: 'take', card }),
    { note } = pen;
  assert.equal(pen.status, 200, JSON.stringify(pen));
  assert.ok(note || pen.pen);
  w.friends.stays.change(E, w.share().id, { do: 'end' });
  assert.deepEqual(kept(), [], 'taking the pen isn’t writing');
});

test('no AI reads a card’s older content while its board stays shared, nor later what is from before that ended', async (t) => {
  const w = await boot(t),
    { card, artifact } = w.lamp;
  let n = 0;
  const save = (at) =>
      w.db
        .prepare(
          'INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        )
        .run(E, card, ++n, at, at, 'you', artifact, 1, `h${n}`, 2, Buffer.from('{}')),
    yes = (upTo) =>
      w.db
        .prepare('INSERT OR REPLACE INTO desk_histories (email, card, conn, made, up_to, at) VALUES (?,?,?,?,?,?)')
        .run(E, card, CHAT, artifact, upTo, upTo),
    stands = () => w.histories.stands(E, CHAT, card);
  save(Date.now() - 3600_000);
  yes(Date.now());
  assert.equal(stands().saves.length, 1);
  await w.start();
  const shut = () => w.db.prepare('SELECT shut FROM desk_reopened WHERE email = ? AND card = ?').get(E, card)?.shut;
  assert.equal(shut(), 1, 'as it begins, before anybody asks');
  assert.match(stands().no, /shared/);
  // After a restart, and paused, since its owner is away.
  await w.restart();
  assert.match(stands().no, /shared/);
  w.clock.at += 31 * DAY;
  w.friends.tick();
  assert.match(stands().no, /shared/);
  w.friends.stays.change(E, w.share().id, { do: 'end' });
  assert.equal(shut(), 0, 'as it ends, before anybody asks');
  assert.deepEqual(stands(), { may: false, saves: [], newer: [] }, 'the yes from before doesn’t count');
  yes(Date.now() + 1000);
  assert.deepEqual(stands().saves, [], 'and a new one covers nothing from before the end');
  save(Date.now() + 500);
  assert.equal(stands().saves.length, 1);
});

test('a live show and a board that stays shared both count as boards that friends may see', async (t) => {
  const w = await boot(t);
  await w.start();
  assert.deepEqual(w.friends.shownBoards(E), [w.id]);
  await w.start({ stays: false });
  assert.deepEqual(w.friends.shownBoards(E), [w.id, w.id]);
  w.friends.stays.change(E, w.share().id, { do: 'end' });
  assert.deepEqual(w.friends.shownBoards(E), [w.id], 'the show goes on');
});
