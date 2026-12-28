import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiFields,
  blanksOf,
  grouped,
  inletsFor,
  partAt,
  pickName,
  readAnswer,
  readAt,
  requestOf,
} from '../../desk/cards/api-rules.js';
import { hidden } from '../../src/people/key-lent.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';

const values = (o) => new Map(Object.entries(o));
const ask = (p, o = {}) => requestOf(apiFields({ does: 'GET', ...p, blanks: inletsFor(p) }), values(o));

test('an address: https, a public name, no sign-in, port, placeholder in the name, or secret', () => {
  assert.equal(readAt('https://API.Example.com/v1?q={{city}}').host, 'api.example.com');
  for (const bad of [
    '',
    'http://api.example.com/',
    '127.0.0.1/x',
    '[::1]/x',
    '2130706433/',
    'localhost/x',
    'nas.local/x',
    'x.ts.net/',
    'u:p@example.com/',
    'example.com:8443/',
    '{{site}}.example.com/',
    '{{site}}/x',
    'api.example.com{{x}}/a',
    'api.example.com/a b',
    'api.example.com/a#{{x}}',
    'api.example.com/a\\b',
    'api.example.com/?api_key=abc',
    'api.example.com/?access_token={{t}}',
    `api.example.com/${'a'.repeat(3000)}`,
  ])
    assert.ok(readAt(bad).error, bad);
  assert.ok(readAt('api.example.com/?key=abc').secret);
});

test('what fills an address can’t leave its place', () => {
  const at = 'api.example.com/v1/{{who}}/notes?q={{q}}';
  assert.equal(
    ask({ at }, { who: 'a/../b?x=1#y', q: 'm&admin=1' }).path,
    '/v1/a%2F..%2Fb%3Fx%3D1%23y/notes?q=m%26admin%3D1',
  );
  for (const who of ['.', '..']) assert.match(ask({ at }, { who, q: '1' }).error, /another part/);
  assert.match(ask({ at: 'api.example.com/a/{{x}}{{y}}/b' }, { x: '.', y: '.' }).error, /another part/);
  assert.match(ask({ at: 'api.example.com/a/.{{x}}/b' }, { x: '.' }).error, /another part/);
  assert.match(ask({ at }, { who: '\ud800', q: '1' }).error, /broken/);
  assert.match(ask({ at }, { who: 'x'.repeat(2000), q: '1' }).error, /over 2000/);
  assert.match(ask({ at }, { who: 'x' }).error, /Nothing has come in for “q”/);
  // One that spells the mark of another placeholder stays the words it is.
  assert.equal(ask({ at: 'api.example.com/{{a}}/{{b}}' }, { a: 'hetublank1x', b: 'two' }).path, '/hetublank1x/two');
});

test('what fills the JSON stays one value, and numbers stay numbers', () => {
  const p = {
      does: 'POST',
      at: 'api.example.com/x',
      sends: '{"text": "Hi {{name}}!", "n": {{n}}, "raw": {{raw}}, "list": ["{{name}}"]}',
    },
    evil = 'x", "admin": true, "y": "\\';
  const r = ask(p, { name: evil, n: '3.5', raw: '{"a":1}' });
  assert.deepEqual(JSON.parse(r.body), { text: `Hi ${evil}!`, n: 3.5, raw: '{"a":1}', list: [evil] });
  assert.equal(r.headers['content-type'], 'application/json');
  assert.equal(JSON.parse(ask(p, { name: 'hetublank1x', n: '1', raw: '007' }).body).text, 'Hi hetublank1x!');
  assert.equal(JSON.parse(ask(p, { name: 'a', n: '1', raw: '007' }).body).raw, '007');
  assert.match(ask({ ...p, sends: '{"{{name}}": 1}' }, { name: 'a' }).error, /not for a name/);
  assert.match(ask({ ...p, sends: '{oops' }).error, /isn’t JSON/);
  assert.match(ask({ ...p, sends: '{"id": 12345678901234567890}' }).error, /too long/);
  assert.match(ask({ ...p, sends: '{"t":"{{name}}"}' }, { name: 'é'.repeat(10_001) }).error, /too much/);
  assert.equal(ask({ ...p, does: 'GET' }).body, undefined, 'reading sends nothing along');
  assert.deepEqual(blanksOf({ ...p, does: 'GET' }), []);
});

test('a placeholder for a number, or one of a list, takes nothing else', () => {
  const p = (fill) => ({ at: 'api.example.com/?q={{q}}', fills: [{ name: 'q', ...fill }] }),
    ok = (fill, q) => !ask(p(fill), { q }).error;
  for (const q of ['1', '-2.5', '123456789012345']) assert.ok(ok({ is: 'number' }, q), q);
  for (const q of ['', 'a', '1e9', '1 2', '1234567890123456', '0x1', 'NaN', '１'])
    assert.ok(!ok({ is: 'number' }, q), q);
  assert.ok(ok({ is: 'one', of: ['up', 'down'] }, 'up'));
  assert.ok(!ok({ is: 'one', of: ['up', 'down'] }, 'upp'));
});

test('a card keeps only what it may: known headers, five parts, no more', () => {
  const f = apiFields({
    does: 'STEAL',
    at: 'a.example.com',
    heads: [
      { name: 'Accept', value: 'text/csv' },
      { name: 'Authorization', value: 'Bearer x' },
      { name: 'Cookie', value: 'a' },
      { name: 'prefer', value: 'a\r\nhost: b' },
    ],
    picks: [1, 2, 3, 4, 5, 6].map((n) => ({ port: `p${n}`, name: 'x', path: ['a', n] })),
    most: 9999,
    keyed: 'yes',
    other: 1,
  });
  assert.deepEqual(f.heads, [{ name: 'accept', value: 'text/csv' }]);
  assert.equal(f.does, 'GET');
  assert.equal(f.picks.length, 5);
  assert.deepEqual(Object.keys(f).sort(), ['at', 'does', 'heads', 'picks']);
});

test('an answer built to fill the memory isn’t read, and a part is found only where it is', () => {
  assert.match(readAnswer('['.repeat(1000) + ']'.repeat(1000)).error, /layers/);
  assert.match(readAnswer(`[${'[],'.repeat(100_000)}[]]`).error, /parts/);
  assert.ok(readAnswer('{"a":"[[[[,,,,\\"["}').is);
  const is = JSON.parse('{"now":{"t":3.5,"none":null,"in":[{"a":1}]}}');
  assert.equal(partAt(is, ['now', 't']), '3.5');
  assert.equal(partAt(is, ['now', 'in', 0]), '{"a":1}');
  assert.equal(partAt(is, ['now', 'none']), '');
  assert.equal(partAt(is, ['now', 'constructor']), undefined);
  assert.equal(partAt(is, ['now', 't', 'length']), undefined);
});

test('a key repeated in an answer is taken out, however it’s written', () => {
  const key = 'sk-abc+/DEF_12?34';
  for (const said of [
    key,
    encodeURIComponent(key),
    encodeURIComponent(key)
      .toLowerCase()
      .replace(/abc|def/g, (x) => (x === 'def' ? 'DEF' : x)),
    JSON.stringify(key).replaceAll('/', '\\/'),
    [...key].map((c) => `\\u00${c.charCodeAt(0).toString(16)}`).join(''),
    Buffer.from(key).toString('base64'),
    Buffer.from(`user:${key}`).toString('base64'),
    Buffer.from(`ab${key}cd`).toString('base64url'),
  ]) {
    const left = hidden(`<${said}>`, key);
    assert.match(left, /\[key\]/, said);
    assert.ok(!left.includes(key.slice(3, 9)), left);
  }
  assert.equal(hidden('nothing here', key), 'nothing here');
});

test('a page from before this card keeps what’s stored of one, and its inlets keep their cords', () => {
  const card = {
      id: 'c',
      app: 'api',
      x: 0,
      y: 0,
      w: 408,
      h: 384,
      does: 'GET',
      at: 'a.example.com/{{x}}',
      blanks: [{ port: 'b1', name: 'x' }],
    },
    old = keepLook(
      { v: 78, panes: [{ id: 'c', app: 'api', x: 5, y: 0, w: 408, h: 384 }], cables: [] },
      { v: 83, panes: [card], cables: [] },
    );
  assert.equal(old.panes[0].at, card.at);
  const now = migrate({
    v: 83,
    panes: [card, { id: 'n', app: 'note', piece: 'note1', x: 0, y: 500, w: 360, h: 288 }],
    cables: [{ from: 'n', out: 'text', to: 'c', in: 'b1' }],
  });
  assert.equal(now.cables.length, 1);
  assert.deepEqual(inletsFor({ ...card, at: 'a.example.com/{{place}}' }), [{ port: 'b1', name: 'place' }]);
});

test('the parts of an answer stand under what they’re in, and a unit is told from its value', () => {
  const row = (...path) => ({ path, value: '' }),
    unit = ['current_units', 'temp'],
    value = ['current', 'temp'];
  assert.deepEqual(
    grouped([row('id'), row(...unit), row(...value), row('days', 0, 'high')]).map((g) => [g.of, g.rows.length]),
    [
      ['', 1],
      ['current', 1],
      ['days[0]', 1],
      ['current_units', 1],
    ],
    'units come last',
  );
  assert.equal(pickName(unit), 'temp unit');
  assert.equal(pickName(value), 'temp');
  assert.equal(pickName(['next', 'temp'], [{ name: 'temp' }]), 'next.temp');
  assert.equal(pickName(['next', 'temp'], [{ name: 'temp' }, { name: 'next.temp' }]), 'temp 2');
  assert.ok(pickName(['units', 'x'.repeat(40)]).length <= 26);
});
