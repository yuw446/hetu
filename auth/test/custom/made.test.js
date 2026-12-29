import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { keepLook } from '../../desk/boards/layout.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeMade, framePage, MAX_CODE, MAX_KEPT } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { madePorts, portsOf, refusal, texts, nextInLine, setOff } from '../../desk/cords/patch.js';
import { merge } from '../../desk/boards/merge.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40);
const boot = () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db });
  return { db, desk, made: makeMade({ db, desk }) };
};
const T = (name, type = 'text') => ({ name, type });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
const layoutOf = (desk) => desk.list(E)[0].layout;

test('ports: names, types and how many are checked', () => {
  assert.deepEqual(madePorts([T('words'), { ...T('speed', 'number'), label: ' Speed ' }], 'in').ports, [
    { name: 'words', type: 'text', label: 'words' },
    { name: 'speed', type: 'number', label: 'Speed', single: true },
  ]);
  assert.deepEqual(madePorts(undefined, 'in').ports, []);
  assert.match(madePorts([T('Bad Name')], 'in').problem, /can’t be a port’s name/);
  assert.match(madePorts([T('a'), T('a')], 'in').problem, /Two ports/);
  assert.match(madePorts([T('a', 'smell')], 'in').problem, /needs a type/);
  assert.match(madePorts([T('a', 'sound')], 'in').problem, /always called "sound"/);
  assert.equal(madePorts([T('sound', 'sound')], 'out').problem, undefined);
  assert.match(madePorts([T('picture', 'video')], 'in').problem, /always called "video"/);
  assert.match(madePorts([T('video')], 'in').problem, /always called "video"/);
  assert.match(
    madePorts(
      Array.from({ length: 6 }, (_, i) => T(`p${i}`)),
      'out',
    ).problem,
    /at most 5/,
  );
});

test('an artifact is made, put on a board and plugged in, in one step', () => {
  const { made, desk } = boot();
  const slider = made.tool(E, 'board_add_card', { kind: 'slider', amount: 0.2 });
  assert.equal(slider.status, 200, slider.message);
  const r = made.tool(E, 'artifact_make', {
    name: 'Dial',
    about: 'Shows a number',
    code: '<p>hi</p>',
    inlets: [T('level', 'number')],
    outlets: [T('words')],
    cords: [cord(slider.card, 'level', 'this', 'level')],
  });
  assert.equal(r.status, 200, r.message);
  const l = layoutOf(desk),
    p = l.panes.find((x) => x.id === r.card);
  assert.equal(p.made, r.artifact);
  assert.equal(p.title, 'Dial');
  assert.deepEqual(l.cables, [cord(slider.card, 'level', r.card, 'level')]);
  const [a, b] = l.panes;
  assert.ok(
    a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
    'cards don’t land on each other',
  );
  const got = made.tool(E, 'board_get', {});
  assert.deepEqual(got.board.cards.find((c) => c.id === r.card).inlets, [
    { name: 'level', type: 'number', label: 'level', takes: 'one' },
  ]);
  assert.deepEqual(made.stamps(E), { [r.artifact]: 1 });
});

test('agents choose icons and colours: for one card, or for an artifact and the cards without their own', () => {
  const { made, desk } = boot(),
    pane = (id) => layoutOf(desk).panes.find((p) => p.id === id);
  const mic = made.tool(E, 'board_add_card', { kind: 'mic', icon: 'star' }).card;
  assert.equal(pane(mic).icon, 'star');
  assert.equal(made.tool(E, 'board_card_look', { card: mic, colour: 'teal' }).status, 200);
  assert.deepEqual([pane(mic).icon, pane(mic).colour], ['star', 'teal']);
  assert.equal(made.tool(E, 'board_card_look', { card: mic, icon: 'default' }).icon, 'default');
  assert.deepEqual([pane(mic).icon, pane(mic).colour], [undefined, 'teal']);
  assert.match(made.tool(E, 'board_card_look', { card: mic, icon: 'unicorn' }).message, /one of: board, .*rocket/);
  assert.match(made.tool(E, 'board_card_look', { card: mic, colour: '#f00' }).message, /one of: red/);
  assert.match(made.tool(E, 'board_card_look', { card: mic }).message, /Give an icon/);
  assert.equal(made.tool(E, 'board_look', { icon: 'star', colour: 'violet' }).status, 200);
  assert.deepEqual(
    [layoutOf(desk).icon, layoutOf(desk).colour, pane(mic).colour],
    ['star', 'violet', 'teal'],
    'a board has a look of its own',
  );
  assert.equal(made.tool(E, 'board_look', { icon: 'default' }).colour, 'violet');
  assert.deepEqual([layoutOf(desk).icon, made.tool(E, 'board_get', {}).boards[0].colour], [undefined, 'violet']);
  assert.match(made.tool(E, 'board_look', { colour: 'black' }).message, /one of: red/);
  const a = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Beat',
    code: 'x',
    icon: 'music',
    colour: 'pink',
  });
  assert.deepEqual([made.list(E)[0].icon, made.list(E)[0].colour, pane(a.card).icon], ['music', 'pink', undefined]);
  made.tool(E, 'artifact_update', { artifact: a.artifact, colour: 'default' });
  assert.deepEqual([made.list(E)[0].icon, made.list(E)[0].colour], ['music', undefined]);
});

test('a cord that can’t be plugged in leaves nothing behind, and says which ports there are', () => {
  const { made, desk } = boot();
  const cam = made.tool(E, 'board_add_card', { kind: 'webcam' });
  const r = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'X',
    code: 'x',
    inlets: [T('words')],
    cords: [cord(cam.card, 'video', 'this', 'words')],
  });
  assert.equal(r.status, 400);
  assert.match(r.message, /takes text, not video.*Outlets of .*video \(video\).*words \(text\)/);
  assert.deepEqual(made.list(E), []);
  assert.equal(layoutOf(desk).panes.length, 1);
  for (const [args, why] of [
    [{ code: 'x' }, /name is needed/],
    [{ name: 'X' }, /code is needed/],
    [{ name: 'X', code: 'x'.repeat(MAX_CODE + 1) }, /at most/],
    [{ name: 'X', code: 'x', board: 'Nowhere' }, /no board called "Nowhere".*Desk/],
  ])
    assert.match(made.tool(E, 'artifact_make', args).message, why);
  assert.equal(made.tool(E, 'toString', {}).status, 404);
});

test('an update is a new version on every board; cords to ports that went are unplugged; versions come back', () => {
  const { made, desk } = boot();
  const a = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'One',
    code: 'v1',
    outlets: [T('words'), T('level', 'number')],
  });
  const b = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Two',
    code: 'x',
    inlets: [T('words'), T('level', 'number')],
    cords: [cord(a.card, 'words', 'this', 'words'), cord(a.card, 'level', 'this', 'level')],
  });
  assert.equal(b.status, 200, b.message);
  made.keep(E, a.card, { problem: 'TypeError' });
  const r = made.tool(E, 'artifact_update', {
    artifact: a.artifact,
    from_version: made.get(E, a.artifact).version,
    name: 'Uno',
    code: 'v2',
    outlets: [T('words'), T('level')],
  });
  assert.equal(r.version, 2);
  assert.deepEqual(
    r.unplugged,
    [cord(a.card, 'level', b.card, 'level')],
    'level gives text now, so its cord to a number goes',
  );
  assert.equal(layoutOf(desk).panes.find((p) => p.id === a.card).title, 'Uno');
  assert.equal(made.card(E, a.card).problem, '', 'the old version’s problem isn’t the new one’s');
  assert.equal(made.get(E, a.artifact, 1).code, 'v1');
  const back = made.tool(E, 'artifact_update', {
    artifact: a.artifact,
    from_version: made.get(E, a.artifact).version,
    restore_version: 1,
  });
  assert.equal(back.version, 3);
  assert.equal(made.get(E, a.artifact).code, 'v1');
  assert.equal(made.get(E, a.artifact).ports.out[1].type, 'number');
  assert.deepEqual(
    made.tool(E, 'artifact_get', { artifact: a.artifact }).versions.map((v) => v.version),
    [3, 2, 1],
  );
});

test('sockets of another type can’t leave a circle behind that nobody could plug in', () => {
  const { made, desk } = boot(),
    both = (type) => ({ inlets: [T('hand', type)], outlets: [T('hand', type)] });
  const a = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Echo', code: 'v1', ...both('touch') }),
    b = made.tool(E, 'board_add_card', { artifact: a.artifact });
  const round = [cord(a.card, 'hand', b.card, 'hand'), cord(b.card, 'hand', a.card, 'hand')];
  assert.equal(made.tool(E, 'board_cords', { plug: round }).status, 200, 'touch may go round');
  const to = (type) =>
    made.tool(E, 'artifact_update', {
      artifact: a.artifact,
      from_version: made.get(E, a.artifact).version,
      ...both(type),
    });
  assert.deepEqual(to('light').unplugged || [], [], 'and so may light');
  assert.deepEqual(to('trigger').unplugged, [round[1]], 'a trigger may not');
  assert.deepEqual(layoutOf(desk).cables, [round[0]]);
});

test('an agent can plug, unplug and take off its own cards, but closes nothing of Fran’s', () => {
  const { made, desk } = boot();
  const w = made.tool(E, 'board_add_card', { kind: 'wave' }),
    f = made.tool(E, 'board_add_card', { kind: 'filter', filter: 'glow' });
  const c = cord(w.card, 'level', f.card, 'amount');
  assert.equal(made.tool(E, 'board_cords', { plug: [c] }).status, 200);
  assert.match(made.tool(E, 'board_cords', { plug: [c] }).message, /already connected/);
  assert.equal(made.tool(E, 'board_cords', { unplug: [c] }).cords.length, 0);
  assert.match(made.tool(E, 'board_remove_card', { card: w.card }).message, /Only an artifact/);
  assert.match(made.tool(E, 'board_add_card', { kind: 'filter', filter: 'nope' }).message, /filter is one of/);
  for (const kind of ['ai', 'timer', 'arrival', 'spot', 'invento', 'made', 'constructor'])
    assert.equal(made.tool(E, 'board_add_card', { kind }).status, 400, kind);
  const a = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'X', code: 'x' });
  assert.equal(made.tool(E, 'board_remove_card', { card: a.card }).status, 200);
  assert.equal(layoutOf(desk).panes.length, 2);
  assert.equal(made.list(E).length, 1, 'the artifact is kept');
});

test('what a card keeps is checked and has a limit', () => {
  const { made } = boot();
  assert.equal(made.keep(E, 'p-1', { state: '{"n":1}' }).status, 200);
  assert.equal(made.keep(E, 'p-1', { out: { name: 'words', text: 'hello' } }).status, 200);
  assert.deepEqual(made.card(E, 'p-1'), { state: { n: 1 }, outs: { words: 'hello' }, problem: '' });
  assert.equal(made.outsOf(E, 'p-1').words, 'hello');
  assert.equal(made.keep(E, 'p-1', { state: 'not json' }).status, 400);
  assert.equal(made.keep(E, 'p-1', { state: JSON.stringify('x'.repeat(MAX_KEPT)) }).status, 400);
  assert.equal(made.keep(E, 'p-1', { out: { name: '__proto__', text: 'x' } }).status, 400);
  assert.equal(made.keep(E, '../x', { state: '1' }).status, 400);
  assert.deepEqual(made.card('else@example.com', 'p-1').outs, {}, 'another person sees none of it');
});

test('a stored custom card keeps its ports, and only good ones', () => {
  const p = {
    id: 'p-1',
    app: 'made',
    made: 'abc123',
    title: 'X',
    x: 0,
    y: 0,
    w: 360,
    h: 288,
    ports: { in: [T('words')], out: [T('Bad!')] },
  };
  const [m] = migrate({ panes: [p] }).panes;
  assert.deepEqual(m.ports, { in: [{ name: 'words', type: 'text', label: 'words' }], out: [] });
  assert.equal(migrate({ panes: [{ ...p, made: '../../x' }] }).panes[0].made, undefined);
  assert.equal(portsOf(m).in[0].name, 'words');
});

test('text goes to each inlet by itself, and a custom card gives out only its own', () => {
  const m = (id, ins, outs) => ({
      id,
      app: 'made',
      x: 0,
      y: 0,
      ports: { in: madePorts(ins, 'in').ports, out: madePorts(outs, 'out').ports },
    }),
    note = (id, x) => ({ id, app: 'note', piece: `piece${id}`, x, y: 0 });
  const layout = {
    panes: [note('a', 0), note('b', 1), m('m', [T('one'), T('two')], [T('up'), T('low')]), note('c', 3)],
    cables: [
      cord('a', 'text', 'm', 'one'),
      cord('b', 'text', 'm', 'two'),
      cord('m', 'up', 'c', 'text'),
      cord('m', 'low', 'c', 'text'),
    ],
  };
  const into = texts(layout, (p, outlet) => (p.app === 'made' ? `m:${outlet}` : p.id));
  assert.deepEqual(into('m', 'one'), [{ id: 'a', text: 'a' }]);
  assert.deepEqual(into('m', 'two'), [{ id: 'b', text: 'b' }]);
  assert.deepEqual(
    into('c', 'text').map((x) => x.text),
    ['m:up', 'm:low'],
    'both cords from one card',
  );
  assert.match(refusal(layout, cord('c', 'text', 'm', 'one')), /loop/);
});

test('a custom card sets off a Claude card only by its trigger, and Claude reads what it gave out', async () => {
  const { db, desk, made } = boot();
  const asked = [];
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    readNote: async () => null,
    outsOf: made.outsOf,
    fetchImpl: async (_, o) => {
      asked.push(JSON.parse(o.body).messages[0].content);
      return new Response(
        [
          { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
        ]
          .map((e) => `data: ${JSON.stringify(e)}\n\n`)
          .join(''),
      );
    },
  });
  const a = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Counter',
    code: 'x',
    inlets: [T('words')],
    outlets: [T('words'), T('done', 'trigger'), T('other', 'trigger')],
  });
  desk.change(E, 'desk', (l) => {
    l.panes.push(
      { id: 'c1', app: 'ai', x: 0, y: 900, w: 360, h: 360 },
      { id: 'c2', app: 'ai', x: 0, y: 1400, w: 360, h: 360 },
    );
    l.cables.push(
      cord('c1', 'text', a.card, 'words'),
      cord(a.card, 'words', 'c2', 'text'),
      cord(a.card, 'done', 'c2', 'run'),
    );
  });
  const l = layoutOf(desk);
  assert.deepEqual(nextInLine(l, 'c1'), [], 'a chain waits for the custom card to say it’s done');
  assert.deepEqual(setOff(l, a.card, 'done'), ['c2']);
  assert.deepEqual(setOff(l, a.card, 'other'), []);
  ai.save(E, 'c2', { ask: 'Say it back' });
  made.keep(E, a.card, { out: { name: 'words', text: 'seven' } });
  assert.equal(ai.run(E, 'desk', a.card, 'you', undefined, null, 'other').status, 400);
  assert.equal(ai.run(E, 'desk', a.card, 'you', undefined, null, 'done').status, 200);
  for (let i = 0; i < 200 && ai.state(E, 'desk').cards.some((c) => c.state !== 'idle'); i++)
    await new Promise((r) => setTimeout(r, 2));
  assert.equal(asked.length, 1);
  assert.match(asked[0], /<incoming from="Counter">\nseven/);
});

test('merging keeps both what changed here and what changed elsewhere', () => {
  const p = (id, more = {}) => ({ id, app: 'note', x: 0, y: 0, ...more }),
    c = (a, b) => cord(a, 'text', b, 'text');
  const base = { camera: { x: 0 }, panes: [p('a'), p('b'), p('c')], deck: ['a', 'b', 'c'], cables: [c('a', 'b')] };
  const mine = {
    camera: { x: 5 },
    panes: [p('b'), p('a', { x: 24 }), p('mine')],
    deck: ['a', 'b', 'mine'],
    cables: [c('a', 'b'), c('a', 'mine')],
  };
  const theirs = {
    camera: { x: 9 },
    panes: [p('a', { title: 'T', x: 48 }), p('c'), p('new')],
    deck: ['a', 'c', 'new'],
    cables: [c('a', 'new')],
  };
  const m = merge(base, mine, theirs);
  assert.deepEqual(
    m.panes.map((x) => x.id),
    ['a', 'mine', 'new'],
    'b closed there, c closed here',
  );
  assert.deepEqual(m.panes[0], { id: 'a', app: 'note', x: 24, y: 0, title: 'T' }, 'moved here, renamed there');
  assert.deepEqual(m.cables, [c('a', 'mine'), c('a', 'new')]);
  assert.deepEqual(m.deck, ['a', 'mine', 'new']);
  assert.equal(m.camera.x, 5);
});

test('closing a version that was only looked at forgets it, and never what another window wrote or an agent’s change', async () => {
  const { made } = boot(),
    id = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'X', code: 'one', place: false }).artifact;
  made.tool(E, 'artifact_update', { artifact: id, code: 'two', from_version: 1 });
  const look = async () => {
    const s = made.edit(E, id);
    return (await made.draft(E, id, { rev: s.draft.rev, code: 'one', from: 1 })).draft.rev;
  };
  const alone = await look();
  assert.deepEqual([made.dropLook(E, id, alone, 1).status, made.edit(E, id).draft.code], [200, 'two']);
  // A looks, B opens it and writes, A closes.
  const a = await look(),
    b = made.edit(E, id).draft.rev,
    wrote = await made.draft(E, id, { rev: b, code: 'mine' });
  assert.equal(wrote.status, 200);
  for (const rev of [a, wrote.draft.rev]) {
    const r = made.dropLook(E, id, rev, 1);
    assert.deepEqual([r.status, r.waits], [409, undefined]);
  }
  assert.equal(made.edit(E, id).draft.code, 'mine');
  assert.equal((await made.draft(E, id, { rev: wrote.draft.rev, code: 'mine too' })).status, 200, 'and B writes on');
  made.dropDraft(E, id);
  // An agent's change that came just before.
  const c = await look(),
    offered = made.tool(E, 'artifact_update', { artifact: id, code: 'three', from_version: 2 });
  assert.ok(!offered.error, JSON.stringify(offered));
  const r = made.dropLook(E, id, c, 1);
  assert.deepEqual([r.status, r.waits], [409, true]);
  assert.ok(made.edit(E, id).offer);
  assert.equal(made.dropLook(E, 'nope', 1, 1).status, 409);
  assert.equal(made.dropLook('other@example.com', id, c, 1).status, 409);
});

test('two windows on one code: neither writes over the other, and only opening it changes nothing', async () => {
  const { made } = boot(),
    id = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'X', code: 'one', place: false }).artifact,
    look = async () => (await made.draft(E, id, {})).draft.rev;
  const a = made.edit(E, id).draft.rev,
    b = made.edit(E, id).draft.rev;
  assert.equal(b, a, 'the same text');
  const wrote = await made.draft(E, id, { rev: b, code: 'B wrote' });
  assert.notEqual(await look(), a, 'A’s look tells that the text is another');
  assert.equal((await made.draft(E, id, { rev: a, code: 'A types' })).status, 409);
  assert.equal((await made.save(E, id, { rev: a, code: 'A types' })).status, 409);
  assert.equal(made.dropDraft(E, id, a).status, 409);
  assert.equal(made.edit(E, id).draft.code, 'B wrote');
  // B undoes it, closes, opens it again and writes: A's rev from before is never used again.
  assert.equal(made.dropDraft(E, id, wrote.draft.rev).draft.code, 'one');
  await made.draft(E, id, { closed: true });
  const again = await made.draft(E, id, { rev: made.edit(E, id).draft.rev, code: 'B again' });
  assert.ok(![a, wrote.draft.rev].includes(again.draft.rev));
  for (const rev of [a, wrote.draft.rev]) assert.equal((await made.draft(E, id, { rev, code: 'A types' })).status, 409);
  assert.equal(made.edit(E, id).draft.code, 'B again');
});

test('the desk hears which versions are gone, so a chat doesn’t lead to them', () => {
  const { made } = boot(),
    a = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'X', code: '0', place: false }),
    // A version that's saved. Tries go another way (made-tries.test.js).
    next = (n) => {
      made.tool(E, 'artifact_update', { artifact: a.artifact, code: String(n), from_version: n });
      assert.equal(made.saving.save(E, a.artifact, n + 1).status, 200);
    };
  for (let n = 1; n < 50; n++) next(n);
  assert.deepEqual(made.oldest(E), {}, 'all fifty are kept');
  next(50);
  made.tool(E, 'artifact_update', { artifact: a.artifact, code: '51', from_version: 51 });
  assert.deepEqual(made.oldest(E), { [a.artifact]: 2 });
  assert.equal(made.get(E, a.artifact, 1), null);
  assert.ok(made.get(E, a.artifact, 2));
  assert.deepEqual(made.oldest('other@example.com'), {});
});

test('a card’s page is sealed, and only its owner can open it', async (t) => {
  const env = { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E };
  const w = await bootAuth(t, { env, adminToken: ADMIN });
  const admin = (tool, args, headers = {}) =>
    fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ tool, args }),
    });
  const a = await (
    await admin('artifact_make', { about: 'A card to test with', name: 'X', code: '<b>mine</b>' })
  ).json();
  assert.ok(a.artifact, JSON.stringify(a));
  assert.equal((await admin('artifact_list', {}, { authorization: 'Bearer nope' })).status, 401);
  assert.equal((await admin('artifact_list', {}, { 'x-forwarded-for': '1.2.3.4' })).status, 401, 'never from outside');
  const at = `/desk/made/${a.artifact}/1`;
  assert.equal((await w.call(at)).status, 401);
  await w.call('/login?rd=/');
  const r = await w.call(at),
    csp = r.headers.get('content-security-policy');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /window\.hetu[\s\S]*<b>mine<\/b>/);
  assert.match(csp, /^sandbox allow-scripts allow-forms; default-src 'none'/);
  assert.doesNotMatch(csp, /allow-same-origin|https:|connect-src 'self'/);
  assert.equal((await w.call(`/desk/made/${a.artifact}/2`)).status, 404);
  const state = await (await w.call('/desk/api/state')).json();
  assert.equal(state.made[0].name, 'X');
  assert.equal(state.made[0].code, undefined);
  const changes = await (await w.call('/desk/api/changes')).json();
  assert.deepEqual(changes, {
    boards: state.boards.map((b) => ({ id: b.id, version: b.version })),
    shut: ['system'],
    trusts: [],
    made: { [a.artifact]: 1 },
    newer: { on: false, done: [] },
    offered: [],
    howtos: {},
    pick: true,
    sensitive: { cards: [], locked: [], closed: [], open: {} },
  });
  // The code editor: from the desk only, compressed, and what it tries is never kept by the browser.
  const edit = `/desk/api/made/${a.artifact}/edit`,
    open = await (await w.call(edit)).json(),
    send = (headers) =>
      w.call(edit, {
        method: 'PUT',
        headers,
        raw: gzipSync(JSON.stringify({ rev: open.draft.rev, code: '<p>tried</p>' })),
      });
  assert.equal((await send({})).status, 403);
  assert.equal((await send({ origin: w.base })).status, 200);
  const trying = await w.call(`/desk/made/${a.artifact}/0`);
  assert.deepEqual(
    [trying.headers.get('cache-control'), trying.headers.get('content-security-policy')],
    ['no-store', csp],
  );
  assert.match(await trying.text(), /<p>tried<\/p>/);
  assert.equal((await fetch(`${w.base}/desk/made/${a.artifact}/0`)).status, 401);
  assert.equal((await (await w.call(`/desk/api/made/${a.artifact}/versions?n=1`)).json()).code, '<b>mine</b>');
  assert.equal(
    (await w.call(`/desk/api/made/cards/${a.card}`, { method: 'PUT', body: { state: '1' } })).status,
    403,
    'only from the desk',
  );
  assert.equal(
    (
      await w.call(`/desk/api/made/cards/${a.card}`, {
        method: 'PUT',
        body: { state: '1' },
        headers: { origin: w.base },
      })
    ).status,
    200,
  );
  assert.equal(
    (await w.call(`/desk/api/made/${a.artifact}`, { method: 'DELETE', headers: { origin: 'null' } })).status,
    403,
    'not from a card',
  );
  assert.equal(
    (await w.call(`/desk/api/made/${a.artifact}`, { method: 'DELETE', headers: { origin: w.base } })).status,
    200,
  );
  assert.equal((await w.call(at)).status, 404);
  const other = await bootAuth(t, { env, dev: 'else@example.com' });
  other.made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'X', code: 'x' });
  await other.call('/login?rd=/');
  assert.equal((await other.call(`/desk/made/${other.made.list(E)[0].id}/1`)).status, 404);
});

test('a card names the services it needs, and only its own code, once allowed, may use a key there', async () => {
  const { db, desk, made } = boot(),
    sent = [];
  const keys = makeKeys({
    db,
    secret: Buffer.alloc(32, 7),
    stampOf: made.stampOf,
    send: async (r) => {
      sent.push(r);
      return { status: 200, type: 'application/json', body: Buffer.from('{}') };
    },
  });
  const { id } = await keys.add(E, {
    service: 'other',
    name: 'Weather',
    host: 'api.weather.example',
    how: 'bearer',
    key: 'weather-key-0123456789',
  });
  for (const hosts of [
    ['https://a.example'],
    ['localhost'],
    ['a.example/x'],
    'a.example',
    ['a.example', 'b.example', 'c.example', 'd.example'],
  ])
    assert.equal(
      made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'X', code: 'x', hosts }).status,
      400,
      JSON.stringify(hosts),
    );
  const a = made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Forecast',
      code: 'one',
      hosts: ['API.weather.example'],
    }),
    one = made.get(E, a.artifact);
  assert.deepEqual(one.hosts, ['api.weather.example']);
  assert.doesNotMatch(
    JSON.stringify([made.tool(E, 'artifact_get', { artifact: a.artifact }), a]),
    new RegExp(one.stamp),
    'the agent isn’t told the stamp',
  );
  const ask = (stamp, card = a.card) => keys.send(E, id, { card, stamp, path: '/v1' });
  assert.equal((await ask(one.stamp)).status, 403, 'not before it’s allowed');
  keys.allow(E, id, a.card, { title: 'Forecast', stamp: one.stamp });
  assert.equal((await ask(one.stamp)).status, 200);
  assert.equal(sent.at(-1).host, 'api.weather.example');
  made.tool(E, 'artifact_update', { artifact: a.artifact, name: 'Weather' });
  assert.equal((await ask(one.stamp)).status, 200, 'another name is still the same code');
  made.tool(E, 'artifact_update', { artifact: a.artifact, from_version: made.get(E, a.artifact).version, code: 'two' });
  assert.equal((await ask(one.stamp)).status, 403, 'changed code, with the old stamp');
  assert.equal((await ask(made.get(E, a.artifact).stamp)).status, 403, 'changed code has to be allowed again');
  made.tool(E, 'artifact_update', {
    artifact: a.artifact,
    from_version: made.get(E, a.artifact).version,
    restore_version: 1,
    hosts: ['api.weather.example', 'b.example'],
  });
  assert.equal((await ask(one.stamp)).status, 403, 'and so do other hosts');
  made.tool(E, 'artifact_update', {
    artifact: a.artifact,
    from_version: made.get(E, a.artifact).version,
    restore_version: 1,
  });
  assert.equal((await ask(one.stamp)).status, 200, 'back to what was allowed');
  desk.change(E, 'desk', (l) => {
    l.panes = [];
    l.deck = [];
  });
  assert.equal((await ask(one.stamp)).status, 403, 'not once its card is gone');
});

test('artifacts kept before cards could name services still open', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE desk_made_versions (email TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, code TEXT NOT NULL, ports TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, id, n))',
  );
  const made = makeMade({ db, desk: makeDesk({ db }) });
  db.exec(
    `INSERT INTO desk_made (email, id, name, version, updated_at) VALUES ('${E}', 'aaaaaaa', 'Old', 1, 0); INSERT INTO desk_made_versions (email, id, n, code, ports, at) VALUES ('${E}', 'aaaaaaa', 1, 'x', '{"in":[],"out":[]}', 0)`,
  );
  assert.deepEqual(made.get(E, 'aaaaaaa').hosts, []);
});

test('the guide: an agent gets the rules, cards that work as given, the styles and the icons', () => {
  const { made } = boot(),
    g = made.tool(E, 'artifact_guide');
  assert.equal(g.status, 200);
  assert.ok(g.guide.length > 200 && g.guide.length < 12_000, 'short enough to read each time');
  assert.ok(g.parts.length > 200 && g.parts.length < 12_000, 'and so are the parts');
  assert.ok(g.icons.includes('play'));
  assert.ok(JSON.stringify(g).length < 40_000);
  let r, inlets;
  for (const x of g.examples) {
    assert.ok(x.for && x.width >= 240 && x.height >= 240);
    r = made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Start',
      code: x.code,
      inlets: (inlets = x.inlets),
      outlets: x.outlets,
    });
    assert.equal(r.status, 200, r.message);
    assert.equal(r.look, undefined, `${x.for}: follows the guide`);
    for (const [, side, name] of x.code.matchAll(/hetu\.(on|send)\(["'](\w+)/g))
      assert.ok(
        (side === 'on' ? x.inlets : x.outlets).some((p) => p.name === name),
        name,
      );
  }
  assert.match(
    made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Plain', code: '<p>hi</p>' }).look.join(),
    /card-root/,
    'advice, and it’s made all the same',
  );
  assert.equal(
    made.tool(E, 'artifact_update', {
      artifact: r.artifact,
      from_version: made.get(E, r.artifact).version,
      code: '<!doctype html><html><body>Mine</body></html>',
    }).look,
    undefined,
    'one brought in keeps its look',
  );
  const kept = made.get(E, r.artifact, 1);
  assert.equal(kept.kind, 'part');
  assert.equal(kept.ports.in.length, inlets.length);
  assert.match(kept.edition, /^[0-9a-f]{12}$/);
});
test('only a card written for Hetu gets its styles and icons', () => {
  assert.doesNotMatch(
    framePage('<p>').split('</style>')[0],
    /@import|url\((?!["']?data:)/,
    'a sealed page can load nothing',
  );
  assert.match(framePage('<p>'), /<html lang="en" class="made-page">/);
  assert.match(framePage('<p>'), /\.card-info > button/, 'and what opens an info icon');
  assert.match(framePage('<p>'), /data-gone/, 'and what fades a text over');
  assert.doesNotMatch(framePage('<p>', 'page'), /card-info|data-gone/);
  assert.match(framePage('<p>'), /const ICONS = \{"/);
  assert.match(framePage('<p>'), /--accent/);
  // The many others come only with a card that names them, and never change where its code starts.
  const plain = framePage('<p>'),
    named = framePage('<button data-icon="rocket"></button><script>const on = \'wall-lamp\';</script>');
  assert.match(plain, /const MORE_ICONS = null;/);
  assert.deepEqual(Object.keys(JSON.parse(/const MORE_ICONS = (\{.*?\});/.exec(named)[1])), ['rocket', 'wall-lamp']);
  assert.match(framePage('<p>a rocket</p>'), /const MORE_ICONS = null;/);
  const start = (s, body) => s.slice(0, s.lastIndexOf(body)).split('\n').length;
  assert.equal(start(named, '<button data-icon'), start(plain, '<p>\n</body>'));
  assert.match(framePage('<html data-x="rocket">', 'page'), /const MORE_ICONS = null;/);
  assert.match(framePage('<html>', 'page'), /const ICONS = null;/);
  assert.doesNotMatch(framePage('<html>', 'page'), /--accent:/);
});

test('a card in a chat: its inputs are checked, its page comes sealed and in parts, and what it saves stays with that chat', async () => {
  const { made, desk } = boot(),
    use = (name, args) => made.use(E, name, args);
  const a = await use('artifact_make', {
    about: 'A card to test with',
    name: 'Find',
    code: '<p>hi</p>',
    inlets: [T('words'), T('level', 'number'), T('go', 'trigger'), T('video', 'video')],
  });
  made.keep(E, a.card, { state: '{"n":1}' });
  for (const [inputs, why] of [
    [{ nope: 'x' }, /no inlet "nope"/],
    [{ words: 5 }, /takes text/],
    [{ level: 2 }, /from 0 to 1/],
    [{ go: 'x' }, /takes true/],
    [{ video: 'x' }, /works on the desk/],
  ])
    assert.match((await use('artifact_show', { artifact: a.artifact, inputs })).message, why);
  const v = await use('artifact_show', { card: a.card, inputs: { words: 'a', level: 0.5, go: true } });
  assert.equal(v.status, 200, v.message);
  assert.deepEqual(v.inputs, { words: 'a', level: 0.5, go: true });
  assert.equal(v.height, 248);
  const at = { view: v.view, artifact: v.artifact, version: v.version },
    p = await use('artifact_page', at);
  assert.deepEqual(p.state, { n: 1 }, 'it starts with what the board’s card saved');
  let data = p.data;
  for (let part = 1; part < p.parts; part++) data += (await use('artifact_page', { ...at, part })).data;
  const html = gunzipSync(Buffer.from(data, 'base64')).toString();
  assert.ok(
    html.indexOf("connect-src 'none'") > 0 && html.indexOf("connect-src 'none'") < html.indexOf('<script>'),
    'sealed ahead of any script',
  );
  assert.equal((await use('artifact_keep', { view: v.view, state: '{"n":2}' })).kept, true);
  assert.deepEqual((await use('artifact_page', at)).state, { n: 2 });
  assert.deepEqual(made.card(E, a.card).state, { n: 1 }, 'the board’s card is left alone');
  for (const view of [a.card, 'v-0000000000000000'])
    assert.equal((await use('artifact_keep', { view, state: '1' })).status, 400, 'only a card in a chat');
  assert.equal((await use('artifact_page', { ...at, part: p.parts })).status, 400);
  assert.equal((await use('artifact_page', { ...at, version: 9 })).status, 400);
  assert.equal(desk.list(E)[0].layout.panes.length, 1, 'nothing was put on the board');
});

// ---------- feedback stays away from agents ----------
/** A board where new feedback goes through a Claude card and Ask me first, and a custom card plugged into nothing. */
function withFeedback() {
  const b = boot(),
    at = (id, app, extra) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...extra });
  const put = (id, panes, cables) => {
    const had = b.desk.list(E).find((x) => x.id === id);
    assert.equal(b.desk.put(E, id, { name: id, version: had?.version, layout: { panes, cables } }).status, 200);
  };
  const m = b.made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Copy',
    code: 'x',
    inlets: [T('words')],
    outlets: [T('copy'), T('go', 'trigger')],
    place: false,
  });
  const card = (id) =>
    at(id, 'made', {
      made: m.artifact,
      title: 'Copy',
      ports: { in: [T('words')], out: [T('copy'), T('go', 'trigger')] },
    });
  const panes = [
    at('l', 'feedback'),
    at('n', 'arrival', { on: true }),
    at('s', 'ai'),
    at('q', 'ask'),
    card('m'),
    card('m2'),
  ];
  const cables = [cord('l', 'events', 'n', 'events'), cord('n', 'text', 's', 'text'), cord('s', 'text', 'q', 'text')];
  const fill = (id) =>
    b.made.keep(E, id, { state: '"SECRET"', out: { name: 'copy', text: 'SECRET' }, problem: 'SECRET' });
  const seen = (id) =>
    JSON.stringify([
      b.made.tool(E, 'board_get', { board: 'desk' }),
      b.made.tool(E, 'artifact_get', { artifact: m.artifact }).cards.find((c) => c.card === id),
      b.made.card(E, b.made.tool(E, 'artifact_show', { card: id }).view),
    ]);
  return { ...b, at, put, card, panes, cables, fill, seen, artifact: m.artifact };
}
test('an agent gets nothing from a custom card that feedback reaches, also after its cord is pulled', () => {
  for (const from of ['n', 's', 'q']) {
    const s = withFeedback();
    s.put('desk', s.panes, s.cables);
    s.fill('m2');
    assert.match(s.seen('m2'), /SECRET/, 'a card feedback doesn’t reach is read as before');
    s.put('desk', s.panes, [...s.cables, cord(from, 'text', 'm', 'words'), cord('m', 'copy', 'm2', 'words')]);
    s.fill('m');
    for (const id of ['m', 'm2']) {
      assert.doesNotMatch(s.seen(id), /SECRET/, `${from} to ${id}`);
      assert.match(s.seen(id), /stay on the desk/);
    }
    s.put('desk', s.panes, []);
    for (const id of ['m', 'm2']) assert.doesNotMatch(s.seen(id), /SECRET/, 'it may still hold it');
    assert.equal(s.made.card(E, 'm').outs.copy, 'SECRET', 'the desk itself still has it');
  }
});
test('a trigger carries no words, so it hides nothing', () => {
  const s = withFeedback();
  s.put(
    'desk',
    [...s.panes, s.at('a2', 'ai')],
    [...s.cables, cord('n', 'trigger', 'a2', 'run'), cord('a2', 'text', 'm', 'words')],
  );
  s.fill('m');
  assert.match(s.seen('m'), /SECRET/);
});
test('feedback is followed into a folded chain’s board, and out of it', () => {
  const s = withFeedback();
  s.put(
    'inner',
    [s.at('e', 'enter'), s.card('m3'), s.at('o', 'leave')],
    [cord('e', 'text', 'm3', 'words'), cord('e', 'text', 'o', 'text')],
  );
  s.put(
    'desk',
    [...s.panes, s.at('c', 'chain', { board: 'inner' })],
    [...s.cables, cord('n', 'text', 'c', 'text'), cord('c', 'text', 'm', 'words')],
  );
  const hidden = s.desk.privateCards(E);
  assert.ok(['e', 'm3', 'o', 'c', 'm'].every((id) => hidden.has(id)));
  assert.ok(!hidden.has('m2'));
});
test('an agent can’t plug feedback into a custom card, near or far', () => {
  const s = withFeedback();
  s.put('desk', s.panes, s.cables);
  const plug = (...c) => s.made.tool(E, 'board_cords', { board: 'desk', plug: c });
  assert.match(plug(cord('n', 'text', 'm', 'words')).message, /Only Fran/);
  assert.match(plug(cord('q', 'text', 'm', 'words')).message, /Only Fran/);
  assert.match(
    s.made.tool(E, 'board_add_card', {
      board: 'desk',
      artifact: s.artifact,
      cords: [cord('s', 'text', 'this', 'words')],
    }).message,
    /Only Fran/,
  );
  assert.equal(plug(cord('m', 'copy', 'm2', 'words')).status, 200, 'other cords are as before');
  assert.deepEqual([layoutOf(s.desk).panes.length, layoutOf(s.desk).cables.length], [6, 4]);
  // Nor in two steps, with the events cord last.
  s.put('desk', s.panes, [cord('n', 'text', 'm', 'words')]);
  const t = withFeedback();
  t.put('desk', t.panes, [cord('n', 'text', 'm', 'words')]);
  assert.match(
    t.made.tool(E, 'board_cords', { board: 'desk', plug: [cord('l', 'events', 'n', 'events')] }).message,
    /Only Fran/,
  );
});

test('a board’s icon and colour, changed on two devices, are both kept', () => {
  const l = (x) => ({ panes: [], cables: [], deck: [], ...x });
  const look = (...three) => {
    const { icon, colour } = merge(...three.map(l));
    return [icon, colour];
  };
  assert.deepEqual(look({}, { icon: 'star' }, { colour: 'teal' }), ['star', 'teal']);
  assert.deepEqual(look({ colour: 'teal' }, { colour: 'teal' }, {}), [undefined, undefined], 'taken back elsewhere');
  assert.deepEqual(look({ colour: 'teal' }, {}, { colour: 'teal' }), [undefined, undefined], 'taken back here');
});

test('the code editor: a draft is kept, tried and saved as a new version', async () => {
  const { made, desk } = boot(),
    a = made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Dial',
      code: '<p>one</p>',
      inlets: [T('text')],
    }),
    id = a.artifact;
  const o = made.edit(E, id);
  assert.deepEqual([o.version, o.draft.code, o.offer, o.newer], [1, '<p>one</p>', null, undefined]);
  const r = await made.draft(E, id, { rev: o.draft.rev, code: '<p>two</p>', run: true });
  assert.equal(r.status, 200, r.error);
  assert.equal(r.kind, 'part');
  assert.match(await made.draftPage(E, id), /<p>two<\/p>/);
  assert.match(await made.page(E, id, 1), /<p>one<\/p>/, 'the saved version stays as it is');
  assert.equal((await made.draft(E, id, { rev: o.draft.rev, code: 'other window' })).status, 409);
  assert.equal(made.edit(E, id).draft.code, '<p>two</p>', 'closed and opened again');
  const s = await made.save(E, id, { rev: r.draft.rev, code: '<p>three</p>' });
  assert.deepEqual(
    [s.version, s.by, made.get(E, id).code, layoutOf(desk).panes[0].ports.in.length],
    [2, 'you', '<p>three</p>', 1],
  );
  const same = await made.save(E, id, { rev: s.draft.rev, code: '<p>three</p>' });
  assert.equal(same.version, 2, 'nothing new to save');
  assert.equal(
    (await made.draft(E, id, { rev: same.draft.rev, code: 'import x from "nowhere";\nexport default x', run: true }))
      .status,
    400,
  );
  assert.equal((await made.draft('else@example.com', id, {})).status, 404);
  assert.equal(made.dropDraft(E, id).draft.code, '<p>three</p>');
  await made.draft(E, id, { closed: true });
  assert.equal(await made.draftPage(E, id), null, 'closed with nothing unsaved: nothing is left');
});
test('a draft remembers what was put into it, also after the editor was closed', async () => {
  const { made, db } = boot(),
    id = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Dial', code: 'a\nb' }).artifact,
    of = (r) => [r.draft.base, r.draft.mixed];
  const o = made.edit(E, id);
  assert.deepEqual(of(o), [1, []]);
  const typed = await made.draft(E, id, { rev: o.draft.rev, code: 'a!\nb' });
  assert.deepEqual(of(typed), [1, []], 'typing adds nothing');
  made.tool(E, 'artifact_update', { artifact: id, code: 'a\nB', from_version: 1 });
  const { offer } = await made.draft(E, id, {});
  assert.deepEqual(made.edit(E, id).draft.mixed, [], 'a suggestion that only waits isn’t in it');
  await made.draft(E, id, { rev: typed.draft.rev, code: 'a!\nB', took: offer.id });
  await made.draft(E, id, { closed: true });
  const back = made.edit(E, id);
  assert.deepEqual([back.draft.code, ...of(back)], ['a!\nB', 1, [offer.id]]);
  // The page says it too, for a time when the press itself didn't get through. What makes no sense counts as not known.
  const said = await made.draft(E, id, {
    rev: back.draft.rev,
    code: 'a!!\nB',
    mixed: [offer.id, 1, 'no such thing', -2],
  });
  assert.deepEqual(said.draft.mixed, [offer.id, 1, '?']);
  const s = await made.save(E, id, { rev: said.draft.rev, code: 'a!!\nB', mixed: ['ab'] });
  assert.deepEqual(
    [s.version, s.was, ...of(s)],
    [2, { base: 1, mixed: [offer.id, 1, '?', 'ab'] }, 2, []],
    'saving says what it was made of, and starts anew',
  );
  assert.deepEqual(
    (await made.draft(E, id, { rev: s.draft.rev, code: 'a\nb', from: 1 })).draft.mixed,
    [1],
    'an older version brought back',
  );
  assert.deepEqual(of(made.dropDraft(E, id)), [2, []]);
  db.prepare('UPDATE desk_made_drafts SET seen_at = 0').run();
  made.tool(E, 'artifact_update', { artifact: id, code: 'new', from_version: 2 });
  const came = await made.draft(E, id, { rev: made.edit(E, id).draft.rev, code: 'new', base: 3 });
  assert.deepEqual(of(came), [3, [3]], 'a newer one that came in');
  db.prepare('UPDATE desk_made_drafts SET seen_at = 0').run();
  made.tool(E, 'artifact_update', { artifact: id, code: 'newer', from_version: 3 });
  const fresh = made.dropDraft(E, id);
  assert.deepEqual(of(fresh), [4, []]);
  db.prepare('UPDATE desk_made_drafts SET seen_at = 0').run();
  made.tool(E, 'artifact_update', { artifact: id, code: 'newest', from_version: 4 });
  assert.deepEqual(
    of(await made.draft(E, id, { rev: fresh.draft.rev, code: 'newer\nnewest', base: 5 })),
    [5, [5, 4]],
    'joined with a newer one, it still holds the one it began from',
  );
});
test('a draft from before this was noted counts as holding something unknown, if anything in it isn’t saved', async () => {
  const { made, db, desk } = boot(),
    [a, b] = ['A', 'B'].map(
      (name) => made.tool(E, 'artifact_make', { about: 'A card to test with', name, code: 'x' }).artifact,
    );
  const o = made.edit(E, a);
  made.edit(E, b);
  await made.draft(E, a, { rev: o.draft.rev, code: 'y' });
  db.exec('ALTER TABLE desk_made_drafts DROP COLUMN mixed');
  const again = makeMade({ db, desk });
  assert.deepEqual([again.edit(E, a).draft.mixed, again.edit(E, b).draft.mixed], [['?'], []]);
});
test('while Fran edits, an agent’s change waits as a suggestion and neither overwrites the other', async () => {
  const { made, desk } = boot(),
    id = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Dial', code: 'a\nb\nc' }).artifact,
    code = () => made.get(E, id).code;
  const o = made.edit(E, id),
    d = await made.draft(E, id, { rev: o.draft.rev, code: 'a!\nb\nc' });
  const seen = made.tool(E, 'artifact_get', { artifact: id });
  assert.deepEqual([seen.code, seen.editing.open, seen.editing.unsaved_code], ['a\nb\nc', true, 'a!\nb\nc']);
  const r = made.tool(E, 'artifact_update', {
    artifact: id,
    from_version: made.get(E, id).version,
    code: 'a!\nb\nC',
    outlets: [T('words')],
  });
  assert.equal(r.suggested, true);
  assert.equal(code(), 'a\nb\nc');
  assert.deepEqual(
    made.offered(E).map((x) => [x.id, x.whole]),
    [[id, false]],
    'the open editor shows it',
  );
  const news = await made.draft(E, id, {});
  assert.deepEqual([news.offer.base, news.offer.code], ['a!\nb\nc', 'a!\nb\nC']);
  await made.draft(E, id, { rev: d.draft.rev, code: 'a!\nb\nC', took: news.offer.id });
  const s = await made.save(E, id, { rev: d.draft.rev + 1, code: 'a!\nb\nC' });
  assert.equal(s.status, 200, s.error);
  assert.deepEqual(
    [s.version, s.offer, s.ports.out[0].name, layoutOf(desk).panes[0].ports.out[0].name],
    [2, null, 'words', 'words'],
    'its new outlet came along',
  );
  await made.draft(E, id, { closed: true });
  // Closed: agents save by themselves again, but not over code of Fran's that they haven't read.
  assert.match(made.tool(E, 'artifact_update', { artifact: id, code: 'x' }).message, /from_version is needed/);
  assert.equal(made.tool(E, 'artifact_update', { artifact: id, name: 'Knob' }).version, 3, 'a name overwrites no code');
  assert.match(made.tool(E, 'artifact_update', { artifact: id, code: 'x', from_version: 2 }).message, /version 3 now/);
  assert.equal(made.tool(E, 'artifact_update', { artifact: id, code: 'x', from_version: 3 }).version, 4);
  assert.equal(made.tool(E, 'artifact_update', { artifact: id, from_version: 4, code: 'y' }).version, 5);
  // Another chat of the same AI is the same connection, so an agent's own last version is no exception; nor are ports, which come whole too.
  for (const more of [{ code: 'z' }, { restore_version: 1 }, { outlets: [] }, { hosts: [] }]) {
    assert.match(made.tool(E, 'artifact_update', { artifact: id, ...more }).message, /from_version is needed/);
    assert.match(made.tool(E, 'artifact_update', { artifact: id, from_version: 4, ...more }).message, /version 5 now/);
  }
  assert.equal(made.get(E, id).version, 5);
  assert.deepEqual(
    made.tool(E, 'artifact_get', { artifact: id }).versions.map((v) => v.by),
    ['an agent', 'an agent', 'Fran', 'Fran', 'an agent'],
  );
});
test('code saved elsewhere meanwhile is shown before anything is saved over it', async () => {
  const { made, db } = boot(),
    id = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Dial', code: 'a\nb' }).artifact,
    o = made.edit(E, id);
  // From before a restart, say: a version that came in without going through the suggestion.
  db.prepare(
    'INSERT INTO desk_made_versions (email, id, n, code, ports, at, hosts, by) SELECT email, id, 2, ?, ports, at, hosts, by FROM desk_made_versions WHERE n = 1',
  ).run('a\nB');
  db.prepare('UPDATE desk_made SET version = 2').run();
  const r = await made.save(E, id, { rev: o.draft.rev, code: 'A\nb' });
  assert.deepEqual([r.status, r.newer, made.get(E, id).version], [409, 'a\nB', 2]);
  const again = made.edit(E, id);
  assert.deepEqual([again.draft.code, again.draft.baseCode, again.newer], ['A\nb', 'a\nb', 'a\nB']);
  await made.draft(E, id, { rev: again.draft.rev, code: 'A\nB', base: 2 });
  assert.equal((await made.save(E, id, { rev: again.draft.rev + 1, code: 'A\nB' })).version, 3);
});
test('code typed or dropped while a save is under way isn’t saved by it', async () => {
  const { made } = boot(),
    id = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Dial', code: 'one' }).artifact,
    o = made.edit(E, id);
  const saving = made.save(E, id, { rev: o.draft.rev, code: 'two' }),
    typed = made.draft(E, id, { rev: o.draft.rev + 1, code: 'three' });
  assert.equal((await typed).status, 200);
  assert.equal((await saving).status, 409);
  assert.deepEqual([made.get(E, id).code, made.edit(E, id).draft.code], ['one', 'three']);
  const now = made.edit(E, id).draft.rev,
    again = made.save(E, id, { rev: now, code: 'four' });
  made.dropDraft(E, id);
  assert.equal((await again).status, 409);
  assert.equal(made.get(E, id).version, 1);
});

test('an artifact keeps its size for the next card of it, and a new card may be sized by the desk', () => {
  const { made, desk } = boot(),
    of = (id) => layoutOf(desk).panes.find((p) => p.id === id),
    size = (id) => {
      const { w, h, fits } = of(id);
      return [w, h, fits];
    };
  const a = made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'Plain', code: '<p>hi</p>' });
  assert.deepEqual(size(a.card), [360, 288, 0]);
  assert.equal(made.keep(E, a.card, { version: 1, size: [361, 455] }).status, 200);
  assert.deepEqual(made.get(E, a.artifact).size, [360, 456]);
  assert.deepEqual(size(made.tool(E, 'board_add_card', { artifact: a.artifact }).card), [360, 456, 0]);
  assert.deepEqual(size(made.tool(E, 'board_add_card', { artifact: a.artifact, width: 480 }).card), [480, 456, 0]);
  for (const b of [
    { version: 9, size: [900, 900] },
    { version: 1, size: [NaN, 3] },
    { version: 1, size: 'big' },
    { size: [900, 900] },
  ])
    made.keep(E, a.card, b);
  assert.deepEqual(made.get(E, a.artifact).size, [360, 456], 'not from another version, nor nonsense');
  const b = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Wide',
    code: '<p>hi</p>',
    width: 600,
    height: 300,
    place: false,
  });
  assert.deepEqual(made.get(E, b.artifact).size, [600, 312]);
});
test('a page from before cards could be sized keeps that, until it gives the card a size itself', () => {
  const p = { id: 'a', app: 'made', made: 'a000000000001', ports: { in: [], out: [] }, x: 0, y: 0, w: 360, h: 288 },
    stored = migrate({ v: 61, panes: [{ ...p, fits: 2 }] }),
    sent = (more, v = 60) => keepLook({ v, panes: [{ ...p, ...more }] }, stored).panes[0].fits;
  assert.equal(stored.panes[0].fits, 2);
  assert.equal(sent({ x: 48 }), 2);
  assert.equal(sent({ w: 480 }), undefined);
  assert.equal(sent({}, 61), undefined);
  assert.equal(
    migrate({
      v: 61,
      panes: [
        { ...p, fits: -1 },
        { id: 'n', app: 'note', fits: 1 },
      ],
    }).panes.some((x) => 'fits' in x),
    false,
  );
});
test('a card closed to agents gives its artifact no size: its code could write what it knows into it', () => {
  const { made, desk, db } = boot(),
    a = made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Quiet',
      code: '<p>hi</p>',
      width: 360,
      height: 288,
    });
  db.prepare('INSERT OR IGNORE INTO desk_private (email, card) VALUES (?, ?)').run(E, a.card);
  assert.ok(made.isClosed(E, a.card));
  assert.equal(made.keep(E, a.card, { version: 1, size: [1056, 960] }).status, 200);
  assert.deepEqual(made.get(E, a.artifact).size, [360, 288]);
  assert.ok(
    !/(?<![\w-])(1056|960)(?![\w-])/.test(
      // as numbers by themselves: ids are random
      JSON.stringify([
        made.tool(E, 'artifact_get', { artifact: a.artifact }),
        made.tool(E, 'artifact_list', {}),
        made.tool(E, 'board_get', {}),
      ]),
    ),
  );
  const next = made.tool(E, 'board_add_card', { artifact: a.artifact }).card;
  assert.equal(layoutOf(desk).panes.find((p) => p.id === next).w, 360);
});
