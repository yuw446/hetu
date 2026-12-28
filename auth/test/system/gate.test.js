// The one gate for what cards ask on the internet (src/system/gate.js), and that no part of the server goes out without somebody having thought of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { makeWay, PAUSED } from '../../src/system/gate.js';

const E = 'Fran@example.com';

test('Hetu’s own addresses and blocked sites are refused, and a pause stops all of it', () => {
  const log = [],
    trail = { act: (e) => log.push(e.do), tell: (e) => log.push(e.do) },
    db = new DatabaseSync(':memory:'),
    way = makeWay({ db, home: 'hetu.example.com', site: 'example.com', blocked: (e, h) => h === 'bad.org', trail });
  for (const h of ['hetu.example.com', 'graph.example.com', 'example.com']) assert.match(way.no(E, h), /Hetu’s own/, h);
  assert.equal(way.no(E, 'notexample.com'), '');
  assert.match(way.no(E, 'bad.org'), /blocked/);
  way.pause(E, true);
  assert.equal(way.no(E, 'good.org'), PAUSED);
  assert.equal(way.no('other@example.com', 'good.org'), '', 'only hers');
  assert.equal(makeWay({ db }).no(E, 'good.org'), PAUSED, 'after a restart too');
  way.pause(E, false);
  assert.equal(way.no(E, 'good.org'), '');
  assert.deepEqual(log, ['internet-paused', 'internet-resumed']);
  const broken = makeWay({
    db,
    trail: {
      tell() {},
      act() {
        throw Object.assign(new Error('no disk'), { unwritten: true });
      },
    },
  });
  broken.pause(E, true);
  assert.throws(() => broken.pause(E, false));
  assert.equal(broken.no(E, 'good.org'), PAUSED, 'going on again has to be written down');
});

// A new file here: does a card ask with it? Then it asks the gate first (way.no) and has to be among ASKS. If not, say what it reaches.
const ASKS = ['cards/sends.js', 'cards/sources.js', 'cards/web-page.js', 'people/keys.js'],
  OTHERS = {
    'agents/given-files.js': 'the notes, for a file',
    'agents/talk-files.js': 'the notes, for files in a chat',
    'boards/as-code/check.js': 'nothing from here: a stack’s own page, in the folder they take along',
    'boards/as-code/page.js': 'nothing from here: a stack’s own page, in the folder they take along',
    'boards/as-code/start.js': 'nothing from here: a stack’s own page, in the folder they take along',
    'boards/checked.js': 'the notes, for their history',
    'boards/storage.js': 'the notes, for how much they keep',
    'cards/files.js': 'the notes, for their files',
    'cards/gmail.js': 'Google, for their own mail',
    'cards/google.js': 'Google, through their own computer',
    'cards/held-notes.js': 'the notes, which of them are held',
    'cards/items.js': 'the graph',
    'cards/opened.js': 'the notes, for a file that’s open in a program',
    'cards/shots.js': 'Google, for clips',
    'cards/words.js': 'the graph',
    'people/allowance.js': 'the notes, for how much they keep',
    'people/core.js': 'Google, for signing in',
    'people/mail.js': 'the mail service',
    'system/performance.js': 'Hetu’s own services',
    'agents/ai.js': 'the AIs that answer cards',
    'agents/app-far.js': 'the process that has the connected apps',
    'agents/app-net.js': 'connected apps',
    'agents/own-apps.js': 'Hetu’s own apps',
    'cards/homes.js': 'the notes, for a home page',
    'cards/pages.js': 'whether a page lets itself be shown in a card',
    'cards/tasks.js': 'the to-do app and the garden',
    'custom/bring.js': 'other Hetus, for a card’s code',
    'friends/enter.js': 'the friend’s Hetu',
    'friends/follow.js': 'the friend’s Hetu',
    'friends/meet.js': 'the friend’s Hetu',
    'friends/point.js': 'the friend’s Hetu',
    'friends/write.js': 'the friend’s Hetu',
    'repos/repo.js': 'GitHub, for a Repo card',
    'server.js': 'the warning when something fails',
    'system/readers.js': 'the notes and the news',
    'system/watch.js': 'the page’s own server',
  };
test('every file that opens a connection out is one we know, and those cards ask with go through the gate', () => {
  const src = new URL('../../src/', import.meta.url),
    read = (f) => fs.readFileSync(new URL(f, src), 'utf8'),
    code = (f) => read(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  const out = fs
    .readdirSync(src, { recursive: true })
    .map((f) => f.replaceAll('\\', '/'))
    .filter(
      (f) =>
        f.endsWith('.js') &&
        /\b(https?|net|tls)\.(request|connect|get)\(|\bat\.request\(|= fetch\b|(?<![.\w])fetch\(|new WebSocket\(/.test(
          code(f),
        ),
    );
  assert.deepEqual(out.sort(), [...ASKS, ...Object.keys(OTHERS)].sort());
  // Whoever sends with keys.js's request() asks the gate itself. The Claude that Hetu calls (caller.js) is an AI that answers.
  const sends = fs
    .readdirSync(src, { recursive: true })
    .filter((f) => f.endsWith('.js') && f !== 'agents/caller.js' && /\b(out|send) = request\b/.test(code(f)));
  for (const f of sends) assert.match(code(f), /\bway\b[^\n]*\.no\(|\bway\.no\(/, `${f} asks the gate`);
  for (const f of ASKS) assert.match(code(f), /\bway\.no\(/, f);
  // With the card, or its board has no say (custom/board-sites.js). Only for whoever's key a search goes by is there none.
  for (const f of new Set([...ASKS, ...sends]))
    for (const [, given] of code(f).matchAll(/\bway\.no\(((?:[^()]|\([^()]*\))*)\)/g))
      assert.ok(/, (card|pane\.id)$/.test(given) || given === 'payer, HOST', `${f}: way.no(${given})`);
  assert.ok(
    sends.includes('cards/api-calls.js') && sends.includes('custom/sites.js') && sends.includes('cards/web-search.js'),
    sends.join(),
  );
});
