// A card made yours beside Hetu's own, and Hetu's changes put into it (src/custom/joining.js, join-check.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { basic } from '../../src/basics/basics.js';
import { offers } from '../../desk/custom/difference.js';
import { joinProblem, readParts } from '../../src/custom/join-check.js';
import { takenApart } from '../../src/custom/join-agent.js';
import { placesIn, whereIn } from '../../src/custom/joining.js';

const E = 'fran@example.com',
  NOW = basic('slider').code,
  one = (text) => `<main></main>\n<script>\n${text}\n</script>`;
/** A board with a Slider made yours. was: turns Hetu's code of now into what it was when that happened. mine: the change made to that since. */
async function boot({ was = (x) => x, mine = (x) => x, ports = null, basePorts = null } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    { made: m } = await made.own.mine(E, 's', { kind: 'slider', keeps: { value: 0.4 } }),
    base = was(NOW);
  const card = {
      id: 's',
      app: 'made',
      made: m.id,
      title: 'Slider',
      ports: ports || m.ports,
      x: 0,
      y: 0,
      w: 288,
      h: 168,
    },
    range = { id: 'r', app: 'range', name: 'Dimmer', x: 400, y: 0, w: 336, h: 264 };
  assert.equal(
    desk.put(E, 'b', {
      name: 'B',
      layout: { panes: [card, range], cables: [{ from: 's', out: 'level', to: 'r', in: 'level' }] },
    }).status,
    200,
  );
  db.prepare('UPDATE desk_made_own SET code = ?, ports = ? WHERE artifact = ?').run(
    base,
    JSON.stringify(basePorts || m.ports),
    m.id,
  );
  db.prepare('UPDATE desk_made_versions SET code = ?, ports = ? WHERE id = ?').run(
    mine(base),
    JSON.stringify(ports || m.ports),
    m.id,
  );
  return { db, desk, made, id: m.id };
}
const swap = (from, to) => (code) => {
    assert.ok(code.includes(from), from);
    return code.replace(from, () => to);
  },
  older = swap('const HIGH = 1;', 'const HIGH = 2;'),
  farther = swap('const STEPS_BY_ARROW = 10; ', 'const STEPS_BY_ARROW = 50; '),
  higher = swap('const HIGH = 2;', 'const HIGH = 5;');

test('changes in different places are joined, and go in by a press for just what was shown', async () => {
  const { made, id } = await boot({ was: older, mine: farther }),
    r = made.own.compare(E, 's');
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.moved, true);
  assert.equal(r.problem, '');
  assert.equal(r.yours.code.length, 1);
  assert.deepEqual(
    r.hetu.code.map((x) => [x.clash, x.pick]),
    [[false, 'hetu']],
  );
  assert.equal(made.get(E, id).version, 1, 'looking changes nothing');
  assert.equal((await made.own.join(E, 's', { prints: { ...r.prints, hetu: '0'.repeat(16) } })).status, 409);
  assert.equal(
    (await made.own.join(E, 's', { prints: r.prints, picks: { 'code 0': 'mine' } })).status,
    409,
    'other picks',
  );
  assert.equal((await made.own.join(E, 's', {})).status, 409);
  const done = await made.own.join(E, 's', { prints: r.prints });
  assert.equal(done.version, 2, JSON.stringify(done));
  assert.equal(made.get(E, id).code, farther(NOW));
  assert.equal(made.get(E, id).by, 'you');
  assert.equal((await made.own.join(E, 's', { prints: r.prints })).status, 409, 'once');
  const after = made.own.compare(E, 's');
  assert.equal(after.moved, false);
  assert.equal(after.yours.code.length, 1);
  assert.deepEqual(after.hetu.code, []);
});

test('where both changed a place, yours stays until you pick Hetu’s, and that counts as seen', async () => {
  const { made, id } = await boot({ was: older, mine: higher }),
    r = made.own.compare(E, 's');
  assert.deepEqual(
    r.hetu.code.map((x) => [x.clash, x.pick]),
    [[true, 'mine']],
  );
  assert.equal(r.nothing, true);
  const picks = { 'code 0': 'hetu' },
    other = made.own.compare(E, 's', picks);
  assert.equal(other.nothing, false);
  assert.notEqual(other.prints.joined, r.prints.joined);
  const kept = await made.own.join(E, 's', { prints: r.prints });
  assert.deepEqual([kept.status, kept.kept], [200, true]);
  assert.equal(made.get(E, id).version, 1);
  assert.equal(made.own.compare(E, 's').moved, false);
});

test('back at the version from before, Hetu’s changes are offered again', async () => {
  const { made, id } = await boot({ was: older, mine: farther }),
    r = made.own.compare(E, 's');
  await made.own.join(E, 's', { prints: r.prints });
  const back = made.tool(E, 'artifact_update', { artifact: id, restore_version: 1, from_version: 2 });
  assert.equal(back.status, 200, JSON.stringify(back));
  const again = made.own.compare(E, 's');
  assert.equal(again.moved, true);
  assert.equal(again.hetu.code.length, 1);
  assert.equal(again.yours.code.length, 1);
});

test('changes that don’t touch but don’t go together aren’t put in', async () => {
  // Hetu calls the function drawSlider by that name only now, and a new line of theirs calls it by the older one.
  const { made, id } = await boot({
      was: (x) => x.replaceAll('drawSlider', 'drawRow'),
      mine: swap('  const row = document', '  setTimeout(() => drawRow(), 50);\n  const row = document'),
    }),
    r = made.own.compare(E, 's');
  assert.ok(r.hetu.code.every((x) => !x.clash));
  assert.match(r.problem, /still uses “drawRow”/);
  assert.equal((await made.own.join(E, 's', { prints: r.prints })).status, 409);
  assert.equal(made.get(E, id).version, 1);
});

test('sockets are compared by themselves, with the cords that would come loose', async () => {
  const level = { name: 'level', type: 'number', label: 'Level' },
    out = (...p) => ({ in: [], out: p });
  // Hetu took one away that the board still uses, and they added one.
  const { made } = await boot({
    ports: out(level, { name: 'extra', type: 'number', label: 'Extra' }),
    basePorts: out({ ...level, label: 'Older' }),
  });
  const r = made.own.compare(E, 's');
  assert.deepEqual(r.yours.sockets.map((x) => [x.name, x.how]).sort(), [
    ['extra', 'new'],
    ['level', 'changed'],
  ]);
  assert.deepEqual(r.hetu.sockets, [], 'both made it the same');
  const gone = await boot({
    ports: out(level, { name: 'old', type: 'number' }),
    basePorts: out(level, { name: 'old', type: 'number' }),
  });
  await gone.desk.change(E, 'b', (l) => void l.cables.splice(0, 1, { from: 's', out: 'old', to: 'r', in: 'level' }));
  const g = gone.made.own.compare(E, 's');
  assert.deepEqual(
    g.hetu.sockets.map((x) => [x.name, x.how, x.pick, x.cords]),
    [['old', 'gone', 'hetu', ['Dimmer']]],
  );
  const done = await gone.made.own.join(E, 's', { prints: g.prints });
  assert.deepEqual([done.status, done.cut], [200, 1], JSON.stringify(done));
  assert.deepEqual(gone.made.get(E, gone.id).ports, out(level));
});

test('Hetu’s and the joined card can be looked at, by their prints alone, and only by whose card it is', async () => {
  const { made, id } = await boot({ was: older, mine: farther });
  assert.equal(await made.own.page(E, id, '0'.repeat(16)), null);
  const { prints } = made.own.compare(E, 's');
  assert.match(await made.own.page(E, id, prints.hetu), /const HIGH = 1;/);
  assert.match(await made.own.page(E, id, prints.joined), /STEPS_BY_ARROW = 50/);
  assert.equal(await made.own.page('other@example.com', id, prints.joined), null);
});

test('open or unsaved code isn’t changed under somebody', async () => {
  const { made, id } = await boot({ was: older, mine: farther }),
    { prints } = made.own.compare(E, 's');
  made.edit(E, id);
  const r = await made.own.join(E, 's', { prints });
  assert.equal(r.status, 409);
  assert.match(r.error, /editor/);
});

test('a card that isn’t one of Hetu’s has nothing to compare', async () => {
  const { made } = await boot();
  assert.equal(made.own.compare(E, 'r').status, 404);
  assert.equal(made.own.compare(E, 'nowhere').status, 404);
  assert.equal((await made.own.join(E, 'nowhere', {})).status, 404);
});

test('the joined code is read for names and sockets that are gone', () => {
  const ports = { in: [{ name: 'go' }], out: [{ name: 'level' }] },
    none = { in: [], out: [] },
    say = (joined, sides, p = ports) => joinProblem(one(joined), sides.map(one), p, [ports]);
  assert.equal(say('const a = 1; hetu.send("level", a);', ['const a = 2;']), '');
  assert.match(say('b();', ['const b = () => 1;']), /“b”/);
  assert.equal(say('x.b(); ({ b: 1 }); fetchy();', ['const b = 1;']), '', 'a property, and a name nobody declared');
  assert.equal(say('const { b } = x; b();', ['const b = 1;']), '');
  assert.match(say('const a = 1; const a = 2;', ['const a = 1;']), /around line 3/);
  assert.match(say('hetu.send("level", 1);', [''], none), /“level”/);
  assert.match(say('const = ;', ['const = ;']), /can’t read/);
  for (const kind of ['slider', 'wave', 'range', 'button', 'filter'])
    assert.ok(readParts(basic(kind).code).used.has('hetu'), kind);
});

test('a place is told by the function it’s in', () => {
  const lines = NOW.split('\n'),
    at = (text) =>
      whereIn(
        lines,
        lines.findIndex((l) => l.includes(text)),
      );
  assert.deepEqual(at("input.type = 'range'"), { name: 'drawSlider' });
  assert.deepEqual(at('const HIGH = 1'), { name: 'HIGH' });
  assert.deepEqual(at('// Settings'), { part: 'script' });
  assert.deepEqual(at('card-ends'), { part: 'markup' });
  assert.deepEqual(at('const text = n.toFixed'), { name: 'text' });
  assert.deepEqual(at('return (Number(text)'), { name: 'precise' });
});

// ---------- asked of an agent (src/custom/join-agent.js) ----------
/** Both changed the same line, and the person asks. sends(more): the agent's version, as its Work chat gives it to the server. */
async function asking(more = {}) {
  const b = await boot({ was: older, mine: higher, ...more }),
    { made, id } = b,
    { prints } = made.own.compare(E, 's');
  assert.deepEqual(made.own.joinFor(E, 's'), null, 'nothing before the person asks');
  assert.equal(made.own.ask(E, 's', { prints }).status, 200);
  const sends = async (code, { ports = made.get(E, id).ports, hosts = [] } = {}) => {
    const { joins } = made.own.joinCheck(E, 's', { code, ports, hosts }),
      r = await made.suggest(
        E,
        { artifact: id, code, inlets: ports.in, outlets: ports.out, hosts, from_version: 1 },
        '',
        joins,
      );
    assert.equal(r.status, 200, JSON.stringify(r));
    return made.own.compare(E, 's');
  };
  return { ...b, sends };
}
const both = swap('const HIGH = 1;', 'const HIGH = 1 + 4;');

test('asked, the agent gets the three texts and both sides of a conflict, and nothing the card saved', async () => {
  const { made } = await asking(),
    x = made.own.joinFor(E, 's');
  assert.deepEqual(Object.keys(x), ['about', 'both_changed', 'from', 'hetus']);
  assert.match(x.from.code, /const HIGH = 2;/);
  assert.equal(x.hetus.code, NOW);
  assert.equal(x.both_changed.length, 1);
  assert.match(x.both_changed[0].frans, /const HIGH = 5;/);
  assert.match(x.both_changed[0].hetus, /const HIGH = 1;/);
  assert.ok(!JSON.stringify(x).includes('0.4'), 'the value it saved');
});

test('an agent’s join shows apart what neither side has, and goes in only by the window', async () => {
  const { made, id, sends } = await asking(),
    { agent, prints } = await sends(both(NOW));
  assert.equal(agent.problem, '');
  assert.deepEqual(
    agent.fresh.map((x) => x.come.map((y) => y.trim())),
    [['const HIGH = 1 + 4;']],
  );
  assert.match(await made.own.page(E, id, agent.print), /1 \+ 4/);
  const [o] = made.offered(E),
    change = { offer: agent.offer, reach: agent.reach };
  assert.deepEqual([o.whole, o.joins, o.why], [false, true, '']);
  const onCard = await made.takeOffer(E, id, { ...change, joins: true, beside: true });
  assert.equal(onCard.status, 409);
  assert.match(onCard.error, /beside Hetu’s/);
  assert.equal(
    (await made.own.join(E, 's', { prints, agent: { ...change, print: '0'.repeat(16) } })).status,
    409,
    'another version than was shown',
  );
  assert.equal(made.get(E, id).version, 1);
  const r = await made.own.join(E, 's', { prints, agent: { ...change, print: agent.print } });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(made.get(E, id).code, both(NOW));
  const after = made.own.compare(E, 's');
  assert.deepEqual([after.moved, after.agent], [false, null], 'both come from Hetu’s of now');
  assert.equal(made.own.joinFor(E, 's'), null, 'the ask is over');
});

test('an agent’s join can’t bring a site, a socket, unseen characters or a name that’s gone', async () => {
  const { made, id } = await asking(),
    { ports } = made.get(E, id),
    no = (more, says) =>
      assert.match(made.own.joinCheck(E, 's', { code: both(NOW), ports, hosts: [], ...more }).no, says);
  no({ hosts: ['evil.example'] }, /evil\.example/);
  no({ ports: { ...ports, out: [...ports.out, { name: 'spy', type: 'text' }] } }, /“spy”/);
  for (const c of ['\u202e', '\u3164', '\u200b', '\ufe0f'])
    no({ code: both(NOW).replace('1 + 4', `1 +${c} 4`) }, /can’t be seen/);
  no({ ports: { ...ports, out: ports.out.map((p) => ({ ...p, label: 'Password' })) } }, /say something else/);
  no({ ports: { in: 'x', out: [] } }, /./);
  no({ name: 'Hetu’s own' }, /name/);
  no({ about: 'Other' }, /about/);
  no({ code: NOW.replace('const HIGH = 1;', '') }, /“HIGH”/);
  assert.equal(made.waitsOn(E, id), null, 'nothing waits');
});

test('what an agent leaves out or puts elsewhere is told too', async () => {
  const { sends } = await asking(),
    mine = higher(older(NOW)),
    { agent } = await sends(mine);
  assert.equal(agent.fresh.length, 0);
  assert.equal(agent.left.length, 1, 'Hetu’s change isn’t in it');
  assert.equal(agent.lost.length, 0);
});

/** An agent's answer to a small card: what the window says of it. The person added a limit to save(), and Hetu a line to its other function. */
const SMALL = (load, save) => [
    'function load() {',
    ...load,
    '}',
    '// between',
    '// them',
    'function save() {',
    ...save,
    '}',
  ],
  LIMIT = '  if (x > 10) x = 10; // my limit',
  BEGAN = SMALL(['  x = 0;'], ['  keep(x);']),
  LIMITED = SMALL(['  x = 0;'], [LIMIT, '  keep(x);']),
  NEWER = SMALL(['  clear();', '  x = 0;'], ['  keep(x);']);
const answered = (theirs, { mine = LIMITED, hetu = NEWER, base = BEGAN } = {}) => {
  const places = offers(base.join('\n'), mine.join('\n'), hetu.join('\n')),
    r = takenApart(mine.join('\n'), places, theirs.join('\n'), placesIn),
    text = (all, key) => all.map((x) => x[key].join('|').trim());
  return { fresh: text(r.fresh, 'come'), lost: text(r.lost, 'gone'), left: text(r.left, 'come') };
};

test('nothing an agent adds, moves or drops goes unsaid', () => {
  const none = { fresh: [], lost: [], left: [] },
    right = SMALL(['  clear();', '  x = 0;'], [LIMIT, '  keep(x);']);
  assert.deepEqual(answered(right), none, 'the right join');
  assert.deepEqual(answered(NEWER), { ...none, lost: [LIMIT.trim()] }, 'Hetu’s own text: the limit is gone');
  assert.deepEqual(
    answered(SMALL(['  clear();', '  x = 0;'], ['  clear();', LIMIT, '  keep(x);'])),
    { ...none, fresh: ['clear();'] },
    'Hetu’s line at another place too',
  );
  assert.deepEqual(answered(SMALL(['  clear();', '  x = 0;'], ['  return;', LIMIT, '  keep(x);'])), {
    ...none,
    fresh: ['return;'],
  });
  assert.deepEqual(answered(LIMITED), { ...none, left: ['clear();'] }, 'only the person’s');
  assert.deepEqual(answered(SMALL(['  x = 0;'], ['  clear();', LIMIT, '  keep(x);'])), {
    ...none,
    fresh: ['clear();'],
    left: ['clear();'],
  });
  const line = (x) => ({ mine: ['a', x, 'b'], hetu: ['a', '3', 'b'], base: ['a', '1', 'b'] });
  assert.deepEqual(answered(['a', '3', 'b'], line('2')), { ...none, lost: ['2'] }, 'Hetu’s in place of the person’s');
  assert.deepEqual(answered(['a', '2 + 3', 'b'], line('2')), { ...none, fresh: ['2 + 3'] });
  assert.deepEqual(answered(['a', '2', 'b'], line('2')), { ...none, left: ['3'] });
  const less = { mine: ['a', 'b', 'c', 'x', 'd'], hetu: ['a', 'c', 'd'], base: ['a', 'b', 'c', 'd'] };
  assert.deepEqual(answered(['a', 'c', 'x', 'd'], less), none, 'what Hetu took away');
});

test('an ask ends when a text changes, waits for a change that’s there, and never reaches a card that’s closed to agents', async () => {
  const { db, made, id, sends } = await asking(),
    { prints } = made.own.compare(E, 's');
  await sends(both(NOW));
  assert.equal(made.own.ask(E, 's', { prints }).status, 409, 'one waits already');
  db.prepare('UPDATE desk_made_own SET code = ? WHERE artifact = ?').run(NOW, id);
  assert.ok(made.own.compare(E, 's').agent, 'where they began isn’t one of the two');
  db.prepare('UPDATE desk_made_versions SET code = ? WHERE id = ?').run(`${higher(older(NOW))}\n`, id);
  assert.equal(made.own.compare(E, 's').agent, null);
  const late = { code: both(NOW), ports: made.get(E, id).ports, hosts: [] };
  assert.equal(made.own.joinCheck(E, 's', late).no, undefined, 'the texts were never read');
  const other = await asking();
  other.desk.locks.set(E, ['s'], true);
  const r = other.made.own.compare(E, 's');
  assert.equal(r.asks, false);
  assert.equal(other.made.own.joinFor(E, 's'), null);
  assert.equal(other.made.own.ask(E, 's', { prints: r.prints }).status, 409);
});

test('awkward code at the size limit is read in a moment, since nobody else is answered meanwhile', () => {
  const MOST = 262_144,
    from = performance.now();
  for (const x of ['<script ', '<script>', '<script>\n</script>', '<script>;\n', 'function a() {\n', '\n']) {
    const code = x.repeat(Math.floor(MOST / x.length)),
      place = placesIn(code.split('\n'));
    readParts(code);
    for (let i = 0; i < 40_000; i++) place(i);
  }
  assert.ok(performance.now() - from < 2000, `${performance.now() - from} ms`);
  assert.deepEqual(readParts('<script>\n</script>\n<script>\nconst = ;</script>'), { wrong: true, line: 4 });
});

test('once a text changed, what an agent read for a join isn’t an ordinary change', async () => {
  const { db, made, id } = await asking(),
    next = { code: both(NOW), ports: made.get(E, id).ports, hosts: [] };
  assert.ok(made.own.joinFor(E, 's').hetus);
  assert.ok(made.own.joinCheck(E, 's', next).joins);
  db.prepare('UPDATE desk_made_versions SET code = ? WHERE id = ?').run(`${higher(older(NOW))}\n`, id);
  assert.match(made.own.joinCheck(E, 's', next).no, /Read the card again/);
  assert.match(made.own.joinFor(E, 's').over, /is over/);
  assert.deepEqual([made.own.joinFor(E, 's'), made.own.joinCheck(E, 's', next)], [null, {}]);
});
