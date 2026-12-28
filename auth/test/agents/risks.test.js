import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { isColour, TYPE_ICONS } from '../../desk/cards/dress.js';
import { ICONS } from '../../desk/shared/icons.js';
import { joined } from '../../desk/boards/nest.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRisks } from '../../src/agents/risks.js';
import { CHECKED } from '../../src/agents/app-checked.js';
import { ASKS } from '../../src/agents/app-after.js';
import { appRisks, HETU_ASKS } from '../../src/agents/app-risks.js';
import { RISKS, BY_KIND, inOrder, risksOn, risksAhead, mixOf, byKind } from '../../desk/agents/risks.js';

const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 240, h: 240, ...more }),
  cord = (from, out, to, i) => ({ from, out, to, in: i }),
  board = (id, panes, cables = [], more = {}) => ({ id, name: id, layout: { panes, cables }, ...more });
const facts = { hosts: () => [], asRun: (p) => p },
  kinds = (risks) => byKind(risks).map((x) => x.kind);

test('each risk has an icon and a colour of Hetu’s own sets, a word and a sentence, and no two look or read alike', () => {
  const all = Object.values(RISKS);
  for (const r of all) {
    assert.ok(ICONS[r.icon], `${r.icon} isn’t in shared/icons.js`);
    assert.ok(isColour(r.colour), `${r.colour} isn’t in COLOURS`);
    assert.match(r.says, /\.$/);
  }
  for (const k of ['icon', 'colour', 'word', 'says']) assert.equal(new Set(all.map((r) => r[k])).size, all.length);
  assert.deepEqual(inOrder(['changes', 'nonsense', 'deletes', 'changes']), ['deletes', 'changes']);
});

test('every kind of card says its risks, or why it has none', () => {
  for (const k of new Set([...Object.keys(TYPE_ICONS), ...Object.keys(KINDS)])) {
    if (k === 'made') continue; // worked out from the sites its code may ask
    assert.ok(Object.hasOwn(BY_KIND, k), `${k}: give it an entry in desk/agents/risks.js`);
    const its = typeof BY_KIND[k] === 'function' ? BY_KIND[k](pane('x', k)) : BY_KIND[k];
    assert.ok(its.none || its.holds || its.does || its.takes, `${k}: its entry says nothing`);
    for (const why of [its.does, its.takes])
      for (const [kind, words] of Object.entries(why || {})) {
        assert.ok(RISKS[kind], `${k}: there’s no risk called ${kind}`);
        assert.ok(words, `${k}: ${kind} needs its reason`);
      }
  }
});

test('a card that searches the web says who gets its words, and one that follows a page doesn’t', () => {
  const of = (from) => kinds(risksOn([board('b', [pane('w', 'source', { from })])], 'w', facts));
  assert.deepEqual(of('search'), ['money', 'sends', 'internet']);
  assert.deepEqual(of('web'), ['internet']);
});

test('an API call says what it sends, changes and may cost, and one that only reads a fixed address doesn’t', () => {
  const of = (more) =>
    kinds(
      risksOn([board('b', [pane('c', 'api', { does: 'GET', at: 'https://api.example.com/v1', ...more })])], 'c', facts),
    );
  assert.deepEqual(of({}), ['internet']);
  assert.deepEqual(of({ at: 'https://api.example.com/{{city}}' }), ['sends', 'internet']);
  assert.deepEqual(of({ does: 'POST', keyed: true }), ['money', 'sends', 'internet', 'changes']);
  assert.deepEqual(of({ does: 'DELETE' }), ['deletes', 'sends', 'internet']);
});

test('what Hetu can’t tell is Not known, never nothing', () => {
  const of = (p, f = facts) => kinds(risksOn([board('b', [p])], p.id, f));
  assert.deepEqual(of(pane('x', 'something-new')), ['unknown']);
  assert.deepEqual(of(pane('x', 'constructor')), ['unknown']);
  assert.deepEqual(of(pane('x', 'made'), { ...facts, hosts: () => null }), ['unknown']);
  assert.deepEqual(of(pane('x', 'made')), []);
  assert.deepEqual(of(pane('x', 'made'), { ...facts, hosts: () => ['a.example'] }), ['sends', 'internet']);
  assert.deepEqual(of(pane('x', 'made'), { ...facts, hosts: () => ['api.openai.com'] }), [
    'money',
    'sends',
    'internet',
  ]);
});

test('a card has its own risks on its bar, and those its cords lead to where it’s asked about', () => {
  const b = [
    board(
      'b',
      [pane('t', 'button'), pane('a', 'ai'), pane('r', 'records'), pane('s', 'send'), pane('far', 'gmail')],
      [cord('t', 'go', 'a', 'go'), cord('a', 'text', 'r', 'text'), cord('a', 'text', 's', 'text')],
    ),
  ];
  assert.deepEqual(kinds(risksOn(b, 't', facts)), []);
  assert.deepEqual(kinds(risksAhead(b, 't', facts)), ['deletes', 'money', 'sends', 'changes']);
  assert.deepEqual(kinds(risksOn(b, 'a', facts)), ['money']);
  assert.deepEqual(
    kinds(risksAhead(b, 'r', facts)),
    [],
    'a table by itself: what goes into it is another card’s doing',
  );
  assert.deepEqual(risksOn(b, 'gone', facts), []);
});

test('the sentence for what’s worse together looks at what feeds the card too', () => {
  const made = (panes, cables) => [board('b', panes, cables)];
  const mail = made(
    [pane('n', 'note'), pane('a', 'ai'), pane('s', 'send')],
    [cord('n', 'text', 'a', 'text'), cord('a', 'text', 's', 'text')],
  );
  assert.match(mixOf(mail, 'a', facts), /what’s yours and can send it out/);
  const web = made(
    [pane('n', 'note'), pane('w', 'source'), pane('a', 'ai'), pane('s', 'send')],
    [cord('n', 'text', 'a', 'text'), cord('w', 'text', 'a', 'text'), cord('a', 'text', 's', 'text')],
  );
  assert.match(mixOf(web, 'a', facts), /strangers’ words/);
  assert.equal(mixOf(made([pane('a', 'ai'), pane('s', 'send')], [cord('a', 'text', 's', 'text')]), 'a', facts), '');
  const opened = { piece: 'keep1111', file: 'font', title: 'a.ttf' },
    asks = { ...facts, hosts: () => ['a.example'] };
  assert.match(mixOf(made([pane('m', 'made', { opened })]), 'm', asks), /what’s yours/, 'a file is open in it');
  assert.equal(mixOf(made([pane('m', 'made')]), 'm', asks), '');
});

test('a stack, and a board used as a card, have the risks of what’s in them', () => {
  const stack = [board('b', [pane('f', 'folder'), pane('m', 'mic', { folder: 'f' })])];
  assert.deepEqual(kinds(risksOn(stack, 'f', facts)), ['personal']);
  const inner = board('in', [pane('i', 'enter'), pane('s', 'send')], [cord('i', 'text', 's', 'text')]),
    outer = board('out', [pane('c', 'chain', { board: 'in' })]);
  assert.deepEqual(kinds(risksAhead(joined([outer, inner], true), 'c', facts)), ['sends']);
});

test('every tool of an app Hetu knows, and each of Hetu’s own it asks about, has a kind', () => {
  for (const [app, { tools }] of Object.entries(CHECKED))
    for (const name of Object.keys(tools)) assert.ok(appRisks(app, { name }).length, `${app}: ${name}`);
  assert.deepEqual(
    appRisks('gmail', { name: 'get_message' }),
    ['personal', 'internet'],
    'a mail is a stranger’s words',
  );
  assert.deepEqual(appRisks('gmail', { name: 'create_draft' }), ['changes']);
  assert.deepEqual(appRisks('todoist', { name: 'find-tasks' }), ['personal']);
  assert.deepEqual(Object.keys(HETU_ASKS).sort(), [...ASKS].sort());
  for (const list of Object.values(HETU_ASKS)) assert.deepEqual(list, inOrder(list));
});

test('an app Hetu doesn’t know: its word can add a kind, and none is ever left out for a doubt', () => {
  const t = (name, annotations, properties = {}) => ({
    name,
    annotations,
    inputSchema: { type: 'object', properties },
  });
  assert.deepEqual(appRisks('custom', t('do_it', {})), ['unknown']);
  assert.deepEqual(appRisks('custom', t('payInvoice', {})), ['money', 'changes']);
  assert.deepEqual(appRisks('custom', t('delete_page', { destructiveHint: true })), ['deletes', 'changes']);
  assert.deepEqual(
    appRisks('custom', t('buy', {}, { what: { type: 'string' } })),
    ['money', 'sends', 'changes'],
    'what’s written into it goes to the app',
  );
  assert.deepEqual(appRisks('custom', t('look', { readOnlyHint: true }, { q: { type: 'string' } })), [
    'sends',
    'personal',
    'internet',
  ]);
});

const me = 'fran@example.com';
function world() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count, copyRows: records.snap });
  desk.list(me);
  return { desk, made };
}

test('a question keeps the risks it was shown with, and asks again when there are more', () => {
  const { desk, made } = world(),
    risk = makeRisks({ desk, reach: made.reach });
  const save = (panes, cables) =>
    assert.ok(desk.put(me, 'desk', { name: 'Desk', version: desk.list(me)[0].version, layout: { panes, cables } }));
  save([pane('p1', 'button')], []);
  const use = { card: 'p1', n: 1 };
  assert.equal(risk.grew(me, use), false, 'one that was never asked about has nothing to compare');
  risk.asked(me, use);
  assert.equal(risk.grew(me, use), false);
  save([pane('p1', 'button'), pane('p2', 'send')], [cord('p1', 'go', 'p2', 'go')]);
  assert.deepEqual(risk.asked(me, use).risks, [], 'another page shows the same question');
  assert.equal(risk.grew(me, use), true);
  use.n = 2;
  assert.deepEqual(kinds(risk.asked(me, use).risks), ['sends']);
  assert.equal(risk.grew(me, use), false);
});
