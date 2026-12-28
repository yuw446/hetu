import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPE_ICONS } from '../../desk/cards/dress.js';
import { MADE_TYPES } from '../../desk/cords/patch.js';
import { SERVICES } from '../../desk/custom/services.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { LABELS, BY_KIND, BY_PORT, keysOf, labelsOf } from '../../desk/custom/labels.js';

test('every kind of card and every type of socket has a label, or a reason why not', () => {
  const said = (x) => (typeof x === 'function' ? true : typeof x === 'string' ? !!LABELS[x] : !!x?.none);
  for (const k of new Set([...Object.keys(TYPE_ICONS), ...Object.keys(KINDS)]))
    assert.ok(
      Object.hasOwn(BY_KIND, k) && said(BY_KIND[k]),
      `${k}: give it a label in desk/labels.js, or say why it has none`,
    );
  for (const t of MADE_TYPES)
    assert.ok(Object.hasOwn(BY_PORT, t) && said(BY_PORT[t]), `a ${t} socket: give it an entry in desk/labels.js`);
  // Every service that has a key is used by a card that says so. A new one: look whether these still cover it, then add it here.
  assert.deepEqual(Object.keys(SERVICES).sort(), ['anthropic', 'brave', 'gemini', 'github', 'openai', 'openrouter']);
  for (const k of ['ai', 'paint', 'shot', 'style', 'key', 'gmail', 'flyer', 'send', 'hook', 'browser'])
    assert.ok(
      keysOf({ app: k }).some((x) => LABELS[x].out),
      `${k} is among those by which something can leave`,
    );
  assert.deepEqual(keysOf({ app: 'source', from: 'web' }), ['site']);
  assert.deepEqual(keysOf({ app: 'source', from: 'search' }), ['seek']);
  assert.deepEqual(keysOf({ app: 'source' }), ['yours']);
  assert.deepEqual(
    keysOf({ app: 'something-new' }),
    ['yours'],
    'an unknown kind is never taken for one that asks for nothing',
  );
});

test('the labels of a board: hosts one by one, what can leave first, and more in a browser that can’t seal', () => {
  const panes = [
    { id: 'cam', app: 'camera' },
    { id: 'm', app: 'made' },
    { id: 'n', app: 'made' },
    { id: 'r', app: 'route', by: 'words' },
    { id: 'c', app: 'ai', who: 'client' },
  ];
  const how = {
    hosts: (p) => (p.id === 'm' ? ['a.example', 'b.example'] : p.id === 'n' ? ['a.example'] : []),
    feeds: (p) => (p.id === 'm' ? [panes[0], panes[1]] : []),
  };
  const now = labelsOf(panes, how);
  assert.deepEqual(
    now.map((l) => [l.name, l.cards]),
    [
      ['Asks a.example', ['m', 'n']],
      ['Asks b.example', ['m']],
      ['Sends to an AI', ['c']],
      ['Camera', ['cam']],
      ['Your computer', ['c']],
      ['Has code', ['m', 'n']],
    ],
  );
  const [first] = labelsOf(panes, { ...how, sealed: false });
  assert.equal(first.key, 'leak');
  assert.deepEqual(first.cards, ['m']);
  assert.match(first.says, /gets your camera, and this browser can’t stop it/);
});

test('a custom card that starts the microphone itself says so, and one that only passes sound on doesn’t', () => {
  const S = { name: 's', type: 'sound' },
    card = (ins, out) => ({ id: 'q', app: 'made', ports: { in: ins, out } }),
    mic = card([], [S]);
  assert.deepEqual([keysOf(mic), keysOf(card([S], [S])), keysOf(card([], []))], [['code', 'mic'], ['code'], ['code']]);
  assert.deepEqual(
    keysOf(card([{ name: 'x', type: 'something-new' }], [])),
    ['code', 'yours'],
    'an unknown socket is never taken for nothing',
  );
  assert.deepEqual(
    labelsOf([mic]).map((l) => l.name),
    ['Microphone', 'Has code'],
  );
  assert.match(labelsOf([mic], { sealed: false })[0].says, /gets how loud your microphone is/);
  assert.match(labelsOf([card([S], [])], { sealed: false, feeds: () => [mic] })[0].says, /gets your microphone/);
});

test('a custom card with a file open in it holds something of hers', () => {
  const is = { id: 'm', app: 'made', opened: { piece: 'keep1111', file: 'font', title: 'a.ttf' } };
  assert.deepEqual(keysOf(is), ['code', 'yours']);
  assert.match(labelsOf([is], { sealed: false })[0].says, /gets something of yours, and this browser can’t stop it/);
});
