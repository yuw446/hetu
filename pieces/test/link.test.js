import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/store.js';

const F = 'fran@example.com';
test('a link tells which version of the other note it was made at', () => {
  let at = 1_000;
  const s = openStore(':memory:', { now: () => at }),
    save = (id, text) => {
      at += 1_000;
      return s.saveNote(F, id, { text });
    };
  const tea = s.createNote(F, { text: '# Tea\n\none' }).id;
  save(tea, '# Tea\n\ntwo');
  at += 1_000;
  const list = s.createNote(F, { text: '# List\n\nnothing yet' }).id,
    link = (kept) => s.link(F, list, tea, ' tea', kept);
  assert.equal(link(), null);
  save(list, '# List\n\nsee [[Tea]]');
  const made = new Date(at).toISOString();
  assert.deepEqual([link().linked, link().changed], [{ n: 2, at: made }, false]);
  save(tea, '# Tea\n\nthree');
  save(list, '# List\n\nsee [[Tea]] again');
  assert.deepEqual([link().linked, link().now.n, link().changed], [{ n: 2, at: made }, 3, true]);
  save(list, '# List\n\nsee [[Tea@v1]]');
  assert.deepEqual(link(1).linked, { n: 1, at: made });
  assert.throws(() => link(9), /no version 9/);
  save(tea, '# Tea\n\ntwo');
  assert.equal(link().changed, false); // it reads as it did then
  save(list, '# List\n\ngone');
  save(list, '# List\n\n[[Tea]]');
  assert.equal(link().linked.n, 4); // made anew
  save(list, '# List\n\n[it](https://hetu.example.test/?card=p-12&v=2)');
  assert.deepEqual(s.linkToCard(F, list, 'p-12'), { linked: { at: new Date(at).toISOString() } });
  assert.equal(s.linkToCard(F, list, 'p-1'), null);
  assert.throws(() => s.link('friend@example.com', list, tea, 'tea'), /No piece/);
});

test('a note out of a link keeps where it came from', (t) => {
  const s = openStore(':memory:');
  t.after(() => s.close?.());
  const n = s.createNote('fran@example.com', { text: 'From someone', meta: { linked: true }, note: 'From a link' });
  assert.equal(s.get('fran@example.com', n.id).meta.linked, true);
  assert.equal(s.history('fran@example.com', n.id).versions[0].note, 'From a link');
});
