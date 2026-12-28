// How a test of a card gets to the server when that takes less than there is (desk/custom/tryout-told.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tellHow } from '../../desk/custom/tryout-told.js';

const to = (most) => {
  const sent = [];
  return {
    sent,
    send: async (x) => {
      sent.push(x);
      return JSON.stringify(x).length > most ? { refused: true } : { status: 200 };
    },
  };
};
const p = (n) => 'x'.repeat(n),
  steps = [{ step: 'start' }];

test('a picture that’s too large goes again smaller, and the rest of the answer with it', async () => {
  const w = to(65_536);
  await tellHow(w.send, { steps, text: 'hi', pictures: [p(200_000)] }, [[p(48_000), p(24_000), p(12_000)]]);
  assert.deepEqual(
    w.sent.map((x) => x.pictures.map((y) => y.length)),
    [[200_000], [48_000]],
  );
  assert.equal(w.sent[1].text, 'hi');
});
test('three pictures share the room', async () => {
  const w = to(65_536),
    less = [p(48_000), p(24_000), p(12_000)];
  await tellHow(w.send, { steps, pictures: [p(90_000), p(90_000), p(9000)] }, [less, less, []]);
  assert.deepEqual(
    w.sent.at(-1).pictures.map((y) => y.length),
    [12_000, 12_000, 9000],
  );
  assert.equal(w.sent.length, 2);
});
test('what fits goes once, as it is', async () => {
  const w = to(3_000_000);
  await tellHow(w.send, { steps, pictures: [p(200_000)] }, [[p(48_000)]]);
  assert.equal(w.sent.length, 1);
});
test('it says so when no picture gets through, and when nothing does', async () => {
  const w = to(5000);
  await tellHow(w.send, { steps, pictures: [p(200_000)] }, [[p(48_000)]]);
  assert.match(w.sent.at(-1).no_picture, /too large/);
  assert.deepEqual(w.sent.at(-1).steps, steps);
  const none = to(200);
  await tellHow(none.send, { steps, text: p(900), pictures: [p(200_000)] });
  assert.match(none.sent.at(-1).stopped, /too large/);
});
