// The calls that cards can count on (desk/custom/sdk.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SDK, STEADY, TRIAL } from '../../desk/custom/sdk.js';
import { makeChanges } from '../../desk/custom/changes.js';
import { makeLive } from '../../desk/custom/live-play.js';
import { OPEN_KINDS } from '../../desk/basics/open-kinds.js';
import { basic } from '../../src/basics/basics.js';
import { framePage } from '../../src/custom/made.js';
import { PAGES } from '../../src/system/docs.js';

/** What each number promised, for good. Add a number with the calls that became stable; never take one out or change one. */
const PROMISED = {
  1: 'on send ends ready save changed control display slider chart notes icon name size draw tell seen whenSeen effects fetch waiting item photo',
};
const read = (f) => fs.readFileSync(new URL(`../../desk/custom/${f}`, import.meta.url), 'utf8');

test('no stable call goes, and a new one brings a new number', () => {
  assert.equal(SDK, Math.max(...Object.keys(PROMISED).map(Number)));
  assert.deepEqual([...STEADY].sort(), Object.values(PROMISED).join(' ').split(' ').sort());
});

test('each call a card has is either stable or experimental', () => {
  const block = /window\.hetu = Object\.freeze\(\{([\s\S]*?)\n  \}\);/.exec(read('made-frame.js'))[1],
    own = [...block.matchAll(/^    (?:get |async )?(\w+)(?:\(|,$|: )/gm)].map((m) => m[1]),
    sheet = [.../    api: \{([\s\S]*?)\n    \}/.exec(read('sheet.js'))[1].matchAll(/^      (\w+)\(/gm)].map(
      (m) => m[1],
    ),
    live = Object.keys(makeLive({ wire: { addEventListener() {} } }));
  assert.deepEqual(
    [...own, ...sheet, ...live].filter((c) => c !== 'sdk').sort(),
    [...STEADY, ...TRIAL].sort(),
    'a new call starts as experimental in sdk.js',
  );
});

test('the page of the docs has the same two lists', () => {
  const [, steady, trial] = PAGES.find((p) => p.id === 'sdk').text.split(/^## .*$/m),
    named = (text) => [...text.matchAll(/`(\w+)`/g)].map((m) => m[1]).sort();
  assert.deepEqual(named(steady), [...STEADY].sort());
  assert.deepEqual(named(trial), [...TRIAL].sort());
});

test('Hetu’s own open cards use stable calls only', () => {
  for (const kind of Object.keys(OPEN_KINDS))
    for (const [, call] of basic(kind).script.matchAll(/\bhetu\.(\w+)/g))
      assert.ok(STEADY.includes(call), `${kind}: hetu.${call}`);
});

test('a card hears that what it saved was changed, and says whether it took it', async () => {
  const said = [],
    posts = [],
    c = makeChanges(
      (e) => said.push(e.message),
      (m) => posts.push(m),
    );
  c.on('take');
  assert.deepEqual([said, posts], [['hetu.changed takes a function.'], []]);
  const got = [];
  c.on((saved) => got.push(saved));
  c.on((saved) => got.push(saved));
  assert.deepEqual(posts, [{ hears: 'changed' }], 'the desk is told once');
  const saved = { n: 1 };
  c.came(4, saved);
  assert.deepEqual(got, [saved, saved]);
  assert.notEqual(got[0], got[1], 'none can change what another gets');
  assert.deepEqual(posts.at(-1), { took: { n: 4, ok: true } });
  c.on(() => {
    throw new Error('no');
  });
  c.came(5, null);
  assert.deepEqual([posts.at(-1), said.at(-1)], [{ took: { n: 5, ok: false } }, 'no']);
});

test('every card’s page has them', () => {
  const page = framePage('<main class="card-root"></main>');
  assert.match(page, /function makeChanges\(/);
  assert.match(page, /const SDK = 1;/);
});
