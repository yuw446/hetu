// A message on its way while the server is slow or away (desk/agents/talk-out.js): it's sent again by itself, under one key, before the chat says it wasn't sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueOf, makeOutbox } from '../../desk/agents/talk-out.js';

const rest = (ms) => new Promise((go) => setTimeout(go, ms));
/** answers: what each try gets, in order: 'ok', 'lost', 'hangs', or { status, no }. has: the server has it although its answer was lost. */
function box(answers, { online = true, has = false } = {}) {
  const sent = [],
    drawn = [];
  const out = makeOutbox({
    ...{ wait: 60, slow: 30, rests: [5, 5, 5], online: () => online },
    saved: async () => '',
    look: async () => has && out.got({ w: sent[0] }),
    keep: { get: () => '', set() {} },
    changed: (card) => drawn.push(out.of(card).map((m) => `${m.state}${m.slow ? ' slow' : ''}`)[0] || 'gone'),
    async send(body, { signal, told }) {
      sent.push(body.key);
      const how = answers[sent.length - 1] ?? answers.at(-1);
      if (how === 'hangs') await new Promise((go) => signal.addEventListener('abort', go));
      if (how === 'ok') return (told(200), '');
      if (how.status) return (told(how.status), how.no);
      told(undefined);
      return 'That didn’t work. Try again in a moment.';
    },
  });
  out.add({ card: 'c', words: 'Hello' });
  const over = async () => {
    for (let i = 0; i < 200 && out.of('c')[0]?.state === 'going'; i++) await rest(5);
    return out.of('c')[0];
  };
  return { out, sent, drawn, over };
}

test('a server that’s slow and then answers: no error, one key, and the chat says it’s still sending', async () => {
  const b = box(['hangs', 'ok']);
  assert.equal(await b.over(), undefined);
  assert.equal(b.sent.length, 2);
  assert.equal(new Set(b.sent).size, 1);
  assert.ok(b.drawn.includes('going slow'));
  assert.ok(!b.drawn.some((x) => x.startsWith('failed')));
});
test('a restart of the server is waited out', async () => {
  const b = box([{ status: 502, no: 'x' }, { status: 503, no: 'x' }, 'ok']);
  assert.equal(await b.over(), undefined);
  assert.equal(b.sent.length, 3);
});
test('one that arrived though its answer was lost isn’t sent again', async () => {
  const b = box(['lost'], { has: true });
  assert.equal(await b.over(), undefined);
  await rest(30);
  assert.equal(b.sent.length, 1);
});
test('it stops after a few tries, and at once when it’s refused or there’s no network', async () => {
  const b = box(['lost']),
    m = await b.over();
  assert.equal(b.sent.length, 4);
  assert.equal(m.state, 'failed');
  assert.match(m.why, /safe to try again/);
  assert.ok(!m.slow);
  const no = box([{ status: 409, no: 'Add it again.' }]),
    refused = await no.over();
  assert.equal(no.sent.length, 1);
  assert.equal(refused.why, 'Add it again.');
  assert.ok(refused.moved);
  const off = box(['lost'], { online: false });
  assert.equal((await off.over()).state, 'failed');
  assert.equal(off.sent.length, 1);
});
test('the words where the answer will come', () => {
  const says = (slow) => cueOf([], () => null, { there: 'on' }, [{ key: 'k', state: 'going', slow }]).text;
  assert.equal(says(false), 'Sending');
  assert.match(says(true), /^Still sending/);
});
