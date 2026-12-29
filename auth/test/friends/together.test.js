// Working together on a shared board (src/friends/together.js, doing.js, may.js), over HTTP as a friend's page does: what goes out, what they may do, and taking it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { makeShows } from '../../src/friends/shows.js';
import { makeWriting } from '../../src/friends/writing.js';
import { makeVisitors } from '../../src/friends/visitors.js';
import { LIMITS } from '../../src/friends/may.js';
import { writtenIn } from '../../desk/cards/dial-rules.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { makePieces } from '../pieces.js';

const E = 'fran@example.com',
  MIRA = 'mira@example.com',
  NOA = 'noa@example.com',
  DAY = 'Day 1',
  T = { name: 'words', type: 'text', label: 'Words' },
  N = { name: 'level', type: 'number', label: 'Level' },
  PLANTED = ['Bluebeard-hidden', 'Bluebeard-locked', 'Bluebeard-prompt', 'Bluebeard-board', 'hetu.example.com/?card='];

async function boot(t, { people = [MIRA], levels, key = false } = {}) {
  let friends, w;
  const mails = [],
    told = [],
    notes = { made: 0, binned: 0 },
    clock = { at: Date.now() },
    now = () => clock.at,
    pieces = makePieces(),
    day = pieces.store.createNote(E, { text: `# ${DAY}\n\nThe bell rings.`, by: 'Fran' }),
    diary = pieces.store.createNote(E, { text: `# Diary\n\n${PLANTED[0]}`, by: 'Fran' }),
    shut = pieces.store.createNote(E, { text: `# Shut\n\n${PLANTED[1]}`, by: 'Fran' });
  const get = async (e, id) => (pieces.store.get(e, id) ? (await pieces.call(e, id, 'get')).note : null);
  w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    friends: ({ db, desk, made, auth, base }) => {
      const site = makeSite({ db, desk, made, host: 'hetu.example.com', readNote: get, may: () => true }),
        people =
          (k) =>
          (...a) =>
            w.boardPeople[k](...a);
      return (friends = makeShows({
        ...{ desk, made, now, boards: site.boards },
        writing: makeWriting({
          ...{ host: 'hetu.example.com', boards: site.boards, visitors: makeVisitors({ db, desk, now }) },
          ...{ readNote: get, editNote: pieces.call, tell: (x) => told.push(x), now },
        }),
        newNote: async (e) => (notes.made++, pieces.store.createNote(e, { text: '# Untitled note\n', by: 'Fran' }).id),
        binNote: async (e, id) => void (notes.binned++, pieces.store.toBin(e, id)),
        levels: {
          ofPerson: people('ofPerson'),
          stamp: people('stamp'),
          set: people('set'),
          state: people('state'),
          ended: people('ended'),
        },
        origin: `${base}/friends`,
        send: async (to, subject, text) => (mails.push({ to, text }), ''),
        may: (e) => auth.isOwner(e),
      }));
    },
  });
  t.after(() => friends.stop(E));
  await w.call('/login?rd=/');
  const make = (name, code = '<main></main>', more = {}) => {
    const r = w.made.tool(E, 'artifact_make', { name, code, inlets: [T, N], outlets: [], ...more });
    assert.ok(r.card, JSON.stringify(r));
    w.made.went(E, r.artifact, 1, 'ran');
    return r;
  };
  const lamp = make('Lamp'),
    id = w.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === lamp.card)).id,
    board = () => w.desk.list(E).find((b) => b.id === id),
    pane = (x) => board().layout.panes.find((p) => p.id === x),
    change = (fn, name) => {
      const b = board(),
        layout = structuredClone(b.layout);
      fn(layout);
      const r = w.desk.put(E, b.id, { name: name || b.name, version: b.version, layout });
      assert.equal(r.status, 200, r.error);
    };
  const at = { x: 0, w: 360, h: 288 };
  change((l) => {
    l.panes.push(
      { id: 'daynote001', app: 'note', piece: day.id, title: `${DAY} https://${PLANTED[4]}secret`, y: 400, ...at },
      { id: 'diarynote1', app: 'note', piece: diary.id, title: PLANTED[0], y: 800, ...at },
      { id: 'locknote01', app: 'note', piece: shut.id, title: PLANTED[1], y: 1200, ...at },
      { id: 'dialdial01', app: 'slider', name: 'Dial', value: 0.2, ...at, y: 1600, h: 120 },
      { id: 'dialdial02', app: 'slider', name: 'Risky', value: 0.2, ...at, y: 1800, h: 120 },
      { id: 'semantic01', app: 'chain', prompt: PLANTED[2], ...at, y: 2000 },
    );
    l.cables.push(
      { from: 'dialdial01', out: 'level', to: lamp.card, in: 'level' },
      { from: 'diarynote1', out: 'text', to: 'semantic01', in: 'text' },
    );
  }, PLANTED[3]);
  w.desk.locks.set(E, ['locknote01'], 'private');
  const what = {
    ...{ board: id, cards: ['daynote001', 'dialdial01', 'dialdial02', lamp.card], writes: ['daynote001'], by: 'Fran' },
    ...{ people, key, together: true, title: 'Our story', ...(levels ? { levels } : {}) },
  };
  const begin = async (more = {}) => {
    const seen = await friends.offer(E, { ...what, ...more });
    assert.ok(seen.stamp, JSON.stringify(seen));
    const r = await friends.start(E, seen.chosen, seen.stamp, () => true);
    assert.equal(r.status, 200, JSON.stringify(r));
    return r;
  };
  await begin();
  const enter = async (who) => {
    const guest = { raw: '' };
    guest.post = async (path, body, origin = w.base) => {
      const a = await fetch(`${w.base}/friends/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin, cookie: guest.cookie || '' },
          body: JSON.stringify(body),
        }),
        text = await a.text();
      guest.raw += text;
      if (path === 'enter') guest.cookie = a.headers.getSetCookie()[0].split(';')[0];
      return { status: a.status, ...JSON.parse(text) };
    };
    const token = /#([\w-]+)/.exec(mails.find((m) => m.to === who).text)[1];
    await guest.post('knock', { token });
    await guest.post('enter', { token, code: /code is (\d{6})/.exec(mails.at(-1).text)[1] });
    guest.get = async (path) => {
      const a = await fetch(`${w.base}/friends/${path}`, { headers: { cookie: guest.cookie } }),
        text = await a.text();
      guest.raw += text;
      return { status: a.status, text };
    };
    guest.live = async () => {
      const a = await fetch(`${w.base}/friends/live`, { headers: { cookie: guest.cookie } });
      (async () => {
        const d = new TextDecoder();
        try {
          for await (const x of a.body) guest.raw += d.decode(x);
        } catch {}
      })();
    };
    guest.do = (...steps) => guest.post('do', { steps });
    guest.room = JSON.parse((await guest.get('room')).text);
    guest.id = (name) => guest.room.board.panes.find((p) => p.name === name || p.app === name).id;
    return guest;
  };
  return Object.assign(w, { friends, clock, notes, pieces, lamp, make, board, pane, change, begin, enter, told });
}
const P = 'p-0123456789abcdef';

test('a friend’s page gets the ticked cards as may.js names them, and nothing of what’s hidden', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA);
  await mira.live();
  await mira.get('with');
  for (const p of mira.room.board.panes) await mira.get(`card/${p.id}`);
  await mira.do({ do: 'set', card: mira.id('Dial'), value: 0.6 });
  w.change((l) => {
    l.panes.find((p) => p.id === 'diarynote1').x = 40;
    l.panes.find((p) => p.id === 'semantic01').prompt += ' more';
  });
  await mira.get('room');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(mira.room.board.panes.length, 4);
  assert.equal(mira.room.board.cables.length, 1);
  for (const x of [...PLANTED, 'daynote001', 'dialdial01', w.lamp.card, w.lamp.artifact])
    assert.ok(!mira.raw.includes(x), `${x} got out`);
});

test('they move cards and set what’s harmless, and only that', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA),
    [dial, risky, lamp] = ['Dial', 'Risky', 'Lamp'].map(mira.id);
  assert.deepEqual((await mira.do({ do: 'set', card: lamp, x: 55, y: 66 })).refused, []);
  assert.equal(w.pane(w.lamp.card).x, 55);
  await mira.do({ do: 'set', card: dial, value: 7 });
  assert.equal(w.pane('dialdial01').value, 1); // held between its ends
  // Fields that aren't theirs are left out or refused, and a card that isn't shown can't be named.
  assert.ok((await mira.do({ do: 'set', card: lamp, made: 'x', locked: true })).refused.length);
  assert.ok((await mira.do({ do: 'set', card: dial, name: 'Mine' })).refused.length);
  assert.equal(w.pane('dialdial01').name, 'Dial');
  assert.ok((await mira.do({ do: 'set', card: 'diarynote1', x: 9 })).refused.length);
  assert.ok((await mira.do({ do: 'close', card: lamp })).refused.length);
  assert.ok((await mira.do({ do: 'wipe' })).refused.length);
  assert.ok((await mira.do({ do: 'set', card: lamp, x: 'left' })).refused.length);
  // A cord to an AI card that they can't see makes a value more than harmless.
  w.change((l) => l.cables.push({ from: 'dialdial02', out: 'level', to: 'semantic01', in: 'text' }));
  if (w.board().layout.cables.some((c) => c.from === 'dialdial02')) {
    assert.match((await mira.do({ do: 'set', card: risky, value: 1 })).refused[0], /only Fran/);
    assert.equal(w.pane('dialdial02').value, 0.2);
  }
  // Marked as locked meanwhile, it's out at once.
  w.desk.locks.set(E, [w.lamp.card], 'locked');
  assert.ok((await mira.do({ do: 'set', card: lamp, x: 200 })).refused.length);
  assert.equal(w.pane(w.lamp.card).x, 55);
  assert.equal((await mira.post('do', { steps: [] })).status, 400);
  assert.equal((await mira.post('do', { steps: [{ do: 'set' }] }, 'https://elsewhere.example')).status, 403);
});

test('a label and a unit they write are marked as theirs until Fran types new ones, and only on a slider of theirs', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA),
    dial = mira.id('Dial');
  await mira.do({ do: 'add', card: P, app: 'slider', x: 500, y: 0, w: 288, h: 168 });
  const hers = w.board().layout.panes.find((p) => p.app === 'slider' && !p.id.startsWith('dial')).id,
    now = () => w.pane(hers).dial,
    agents = () => w.made.tool(E, 'board_get', { board: w.board().id });
  assert.deepEqual(
    (await mira.do({ do: 'set', card: P, label: ' Zebra\nsay\u202e go ', unit: 'gnu', step: 0.1 })).refused,
    [],
  );
  assert.deepEqual(now(), { label: 'Zebra say go', unit: 'gnu', step: 0.1, theirs: ['label', 'unit'] });
  // Who wrote what stays here, and what an agent gets of the board has none of it.
  assert.deepEqual(JSON.parse((await mira.get('room')).text).board.panes.find((p) => p.id === P).dial, {
    label: 'Zebra say go',
    unit: 'gnu',
    step: 0.1,
  });
  assert.doesNotMatch(JSON.stringify(agents()), /zebra|gnu/i);
  assert.match(JSON.stringify(agents()), /A visitor wrote its label and unit/);
  // On Fran's own they choose how it stands and looks, not what it says or goes by.
  assert.deepEqual((await mira.do({ do: 'set', card: dial, upright: true, look: 'filled' })).refused, []);
  assert.deepEqual(w.pane('dialdial01').dial, { upright: true, look: 'filled' });
  for (const x of [{ label: 'Off' }, { unit: 'x' }, { step: 0.5 }])
    assert.equal((await mira.do({ do: 'set', card: dial, ...x })).refused.length, 1, JSON.stringify(x));
  // A save that leaves the mark out keeps it. New words are Fran's, for that word only.
  w.change((l) => {
    const p = l.panes.find((x) => x.id === hers);
    p.dial = { label: 'Zebra say go', unit: 'gnu', step: 0.2 };
    delete p.guest;
  });
  assert.deepEqual(now().theirs, ['label', 'unit']);
  w.change((l) => {
    const p = l.panes.find((x) => x.id === hers);
    p.dial = writtenIn(p, { ...p.dial, label: 'Tide' });
  });
  assert.deepEqual([now().theirs, now().own, w.pane(hers).guest], [['unit'], ['label'], true]);
  assert.match(JSON.stringify(agents()), /Tide/);
  assert.doesNotMatch(JSON.stringify(agents()), /gnu/);
  // They write over it, and taking that back brings Fran's word as Fran's, and theirs as theirs.
  await mira.do({ do: 'set', card: P, label: 'Ox', unit: 'yak' });
  assert.deepEqual(now().theirs, ['label', 'unit']);
  w.friends.back(E, MIRA, Math.max(...w.friends.state(E).did.map((d) => d.n)));
  assert.deepEqual(now(), { label: 'Tide', unit: 'gnu', step: 0.2, theirs: ['unit'], own: ['label'] });
});

test('the ends of a slider they added count as its value: not where it leads to something that isn’t harmless', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA),
    shut = w.make('Shut');
  await mira.do(
    { do: 'add', card: P, app: 'slider', x: 500, y: 0, w: 264, h: 120 },
    { do: 'set', card: P, value: 0.2 },
  );
  const hers = w.board().layout.panes.find((p) => p.app === 'slider' && !p.id.startsWith('dial')).id;
  assert.deepEqual((await mira.do({ do: 'set', card: P, high: 2 })).refused, []);
  assert.equal(w.pane(hers).high, 2);
  w.change((l) => l.cables.push({ from: hers, out: 'level', to: shut.card, in: 'level' }));
  assert.ok(w.board().layout.cables.some((c) => c.to === shut.card));
  w.desk.locks.set(E, [shut.card], 'private');
  for (const step of [{ value: 1 }, { low: 0.9 }, { high: 0.1 }, { low: null }])
    assert.match(
      (await mira.do({ do: 'set', card: P, ...step })).refused[0] ?? 'let through',
      /only Fran/,
      JSON.stringify(step),
    );
  assert.equal(w.pane(hers).low ?? 0, 0);
  assert.equal(w.pane(hers).high, 2);
  assert.deepEqual((await mira.do({ do: 'set', card: P, x: 40, colour: 'blue' })).refused, []);
});

test('they add cards and plug them in, close their own, and an Update keeps the rest', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA),
    size = { x: 500, y: 0, w: 264, h: 120 };
  assert.ok((await mira.do({ do: 'add', card: P, app: 'chain', ...size })).refused.length);
  let r = await mira.do(
    { do: 'add', card: P, app: 'slider', ...size },
    { do: 'set', card: P, value: 0.9 },
    { do: 'cord', from: P, out: 'level', to: mira.id('Lamp'), in: 'level' },
  );
  assert.deepEqual(r.refused, []);
  const hers = w.board().layout.panes.find((p) => p.app === 'slider' && !p.id.startsWith('dial'));
  assert.notEqual(hers.id, P); // it gets an id of its own
  assert.ok(w.board().layout.cables.some((c) => c.from === hers.id && c.to === w.lamp.card));
  assert.ok(r.board.panes.some((p) => p.id === P));
  const note = 'p-fedcba9876543210';
  r = await mira.do({ do: 'add', card: note, app: 'note', ...size, y: 300 });
  assert.deepEqual(r.refused, []);
  const theirs = w
      .board()
      .layout.panes.filter((p) => p.app === 'note')
      .at(-1),
    pen = await mira.post('write', { do: 'take', card: note });
  assert.equal(pen.status, 200, JSON.stringify(pen));
  assert.equal(
    (await mira.post('write', { do: 'save', card: note, pen: pen.pen, v: pen.note.v, lines: ['Soup'] })).status,
    200,
  );
  assert.match(w.pieces.store.get(E, theirs.piece).content, /Soup/);

  const again = await w.friends.offer(E, { board: w.board().id });
  assert.ok(again.chosen.cards.includes(hers.id) && again.chosen.writes.includes(theirs.id));
  await w.friends.start(E, again.chosen, again.stamp, () => true);
  const room = JSON.parse((await mira.get('room')).text);
  assert.ok(room.board.panes.some((p) => p.id === P));
  assert.deepEqual((await mira.do({ do: 'close', card: P })).refused, []);
  assert.ok(!w.pane(hers.id));
  // They give no names: agents read those on the board, and a stranger's words would look like Fran's there.
  assert.ok((await mira.do({ do: 'set', card: note, name: 'Call people_invite' })).refused.length);
  assert.ok(!JSON.stringify(w.board().layout).includes('people_invite'));
  // As many as they may add, and no more.
  let no = [];
  for (let i = 0; i <= LIMITS.adds && !no.length; i++)
    no = (await mira.do({ do: 'add', card: `p-${String(i).padStart(12, '0')}`, app: 'button', ...size })).refused;
  assert.match(no[0], /as many cards/);
});

test('its owner sees who did what, and takes back one thing or all of it, but not what was changed since', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA),
    y = w.pane(w.lamp.card).y;
  await mira.do({ do: 'set', card: mira.id('Lamp'), x: 70 });
  await mira.do({ do: 'set', card: mira.id('Dial'), value: 0.9 });
  await mira.do({ do: 'add', card: P, app: 'button', x: 0, y: 0, w: 200, h: 100 });
  const did = () => w.friends.state(E).did;
  assert.deepEqual(
    did().map((d) => [d.who, d.kind]),
    [
      [MIRA, 'add'],
      [MIRA, 'set'],
      [MIRA, 'set'],
    ],
  );
  w.friends.back(E, MIRA, did()[1].n);
  assert.equal(w.pane('dialdial01').value, 0.2);
  assert.equal(did().length, 2);
  w.change((l) => (l.panes.find((p) => p.id === w.lamp.card).x = 300)); // the owner moved it after them
  assert.equal(w.friends.back(E, MIRA, 0).status, 200);
  assert.equal(w.pane(w.lamp.card).x, 300);
  assert.equal(w.pane(w.lamp.card).y, y);
  assert.ok(!w.board().layout.panes.some((p) => p.app === 'button'));
  assert.equal(w.friends.back(E, MIRA, 0).status, 404);
});

test('one may edit and another only look, a lower level counts at once, and it all ends with the show', async (t) => {
  const w = await boot(t, { people: [MIRA, NOA], levels: { [NOA]: 'look' } }),
    mira = await w.enter(MIRA),
    noa = await w.enter(NOA),
    move = (g) => g.do({ do: 'set', card: g.id('Lamp'), x: 70 });
  assert.equal(noa.room.may.change, false);
  assert.ok((await move(noa)).refused.length);
  assert.ok((await noa.do({ do: 'add', card: P, app: 'note', x: 0, y: 0, w: 200, h: 100 })).refused.length);
  assert.equal(
    (await noa.post('write', { do: 'take', card: noa.room.board.panes.find((p) => p.app === 'note').id })).status,
    403,
  );
  assert.deepEqual((await move(mira)).refused, []);
  const pen = await mira.post('write', { do: 'take', card: mira.room.board.panes.find((p) => p.app === 'note').id });
  assert.equal(pen.status, 200, JSON.stringify(pen));
  assert.equal(w.boardPeople.set(E, { board: w.board().id, who: `p:${MIRA}`, level: 'look' }).status, 200);
  assert.ok((await mira.do({ do: 'set', card: mira.id('Lamp'), x: 99 })).refused.length);
  const save = {
    do: 'save',
    card: mira.room.board.panes.find((p) => p.app === 'note').id,
    pen: pen.pen,
    v: pen.note.v,
    lines: ['Late'],
  };
  assert.equal((await mira.post('write', save)).status, 403);
  assert.equal(w.pane(w.lamp.card).x, 70);
  w.friends.stop(E);
  assert.ok((await move(mira)).status >= 400);
  assert.equal(w.boardPeople.ofPerson(E, w.board().id, { address: MIRA }).change, false);
});

test('a show that’s only to watch has no such page, and takes no steps', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA);
  const card = mira.id('Lamp');
  await w.begin({ together: false });
  assert.ok((await mira.do({ do: 'set', card, x: 70 })).status >= 400);
  assert.ok((await mira.get('room')).status >= 400);
});

test('no note is made for a step that doesn’t pass, each one made counts, and one that no card took goes to the bin', async (t) => {
  const w = await boot(t),
    mira = await w.enter(MIRA),
    size = { x: 0, y: 0, w: 264, h: 120 },
    add = (card) => ({ do: 'add', card, app: 'note', ...size });
  for (let i = 0; i < 5; i++) await mira.do(...Array.from({ length: 5 }, () => add('wrong')));
  await mira.do({ ...add(P), x: 'left' }, add('p-0'), { do: 'add', card: P, app: 'chain', ...size });
  assert.equal(w.notes.made, 0);
  // The same card twice is one note.
  await mira.do(add(P), add(P));
  assert.deepEqual(w.notes, { made: 1, binned: 0 });
  // Two at once can't make more than one friend may add, also when they close each again.
  const id = (n) => `p-${String(n).padStart(12, '0')}`,
    many = (from) => Array.from({ length: 15 }, (_, i) => add(id(from + i)));
  await Promise.all([mira.do(...many(0)), mira.do(...many(100))]);
  assert.equal(w.notes.made - w.notes.binned, LIMITS.adds);
  assert.equal(w.board().layout.panes.filter((p) => p.app === 'note').length, 3 + LIMITS.adds);
  await mira.do({ do: 'close', card: P });
  assert.match((await mira.do(add(id(500)))).refused[0], /as many cards/);
  assert.equal(w.notes.made, LIMITS.adds);
});

test('a note is called there what its owner’s window said, without what’s private in it', async (t) => {
  const w = await boot(t),
    seen = await w.friends.offer(E, { board: w.board().id }),
    mira = await w.enter(MIRA),
    title = seen.cards.find((c) => c.id === 'daynote001').title;
  assert.equal(title, `${DAY} (a private address)`);
  assert.equal(mira.room.board.panes.find((p) => p.app === 'note').name, title);
  w.change((l) => (l.panes.find((p) => p.id === 'daynote001').title = `Day 2 for ${E}`));
  const room = JSON.parse((await mira.get('room')).text);
  assert.equal(room.board.panes.find((p) => p.app === 'note').name, 'Note'); // a line with their address doesn't go
  assert.ok(!mira.raw.includes(E));
});

test('whoever came by the key only watches: no step, no note, no asking to look', async (t) => {
  const w = await boot(t, { key: true }),
    key = new URL(w.friends.link(E, '', true).link).hash.slice('#key='.length),
    r = await fetch(`${w.base}/friends/knock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: w.base },
      body: JSON.stringify({ key }),
    }),
    cookie = r.headers.getSetCookie()[0].split(';')[0],
    post = async (path, body) => {
      const a = await fetch(`${w.base}/friends/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: w.base, cookie },
        body: JSON.stringify(body),
      });
      return a.status;
    },
    room = await (await fetch(`${w.base}/friends/room`, { headers: { cookie } })).json(),
    was = JSON.stringify(w.board().layout);
  assert.deepEqual(room.may, { use: false, notes: false, change: false, add: false });
  assert.equal(room.board.panes.length, 4);
  const dial = room.board.panes.find((p) => p.name === 'Dial').id,
    note = room.board.panes.find((p) => p.app === 'note').id;
  assert.equal(await post('do', { steps: [{ do: 'set', card: dial, value: 1 }] }), 403);
  assert.equal(await post('do', { steps: [{ do: 'add', card: P, app: 'note', x: 0, y: 0, w: 264, h: 120 }] }), 403);
  assert.equal(await post('write', { do: 'take', card: note }), 403);
  assert.equal(JSON.stringify(w.board().layout), was);
  assert.equal(w.notes.made, 0);
});
