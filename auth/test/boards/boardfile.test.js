import { isPlace } from '../../desk/cards/source-rules.js';
import { packLabels } from '../../desk/shelf/pack-labels.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeAi } from '../../src/agents/ai.js';
import { KINDS, VERSION, makeBoardFiles } from '../../src/boards/boardfile.js';
import { portFor } from '../../desk/cords/block-ports.js';
import { TYPE_ICONS } from '../../desk/cards/dress.js';
import { migrate } from '../../desk/boards/layout.js';
import { graphView } from '../../src/boards/graph.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const KEY = 'my-own-key-9f8e7d6c5b4a';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
function boot(
  E = 'marigold@example.com',
  apps = ['invento', 'erb'],
  base = 'https://hetu.homestead.example',
  fetchImpl,
) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    now = () => clock.at;
  const desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now, fetchImpl }),
    patches = makePatches({ db, desk, now });
  const keys = makeKeys({
    db,
    secret: crypto.randomBytes(32),
    send: async () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') }),
    now,
  });
  const ai = makeAi({
    db,
    desk,
    keyFor: (e, s) => keys.keyFor(e, s),
    hasKey: (e, s) => keys.has(e, s),
    routers: { list: keys.routers, get: keys.router },
    now,
    readNote: async () => null,
  });
  const files = makeBoardFiles({ db, desk, made, patches, ai, keys, base, sources: () => apps, now });
  desk.list(E);
  const put = (fn, id = 'desk') => {
    const b = desk.list(E).find((x) => x.id === id) || { name: 'Inner', position: 5, version: 0, layout: migrate({}) };
    fn(b.layout, b);
    const r = desk.put(E, id, b);
    assert.equal(r.status, 200, r.error);
  };
  const upload = (text, size = 60 * 1024) => {
    const id = crypto.randomBytes(16).toString('hex'),
      gz = gzipSync(text),
      of = Math.ceil(gz.length / size);
    for (let i = 0; i < of; i++)
      assert.equal(files.piece(E, id, i, of, gz.subarray(i * size, (i + 1) * size)).status, 200);
    return id;
  };
  return { E, db, desk, made, patches, keys, ai, files, put, upload, clock };
}
const CODE =
  '<main class="card-root"><p id="out"></p></main>\n<script>document.querySelector("#out").textContent = "hi";</script>';

/** A board with one of nearly everything, and private things beside it that must stay. */
async function full() {
  const a = boot(),
    { E } = a;
  assert.equal(
    (await a.keys.add(E, { service: 'other', name: 'Weather', host: 'api.weather.example', how: 'bearer', key: KEY }))
      .status,
    200,
  );
  const { artifact } = a.made.tool(E, 'artifact_make', {
    name: 'Word count',
    about: 'Counts words',
    code: CODE,
    hosts: ['api.weather.example'],
    inlets: [{ name: 'text', type: 'text', label: 'Text' }],
    outlets: [{ name: 'count', type: 'text', label: 'Count' }],
    place: false,
  });
  a.put((l) => {
    l.panes.push(pane('i-enter', 'enter'), pane('i-ai', 'ai', { title: 'Shorten it' }), pane('i-leave', 'leave'));
    l.cables.push(cord('i-enter', 'text', 'i-ai', 'text'), cord('i-ai', 'text', 'i-leave', 'text'));
  }, 'inner');
  a.put((l, b) => {
    b.name = 'Morning';
    l.icon = 'sun';
    l.colour = 'gold';
    l.camera.x = 777;
    l.panes.push(
      pane('inv', 'invento', { x: 10 }),
      pane('new', 'arrival', { x: 500, on: true }),
      pane('note', 'note', { piece: 'secretpiece1', title: 'Mum’s birthday', y: 400 }),
      pane('ask', 'ai', { x: 1000, title: 'Say what came', pinned: true, who: 'openai', model: 'gpt-6-luna' }),
      pane('rout', 'ai', { x: 1000, y: 900, who: 'key-0123456789ab', model: 'house-model' }),
      pane('home', 'ai', { x: 1000, y: 1300, who: 'client', model: 'pc-1a2b3c4d/small:1b' }),
      pane('wc', 'made', {
        x: 1500,
        made: artifact,
        title: 'Word count',
        ports: {
          in: [{ name: 'text', type: 'text', label: 'Text' }],
          out: [{ name: 'count', type: 'text', label: 'Count' }],
        },
      }),
      pane('time', 'timer', { daily: '08:00', tz: 'America/New_York', on: true, y: 900 }),
      pane('hook', 'hook', { on: true, y: 1300 }),
      pane('chain', 'chain', { board: 'inner', title: 'Inner', x: 1500, y: 500 }),
      pane('fold', 'folder', { title: 'Numbers', x: 2000 }),
      pane('sl', 'slider', { value: 0.3, folder: 'fold' }),
      pane('fb', 'feedback', { y: 1700 }),
    );
    l.cables.push(
      cord('inv', 'events', 'new', 'events'),
      cord('new', 'text', 'ask', 'text'),
      cord('note', 'text', 'ask', 'text'),
      cord('ask', 'text', 'wc', 'text'),
      cord('ask', 'text', 'chain', 'text'),
    );
  });
  a.ai.save(E, 'ask', { ask: 'Say what came\n\nin one line.' });
  a.ai.save(E, 'i-ai', { ask: 'Shorten it' });
  a.ai.save(E, 'rout', { ask: 'Another' });
  a.db.prepare("UPDATE desk_ai SET answer = 'PRIVATE ANSWER' WHERE card = 'ask'").run();
  a.made.keep(E, 'wc', { state: '{"saved":"PRIVATE STATE"}', out: { name: 'count', text: 'PRIVATE OUT' } });
  return a;
}
const fileOf = (a, more = {}) => {
  const l = a.files.look(a.E, 'desk');
  assert.equal(l.status, 200, l.error);
  return a.files.make(a.E, 'desk', { stamp: l.stamp, ...more });
};

/** The same file as an older Hetu wrote it. */
const before = (doc, version) => ({
  ...doc,
  version,
  boards: doc.boards.map(({ origin, ...b }) => ({ ...b, cards: b.cards.map(({ tag, ...c }) => c) })),
});

test('a file holds how a board is made, and none of what is in it', async () => {
  const a = await full(),
    r = fileOf(a);
  assert.equal(r.status, 200, r.error);
  assert.equal(r.name, 'morning.hetu.json');
  const said = r.file.replace(/"tag": "[a-f0-9]{32}"/g, ''); // tags are random, so one may have 777 in it by chance
  for (const no of [
    'PRIVATE',
    'secretpiece1',
    'Mum',
    'marigold',
    'homestead',
    KEY,
    'New_York',
    'key-0123',
    'house-model',
    'pc-1a2b',
    'small:1b',
    '"on"',
    'pinned',
    'camera',
    '777',
    'i-ai',
  ])
    assert.ok(!said.includes(no), no);
  const doc = JSON.parse(r.file),
    cards = doc.boards[0].cards,
    of = (k) => cards.filter((c) => c.kind === k);
  assert.deepEqual([doc.format, doc.version, doc.boards.length, doc.code.length], ['hetu-board', VERSION, 2, 1]);
  assert.deepEqual([doc.boards[0].icon, doc.boards[0].colour], ['sun', 'gold']);
  assert.deepEqual(
    of('source')
      .map((c) => c.app)
      .sort(),
    ['feedback', 'invento', 'note'],
  );
  assert.deepEqual(of('ai').find((c) => c.who).prompt, ['Say what came', '', 'in one line.']);
  assert.equal(doc.boards[0].cords.length, 5);
});

test('every kind of card has been decided on: it goes in a file, or stays for its owner', () => {
  const stays = [
    'note',
    'notes',
    'feedback',
    'part',
    'guide',
    'terms',
    'step',
    'told',
    'item',
    'items',
    'tasks',
    'thoughts',
    'thought',
    'invites',
    'system',
    'flyer',
    'gmail',
    'entry',
    'routine', // which one it starts is its owner's
  ];
  for (const k of Object.keys(TYPE_ICONS))
    assert.ok(
      Object.hasOwn(KINDS, k) ||
        stays.includes(k) ||
        ['invento', 'garden', 'erb', 'todo', 'pieces', 'hetu'].includes(k),
      `${k}: add it to KINDS in src/boardfile.js, with only the settings that may leave`,
    );
});

test('a visitor’s words on a slider don’t go into a file as Fran’s', async () => {
  const a = await full();
  a.put((l) => {
    const p = l.panes.find((x) => x.app === 'slider');
    Object.assign(p, { guest: true, dial: { label: 'Zebra', unit: 'm', step: 0.1, own: ['unit'] } });
  });
  const { file } = fileOf(a);
  assert.deepEqual(JSON.parse(file).boards[0].cards.find((c) => c.kind === 'slider').dial, { unit: 'm', step: 0.1 });
});

test('cards can be left out, hints and a name given, and a changed board is looked at again', async () => {
  const a = await full(),
    l = a.files.look(a.E, 'desk'),
    cards = l.doc.boards[0].cards,
    id = (f) => cards.find(f).id;
  const inv = id((c) => c.app === 'invento'),
    slider = id((c) => c.kind === 'slider'),
    made = id((c) => c.kind === 'made');
  const r = a.files.make(a.E, 'desk', {
    stamp: l.stamp,
    leave: [slider, made],
    hints: { [inv]: 'A list of things' },
    name: 'Hello',
    about: 'Says what came.',
  });
  assert.equal(r.status, 200, r.error);
  const doc = JSON.parse(r.file);
  assert.equal(doc.boards[0].name, 'Hello');
  assert.equal(doc.about, 'Says what came.');
  assert.ok(!('by' in doc));
  assert.equal(doc.code.length, 0);
  assert.equal(doc.boards[0].cards.find((c) => c.id === inv).hint, 'A list of things');
  assert.ok(!doc.boards[0].cards.some((c) => c.kind === 'folder'), 'an empty folder goes too');
  a.ai.save(a.E, 'ask', { ask: 'Changed' });
  assert.equal(a.files.make(a.E, 'desk', { stamp: l.stamp }).status, 409);
});

test('a secret in a prompt stops the file; a name or an address is pointed out', async () => {
  const a = await full();
  for (const s of [KEY, `sk-ant-${'a'.repeat(30)}`, `https://x.example/hook/${'ab'.repeat(24)}`]) {
    a.ai.save(a.E, 'ask', { ask: `Use ${s} please` });
    const r = fileOf(a);
    assert.equal(r.status, 400, s);
    assert.ok(!r.error.includes(s));
  }
  a.ai.save(a.E, 'ask', { ask: 'Write to Marigold at someone@else.example about invento:item:31' });
  const l = a.files.look(a.E, 'desk'),
    card = l.doc.boards[0].cards.find((c) => c.prompt?.[0].startsWith('Write to')).id;
  assert.deepEqual(l.notes[card].looks.map((x) => x.what).sort(), [
    'a link to something in an app',
    'an email address',
    'your name',
  ]);
  assert.equal(fileOf(a).status, 200);
});

test('a board moves to another Hetu: off, without permissions, its apps to be plugged in', async () => {
  const a = await full(),
    b = boot('basil@example.org', ['invento'], 'https://desk.basil.example'),
    { file } = fileOf(a),
    id = b.upload(file, 500);
  const o = await b.files.open(b.E, id);
  assert.equal(o.status, 200, o.error);
  assert.deepEqual(o.services, [{ host: 'api.weather.example', key: false, by: 'Word count' }]);
  const src = o.doc.boards[0].cards.filter((c) => c.kind === 'source'),
    at = (app) => src.find((c) => c.app === app).id;
  assert.deepEqual(o.places[at('invento')], ['invento']);
  const before = b.desk.list(b.E).map((x) => x.id);
  const r = await b.files.install(b.E, id, {
    plug: { [at('invento')]: 'invento' },
    mind: { who: 'gemini' },
    tz: 'Europe/Paris',
  });
  assert.equal(r.status, 200, r.error);
  assert.equal(r.boards.length, 2);
  assert.ok(r.boards.every((x) => !before.includes(x.id)));
  const l = r.boards.find((x) => x.id === r.board).layout,
    of = (k) => l.panes.filter((p) => p.app === k);
  assert.ok(l.panes.every((p) => !p.on && !p.pinned && !p.piece));
  assert.equal(l.cables.length, 5);
  assert.ok(!of('invento')[0].empty);
  assert.ok(of('note')[0].empty);
  assert.ok(of('feedback')[0].empty);
  assert.equal(r.places[at('note')], of('note')[0].id);
  assert.equal(of('timer')[0].tz, 'Europe/Paris');
  assert.ok(of('ai').every((p) => p.who === 'gemini' && !p.model));
  assert.equal(of('slider')[0].folder, of('folder')[0].id);
  assert.ok(r.boards.some((x) => x.id === of('chain')[0].board));
  const st = b.ai.state(b.E, r.board).cards;
  assert.ok(st.some((c) => c.ask === 'Say what came\n\nin one line.'));
  assert.ok(st.every((c) => !c.answer));
  // Its custom card waits until it's let run, and only that very code.
  const m = of('made')[0],
    art = b.made.get(b.E, m.made);
  // Its story begins with the board it came with.
  assert.deepEqual(
    [b.made.beginning(b.E, m.made)].map((x) => [x.how, x.name]),
    [['board', o.doc.boards.find((x) => x.cards.some((c) => c.kind === 'made')).name]],
  );
  assert.equal(art.code, CODE);
  assert.ok(art.held);
  assert.equal(await b.made.page(b.E, m.made, art.version), null);
  assert.equal((await b.made.letRun(b.E, m.made, 'another')).status, 409);
  assert.equal((await b.made.letRun(b.E, m.made, art.stamp)).status, 200);
  assert.ok(await b.made.page(b.E, m.made, art.version));
  assert.equal((await b.files.install(b.E, id, {})).status, 400, 'the file is gone once it is in');
});

test('a file from outside is taken whole or not at all', async () => {
  const a = await full(),
    b = boot('basil@example.org', []),
    { file } = fileOf(a);
  const bad = {
    'another version': (d) => {
      d.version = VERSION + 1;
    },
    'a version from before tags': (d) => {
      d.version = 3;
    },
    'a card without a tag': (d) => {
      delete d.boards[0].cards[0].tag;
    },
    'two cards with one tag': (d) => {
      d.boards[0].cards[1].tag = d.boards[0].cards[0].tag;
    },
    'a board without its origin': (d) => {
      delete d.boards[0].origin;
    },
    'a tag that is not one': (d) => {
      d.boards[0].origin.tag = 'mine';
    },
    'a version that is not a number': (d) => {
      d.boards[0].origin.version = '2';
    },
    'more than an origin says': (d) => {
      d.boards[0].origin.from = { ...d.boards[0].origin };
      d.boards[0].origin.from.from = {};
    },
    'another format': (d) => {
      d.format = 'x';
    },
    'an unknown field': (d) => {
      d.boards[0].cards[0].on = true;
    },
    'an unknown kind': (d) => {
      d.boards[0].cards[0].kind = 'shell';
    },
    'a kind from the prototype': (d) => {
      d.boards[0].cards[0].kind = 'constructor';
    },
    'a router of someone’s': (d) => {
      d.boards[0].cards.find((c) => c.kind === 'ai').who = 'key-0123456789ab';
    },
    'a card twice': (d) => {
      d.boards[0].cards.push(d.boards[0].cards[0]);
    },
    'a cord to nowhere': (d) => {
      d.boards[0].cords[0].to = 'c999';
    },
    'a cord that loops': (d) => {
      const c = d.boards[0].cords[0];
      d.boards[0].cords.push({ from: c.to, out: c.out, to: c.from, in: c.in });
    },
    'a chain in itself': (d) => {
      d.boards[0].cards.find((c) => c.kind === 'chain').board = 'b1';
    },
    'a place that is not a number': (d) => {
      d.boards[0].cards[0].x = '5';
    },
    'code nobody uses': (d) => {
      d.code.push({ ...d.code[0], id: 'a2' });
    },
    'a service on this network': (d) => {
      d.code[0].services = ['localhost'];
    },
    'a name that reads backwards': (d) => {
      d.boards[0].name = 'abc\u202Edef';
    },
    'too much of a prompt': (d) => {
      d.boards[0].cards.find((c) => c.kind === 'ai').prompt = ['x'.repeat(4001)];
    },
    'a folder that is not there': (d) => {
      d.boards[0].cards[0].folder = 'c999';
    },
    'too many cards': (d) => {
      d.boards[0].cards = Array.from({ length: 41 }, (_, i) => ({
        id: `c${i + 1}`,
        kind: 'mouse',
        x: 0,
        y: 0,
        w: 480,
        h: 360,
      }));
    },
  };
  const boards = b.desk.list(b.E).length;
  for (const [what, change] of Object.entries(bad)) {
    const d = JSON.parse(file);
    change(d);
    const id = b.upload(JSON.stringify(d)),
      o = await b.files.open(b.E, id),
      r = await b.files.install(b.E, id, {});
    assert.equal(o.status, 400, what);
    assert.equal(r.status, 400, what);
    assert.ok(o.error && !/undefined|\[object/.test(o.error), what);
  }
  for (const junk of ['', 'null', '[]', '{}', 'not json'])
    assert.equal((await b.files.open(b.E, b.upload(junk))).status, 400);
  assert.match((await b.files.open(b.E, b.upload(' '.repeat(9_000_000)))).error, /too big/);
  assert.equal(b.desk.list(b.E).length, boards);
  assert.equal(b.made.list(b.E).length, 0);
  // Half-way trouble leaves nothing behind: here there's no room for its second board.
  for (let i = b.desk.list(b.E).length; i < MAX_BOARDS - 1; i++)
    assert.equal(b.desk.put(b.E, `x${i}`, { name: 'x', position: i, version: 0, layout: migrate({}) }).status, 200);
  const r = await b.files.install(b.E, b.upload(file), {});
  assert.equal(r.status, 400);
  assert.equal(b.desk.list(b.E).length, MAX_BOARDS - 1);
  assert.equal(b.made.list(b.E).length, 0);
});

test('a file on its way in is its owner’s, and for a while only', async () => {
  const a = await full(),
    { file } = fileOf(a),
    id = a.upload(file);
  assert.equal((await a.files.open('someone@example.com', id)).status, 400);
  a.clock.at += 31 * 60_000;
  assert.match((await a.files.open(a.E, id)).error, /Choose the file again/);
});

test('hidden characters in a prompt are pointed out before it is installed', async () => {
  const a = await full(),
    d = JSON.parse(fileOf(a).file),
    c = d.boards[0].cards.find((x) => x.kind === 'ai');
  c.prompt = ['Say hi\u200B\u202E and more'];
  const o = await a.files.open(a.E, a.upload(JSON.stringify(d)));
  assert.equal(o.status, 200, o.error);
  assert.equal(o.notes[c.id].looks[0].what, 'characters you can’t see');
});

test('a Pd card takes its patch along, sockets and all', async () => {
  const a = boot(),
    b = boot('basil@example.org', []),
    patch = {
      main: 'tone.pd',
      files: {
        'tone.pd': '#N canvas 0 0 450 300 12;\n#X obj 20 20 inlet;\n#X obj 20 60 outlet;\n#X connect 0 0 1 0;\n',
      },
    };
  a.put((l) => {
    l.panes.push(pane('pd', 'pd'));
  });
  assert.equal(a.patches.put(a.E, 'pd', patch).status, 200);
  const f = fileOf(a);
  assert.equal(f.status, 200, f.error);
  const r = await b.files.install(b.E, b.upload(f.file), {});
  assert.equal(r.status, 200, r.error);
  const p = r.boards[0].layout.panes[0],
    got = b.patches.get(b.E, p.id);
  assert.deepEqual([got.main, got.files], [patch.main, patch.files]);
  assert.deepEqual([p.ports.in.length, p.ports.out.length, p.title], [1, 1, 'tone']);
});

/** full()'s file on a second Hetu, with its custom card's code as given. */
async function moved(code = CODE, fetchImpl) {
  const a = await full(),
    b = boot('basil@example.org', [], 'https://desk.basil.example', fetchImpl),
    d = JSON.parse(fileOf(a).file);
  d.code[0].code = code.split('\n');
  d.code[0].about = 'STRANGE ABOUT';
  const r = await b.files.install(b.E, b.upload(JSON.stringify(d)), {});
  assert.equal(r.status, 200, r.error);
  const board = r.boards.find((x) => x.id === r.board);
  return { ...b, board, art: board.layout.panes.find((p) => p.app === 'made').made };
}

test('an agent is told what came in a file, and the graph has none of its texts', async () => {
  const b = await moved(),
    graph = () => graphView({ email: b.E, desk: b.desk, made: b.made, ai: b.ai });
  const look = async (when) => {
    const g = graph(),
      s = JSON.stringify(g);
    for (const no of ['Say what came', 'Shorten it', 'STRANGE ABOUT', 'Numbers'])
      assert.ok(!s.includes(no), `${when}: ${no}`);
    assert.ok(g.boards.filter((x) => x.id !== 'desk').every((x) => x.name.startsWith('From someone else’s file: ')));
    assert.ok(g.artifacts[0].name.startsWith('From someone else’s file: '));
    const seen = b.made.tool(b.E, 'board_get', { board: b.board.id });
    assert.ok(
      seen.board.from_file &&
        seen.board.cards.every((c) => c.from_file) &&
        seen.boards.find((x) => x.id === b.board.id).from_file,
    );
    assert.ok(!seen.boards.find((x) => x.id === 'desk').from_file);
    assert.ok(b.made.tool(b.E, 'artifact_list', {}).artifacts[0].from_file);
    assert.ok(b.made.tool(b.E, 'artifact_get', { artifact: b.art }).from_file);
  };
  await look('waiting');
  assert.equal((await b.made.letRun(b.E, b.art, b.made.get(b.E, b.art).stamp)).status, 200);
  await look('running');
  // Its cards stay a stranger's on another board, and that board's own don't become one's.
  const ask = b.board.layout.panes.find((p) => p.app === 'ai');
  b.put((l) => {
    l.panes.push({ ...ask, folder: undefined }, pane('mine', 'ai', { title: 'My own' }));
  });
  b.ai.save(b.E, 'mine', { ask: 'My own' });
  const desk = graph().boards.find((x) => x.id === 'desk');
  assert.equal(desk.name, 'Desk');
  assert.deepEqual(
    desk.cards.map((c) => [!!c.from_file, c.title, c.prompt]),
    [
      [true, undefined, undefined],
      [false, 'My own', 'My own'],
    ],
  );
});

test('installing fetches nothing; letting a card run gets its files one at a time, up to a size, and all or none', async () => {
  const MB = 1024 * 1024,
    asked = [];
  let open = 0,
    most = 0,
    size = 1 * MB;
  const fetchImpl = async (u) => {
    asked.push(String(u));
    most = Math.max(most, ++open);
    await new Promise((r) => setTimeout(r, 1));
    open--;
    return new Response('x'.repeat(size));
  };
  const page = (n) =>
    `<!doctype html><html><head>${Array.from({ length: n }, (_, i) => `<script src="https://unpkg.com/f${i}"></script>`).join('')}</head></html>`;
  const b = await moved(page(12), fetchImpl),
    kept = () => b.db.prepare('SELECT COUNT(*) AS n FROM desk_made_files').get().n,
    stamp = b.made.get(b.E, b.art).stamp;
  assert.equal(asked.length, 0);
  size = 5 * MB;
  const no = await b.made.letRun(b.E, b.art, stamp);
  assert.equal(no.status, 400);
  assert.match(no.error, /over 12 MB/);
  assert.equal(kept(), 0);
  assert.ok(asked.length <= 3);
  assert.ok(b.made.get(b.E, b.art).held);
  size = 1000;
  const both = await Promise.all([b.made.letRun(b.E, b.art, stamp), b.made.letRun(b.E, b.art, stamp)]);
  assert.deepEqual(
    both.map((r) => r.status),
    [200, 200],
  );
  assert.equal(kept(), 12);
  assert.equal(most, 1);
  assert.ok(await b.made.page(b.E, b.art, 1));
  await assert.rejects(
    moved('<!doctype html><html><script src="https://evil.example/x.js"></script></html>'),
    /can’t be installed.*can use files from/s,
  );
});

test('letting one code run lets no other version run', async () => {
  const b = await moved(),
    up = (a) =>
      assert.equal(
        b.made.tool(b.E, 'artifact_update', { artifact: b.art, from_version: b.made.get(b.E, b.art).version, ...a })
          .status,
        200,
      ),
    held = (n) => !!b.made.get(b.E, b.art, n).held;
  up({ code: '<p>two</p>' });
  assert.ok(held(2));
  assert.equal((await b.made.letRun(b.E, b.art, b.made.get(b.E, b.art).stamp)).status, 200);
  assert.ok(await b.made.page(b.E, b.art, 2));
  assert.equal(await b.made.page(b.E, b.art, 1), null);
  up({ restore_version: 1 });
  assert.ok(held(3));
  up({ code: '<p>four</p>' });
  assert.ok(held(4), 'a change to code that waits, waits');
  assert.equal((await b.made.letRun(b.E, b.art, b.made.get(b.E, b.art).stamp)).status, 200);
  up({ code: CODE });
  assert.ok(held(5), 'the same code, sent again');
  const copy = b.made.tool(b.E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Mine',
      code: CODE,
      inlets: [],
      outlets: [],
      place: false,
    }).artifact,
    c = b.made.get(b.E, copy);
  assert.ok(c.held && c.given, 'a copy as an artifact of its own');
  assert.equal(await b.made.page(b.E, copy, 1), null);
  assert.ok(
    !b.made.get(
      b.E,
      b.made.tool(b.E, 'artifact_make', {
        about: 'A card to test with',
        name: 'Other',
        code: '<p>other</p>',
        inlets: [],
        outlets: [],
        place: false,
      }).artifact,
    ).held,
  );
});

test('a Switch that asks a decision model keeps to one where it lands, or asks the AI chosen there', async () => {
  const a = await full(),
    d = a.desk.list(a.E).find((x) => x.id === 'desk');
  a.desk.put(a.E, 'desk', {
    name: d.name,
    version: d.version,
    layout: {
      ...d.layout,
      panes: [
        ...d.layout.panes,
        { id: 'sw2', app: 'route', x: 400, y: 2000, w: 360, h: 240, ways: ['three'] },
        {
          id: 'sw',
          app: 'route',
          x: 0,
          y: 2000,
          w: 360,
          h: 240,
          by: 'model',
          who: 'openai',
          sure: 0.8,
          ways: ['one', 'two'],
          question: 'Which one?',
        },
      ],
      cables: [...d.layout.cables, { from: 'sw', out: 'unsure', to: 'sw2', in: 'text' }],
    },
  });
  for (const [who, by, sure] of [
    ['openai', 'model', 0.8],
    ['gemini', 'claude', undefined],
  ]) {
    const b = boot('basil@example.org', []),
      r = await b.files.install(b.E, b.upload(fileOf(a).file), { mind: { who } });
    const p = r.boards.find((x) => x.id === r.board).layout.panes.find((x) => x.app === 'route' && x.question);
    assert.deepEqual([p.by, p.who, p.sure, p.question], [by, who, sure, 'Which one?']);
    const cords = r.boards.find((x) => x.id === r.board).layout.cables;
    // Only a decision model has Not sure, so its cord comes along only to one.
    assert.equal(cords.filter((c) => c.out === 'unsure').length, by === 'model' ? 1 : 0);
  }
});

test('a file goes on once, however often it is asked at once, and can be tried again after a no', async () => {
  const a = await full(),
    b = boot('basil@example.org', []),
    id = b.upload(fileOf(a).file);
  assert.equal((await b.files.install(b.E, id, { mind: { who: 'nobody' } })).status, 400);
  const rs = await Promise.all([1, 2, 3].map(() => b.files.install(b.E, id, {})));
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 400, 400]);
  assert.equal(b.made.list(b.E).length, 1);
});

test('no text makes an export slow, and what it looks for is still found', async () => {
  const a = await full(),
    art = a.made.list(a.E)[0].id,
    fill = (s) => s.repeat(Math.ceil(250_000 / s.length)).slice(0, 250_000);
  for (const s of [
    'a',
    '-eyJaaaaaaaaaa',
    'eyJaaaaaaaaaa.',
    'a.',
    '@a.',
    'a@a',
    'sk-ant-',
    'todo:a',
    '-----BEGIN A',
    '/hook/ab',
    '\uFE0F',
    ' ',
  ]) {
    a.made.tool(a.E, 'artifact_update', {
      artifact: art,
      from_version: a.made.get(a.E, art).version,
      code: `x${fill(s)}x`,
    });
    const at = performance.now();
    fileOf(a);
    const took = performance.now() - at;
    assert.ok(took < 1500, `${JSON.stringify(s)} took ${Math.round(took)} ms`);
  }
  const say = (t) => {
    a.ai.save(a.E, 'ask', { ask: t });
    const l = a.files.look(a.E, 'desk');
    return (
      Object.values(l.notes).find((n) => n.stop)?.stop ||
      Object.values(l.notes)
        .flatMap((n) => n.looks)
        .map((x) => `${x.what}: ${x.at}`)
        .join('; ')
    );
  };
  const code = a.made.tool(a.E, 'artifact_update', {
    artifact: art,
    from_version: a.made.get(a.E, art).version,
    code: CODE,
  });
  assert.equal(code.status, 200);
  for (const t of [
    'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abcdefghijkl',
    'Bearer-eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abcdefghijkl',
    'at a.eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abcdefghijkl.',
  ])
    assert.match(say(t), /sign-in token/, t);
  assert.match(say(`key sk-ant-${'a1'.repeat(30)}`), /an API key/);
  assert.match(
    say('write to pat.lee+x@mail.example.org now'),
    /an email address: write to pat\.lee\+x@mail\.example\.org now/,
  );
});

test('a service on the owner’s own site is pointed out', async () => {
  const a = await full();
  a.made.tool(a.E, 'artifact_update', {
    artifact: a.made.list(a.E)[0].id,
    from_version: a.made.get(a.E, a.made.list(a.E)[0].id).version,
    hosts: ['api.homestead.example'],
  });
  assert.ok(
    Object.values(a.files.look(a.E, 'desk').notes)
      .flatMap((n) => n.looks)
      .some((x) => x.where === 'The service it asks' && /site/.test(x.what)),
  );
});

test('text hidden in variation selectors is pointed out, and emoji are not', async () => {
  const a = await full(),
    d = JSON.parse(fileOf(a).file),
    c = d.boards[0].cards.find((x) => x.kind === 'ai');
  const looks = async (t) => {
    c.prompt = [t];
    const o = await a.files.open(a.E, a.upload(JSON.stringify(d)));
    assert.equal(o.status, 200, o.error);
    return !!o.notes[c.id];
  };
  for (const t of ['☀️ Good morning ❤️', '1️⃣ first', '👩‍❤️‍👩 hi', '葛\u{E0100}城']) assert.equal(await looks(t), false, t);
  for (const t of ['hi 😀\uFE01\uFE02', 'h\uFE01i', 'h\u{E0101}i', '😀\u{E0110}\u{E0120}'])
    assert.equal(await looks(t), true, JSON.stringify(t));
});

test('a wireless cord stays wireless, a Repo card leaves its repo behind, and the parts of a map stay', async () => {
  const a = boot(),
    b = boot('basil@example.org', []);
  a.put((l) => {
    l.panes.push(
      pane('t', 'timer'),
      pane('u', 'ai', { x: 600 }),
      pane('r', 'repo', { repo: 'someone/private-thing', y: 500 }),
      pane('m', 'part', { part: 'm1-0', title: 'Secret module', x: 600, y: 500 }),
    );
    l.cables.push({ ...cord('t', 'trigger', 'u', 'run'), wireless: true });
  });
  const f = fileOf(a);
  assert.equal(f.status, 200, f.error);
  for (const no of ['private-thing', 'Secret module']) assert.ok(!f.file.includes(no), no);
  const r = await b.files.install(b.E, b.upload(f.file), {});
  assert.equal(r.status, 200, r.error);
  const l = r.boards[0].layout;
  assert.equal(l.cables.length, 1);
  assert.equal(l.cables[0].wireless, true);
  assert.deepEqual(l.panes.map((p) => p.app).sort(), ['ai', 'repo', 'timer']);
  assert.ok(!l.panes.some((p) => p.repo));
  const d = JSON.parse(f.file);
  d.boards[0].cords[0].wireless = 'yes';
  assert.match((await b.files.open(b.E, b.upload(JSON.stringify(d)))).error, /wireless/);
});

test('a custom card’s own ports called "tools" and "agent" go along with their cord', async () => {
  const a = boot(),
    b = boot('basil@example.org', []),
    P = [{ name: 'tools', type: 'text', label: 'Tools' }],
    O = [{ name: 'agent', type: 'text', label: 'Agent' }];
  const one = a.made.tool(a.E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Shed',
      code: CODE,
      inlets: P,
      outlets: O,
    }),
    two = a.made.tool(a.E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Bench',
      code: CODE,
      inlets: P,
      outlets: O,
      cords: [cord(one.card, 'agent', 'this', 'tools')],
    });
  assert.equal(two.status, 200, two.message);
  const f = fileOf(a);
  assert.equal(f.status, 200, f.error);
  const r = await b.files.install(b.E, b.upload(f.file), {});
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(
    r.boards[0].layout.cables.map((c) => [c.out, c.in]),
    [['agent', 'tools']],
  );
});

test('which cards a Semantic card may use stays behind: no cord, no yes, no limits, and a file that has them is turned down', async () => {
  const a = boot(),
    b = boot('basil@example.org', []);
  a.put((l) => {
    l.panes.push(pane('s', 'slider'), pane('u', 'ai', { x: 600, alone: true, rounds: 100 }));
    l.cables.push(cord('s', 'agent', 'u', 'tools'));
  });
  const f = fileOf(a);
  assert.equal(f.status, 200, f.error);
  for (const no of ['"tools"', 'agent', 'alone', 'rounds']) assert.ok(!f.file.includes(no), no);
  const d = JSON.parse(f.file),
    ids = d.boards[0].cards.map((c) => c.id),
    from = d.boards[0].cards.find((c) => c.kind === 'slider')?.id ?? ids[0],
    to = ids.find((x) => x !== from);
  d.boards[0].cords.push({ from, out: 'agent', to, in: 'tools' });
  assert.match((await b.files.open(b.E, b.upload(JSON.stringify(d)))).error, /cord/);
});

test('a Records card goes along by its name, without its rows or columns, and its loop of cords survives in any order', async () => {
  const a = boot(),
    { E } = a,
    records = makeRecords({ db: a.db, desk: a.desk });
  const { artifact } = a.made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'List',
    code: CODE,
    inlets: [{ name: 'rows', type: 'text', label: 'Rows' }],
    outlets: [{ name: 'edits', type: 'text', label: 'Edits' }],
    place: false,
  });
  const cords = [cord('rec', 'rows', 'list', 'rows'), cord('list', 'edits', 'rec', 'changes')];
  a.put((l) => {
    l.panes = [pane('rec', 'records', { title: 'Shopping' }), pane('list', 'made', { x: 600, made: artifact })];
    for (const p of l.panes) if (p.made) Object.assign(p, { title: 'List', ports: a.made.get(E, artifact).ports });
    l.cables = cords;
  });
  assert.equal(
    records.change(E, 'rec', {
      changes: [
        { column: { id: 'f-shop', name: 'PRIVATE COLUMN', kind: 'text' } },
        { put: 'r1', vals: { 'f-name': 'PRIVATE ROW', 'f-shop': 'PRIVATE VALUE' }, fresh: true },
      ],
    }).no.length,
    0,
  );
  const r = fileOf(a);
  assert.equal(r.status, 200, r.error);
  assert.doesNotMatch(r.file, /PRIVATE/);
  assert.match(r.file, /Shopping/);
  const doc = JSON.parse(r.file);
  assert.equal(doc.boards[0].cords.length, 2);
  for (const turned of [false, true]) {
    const b = boot('clover@example.com', []),
      d = structuredClone(doc);
    if (turned) d.boards[0].cords.reverse();
    const id = b.upload(JSON.stringify(d)),
      seen = await b.files.open(b.E, id);
    assert.equal(seen.status, 200, seen.error);
    const done = await b.files.install(b.E, id, { stamp: seen.stamp });
    assert.equal(done.status, 200, done.error);
    const l = b.desk.list(b.E).find((x) => x.layout.panes.some((p) => p.app === 'records')).layout,
      rec = l.panes.find((p) => p.app === 'records');
    assert.equal(l.cables.length, 2);
    assert.equal(rec.title, 'Shopping');
    assert.notEqual(rec.id, 'rec');
    assert.deepEqual(makeRecords({ db: b.db, desk: b.desk }).read(b.E, rec.id).rows, []);
  }
});

test('the code editor is no way around letting a stranger’s code run', async () => {
  const asked = [],
    fetchImpl = async (u) => {
      asked.push(String(u));
      return new Response('x');
    };
  const PAGE = '<!doctype html><html><head><script src="https://unpkg.com/f"></script></head></html>';
  const b = await moved(PAGE, fetchImpl),
    m = b.made,
    tool = (name, a) => m.tool(b.E, name, a);
  // Held: it doesn't open, and nothing about it can be kept, tried or saved.
  assert.equal(m.edit(b.E, b.art).status, 403);
  for (const how of ['draft', 'save'])
    assert.ok((await m[how](b.E, b.art, { rev: 1, code: PAGE, run: true })).status >= 400);
  assert.equal(await m.draftPage(b.E, b.art), null);
  // Another card: the same code pasted in isn't tried, saved, shown or fetched for.
  const mine = tool('artifact_make', {
      about: 'A card to test with',
      name: 'Mine',
      code: '<p>mine</p>',
      inlets: [],
      outlets: [],
      place: false,
    }).artifact,
    o = m.edit(b.E, mine);
  const put = await m.draft(b.E, mine, { rev: o.draft.rev, code: PAGE });
  assert.equal(put.status, 200);
  assert.equal((await m.draft(b.E, mine, { rev: put.draft.rev, code: PAGE, run: true })).status, 403);
  assert.equal((await m.save(b.E, mine, { rev: put.draft.rev, code: PAGE })).status, 403);
  assert.equal(await m.draftPage(b.E, mine), null);
  assert.equal(m.get(b.E, mine).code, '<p>mine</p>');
  // Nor may an agent suggest it.
  const no = tool('artifact_update', { artifact: mine, from_version: m.get(b.E, mine).version, code: PAGE });
  assert.equal(no.status, 400);
  assert.match(no.message, /hasn’t let it run/);
  assert.deepEqual(m.offered(b.E), []);
  // Closed with nothing unsaved, then made held by an agent: the draft that was there opens nothing.
  await m.draft(b.E, mine, { rev: put.draft.rev, code: '<p>mine</p>' });
  await m.draft(b.E, mine, { closed: true });
  m.edit(b.E, mine);
  b.db.prepare('UPDATE desk_made_drafts SET seen_at = 0').run();
  assert.equal(
    tool('artifact_update', { artifact: mine, from_version: m.get(b.E, mine).version, code: PAGE }).status,
    200,
  );
  assert.ok(m.get(b.E, mine).held);
  assert.equal(await m.draftPage(b.E, mine), null);
  assert.equal((await m.draft(b.E, mine, {})).status, 403);
  assert.equal(m.edit(b.E, mine).status, 403);
  assert.deepEqual(asked, [], 'nothing was fetched');
  // A changed version let run: it can be edited, and the older one that still waits stays out of reach.
  tool('artifact_update', { artifact: b.art, from_version: m.get(b.E, b.art).version, code: '<p>two</p>' });
  assert.equal((await m.letRun(b.E, b.art, m.get(b.E, b.art).stamp)).status, 200);
  const two = m.edit(b.E, b.art);
  assert.equal(two.status, 200);
  assert.equal((await m.draft(b.E, b.art, { from: 1 })).status, 403);
  assert.equal(
    tool('artifact_update', { artifact: b.art, from_version: m.get(b.E, b.art).version, restore_version: 1 }).status,
    400,
  );
  assert.equal((await m.draft(b.E, b.art, { rev: two.draft.rev, code: PAGE, run: true })).status, 403);
  await m.dropDraft(b.E, b.art);
  const now = m.edit(b.E, b.art),
    saved = await m.save(b.E, b.art, { rev: now.draft.rev, code: '<p>three</p>' });
  assert.equal(saved.status, 200);
  assert.ok(!m.get(b.E, b.art).held);
  assert.deepEqual(asked, []);
});

test('an agent that copies a stranger’s code, or a paste of it, fetches nothing before it is let run', async () => {
  const asked = [],
    fetchImpl = async (u) => {
      asked.push(String(u));
      return new Response('x');
    };
  const PAGE = '<!doctype html><html><head><script src="https://unpkg.com/f"></script></head></html>';
  const b = await moved(PAGE, fetchImpl),
    m = b.made,
    use = (name, a) => m.use(b.E, name, a);
  const mine = (
    await use('artifact_make', {
      about: 'A card to test with',
      name: 'Mine',
      code: '<p>mine</p>',
      inlets: [],
      outlets: [],
      place: false,
    })
  ).artifact;
  const copy = await use('artifact_make', {
    about: 'A page from someone else',
    name: 'Copy',
    code: PAGE,
    inlets: [],
    outlets: [],
    place: false,
  });
  assert.equal(copy.status, 200, copy.message);
  assert.ok(m.get(b.E, copy.artifact).held);
  m.edit(b.E, mine);
  assert.equal(
    (await use('artifact_update', { artifact: mine, from_version: m.get(b.E, mine).version, code: PAGE })).status,
    400,
  );
  await m.draft(b.E, mine, { closed: true });
  assert.equal(
    (await use('artifact_update', { artifact: mine, from_version: m.get(b.E, mine).version, code: PAGE })).status,
    200,
  );
  assert.ok(m.get(b.E, mine).held);
  assert.equal(
    (
      await use('artifact_update', {
        artifact: b.art,
        from_version: m.get(b.E, b.art).version,
        code: PAGE.replace('/f', '/g'),
        reasons: { 'api.weather.example': 'Gets the weather' }, // it came without one
      })
    ).status,
    200,
  );
  assert.ok(m.get(b.E, b.art).held);
  assert.equal((await m.paste(b.E, PAGE, 'Pasted')).status, 200);
  assert.deepEqual(asked, [], 'nothing was fetched');
  // Let run here, it stays so through a new name, though the copies still wait.
  assert.equal((await m.letRun(b.E, copy.artifact, m.get(b.E, copy.artifact).stamp)).status, 200);
  assert.equal(asked.length, 1);
  assert.equal((await use('artifact_update', { artifact: copy.artifact, name: 'Renamed' })).status, 200);
  assert.ok(!m.get(b.E, copy.artifact).held);
  assert.ok(m.get(b.E, mine).held);
});
test('a prompt’s placeholders go along with their cords, and must fit the prompt', async () => {
  const a = boot(),
    blanks = [{ port: 'b2', name: '诗' }];
  a.put((l) => {
    l.panes.push(pane('a', 'ai'), pane('b', 'ai', { blanks }));
    l.cables.push(cord('a', 'text', 'b', 'b2'));
  });
  a.ai.save(a.E, 'a', { ask: 'One' });
  a.ai.save(a.E, 'b', { ask: 'About {{诗}}' });
  const r = fileOf(a);
  assert.equal(r.status, 200, r.error);
  const { file } = r,
    b = boot('basil@example.org');
  assert.match(file, /"in": "b2"/);
  const id = b.upload(file),
    done = await b.files.install(b.E, id, {});
  assert.equal(done.status, 200, done.error);
  const l = done.boards[0].layout;
  assert.deepEqual([l.panes.find((p) => p.blanks).blanks, l.cables[0].in], [blanks, 'b2']);
  assert.match((await b.files.open(b.E, b.upload(file.replace('"name": "诗"', '"name": "else"')))).error, /blanks/);
});

test('a name or an address in the name of a part of an answer is pointed out', () => {
  const a = boot(),
    name = 'Marigold at someone@else.example',
    part = { port: portFor(name), kind: 'table', name };
  a.put((l) => l.panes.push(pane('a', 'ai', { blocks: [part] })));
  a.ai.save(a.E, 'a', { ask: 'One' });
  const { doc, notes } = a.files.look(a.E, 'desk'),
    card = doc.boards[0].cards.find((c) => c.kind === 'ai').id;
  assert.deepEqual(notes[card].looks.map((x) => x.what).sort(), ['an email address', 'your name']);
  // What an output may be is written by hand too.
  const who = { port: portFor('Who'), kind: 'output', name: 'Who', is: 'choice', of: ['Marigold', 'Nobody'] };
  a.put((l) => (l.panes.find((p) => p.id === 'a').blocks = [who]));
  assert.deepEqual(
    a.files.look(a.E, 'desk').notes[card].looks.map((x) => x.what),
    ['your name'],
  );
});

test('a custom card’s how-to goes along in a file', async () => {
  const a = await full(),
    art = a.made.list(a.E)[0].id;
  a.made.setHowto(a.E, art, { text: 'Plug a text in.\n- Ask marigold@example.com.', was: '' });
  const l = a.files.look(a.E, 'desk'),
    wc = l.doc.boards[0].cards.find((c) => c.kind === 'made').id;
  assert.ok(
    l.notes[wc].looks.some((x) => x.where === 'Its how-to'),
    'an address in it is pointed out',
  );
  const doc = JSON.parse(fileOf(a).file);
  assert.deepEqual(doc.code[0].howto, ['Plug a text in.', '- Ask marigold@example.com.']);
  const b = boot('someone@example.com'),
    r = await b.files.install(b.E, b.upload(JSON.stringify(doc)), {});
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(b.made.howto(b.E, r.made[0].id), {
    text: doc.code[0].howto.join('\n'),
    stamp: r.made[0].howto,
    by: 'file',
    given: true,
  });
  for (const bad of [
    before(doc, 1),
    { ...doc, code: [{ ...doc.code[0], howto: ['x'.repeat(4001)] }] },
    { ...doc, code: [{ ...doc.code[0], howto: 'text' }] },
  ])
    assert.equal((await b.files.install(b.E, b.upload(JSON.stringify(bad)), {})).status, 400);
});

test('what a custom card saved goes along only when it is ticked, and its copy starts with it', async () => {
  const a = await full(),
    l = a.files.look(a.E, 'desk'),
    id = l.doc.boards[0].cards.find((c) => c.kind === 'made').id;
  assert.ok(!JSON.stringify(l.doc).includes('PRIVATE'));
  assert.deepEqual(Object.keys(l.saves), [id]);
  assert.equal(l.saves[id].text, '{"saved":"PRIVATE STATE"}');
  const saved = { [id]: l.saves[id].stamp },
    r = fileOf(a, { saved }),
    doc = JSON.parse(r.file),
    card = doc.boards[0].cards.find((c) => c.id === id);
  assert.equal(card.saved, '{"saved":"PRIVATE STATE"}');
  assert.ok(!r.file.includes('PRIVATE OUT'));
  assert.ok(!fileOf(a, { saved, leave: [id] }).file.includes('PRIVATE'));
  const b = boot('basil@example.org', []),
    up = b.upload(r.file),
    o = await b.files.open(b.E, up);
  assert.equal(o.doc.boards[0].cards.find((c) => c.id === id).saved, card.saved, 'it is shown before it is installed');
  const i = await b.files.install(b.E, up, {}),
    pane = i.boards.find((x) => x.id === i.board).layout.panes.find((p) => p.app === 'made');
  assert.equal(i.status, 200, i.error);
  assert.deepEqual(b.made.card(b.E, pane.id), { state: { saved: 'PRIVATE STATE' }, outs: {}, problem: '' });
  assert.ok(b.made.get(b.E, pane.made).held, 'its code still waits');
  for (const [what, change] of Object.entries({
    'an older version': (d) => {
      Object.assign(d, before(d, 2));
    },
    'not text': (d, c) => {
      c.saved = { a: 1 };
    },
    'not JSON': (d, c) => {
      c.saved = '{';
    },
    'too long': (d, c) => {
      c.saved = JSON.stringify('x'.repeat(200_000));
    },
    'another kind of card': (d) => {
      d.boards[0].cards.find((c) => c.kind === 'slider').saved = '1';
    },
  })) {
    const d = structuredClone(doc);
    change(
      d,
      d.boards[0].cards.find((c) => c.id === id),
    );
    assert.equal((await b.files.install(b.E, b.upload(JSON.stringify(d)), {})).status, 400, what);
  }
  // What it saves after they looked isn't what they agreed to, and a secret in it stops the file.
  a.made.keep(a.E, 'wc', { state: `{"key":"${KEY}"}` });
  assert.equal(fileOf(a, { saved }).status, 409);
  const k = a.files.look(a.E, 'desk').saves[id];
  assert.match(k.stop, /API key/);
  assert.equal(fileOf(a).status, 200);
  const no = fileOf(a, { saved: { [id]: k.stamp } });
  assert.equal(no.status, 400);
  assert.ok(!no.error.includes(KEY));
});

test('what a card saved stays when a Records card’s rows or people’s feedback reach it', async () => {
  for (const app of ['records', 'feedback']) {
    const a = await full(),
      had = a.desk.rowCards(a.E).size + a.desk.privateCards(a.E).size;
    a.put((l) => {
      const to = app === 'records' ? 'wc' : 'new';
      l.cables = l.cables.filter((c) => c.to !== to);
      if (app === 'records') {
        l.panes.push(pane('rec', 'records', { title: 'People' }));
        l.cables.push(cord('rec', 'rows', 'wc', 'text'));
      } else l.cables.push(cord('fb', 'events', 'new', 'events'));
    });
    assert.ok(a.desk.rowCards(a.E).size + a.desk.privateCards(a.E).size > had, `${app} reaches it`);
    assert.deepEqual(a.files.look(a.E, 'desk').saves, {}, app);
  }
});

test('a copy knows which board and version it came from, and its cards keep their tags in copies of copies', async () => {
  const a = await full(),
    first = fileOf(a, { by: 'Marigold' }),
    doc = JSON.parse(first.file),
    tags = (d) => d.boards.flatMap((x) => x.cards.map((c) => c.tag));
  assert.equal(first.status, 200, first.error);
  assert.equal(fileOf(a, { by: 'Marigold' }).file, first.file, 'the same board makes the same file');
  assert.equal(new Set([...tags(doc), ...doc.boards.map((x) => x.origin.tag)]).size, tags(doc).length + 2);
  assert.ok(doc.boards.every((x) => !x.origin.from));
  assert.equal(doc.boards[0].origin.version, a.desk.history.list(a.E, 'desk').versions[0].n);
  const b = boot('basil@example.org', []),
    i = await b.files.install(b.E, b.upload(first.file), {}),
    versions = b.desk.history.list(b.E, i.board);
  assert.deepEqual(
    [versions.origin, versions.versions.length],
    [{ version: doc.boards[0].origin.version, name: 'Morning', by: 'Marigold' }, 1],
  );
  assert.equal(a.desk.history.list(a.E, 'desk').origin, undefined);

  // A change right after installing is a version of its own, so the first one still tells what came.
  b.put((l) => {
    l.panes = l.panes.filter((p) => p.app !== 'timer');
    l.panes.push(pane('mine', 'mouse', { y: 3000 }));
  }, i.board);
  assert.deepEqual(
    b.desk.history.list(b.E, i.board).versions.map((v) => v.n),
    [2, 1],
  );
  const out = b.files.look(b.E, i.board),
    second = JSON.parse(b.files.make(b.E, i.board, { stamp: out.stamp }).file),
    [mine] = second.boards[0].cards.filter((c) => c.kind === 'mouse');
  const { tag, version, from } = second.boards[0].origin;
  assert.deepEqual([version, from], [2, { tag: doc.boards[0].origin.tag, version: doc.boards[0].origin.version }]);
  assert.notEqual(tag, from.tag);
  assert.deepEqual(
    tags(second)
      .filter((t) => t !== mine.tag)
      .sort(),
    doc.boards.flatMap((x) => x.cards.filter((c) => c.kind !== 'timer').map((c) => c.tag)).sort(),
  );

  // Back where it began, beside the first one: the same tags, and the copy's own ids.
  const home = await a.files.install(a.E, a.upload(JSON.stringify(second)), {});
  assert.equal(home.status, 200, home.error);
  assert.notEqual(home.board, 'desk');
  assert.equal(JSON.parse(fileOf(a).file).boards[0].origin.tag, from.tag, 'the first one is still itself');
});

test('a shared version stays as it was shared, however soon the board changes', async () => {
  const a = await full(),
    n = JSON.parse(fileOf(a).file).boards[0].origin.version;
  a.put((l) => {
    l.panes.push(pane('soon', 'mouse', { y: 3000 }));
  });
  const now = JSON.parse(fileOf(a).file).boards[0].origin.version;
  assert.equal(now, n + 1);
  assert.deepEqual(
    a.desk.history.look(a.E, 'desk', now).what.map((c) => [c.kind, c.card.id]),
    [['added', 'soon']],
  );
  a.put((l) => {
    l.panes.find((p) => p.id === 'soon').x = 50;
  });
  assert.equal(JSON.parse(fileOf(a).file).boards[0].origin.version, now, 'a move makes no version');
});

test('two cards with one tag that meet on a board are told apart, and looking at an export makes no tags', async () => {
  const a = await full(),
    count = () => a.db.prepare('SELECT COUNT(*) AS n FROM desk_tags').get().n;
  a.files.look(a.E, 'desk');
  assert.equal(count(), 0);
  const { file } = fileOf(a),
    i = await a.files.install(a.E, a.upload(file), {}),
    theirs = a.desk
      .list(a.E)
      .find((x) => x.id === i.board)
      .layout.panes.find((p) => p.app === 'timer');
  a.put((l) => {
    l.panes = l.panes.filter((p) => p.id !== theirs.id);
  }, i.board);
  a.put((l) => {
    l.panes.push({ ...theirs, y: 5000 });
  });
  const r = fileOf(a);
  assert.equal(r.status, 200, r.error);
  assert.equal(
    new Set(
      JSON.parse(r.file)
        .boards[0].cards.filter((c) => c.kind === 'timer')
        .map((c) => c.tag),
    ).size,
    2,
  );
});

test('files from before tags still install, and say nothing of where they came from', async () => {
  const a = await full(),
    doc = JSON.parse(fileOf(a).file);
  for (const v of [2, 3]) {
    const b = boot('basil@example.org', []),
      i = await b.files.install(b.E, b.upload(JSON.stringify(before(doc, v))), {});
    assert.equal(i.status, 200, i.error);
    assert.equal(b.desk.history.list(b.E, i.board).origin, undefined);
  }
});

test('a file of every version up to now still opens, and only the newest may say how many cords a socket takes', async () => {
  const a = boot();
  a.put((l) => {
    l.panes = [pane('ask', 'ai')];
    l.cables = [];
  });
  a.ai.save(a.E, 'ask', { ask: 'Write a haiku' });
  const doc = JSON.parse(fileOf(a).file),
    opens = async (d) => {
      const b = boot('basil@example.org', []);
      return b.files.open(b.E, b.upload(JSON.stringify(d)));
    };
  for (let version = 4; version <= VERSION; version++) {
    const o = await opens({ ...doc, version });
    assert.equal(o.status, 200, `version ${version}: ${o.error}`);
  }
  for (const version of [0, 1.5, '16', null, VERSION + 1])
    assert.equal((await opens({ ...doc, version })).status, 400, `version ${version}`);

  const whole = JSON.parse(fileOf(await full()).file);
  whole.code[0].inlets = [{ name: 'layers', type: 'text', label: 'Layers', takes: 'many' }];
  for (const b of whole.boards) b.cords = [];
  assert.match((await opens({ ...whole, version: 15 })).error, /takes/);
  assert.doesNotMatch(String((await opens({ ...whole, version: 16 })).error), /takes/);
  // And only since 23 which files a File socket opens, as plain endings.
  const file = (list) => [{ name: 'layers', type: 'file', label: 'Layers', opens: list }],
    says = async (list, version) => {
      whole.code[0].inlets = file(list);
      return String((await opens({ ...whole, version })).error);
    };
  assert.match(await says(['ttf'], 22), /opens/);
  assert.doesNotMatch(await says(['ttf'], 23), /opens/);
  for (const odd of [['a/b'], [{}], 'ttf', Array(13).fill('ttf')]) assert.match(await says(odd, 23), /opens is a list/);
  whole.code[0].inlets = [{ name: 'pitch', type: 'number', label: 'Pitch', from: -12, to: 12 }];
  assert.match((await opens({ ...whole, version: 16 })).error, /from/);
  assert.doesNotMatch(String((await opens({ ...whole, version: 17 })).error), /from/);
});

test('a Loop card goes along with its round of cords, in files since version 5, and never the runs somebody allowed', async () => {
  const a = boot(),
    { E } = a;
  a.put((l) => {
    l.panes = [pane('loop', 'loop', { title: 'Haiku', rounds: 40, wait: true }), pane('poet', 'ai', { x: 600 })];
    l.cables = [cord('poet', 'text', 'loop', 'back'), cord('loop', 'round', 'poet', 'text')];
  });
  a.ai.save(E, 'poet', { ask: 'Write a haiku' });
  const r = fileOf(a),
    doc = JSON.parse(r.file),
    l = doc.boards[0].cards.find((c) => c.kind === 'loop');
  assert.ok(doc.version >= 5);
  assert.equal(l.rounds, 40);
  assert.equal(l.title, 'Haiku');
  assert.equal(doc.boards[0].cords.length, 2);
  assert.ok(!Object.keys(l).some((k) => ['wait', 'allowed', 'approved', 'budget'].includes(k)));
  const b = boot('clover@example.com', []);
  assert.equal((await b.files.install(b.E, b.upload(JSON.stringify({ ...doc, version: 4 })), {})).status, 400);
  const done = await b.files.install(b.E, b.upload(JSON.stringify(doc)), {});
  assert.equal(done.status, 200, done.error);
  const got = b.desk.list(b.E).find((x) => x.layout.panes.some((p) => p.app === 'loop')).layout,
    card = got.panes.find((p) => p.app === 'loop');
  assert.equal(got.cables.length, 2);
  assert.equal(card.rounds, 40);
  assert.equal(card.title, 'Haiku');
});

test('a cord into a control goes along in a file, and a control nothing goes into doesn’t', async () => {
  const a = boot(),
    b = boot('basil@example.org', []),
    at = { name: 'at-attack', type: 'number', label: 'Attack' };
  a.put((l) => {
    l.panes.push(pane('s', 'slider'), pane('e', 'env', { y: 400, controls: [at], sockets: true }));
    l.cables.push(cord('s', 'level', 'e', 'at-attack'));
  });
  const f = fileOf(a);
  assert.equal(f.status, 200, f.error);
  const r = await b.files.install(b.E, b.upload(f.file), {});
  assert.equal(r.status, 200, r.error);
  const l = r.boards[0].layout,
    env = l.panes.find((p) => p.app === 'env');
  assert.deepEqual(env.controls, [at]);
  assert.equal(env.sockets, true);
  assert.deepEqual(
    l.cables.map((c) => c.in),
    ['at-attack'],
  );
  const with1 = (fn) => {
    const d = JSON.parse(f.file);
    fn(
      d.boards[0],
      d.boards[0].cards.find((c) => c.kind === 'env'),
      d,
    );
    return b.files.install(b.E, b.upload(JSON.stringify(d)), {});
  };
  const none = await with1((board) => {
    board.cords = [];
  });
  assert.equal(none.status, 200, none.error);
  assert.equal(none.boards[0].layout.panes.find((p) => p.app === 'env').controls, undefined);
  for (const [what, fn] of Object.entries({
    'one it doesn’t have': (_, c) => {
      c.controls = [{ ...at, name: 'at-nothing' }];
    },
    'more than a control says': (_, c) => {
      c.controls = [{ ...at, code: 'x' }];
    },
    'one in a file from before controls': (_, c, d) => {
      d.version = 6;
    },
    'a cord into none': (_, c) => {
      delete c.controls;
    },
  }))
    assert.notEqual((await with1(fn)).status, 200, what);
});

test('a cord into a list goes along in a file, but not in one from before lists', async () => {
  const a = boot(),
    at = { name: 'at-attack', type: 'number', label: 'Attack' };
  a.put((l) => {
    l.panes.push(pane('s', 'slider'), pane('e', 'env', { y: 400, controls: [at] }));
    l.cables.push(cord('s', 'level', 'e', 'at-attack'));
  });
  const b = boot('basil@example.org', []),
    doc = JSON.parse(fileOf(a).file),
    env = doc.boards[0].cards.find((c) => c.kind === 'env'),
    install = (d) => b.files.install(b.E, b.upload(JSON.stringify(d)), {});
  assert.equal((await install({ ...doc, version: 10 })).status, 200);
  env.controls = [{ ...at, type: 'list' }];
  assert.equal((await install({ ...doc, version: 10 })).status, 400);
  assert.equal((await install(doc)).status, 400, 'Hetu’s own cards have no list that takes steps');
});

test('a card’s border goes along in a file, and one from before borders can’t have any', async () => {
  const a = boot();
  a.put((l) => {
    l.panes = [pane('one', 'slider', { edge: 'id', edgeColour: '#12ab9f' }), pane('two', 'slider', { x: 600 })];
  });
  const doc = JSON.parse(fileOf(a).file);
  assert.deepEqual(
    doc.boards[0].cards.map((c) => c.edge),
    ['id', undefined],
  );
  const b = boot('clover@example.com', []),
    install = (d) => b.files.install(b.E, b.upload(JSON.stringify(d)), {}),
    odd = structuredClone(doc);
  odd.boards[0].cards[0].edge = 'red';
  assert.equal((await install({ ...doc, version: 5 })).status, 400);
  assert.equal((await install(odd)).status, 400);
  const done = await install(doc);
  assert.equal(done.status, 200, done.error);
  const [one] = b.desk.list(b.E).find((x) => x.id === done.board).layout.panes;
  assert.deepEqual([one.edge, one.edgeColour], ['id', '#12ab9f']);
  assert.notEqual(one.id, 'one', 'a new id, so new dots');
});

test('the name somebody gave a card goes along, but not what a note or an app is called', async () => {
  const a = boot();
  a.put((l) => {
    l.panes = [
      pane('one', 'slider', { name: 'Warmth' }),
      pane('two', 'note', { x: 600, piece: 'secretpiece1', name: 'Mum’s letter' }),
      pane('three', 'invento', { x: 1200, name: 'Attic' }),
    ];
  });
  const { file } = fileOf(a),
    doc = JSON.parse(file);
  assert.deepEqual(
    doc.boards[0].cards.map((c) => c.name),
    ['Warmth', undefined, undefined],
  );
  assert.ok(!/Mum|Attic/.test(file));
  const b = boot('clover@example.com', []),
    install = (d) => b.files.install(b.E, b.upload(JSON.stringify(d)), {}),
    other = (fn) => {
      const d = structuredClone(doc);
      fn(d.boards[0].cards, d);
      return d;
    };
  for (const [what, d] of Object.entries({
    'one in an older file': { ...doc, version: 9 },
    'one that reads backwards': other((c) => {
      c[0].name = 'abc\u202Edef';
    }),
    'one too long': other((c) => {
      c[0].name = 'x'.repeat(61);
    }),
    'an empty one': other((c) => {
      c[0].name = '';
    }),
    'one on an empty place': other((c) => {
      c[1].name = 'Hi';
    }),
  }))
    assert.equal((await install(d)).status, 400, what);
  const done = await install(doc);
  assert.equal(done.status, 200, done.error);
  assert.equal(b.desk.list(b.E).find((x) => x.id === done.board).layout.panes[0].name, 'Warmth');
});

/** A desk of someone who isn't the owner, beside Fran's, on one Hetu. */
async function withGuests() {
  const FRAN = 'fran@example.com',
    LIB = 'https://cdn.jsdelivr.net/npm/x@1/x.js',
    got = [],
    fetchImpl = async (u) => {
      got.push(String(u));
      return new Response('window.X = 1;');
    };
  const db = new DatabaseSync(':memory:'),
    isOwner = (e) => e === FRAN,
    desk = makeDesk({ db }),
    made = makeMade({ db, desk, fetchImpl, fetches: isOwner }),
    patches = makePatches({ db, desk });
  const files = makeBoardFiles({
    db,
    desk,
    made,
    patches,
    sources: (e) => (isOwner(e) ? ['invento', 'notes'] : ['invento']),
    isOwner,
  });
  const send = (e, text) => {
    const id = crypto.randomBytes(16).toString('hex');
    assert.equal(files.piece(e, id, 0, 1, gzipSync(text)).status, 200);
    return id;
  };
  const file = (code, more = {}, kinds = []) => {
    const { artifact } = made.tool(FRAN, 'artifact_make', {
        about: 'A card to test with',
        name: 'Lamp',
        code,
        place: false,
        ...more,
      }),
      b = desk.list(FRAN)[0];
    b.layout.panes = [
      pane('m', 'made', {
        made: artifact,
        title: 'Lamp',
        ports: { in: [], out: [] },
        ...(more.hosts ? { api: true } : {}),
      }),
      ...kinds.map((k, i) => pane(`k${i}`, k, { x: 600 * (i + 1) })),
    ];
    assert.equal(desk.put(FRAN, b.id, b).status, 200);
    const l = files.look(FRAN, b.id),
      r = files.make(FRAN, b.id, { stamp: l.stamp });
    assert.equal(r.status, 200, r.error);
    return r.file;
  };
  return { FRAN, LIB, got, db, desk, made, files, send, file };
}

test('someone who isn’t the owner installs on their own desk, is told what won’t work, and nothing of the owner’s changes', async () => {
  const a = await withGuests(),
    G = 'friend@example.com',
    text = a.file(CODE, { hosts: ['api.weather.example'] }, ['hook', 'send', 'slider', 'paint', 'style']),
    before = JSON.stringify([a.desk.list(a.FRAN), a.made.list(a.FRAN)]);
  const id = a.send(G, text),
    seen = await a.files.open(G, id),
    by = Object.fromEntries(seen.doc.boards[0].cards.map((c) => [c.kind, seen.wont[c.id]]));
  assert.equal(seen.guest, true);
  assert.match(by.made, /can’t ask api\.weather\.example/);
  assert.ok(by.hook && by.send);
  assert.deepEqual([by.slider, by.paint, by.style], [undefined, undefined, undefined]);
  assert.equal((await a.files.open(a.FRAN, id)).status, 400, 'a file on its way in is its own person’s');
  const r = await a.files.install(G, id, {});
  assert.equal(r.status, 200, r.error);
  const card = r.boards[0].layout.panes.find((p) => p.app === 'made'),
    art = a.made.get(G, card.made);
  assert.equal(art.held, true);
  assert.equal(await a.made.page(G, art.id, 1), null, 'nothing runs before a yes');
  assert.equal((await a.made.letRun(G, art.id, art.stamp)).status, 200);
  assert.ok(await a.made.page(G, art.id, 1));
  assert.equal(a.made.get(a.FRAN, art.id), null);
  assert.equal(JSON.stringify([a.desk.list(a.FRAN), a.made.list(a.FRAN)]), before);
  assert.equal((await a.files.open(a.FRAN, a.send(a.FRAN, text))).wont, undefined);
});

test('nothing is fetched for someone who isn’t the owner: a card runs on what the owner’s cards got', async () => {
  const a = await withGuests(),
    G = 'friend@example.com',
    text = a.file(`<script src="${a.LIB}"></script>${CODE}`);
  const r = await a.files.install(G, a.send(G, text), {}),
    art = a.made.get(G, r.boards[0].layout.panes[0].made);
  const no = await a.made.letRun(G, art.id, art.stamp);
  assert.equal(no.status, 403);
  assert.match(no.error, /loads something/);
  assert.deepEqual(a.got, []);
  assert.equal(a.made.get(G, art.id).held, true);
  const hers = a.made.list(a.FRAN)[0];
  assert.equal((await a.made.letRun(a.FRAN, hers.id, hers.stamp ?? a.made.get(a.FRAN, hers.id).stamp)).status, 200);
  assert.equal(a.got.length, 1);
  assert.equal((await a.made.letRun(G, art.id, art.stamp)).status, 200);
  assert.equal(a.got.length, 1);
});

test('someone who isn’t the owner has only so much room, and cards on none of their boards go only after a yes', async () => {
  const a = await withGuests(),
    G = 'friend@example.com',
    doc = JSON.parse(a.file(`${CODE}<!--${'x'.repeat(200_000)}-->`));
  // Nine cards, each with code of its own: 1.8 million characters.
  const [board] = doc.boards,
    card = board.cards[0],
    many = Array.from({ length: 9 }, (_, i) => i + 1);
  board.cards = many.map((i) => ({ ...card, id: `c${i}`, code: `a${i}`, tag: crypto.randomBytes(16).toString('hex') }));
  doc.code = many.map((i) => ({ ...doc.code[0], id: `a${i}`, code: [...doc.code[0].code, `<!--${i}-->`] }));
  const text = JSON.stringify(doc),
    put = async (e = G, body = {}) => a.files.install(e, a.send(e, text), body),
    first = await put();
  assert.equal(first.status, 200, first.error);
  assert.equal((await put()).status, 200);
  const no = await put();
  assert.equal(no.status, 400);
  assert.match(no.error, /no room/);
  assert.equal(a.made.list(G).length, 18, 'what’s on a board stays');
  // Two cards off a board don't make enough room, so nobody's asked and they stay.
  const [one] = a.desk.list(G).filter((b) => b.id === first.board),
    all = one.layout.panes;
  assert.equal(
    a.desk.put(G, one.id, {
      ...one,
      layout: { ...one.layout, panes: all.slice(2), deck: all.slice(2).map((p) => p.id) },
    }).status,
    200,
  );
  assert.equal((await put()).status, 400);
  assert.equal(a.made.list(G).length, 18, 'a refused install deletes nothing');
  assert.equal(a.desk.remove(G, first.board).status, 200);
  const asks = await put();
  assert.equal(asks.status, 409);
  assert.match(asks.error, /9 custom cards that are on none of your boards/);
  assert.equal(asks.spare.length, 9);
  assert.equal(a.made.list(G).length, 18);
  assert.equal((await put(G, { drop: asks.spare.slice(1) })).status, 409, 'only what they were shown');
  assert.equal(a.made.list(G).length, 18);
  // Trouble after that brings them back.
  const put1 = a.desk.put;
  a.desk.put = () => ({ status: 400, error: 'No.' });
  assert.equal((await put(G, { drop: asks.spare })).status, 400);
  a.desk.put = put1;
  assert.equal(a.made.list(G).length, 18);
  assert.equal((await put(G, { drop: asks.spare })).status, 200);
  assert.equal(a.made.list(G).length, 18);
  for (let i = 0; i < 3; i++) assert.equal((await put(a.FRAN)).status, 200, 'the owner has no such limit');
});

test('files of people who aren’t the owner push out each other’s, never the owner’s', async () => {
  const a = await withGuests(),
    text = a.file(CODE),
    hers = a.send(a.FRAN, text),
    ids = Array.from({ length: 4 }, (_, i) => [`g${i}@example.com`, a.send(`g${i}@example.com`, text)]);
  assert.equal((await a.files.open(...ids[0])).status, 400);
  assert.equal((await a.files.open(...ids[1])).status, 200);
  assert.equal((await a.files.open(a.FRAN, hers)).status, 200);
  a.send(ids[3][0], text);
  assert.equal((await a.files.open(...ids[3])).status, 400, 'one each');
});

test('over the web: a signed-in friend may install and change their own copy’s code, and not export; nobody signed out may do either', async (t) => {
  const a = await withGuests(),
    text = a.file(CODE),
    env = { ...POLICY_ENV, OWNER_EMAILS: a.FRAN };
  const w = await bootAuth(t, {
    env,
    dev: 'friend@example.com',
    files: ({ desk, made, db, auth }) =>
      makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }), isOwner: auth.isOwner }),
  });
  const own = { origin: w.base },
    id = crypto.randomBytes(16).toString('hex'),
    up = () => w.call(`/desk/api/files/${id}?piece=0&of=1`, { method: 'PUT', raw: gzipSync(text), headers: own });
  assert.equal((await up()).status, 401);
  await w.call('/login');
  assert.equal((await up()).status, 200);
  assert.equal(
    (await w.call(`/desk/api/files/${id}/install`, { method: 'POST', body: {} })).status,
    403,
    'only from Hetu’s own page',
  );
  const r = await w.call(`/desk/api/files/${id}/install`, { method: 'POST', body: {}, headers: own });
  assert.equal(r.status, 200);
  const { board, made } = await r.json(),
    at = `/desk/api/made/${made[0].id}`;
  for (const [p, method] of [
    [`/desk/api/boards/${board}/file`, 'GET'],
    [`/desk/api/boards/${board}/file`, 'POST'],
  ])
    assert.equal(
      (await w.call(p, { method, ...(method === 'GET' ? {} : { body: {} }), headers: own })).status,
      404,
      `${method} ${p}`,
    );
  assert.equal((await w.call(at)).status, 200);
});

test('someone who isn’t the owner opens or installs one file at a time, and only so many an hour', async () => {
  const a = await withGuests(),
    G = 'friend@example.com',
    text = a.file(CODE),
    id = a.send(G, text);
  const two = await Promise.all([a.files.open(G, id), a.files.open('Friend@Example.com', id)]);
  assert.deepEqual(
    two.map((r) => r.status),
    [200, 429],
  );
  for (let i = 1; i < 30; i++) assert.equal((await a.files.open(G, id)).status, 200);
  const no = await a.files.open(G, id);
  assert.equal(no.status, 429);
  assert.match(no.error, /one hour/);
  assert.equal((await a.files.install(G, id, {})).status, 429);
  assert.equal((await a.files.open('other@example.com', a.send('other@example.com', text))).status, 200);
  const hers = a.send(a.FRAN, text);
  for (let i = 0; i < 40; i++) assert.equal((await a.files.open(a.FRAN, hers)).status, 200);
});

test('a file made to be slow to read doesn’t hold up everyone else', async () => {
  const a = await withGuests(),
    doc = JSON.parse(a.file(CODE)),
    [board] = doc.boards,
    card = board.cards[0],
    N = 180_000;
  const pad = (head, unit) => head + unit.repeat(Math.floor((N - head.length) / unit.length)),
    open = '<script '.repeat(299);
  for (const [what, code] of Object.entries({
    'tags that never close': pad(open, 'a '),
    'with quoted values': pad(open, `"${'x'.repeat(60)}"`),
    'with an open quote': pad(`${open}"`, 'a'),
    'link tags': pad('<link '.repeat(299), 'a '),
    'other open tags': pad('', '<a'),
    imports: pad('', 'import a\n'),
    hosts: pad('', 'fetch( '),
    'no end tag': pad('<script>'.repeat(299), 'a '),
    'nearly an end tag': pad('<script>'.repeat(299), `</script${' '.repeat(2000)}`),
  })) {
    const many = Array.from({ length: 15 }, (_, i) => i + 1);
    board.cards = many.map((i) => ({
      ...card,
      id: `c${i}`,
      code: `a${i}`,
      tag: crypto.randomBytes(16).toString('hex'),
    }));
    doc.code = many.map((i) => ({ ...doc.code[0], id: `a${i}`, code: [...code.split('\n'), `<!--${i}-->`] }));
    const e = `${what.replace(/\W/g, '')}@example.com`,
      id = a.send(e, JSON.stringify(doc));
    let last = performance.now(),
      worst = 0;
    const beat = () => {
        const t = performance.now();
        worst = Math.max(worst, t - last);
        last = t;
      },
      timer = setInterval(beat, 5);
    const r = await a.files.install(e, id, {});
    clearInterval(timer);
    beat();
    assert.equal(r.status, 200, `${what}: ${r.error}`);
    assert.ok(worst < 1000, `${what}: everyone waited ${Math.round(worst)} ms`);
  }
});

test('a Style card goes along with its name only, which is the start of its look, and that is pointed out', async () => {
  const a = boot();
  a.put((l) =>
    l.panes.push({ id: 'st', app: 'style', title: 'Ink, as mail@someone.example draws', x: 0, y: 0, w: 480, h: 400 }),
  );
  const l = a.files.look(a.E, 'desk'),
    c = l.doc.boards[0].cards.find((x) => x.kind === 'style');
  assert.equal(c.title, 'Ink, as mail@someone.example draws');
  assert.match(JSON.stringify(l.notes[c.id]), /Its name/);
  const doc = JSON.parse(fileOf(a).file);
  doc.boards[0].cards.find((x) => x.kind === 'style').title = 'x'.repeat(301);
  assert.match(
    (await a.files.open(a.E, a.upload(JSON.stringify(doc)))).error,
    /name/,
    'and a name from outside is checked',
  );
});

test('a Source card goes along with what it reads, without the address, the words or the repo', async () => {
  const a = boot(),
    b = boot('basil@example.org', ['invento'], 'https://desk.basil.example'),
    at = (id, y, more) => ({ id, app: 'source', x: 0, y, w: 480, h: 336, ...more });
  a.put((l) => {
    l.panes = [
      at('w', 0, { from: 'web', url: 'https://heron.example/private' }),
      at('s', 384, { from: 'search', words: 'grey herons' }),
      at('g', 768, { from: 'github', repo: 'ada/herons' }),
      { id: 'n', app: 'note', x: 528, y: 0, w: 480, h: 336 },
    ];
  });
  const { file } = fileOf(a);
  assert.doesNotMatch(file, /heron/);
  const id = b.upload(file),
    o = await b.files.open(b.E, id);
  assert.equal(o.status, 200, o.error);
  const cards = o.doc.boards[0].cards;
  assert.deepEqual(
    cards.filter(isPlace).map((c) => c.app),
    ['note'],
  );
  assert.deepEqual(
    packLabels(o.doc).map((l) => l.key),
    ['site', 'seek', 'yours'],
  );
  const r = await b.files.install(b.E, id, { plug: {}, tz: 'Europe/Paris' });
  assert.equal(r.status, 200, r.error);
  const l = r.boards.find((x) => x.id === r.board).layout;
  assert.deepEqual(
    l.panes.filter((p) => p.app === 'source').map((p) => [p.from, p.url || p.words || p.repo || '']),
    [
      ['web', ''],
      ['search', ''],
      ['github', ''],
    ],
  );
});
