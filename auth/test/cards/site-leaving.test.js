// When a website asks before a link opens: on the card, on the page, in what an Update changes, and what an agent sets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPage } from '../../src/cards/site.js';
import { homeOf, leaveScript } from '../../src/cards/site-leaving.js';
import { siteChanges } from '../../src/cards/site-changes.js';
import { makeSiteTools } from '../../src/custom/site-tools.js';
import { setOf } from '../../src/custom/kinds.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';
import { isOwn, keepLeaving, leavingOf } from '../../desk/cards/leaving-rules.js';

const board = (leaving) => ({ v: 82, panes: [{ id: 'p-1', app: 'site', x: 0, y: 0, w: 480, h: 360, leaving }] });

test('the card keeps only a choice it knows, and says nothing about the start', () => {
  const kept = (v) => migrate(board(v)).panes[0].leaving;
  assert.equal(kept('all'), 'all');
  assert.equal(kept('never'), 'never');
  for (const v of ['away', undefined, 'x', 1, null]) assert.equal(kept(v), undefined);
  assert.equal(leavingOf({}), 'away');
  assert.equal(
    migrate({ ...board('all'), panes: [{ ...board('all').panes[0], app: 'note' }] }).panes[0].leaving,
    undefined,
  );
});

test('a page from before doesn’t take the choice away, and a newer one can', () => {
  const stored = board('all'),
    sent = (v) => ({ ...board(undefined), v });
  assert.equal(keepLeaving(sent(81), stored).panes[0].leaving, 'all');
  assert.equal(keepLook(sent(81), stored).panes[0].leaving, 'all');
  assert.equal(keepLook(sent(82), stored).panes[0].leaving, undefined);
});

test('the owner’s own domain is what Hetu’s address is under, never an ending anyone can have a name under', () => {
  for (const [host, home] of [
    ['hetu.home.test', 'home.test'],
    ['hetu.example.co.uk', 'example.co.uk'],
    ['example.co.uk', 'example.co.uk'],
    ['example.com', 'example.com'],
    ['192.168.1.20', '192.168.1.20'],
    ['', ''],
  ])
    assert.equal(homeOf(host), home, host);
  for (const host of ['home.test', 'hetu.home.test', 'todo.home.test']) assert.ok(isOwn(host, 'hetu.home.test'), host);
  for (const host of ['example.com', 'nothome.test', 'home.test.example.com', 'run', ''])
    assert.ok(!isOwn(host, 'hetu.home.test'), host);
});

test('the script stands ahead of every card’s code, and what it’s given can’t end it', () => {
  const page = buildPage(
    [
      {
        name: 'A',
        code: '<canvas></canvas><script>let mine</script>',
        saved: null,
        texts: {},
        takes: '',
        gives: 'video',
      },
    ],
    [],
    [],
    'T',
    null,
    [],
    null,
    { warn: 'all', home: 'home.test' },
  );
  assert.ok(page.indexOf('const LEAVE = {"warn":"all","home":"home.test"}') > 0);
  assert.ok(page.indexOf('const LEAVE') < page.indexOf('let mine'));
  assert.doesNotMatch(leaveScript({ warn: 'all', home: '</script>' }), /<\/script/);
});

test('an Update says that links open another way, also for a page from before', () => {
  const page = (leaving) => ({
    title: 'T',
    foot: null,
    accent: '',
    credits: [],
    cards: [],
    ...(leaving && { leaving }),
  });
  assert.deepEqual(siteChanges(page('away'), page('all')).leaving, { was: 'away', now: 'all' });
  assert.deepEqual(siteChanges(page(), page('away')).leaving, { was: null, now: 'away' });
  assert.equal(siteChanges(page('all'), page('all')).leaving, undefined);
});

test('an agent reads it and sets it, unless the card is locked or private', () => {
  class No extends Error {}
  const b = { id: 'b-1', name: 'B', layout: board(undefined) },
    p = b.layout.panes[0];
  let locked = null,
    shut = false;
  const set = makeSiteTools({
    No,
    done: (r) => r,
    desk: { locks: { agent: () => locked }, change: (_e, _b, fn) => fn(b.layout) },
    sensitive: () => {
      if (shut) throw new No('private');
    },
  });
  assert.equal(setOf(p).leaving, 'away');
  assert.equal(set('e', b, p, { board: 'b-1', card: 'p-1', leaving: 'all' }).leaving_before, 'away');
  assert.equal(setOf(p).leaving, 'all');
  set('e', b, p, { leaving: 'away' });
  assert.equal('leaving' in p, false);
  assert.throws(() => set('e', b, p, { leaving: 'sometimes' }), /never, away, all/);
  assert.throws(() => set('e', b, p, { leaving: 'all', prompt: 'x' }), /prompt isn’t for/);
  locked = { error: 'locked' };
  assert.throws(() => set('e', b, p, { leaving: 'all' }), /locked/);
  locked = null;
  shut = true;
  assert.throws(() => set('e', b, p, { leaving: 'all' }), /private/);
});
