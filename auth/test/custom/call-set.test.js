import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callFrom, callTold } from '../../src/custom/call-set.js';

const given = {
  does: 'send',
  address: 'api.example.com/log/{{day: today}}',
  sends: { text: '{{words: Hello}}' },
  takes: { day: ['today', 'yesterday'] },
  outlets: [{ name: 'id', path: ['id'] }],
  key: true,
};

test('an agent’s call becomes the card’s own fields, and what it leaves out stays', () => {
  const { set, why } = callFrom(given);
  assert.equal(why, undefined);
  assert.equal(set.does, 'POST');
  assert.deepEqual(
    set.blanks.map((b) => b.name),
    ['day', 'words'],
  );
  assert.equal(set.picks[0].name, 'id');
  assert.equal(set.keyed, true);
  const later = callFrom({ does: 'change' }, set).set;
  assert.equal(later.does, 'PUT');
  assert.equal(later.at, set.at);
  assert.deepEqual(later.picks, set.picks);
});

test('what can’t be is refused in words, not dropped', () => {
  const no = (more) => callFrom({ address: 'api.example.com/now', ...more }).why || '';
  assert.match(no({ allow: true }), /call has no allow/);
  assert.match(no({ does: 'constructor' }), /does is one of/);
  assert.match(no({ headers: { authorization: 'x' } }), /key: true/);
  assert.match(no({ address: 'api.example.com/now?api_key=abc123' }), /secret/);
  assert.match(no({ address: '192.168.1.1/now' }), /should look like/);
  assert.match(no({ outlets: [{ name: 'a' }] }), /outlets is a list/);
  assert.match(callFrom([]).why, /call is an object/);
});

test('an agent reads the site, never what fills the request or what came back', () => {
  const { set } = callFrom({ ...given, address: 'api.example.com/log/{{day: private-words}}', takes: undefined });
  const told = callTold(set, {
    yes: true,
    parts: [
      { path: ['id'], text: 'secret-answer' },
      { path: ['x'], text: 'more' },
    ],
  });
  assert.equal(told.site, 'api.example.com');
  assert.equal(told.changes_things, true);
  assert.equal(told.more_parts, 1);
  assert.doesNotMatch(JSON.stringify(told), /private-words|Hello|secret-answer/);
});
