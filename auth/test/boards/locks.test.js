import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeHeldNotes } from '../../src/cards/held-notes.js';
import { bootAuth, device, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  card = (id, app = 'slider', more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
function world() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    records = makeRecords({ db, desk }),
    patches = makePatches({ db, desk });
  const w = { db, desk, made, records, patches, board: (id = 'desk') => desk.list(FRAN).find((b) => b.id === id) };
  /** Save a board after fn changed it, as the desk's page would. */
  w.save = (fn, id = 'desk') => {
    const b = structuredClone(w.board(id));
    fn(b.layout);
    return desk.put(FRAN, id, b);
  };
  w.mark = (...ids) => desk.locks.set(FRAN, ids, true);
  /** The same, with these boards open. */
  w.open = (ids, fn) =>
    desk.locks.during((board) => {
      if (!ids.includes(board)) throw new Error(`open ${board}`);
    }, fn);
  desk.put(FRAN, 'desk', {
    ...w.board(),
    layout: {
      panes: [
        card('a', 'slider', { value: 0.2 }),
        card('b', 'filter', { filter: { kind: 'blur', amount: 0.5 } }),
        card('c', 'wave'),
      ],
      cables: [{ from: 'a', out: 'level', to: 'b', in: 'amount' }],
    },
  });
  return w;
}

test('a sensitive card: what it is needs the check, where it sits and how it looks don’t', async () => {
  const w = world();
  w.mark('b');
  const goes = [
    (l) => Object.assign(l.panes[1], { x: 100, w: 700, collapsed: true, colour: 'violet', icon: 'lock' }),
    (l) => {
      l.panes[0].value = 0.9;
    },
    (l) => {
      l.panes.push(card('d'));
    },
    (l) => {
      l.camera.x = 9;
    },
    (l) => {
      l.cables[0].wireless = true;
    },
  ];
  for (const fn of goes) assert.equal(w.save(fn).status, 200, String(fn));
  const waits = [
    (l) => {
      l.panes[1].filter.amount = 0.9;
    },
    (l) => {
      l.cables = [];
    },
    (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'b');
    },
    (l) => {
      l.cables.push({ from: 'c', out: 'level', to: 'b', in: 'amount' });
    },
    (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'a');
    },
  ];
  for (const fn of waits) {
    const { version } = w.board(),
      r = w.save(fn);
    assert.equal(r.status, 423, String(fn));
    assert.equal(r.locked, 'desk');
    assert.equal(w.board().version, version, 'nothing was saved');
    await assert.rejects(
      w.open(['other'], () => w.save(fn)),
      /open desk/,
    );
  }
  assert.equal((await w.open(['desk'], () => w.save(waits[0]))).status, 200);
  assert.equal(
    w.save((l) => {
      l.panes[1].filter.amount = 0.1;
    }).status,
    423,
    'only for that request',
  );
});

test('a sensitive card’s sockets show with one press, and a cord into one of its sliders needs the check', async () => {
  const w = world();
  w.save((l) => {
    l.panes.push(card('e', 'env'));
  });
  w.mark('e');
  assert.equal(
    w.save((l) => {
      l.panes.at(-1).sockets = true;
    }).status,
    200,
  );
  assert.equal(w.board().layout.panes.at(-1).sockets, true);
  const plug = (l) => {
    l.panes.at(-1).controls = [{ name: 'at-attack', type: 'number', label: 'Attack' }];
    l.cables.push({ from: 'a', out: 'level', to: 'e', in: 'at-attack' });
  };
  assert.equal(w.save(plug).status, 423);
  assert.equal((await w.open(['desk'], () => w.save(plug))).status, 200);
  assert.equal(w.board().layout.cables.at(-1).in, 'at-attack');
});

test('passing by a card in front of a sensitive one lets something else into it, so that needs the check', async () => {
  const w = world(),
    pass = (l) => {
      l.panes.find((p) => p.id === 'r').off = true;
    },
    back = (l) => {
      delete l.panes.find((p) => p.id === 'r').off;
    };
  w.save((l) => {
    l.panes.push(card('r', 'range'));
    l.cables = [
      { from: 'a', out: 'level', to: 'r', in: 'level' },
      { from: 'r', out: 'level', to: 'b', in: 'amount' },
    ];
  });
  assert.equal(w.save(pass).status, 200, 'nothing is sensitive yet');
  assert.equal(w.save(back).status, 200);
  w.mark('b');
  assert.equal(w.save(pass).status, 423);
  assert.equal((await w.open(['desk'], () => w.save(pass))).status, 200);
  assert.equal(
    w.save((l) => {
      l.cables[0].from = 'c';
    }).status,
    423,
    'what goes past it now ends in the sensitive card',
  );
  assert.equal(
    w.save((l) => {
      l.panes.find((p) => p.id === 'r').x = 200;
    }).status,
    200,
  );
  assert.equal(w.save(back).status, 423);
});

test('what feeds a sensitive card needs the check while it’s frozen too, and freezing it doesn’t', async () => {
  const w = world(),
    of = (l, id) => l.panes.find((p) => p.id === id);
  w.save((l) => {
    l.panes.push(card('r', 'range', { off: true }));
    l.cables = [
      { from: 'a', out: 'level', to: 'r', in: 'level' },
      { from: 'r', out: 'level', to: 'b', in: 'amount' },
    ];
  });
  w.mark('b');
  const swap = (l) => {
    l.cables[0].from = 'c';
  };
  assert.equal(w.save(swap).status, 423, 'while it runs');
  assert.equal(
    w.save((l) => {
      of(l, 'b').frozen = 1_790_000_000_000;
    }).status,
    200,
  );
  assert.ok(of(w.board().layout, 'b').frozen);
  assert.equal(w.save(swap).status, 423, 'while it’s frozen');
  assert.equal(
    w.save((l) => {
      l.cables = [];
    }).status,
    423,
  );
  assert.equal(
    w.save((l) => {
      of(l, 'r').frozen = 1_790_000_000_000;
    }).status,
    200,
  );
  assert.equal(w.save(swap).status, 423, 'nor while the one before it is');
  assert.equal(
    w.save((l) => {
      delete of(l, 'b').frozen;
    }).status,
    200,
    'and unfreezing changes nothing in it',
  );
});

test('what a request leaves running doesn’t carry the check along', async () => {
  const w = world();
  w.mark('b');
  let later;
  await w.open(['desk'], () => {
    later = new Promise((r) => setTimeout(r, 5)).then(() =>
      w.save((l) => {
        l.panes[1].filter.amount = 0.9;
      }),
    );
  });
  assert.equal((await later).status, 423);
});

test('deleting it and undoing that, moving it to another board, and deleting or going back a board', async () => {
  const w = world();
  w.desk.put(FRAN, 'two', { name: 'Two', position: 1, layout: {} });
  w.mark('a');
  const pane = w.board().layout.panes[0],
    gone = (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'a');
    };
  await assert.rejects(
    w.open(['two'], () =>
      w.save((l) => {
        l.panes.push(pane);
      }, 'two'),
    ),
    /open desk/,
    'a second one of it can’t be put elsewhere and changed there',
  );
  assert.equal((await w.open(['desk'], () => w.save(gone))).status, 200);
  assert.equal(
    w.save((l) => {
      l.panes.push(pane);
    }).status,
    200,
    'undone',
  );
  assert.equal(w.desk.remove(FRAN, 'desk').status, 423);
  assert.equal(w.desk.goBack(FRAN, 'desk', 1).status, 423);
  assert.equal(w.desk.remove(FRAN, 'two').status, 200);
});

test('a card inside a board’s card: a cord to it from outside counts', () => {
  const w = world();
  w.desk.put(FRAN, 'in', { name: 'In', position: 1, layout: { panes: [card('deep')] } });
  w.mark('deep');
  assert.equal(
    w.save((l) => {
      l.panes.push({ ...card('f', 'folder'), board: 'in' });
    }).status,
    200,
  );
  assert.equal(
    w.save((l) => {
      l.cables.push({ from: 'c', out: 'level', to: 'f.deep', in: 'level' });
    }).status,
    423,
  );
});

test('a second card with the same id doesn’t get past it', async () => {
  const w = world();
  w.mark('a');
  const r = w.save((l) => {
    l.panes.push(card('a', 'slider', { value: 0.9 }));
  });
  assert.equal(r.status, 200);
  assert.deepEqual(
    w
      .board()
      .layout.panes.filter((p) => p.id === 'a')
      .map((p) => p.value),
    [0.2],
    'a board holds one card of an id, the first',
  );
  const twins = structuredClone(w.board().layout);
  twins.panes.push(card('a', 'slider', { value: 0.9 }));
  assert.equal(w.desk.locks.layout(FRAN, 'desk', w.board().layout, twins).status, 423);
});

test('a custom card’s name and ports on the board are its artifact’s', async () => {
  const w = world(),
    { artifact, card: id } = w.made.tool(FRAN, 'artifact_make', { name: 'Dial', code: '<p>1</p>', board: 'desk' }),
    at = (l) => l.panes.find((p) => p.id === id);
  w.mark(id);
  assert.equal(
    w.save((l) => {
      at(l).title = 'Bank';
    }).status,
    423,
  );
  assert.equal(
    w.save((l) => {
      at(l).api = true;
    }).status,
    423,
  );
  assert.equal(
    w.save((l) => {
      at(l).ports = { in: [{ name: 'x', label: 'X', type: 'text' }], out: [] };
    }).status,
    423,
  );
  w.db.prepare('UPDATE desk_made SET name = ? WHERE id = ?').run('Knob', artifact);
  assert.equal(
    w.save((l) => {
      at(l).title = 'Knob';
    }).status,
    200,
    'the page copies what changed there',
  );
});

test('an agent: refused with words it can pass on, for the card, its artifact and its rows', async () => {
  const w = world(),
    tool = (name, args) => w.made.tool(FRAN, name, args);
  const { artifact, card: id } = tool('artifact_make', { name: 'Dial', code: '<p>1</p>', board: 'desk' });
  assert.equal(tool('artifact_update', { artifact, from_version: 1, code: '<p>2</p>' }).status, 200);
  w.mark(id);
  assert.equal(
    tool('board_get', { board: 'desk' }).board.cards.find((c) => c.id === id).sensitive,
    'Only Fran changes this card, on the desk.',
  );
  for (const [name, args] of [
    ['artifact_update', { artifact, from_version: 2, code: '<p>3</p>' }],
    ['artifact_update', { artifact, howto: 'Turn it.' }],
    ['artifact_update', { artifact, name: 'Knob' }],
    ['board_remove_card', { board: 'desk', card: id }],
  ]) {
    const r = tool(name, args);
    assert.equal(r.status, 400, name);
    assert.match(r.message, /marked this (card )?as (sensitive|private)/);
  }
  assert.equal(w.made.get(FRAN, artifact).version, 2);
  assert.equal(w.made.setHowto(FRAN, artifact, { text: 'x', was: w.made.howto(FRAN, artifact).stamp }).status, 423);
  assert.equal(w.made.remove(FRAN, artifact).status, 423);
  assert.equal(w.made.keep(FRAN, id, { state: '1' }).status, 200, 'what it saves while it’s used');
  const e = w.made.edit(FRAN, artifact);
  assert.equal((await w.made.save(FRAN, artifact, { rev: e.draft.rev, code: '<p>4</p>' })).status, 423);
  assert.equal(
    (await w.open(['desk'], () => w.made.save(FRAN, artifact, { rev: e.draft.rev, code: '<p>4</p>' }))).status,
    200,
  );
});

test('rows and patches: by hand they wait, by a cord they come in', () => {
  const w = world();
  w.save((l) => {
    l.panes.push(card('r', 'records'), card('pd1', 'pd'));
  });
  w.mark('r', 'pd1');
  const by = (body) => w.records.change(FRAN, 'r', body),
    log = [{ n: 'one', put: { Name: 'x' } }];
  assert.equal(by({ changes: [{ put: 'r-1', vals: {}, fresh: true }] }).status, 423);
  assert.equal(by({ log }).status, 423, 'no cord goes there');
  w.desk.locks.set(FRAN, ['r'], false);
  w.save((l) => {
    l.cables.push({ from: 'c', out: 'level', to: 'r', in: 'log' });
  });
  w.mark('r');
  assert.equal(by({ log }).rows.length, 1);
  assert.equal(
    w.patches.put(FRAN, 'pd1', { files: { 'a.pd': '#N canvas 0 0 100 100 10;' }, main: 'a.pd' }).status,
    423,
  );
});

test('the notes service is told which notes are held, and told again until it knows', async () => {
  const w = world(),
    heard = [];
  let up = false,
    lost = false,
    time = 1e12;
  w.save((l) => {
    l.panes.push(card('n', 'note', { piece: 'abcd1234' }));
  });
  const h = makeHeldNotes({
    desk: w.desk,
    email: FRAN,
    pieces: { url: 'http://x', token: 't' },
    fetchImpl: async (u, o) => {
      if (!up) throw new Error('down');
      heard.push(JSON.parse(o.body).ids);
      if (lost) throw new Error('lost');
      return new Response('{}');
    },
    now: () => time,
  });
  w.mark('n');
  assert.equal(await h.sync(), false);
  up = true;
  assert.equal(await h.sync(), true);
  assert.deepEqual(heard, [['abcd1234']]);
  await h.sync();
  assert.equal(heard.length, 1, 'nothing new to say');
  time += 11 * 60_000;
  await h.sync();
  assert.equal(heard.length, 2, 'and now and then anyway');
  w.save((l) => {
    l.panes.push(card('n2', 'note', { piece: 'efgh5678' }));
  });
  lost = true;
  w.desk.locks.set(FRAN, ['n2'], true);
  assert.equal(await h.sync(), false);
  w.desk.locks.set(FRAN, ['n2'], false);
  lost = false;
  assert.equal(await h.sync(), true);
  assert.deepEqual(heard.at(-1), ['abcd1234'], 'it had heard the other list, though its answer was lost');
  h.stop();
});

test('Work’s held notes are told under Work’s own name, never to the graph, and one that isn’t heard holds up nobody', async () => {
  const w = world(),
    WORK = `space:${'a'.repeat(32)}`,
    heard = [];
  let spaces = [],
    deaf = '';
  const h = makeHeldNotes({
    desk: w.desk,
    email: FRAN,
    spaces: () => spaces,
    pieces: { url: 'http://pieces', token: 't' },
    graph: { url: 'http://graph', token: 'g' },
    fetchImpl: async (u, o) => {
      const whose = o.headers['x-pieces-email'];
      if (deaf && whose === deaf) throw new Error('down');
      heard.push(whose ? [whose, JSON.parse(o.body).ids] : 'graph');
      return new Response('{}');
    },
  });
  await h.sync();
  assert.deepEqual(heard.splice(0), [[FRAN, []], 'graph'], 'no Work, nothing said of one');
  spaces = [WORK];
  w.desk.put(WORK, 'desk', {
    ...w.desk.list(WORK).find((b) => b.id === 'desk'),
    layout: { panes: [card('wn', 'note', { piece: 'work1234' })], cables: [] },
  });
  await h.sync();
  assert.deepEqual(heard.splice(0), [[WORK, []]]);
  w.desk.locks.set(WORK, ['wn'], 'private');
  assert.equal(h.behind(WORK), true);
  assert.equal(h.behind(FRAN), false, 'Personal isn’t behind for it');
  assert.equal(await h.sync(), true);
  assert.deepEqual(heard.splice(0), [[WORK, ['work1234']]], 'and the graph hears nothing');
  assert.equal(h.behind(WORK), false);
  w.save((l) => l.panes.push(card('n', 'note', { piece: 'abcd1234' })));
  w.desk.locks.set(FRAN, ['n'], 'private');
  deaf = FRAN;
  w.desk.locks.set(WORK, ['wn'], false);
  assert.equal(await h.sync(), false);
  assert.deepEqual([h.behind(FRAN), h.behind(WORK)], [true, false]);
  h.stop();
});

/** A desk with someone signed in who has a passkey. */
async function signedIn(t, more = {}) {
  const w = await bootAuth(t, more),
    origin = w.base;
  w.send = async (p, body = {}, method = 'POST') => {
    const r = await w.call(p, { method, body, headers: { origin } });
    return { status: r.status, ...(await r.json()) };
  };
  await w.call('/login?rd=/');
  w.enrol = async () => {
    await w.call('/login?check=add&rd=/');
    const d = device(origin),
      { options } = await w.send('/desk/api/passkeys/new');
    assert.equal((await w.send('/desk/api/passkeys', d.make(options))).status, 200);
    w.device = d;
  };
  w.pass = async (step, of) => {
    const { options } = await w.send('/desk/api/passkeys/ask', { step, of });
    return w.send('/desk/api/passkeys/check', w.device.sign(options));
  };
  w.state = async () => (await w.call('/desk/api/state')).json();
  w.put = async (fn, id = 'desk') => {
    const b = (await w.state()).boards.find((x) => x.id === id);
    fn(b.layout);
    return w.send(`/desk/api/boards/${id}`, b, 'PUT');
  };
  return w;
}

test('over the web: marking asks for a passkey first, one check opens a board for a while, and it can be closed', async (t) => {
  const w = await signedIn(t);
  await w.put((l) => {
    l.panes.push(card('a', 'slider', { value: 0.2 }), card('b'));
  });
  await w.send('/desk/api/boards/two', { name: 'Two', position: 1, layout: { panes: [card('z')] }, version: 0 }, 'PUT');
  const mark = (cards, on = true) => w.send('/desk/api/sensitive', { cards, kind: on ? 'locked' : '' }, 'PUT'),
    slide = (v, id = 'a', at = 'desk') =>
      w.put((l) => {
        l.panes.find((p) => p.id === id).value = v;
      }, at);
  assert.deepEqual((await mark(['a'])).check, { way: 'google', step: 'unlock', of: 'desk', lasts: 10 });
  await w.enrol();
  assert.equal((await mark(['nowhere'])).status, 404);
  await w.put((l) => {
    l.panes.push({ ...card('ch', 'chain'), board: 'two' });
  });
  assert.equal((await mark(['ch'])).status, 400);
  assert.deepEqual((await mark(['a', 'z'])).sensitive, {
    cards: ['a', 'z'],
    locked: ['a', 'z'],
    closed: [],
    open: {},
  });
  assert.deepEqual((await slide(0.5)).check, { way: 'passkey', step: 'unlock', of: 'desk', lasts: 10 });
  assert.equal((await slide(0.5, 'b')).status, 200);
  await w.pass('key');
  assert.equal((await slide(0.5)).status, 428, 'the check for other steps doesn’t count');
  await w.pass('unlock', 'desk');
  assert.equal((await slide(0.5)).status, 200);
  assert.equal((await slide(0.6)).status, 200, 'and it isn’t used up');
  assert.equal((await slide(0.5, 'z', 'two')).status, 428, 'another board');
  await w.pass('unlock', 'two');
  assert.equal((await slide(0.7)).status, 200, 'both are open');
  const { open } = (await w.state()).sensitive;
  assert.deepEqual(Object.keys(open).sort(), ['desk', 'two']);
  assert.ok(open.desk > 9 * 60_000 && open.desk <= 10 * 60_000);
  await w.put((l) => {
    l.panes.push(card('m', 'made', { made: 'm0123456789' }));
  }, 'two');
  await mark(['m']);
  await w.send('/desk/api/sensitive/close', { board: 'two' });
  assert.equal((await w.send('/desk/api/made/m0123456789/run', { stamp: 'x' })).status, 428, 'letting its code run');
  await w.pass('unlock', 'two');
  assert.equal((await w.send('/desk/api/made/m0123456789/run', { stamp: 'x' })).status, 404);
  await mark(['m'], false);
  // A copy of the session alone, as other apps are sent it, doesn't open it.
  const thief = [...w.jar]
    .filter(([k]) => !/check/.test(k))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  assert.equal(
    (
      await fetch(`${w.base}/desk/api/sensitive`, {
        method: 'PUT',
        headers: { cookie: thief, origin: w.base, 'content-type': 'application/json' },
        body: JSON.stringify({ cards: ['a'], kind: '' }),
      })
    ).status,
    428,
  );
  assert.deepEqual(Object.keys((await w.send('/desk/api/sensitive/close', { board: 'desk' })).sensitive.open), ['two']);
  assert.equal((await slide(0.8)).status, 428);
  assert.equal((await mark(['a'], false)).status, 428);
  assert.equal((await w.send('/desk/api/boards/desk', undefined, 'DELETE')).status, 428);
  assert.equal((await w.send('/desk/api/boards/desk/versions/1/blank')).status, 428);
  assert.deepEqual((await (await w.call('/desk/api/changes')).json()).sensitive.cards, ['a', 'z']);
  await w.pass('unlock', 'desk');
  assert.deepEqual((await mark(['a'], false)).sensitive.cards, ['z']);
  await w.send('/desk/api/sensitive/close', { board: 'desk' });
  assert.equal((await slide(0.9)).status, 200);
});

test('over the web: letting AIs read a private card again needs a check of its own, for just that', async (t) => {
  const w = await signedIn(t);
  await w.enrol();
  await w.put((l) => {
    l.panes.push(card('a', 'ai', { title: 'Codes' }), card('b', 'ai'), card('c', 'ai'));
    l.cables.push({ from: 'a', out: 'text', to: 'b', in: 'text' });
  });
  const mark = (cards, kind) => w.send('/desk/api/sensitive', { cards, kind }, 'PUT');
  assert.equal((await w.send('/desk/api/sensitive', { cards: ['a'], kind: 'secret' }, 'PUT')).status, 400);
  const { closes } = await w.send('/desk/api/sensitive/reach', { cards: ['a'] });
  assert.deepEqual(
    closes.map((x) => x.id),
    ['b'],
  );
  const { sensitive } = await mark(['a', 'c'], 'private');
  assert.deepEqual([sensitive.cards.sort(), sensitive.locked, sensitive.closed], [['a', 'c'], [], ['b']]);
  assert.deepEqual((await mark(['b'], '')).still[0].by, ['Codes'], 'it opens with the card that closed it');
  await w.pass('unlock', 'desk');
  const asked = (await mark(['a'], 'locked')).check;
  assert.equal(asked.step, 'loosen', 'an open board isn’t enough');
  await w.pass('loosen', asked.of);
  assert.equal((await mark(['c'], 'locked')).status, 428, 'the check was for another card');
  assert.equal((await mark(['a'], '')).status, 428, 'and for another change');
  const then = await mark(['a'], 'locked');
  assert.deepEqual([then.sensitive.locked, then.sensitive.closed], [['a'], []]);
  assert.equal((await mark(['a'], 'private')).status, 200, 'closing it more asks nothing');
  assert.equal((await mark(['a'], 'locked')).status, 428, 'each time');
});

test('over the web: deleting a sensitive card from a board’s closed ones asks for the check too', async (t) => {
  const w = await signedIn(t);
  await w.put((l) => {
    l.panes.push(card('a'), card('b'));
  });
  await w.enrol();
  await w.send('/desk/api/sensitive', { cards: ['a'], on: true }, 'PUT');
  await w.pass('unlock', 'desk');
  assert.equal(
    (
      await w.put((l) => {
        l.panes = [];
      })
    ).status,
    200,
  );
  await w.send('/desk/api/sensitive/close', { board: 'desk' });
  const forget = (...cards) => w.send('/desk/api/boards/desk/closed/forget', { cards });
  assert.deepEqual((await forget('b', 'a')).check, { way: 'passkey', step: 'unlock', of: 'desk', lasts: 10 });
  assert.equal((await (await w.call('/desk/api/boards/desk/closed')).json()).cards.length, 2);
  assert.equal((await forget('b')).status, 200);
  await w.pass('unlock', 'desk');
  assert.deepEqual((await forget('a')).cards, []);
});

test('over the web: deleting a board with a sensitive closed card asks for the check', async (t) => {
  const w = await signedIn(t);
  await w.put(() => {});
  await w.send(
    '/desk/api/boards/two',
    { name: 'Two', position: 1, layout: { panes: [card('p'), card('q')], cables: [] } },
    'PUT',
  );
  await w.enrol();
  await w.send('/desk/api/sensitive', { cards: ['p'], on: true }, 'PUT');
  await w.pass('unlock', 'two');
  assert.equal(
    (
      await w.put((l) => {
        l.panes = [];
      }, 'two')
    ).status,
    200,
  );
  await w.send('/desk/api/sensitive/close', { board: 'two' });
  const go = () => w.send('/desk/api/boards/two', undefined, 'DELETE');
  const first = await go();
  assert.equal(first.status, 428, first.error);
  await w.pass('unlock', 'two');
  assert.equal((await go()).status, 200);
});

test('a note on a sensitive card waits on the desk too, and is marked even while the notes service can’t be told', async (t) => {
  let up = false;
  const got = [];
  const app = http.createServer((req, res) => {
    got.push(`${req.method} ${req.url}`);
    res.end('{"note":{}}');
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const pieces = { url: `http://127.0.0.1:${app.address().port}`, token: 't' },
    w = await signedIn(t, {
      env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
      pieces,
      heldNotes: { sync: async () => up, behind: () => !up },
    });
  await w.enrol();
  await w.put((l) => {
    l.panes.push(card('n', 'note', { piece: 'abcd1234' }));
  });
  const mark = await w.send('/desk/api/sensitive', { cards: ['n'], on: true }, 'PUT');
  assert.equal(mark.status, 200);
  assert.equal((mark.sensitive || mark).behind, true, 'the desk says that it isn’t all told yet');
  assert.deepEqual((await w.state()).sensitive.cards, ['n']);
  up = true;
  assert.equal((await w.state()).sensitive.behind, undefined);
  const save = () => w.send('/desk/api/notes/abcd1234', { body: 'x' }, 'PUT');
  assert.equal((await save()).status, 428);
  assert.equal((await w.send('/desk/api/notes/abcd1234/bin')).status, 428);
  assert.equal((await w.call('/desk/api/notes/abcd1234')).status, 200, 'reading it doesn’t wait');
  assert.deepEqual(got, ['GET /desk/notes/abcd1234']);
  await w.pass('unlock', 'desk');
  assert.equal((await save()).status, 200);
});

test('its file opens in a program only after the check, and marking ends one that was open without it', async (t) => {
  const app = http.createServer((req, res) => res.end('{"note":{}}'));
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const began = [],
    ended = [],
    opened = {
      start: async (email, b) => {
        began.push(b.note);
        return { status: 200 };
      },
      of: () => ({ status: 200 }),
      stop: () => ({ status: 200 }),
      marked: (email, notes) => ended.push(...notes),
    };
  const w = await signedIn(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    pieces: { url: `http://127.0.0.1:${app.address().port}`, token: 't' },
    heldNotes: { sync: async () => true },
    clients: {},
    opened,
  });
  await w.enrol();
  await w.put((l) => {
    l.panes.push(card('n', 'file', { piece: 'abcd1234' }), card('m', 'file', { piece: 'other123' }), card('s'));
  });
  const start = (note = 'abcd1234') => w.send('/desk/api/opened', { note, to: 'mac1/blender' }),
    mark = (cards, on = true) => w.send('/desk/api/sensitive', { cards, on }, 'PUT');
  assert.equal((await start()).status, 200);
  assert.equal((await mark(['n', 's'])).status, 200);
  assert.deepEqual(ended, ['abcd1234']);
  const no = await start();
  assert.equal(no.status, 428);
  assert.deepEqual(no.check, { way: 'passkey', step: 'unlock', of: 'desk', lasts: 10 });
  assert.deepEqual(began, ['abcd1234']);
  assert.equal((await start(['abcd1234'])).status, 428, 'also written another way');
  assert.equal((await start('other123')).status, 200, 'the others don’t wait');
  assert.equal(
    (await w.send(`/desk/api/opened/${'a'.repeat(24)}`, undefined, 'DELETE')).status,
    200,
    'ending one doesn’t either',
  );
  await w.pass('unlock', 'desk');
  assert.equal((await start()).status, 200);
  await mark(['n']);
  assert.deepEqual(ended, ['abcd1234'], 'one that passed the check goes on');
});
