import { test } from 'node:test';
import { hears, says } from '../../desk/cords/patch.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk, AGENT_BOARDS } from '../../src/boards/desk.js';
import { makeMade, MAX_KEPT } from '../../src/custom/made.js';
import { PAGES, docsFor, find, unwrap, CALLED } from '../../src/system/docs.js';
import { lookOf } from '../../src/custom/look.js';
import { LIMITS } from '../../src/custom/broken.js';
import { stepsOf } from '../../src/custom/tryout-steps.js';
import { kindOf } from '../../src/custom/bring.js';
import { MADE_TYPES, MAX_PORTS, MAX_DISPLAYS } from '../../desk/cords/patch.js';
import { THINGS } from '../../desk/shared/icons.js';
import { BOARD_TOOLS } from '../../../src/boards.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { wholeDesk } from '../source.js';

const E = 'fran@example.com',
  text = PAGES.map((p) => p.text).join('\n');
const boot = () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db });
  return { desk, made: makeMade({ db, desk }) };
};
const page = (id) => PAGES.find((p) => p.id === id).text;

test('each page is short enough to read in one go, and names only pages there are', () => {
  assert.equal(new Set(PAGES.map((p) => p.id)).size, PAGES.length);
  assert.deepEqual(
    fs.readdirSync(new URL('../../desk/docs/', import.meta.url)).filter((f) => !PAGES.some((p) => `${p.id}.md` === f)),
    [],
    'every file is listed',
  );
  for (const p of PAGES) {
    assert.ok(p.text.length < 9000, `${p.id}: ${p.text.length}`);
    assert.ok(p.title && p.about, p.id);
    assert.equal((p.text.match(/^```/gm) || []).length % 2, 0, p.id);
  }
  for (const [, title] of text.matchAll(/\[\[([^\]]+)\]\]/g))
    if (title !== 'A title')
      assert.ok(
        PAGES.some((p) => p.title === title),
        title,
      );
});
test('the docs tell nothing about one person, and name only tools there are', () => {
  for (const p of PAGES) assert.doesNotMatch(p.text, /fran|\bauth\/src|ADMIN_TOKEN|\/opt\/|\.env\b/i, p.id);
  const tools = new Set(BOARD_TOOLS.map((t) => t.name));
  for (const [, name] of text.matchAll(/`((?:artifact|board|desk)_[a-z_]+|card_[a-z_]+)`/g))
    assert.ok(tools.has(name), name);
  // What an agent makes, changes or reads cards with is in the list of tools.
  for (const name of tools)
    if (/^(artifact|board|card|desk)_/.test(name) && !['artifact_page', 'artifact_keep'].includes(name))
      assert.ok(page('tools').includes(`\`${name}\``), name);
});
test('the kinds of things have the same names and signs everywhere', () => {
  const rows = [...page('kinds').matchAll(/^\| `(\w+)` \| (\w+) \| (.+) \|$/gm)].map(([, sign, name, is]) => ({
    name,
    sign,
    is,
  }));
  assert.deepEqual(
    rows,
    Object.values(THINGS).map((x) => ({ ...x, is: x.is.replaceAll('’', "'") })),
  );
  assert.ok(page('kinds').includes(`up to ${MAX_DISPLAYS} are kept`));
});
test('the numbers are the ones the code keeps to', () => {
  const src = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8'),
    n = (code, name) => Number(new RegExp(`\\b${name} = (\\d[\\d_]*)`).exec(code)[1].replaceAll('_', ''));
  const keys = src('../../src/people/keys.js'),
    made = src('../../src/custom/made.js'),
    desk = src('../../desk/custom/made-asking.js'),
    bring = src('../../src/custom/bring.js');
  assert.ok(page('api').includes(`${MAX_KEPT.toLocaleString('en')} characters`));
  assert.ok(page('saving').includes(`${MAX_KEPT.toLocaleString('en')} characters`));
  assert.ok(page('ports').includes(`up to ${MAX_PORTS} inlets and ${MAX_PORTS} outlets`));
  for (const t of MADE_TYPES) assert.match(page('ports'), new RegExp(`^\\| ${t} \\|`, 'm'));
  assert.ok(
    page('services').includes(
      `${n(desk, 'MAX_ASKS')} requests at a time from a card. ${n(keys, 'PER_MINUTE')} a minute and ${n(keys, 'PER_DAY')} in 24 hours`,
    ),
  );
  assert.ok(page('services').includes(`up to ${n(made, 'MAX_HOSTS')}, with no`));
  assert.ok(page('tools').includes(`last ${n(made, 'MAX_VERSIONS')} are kept`));
  assert.ok(page('boards').includes(`can make ${AGENT_BOARDS.perDay} a day`));
  assert.ok(page('errors').includes(`up to ${LIMITS.wait / 1000} seconds`));
  assert.ok(page('errors').includes(`After ${LIMITS.ask} versions in a row`));
  assert.ok(page('errors').includes(`After ${LIMITS.stop}, Hetu`));
  assert.equal(LIMITS.rest, 600_000);
  assert.ok(page('artifacts').includes(`up to ${n(bring, 'MAX_FILES')} files`));
  assert.match(src('../../desk/custom/made.js'), /Number\(b\.version\) >= 152/);
  assert.ok(page('sealed').includes('version 152'));
});
test('the steps of a card test are ones it takes', () => {
  const rows = [...page('errors').matchAll(/^\| `(\{.*?\})` \|/gm)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(stepsOf(rows, [{ name: 'text', type: 'text' }]), rows);
  assert.equal(rows.length, 7);
});
test('every call in window.hetu has its place on the page', () => {
  const frame = fs.readFileSync(new URL('../../desk/custom/made-frame.js', import.meta.url), 'utf8'),
    block = /window\.hetu = Object\.freeze\(\{([\s\S]*?)\n  \}\);/.exec(frame)[1];
  const calls = [...block.matchAll(/^    (?:get |async )?(\w+)(?:\(|,$|: )/gm)].map((m) => m[1]);
  assert.ok(calls.length >= 7, calls.join());
  for (const c of calls) if (c !== 'sdk') assert.match(page('api'), new RegExp(`^(## .*|.*\`)hetu\\.${c}\\b`, 'm'), c);
});
test('the list of cards calls each kind what the desk does', () => {
  const desk = wholeDesk(),
    names = Object.fromEntries(
      [
        .../const LABELS = \{(.*?)\};/.exec(desk)[1].matchAll(/(\w+): '([^']*)'/g),
        ...desk.matchAll(/LABELS\.(\w+) = '([^']*)'/g),
      ].map((m) => [m[1], m[2]]),
    );
  for (const [app, name] of Object.entries(CALLED)) assert.equal(name, names[app]);
  const listed = [...page('cards').matchAll(/^\| ([^|]+) \|/gm)].map((m) => m[1]).slice(2);
  assert.ok(listed.length > 25);
  for (const x of listed) assert.ok(Object.values(names).includes(x), x);
});
test('each example is made as it is, uses the ports it has, and keeps to the guide', async () => {
  const { made } = boot();
  let count = 0;
  for (const p of PAGES)
    for (const [i, x] of p.examples.entries()) {
      count++;
      const r = await made.example(E, p.id, i),
        at = `${p.id} ${x.name}`;
      assert.equal(r.status, 200, `${at}: ${r.error}`);
      assert.deepEqual([r.made.name, r.width % 24, r.height % 24], [x.name, 0, 0], at);
      const ports = { in: x.inlets || [], out: x.outlets || [] };
      for (const [side, call, all] of [
        ['inlets', 'on', hears(ports)],
        ['outlets', 'send', says(ports)],
      ])
        assert.deepEqual(
          [...new Set([...x.code.matchAll(new RegExp(`hetu\\.${call}\\('(\\w+)'`, 'g'))].map((m) => m[1]))].sort(),
          all.map((q) => q.name).sort(),
          `${at}: ${side}`,
        );
      if (kindOf(x.code) !== 'part') continue;
      assert.deepEqual(lookOf(x.code), [], at);
      for (const [, js] of x.code.matchAll(/<script>([\s\S]*?)<\/script>/g))
        assert.doesNotThrow(() => new Function(js), at);
    }
  assert.ok(count >= 7);
  assert.equal((await made.example(E, 'start', 9)).status, 404);
  assert.equal((await made.example(E, 'constructor', 0)).status, 404);
});
test('an agent lists the pages, reads one, and finds words', () => {
  const { made } = boot(),
    ask = (a) => made.tool(E, 'desk_docs', a);
  assert.deepEqual(
    ask({}).pages.map((p) => p.page),
    PAGES.map((p) => p.id),
  );
  assert.equal(ask({ page: 'ports' }).text, page('ports'));
  assert.equal(ask({ page: 'Ports and cords' }).page, 'ports');
  assert.match(ask({ page: 'nope' }).message, /The pages: luoshu, fit, start/);
  assert.equal(find('MIDI channel')[0].page, 'midi');
  assert.ok(ask({ find: 'hetu.save' }).found.some((x) => x.page === 'api'));
  const many = ask({ find: 'card' });
  assert.equal(many.found.length, 5);
  assert.match(many.more, /more parts/);
  assert.ok(JSON.stringify(many).length < 20_000);
  const none = ask({ find: 'zebra crossing' });
  assert.deepEqual(none.found, []);
  assert.ok(none.pages.length);
  assert.deepEqual(docsFor({ find: '…' }).found, []);
  assert.ok(ask({ find: `midi ${' '.repeat(300)}zebra` }).found.length, 'only the first 200 characters are looked for');
});
test('lines broken for the file’s width are joined, and code, tables and lists aren’t', () => {
  assert.equal(
    unwrap('One\ntwo\n\n- a\n  b\n- c\n\n| x |\n| y |\n```js\na\nb\n```\nThree'),
    'One two\n\n- a b\n- c\n\n| x |\n| y |\n```js\na\nb\n```\nThree',
  );
});
test('the desk gets the pages, and makes an example, for Hetu’s owner only', async (t) => {
  const a = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: E } }),
    post = (body) => a.call('/desk/api/made/example', { method: 'POST', body, headers: { origin: a.base } });
  assert.notEqual((await a.call('/desk/api/docs')).status, 200, 'signed out');
  await a.call('/login?rd=/');
  assert.equal((await (await a.call('/desk/api/docs')).json()).pages.length, PAGES.length);
  const r = await (await post({ page: 'start', n: 0 })).json();
  assert.equal(r.made.name, 'Shout');
  assert.equal(a.made.get(E, r.made.id).by, 'you');
  assert.equal((await post({ page: 'start', n: 5 })).status, 404);
  const friend = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E, APP_HETU_EMAILS: `${E},friend@example.com` },
    dev: 'friend@example.com',
  });
  await friend.call('/login?rd=/');
  assert.equal((await friend.call('/desk/api/docs')).status, 404);
  assert.equal(
    (
      await friend.call('/desk/api/made/example', {
        method: 'POST',
        body: { page: 'start', n: 0 },
        headers: { origin: friend.base },
      })
    ).status,
    404,
  );
});
