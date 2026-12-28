import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawnBy } from '../../desk/video/video.js';

const made = (...out) => ({
  app: 'made',
  ports: { in: [{ name: 'video', type: 'video' }], out: out.map((type) => ({ name: type, type })) },
});
const board = (cards, cords) => (id) =>
  drawnBy(
    id,
    (at) => cords[at],
    (at) => cards[at],
  );

test('every card in a row of custom cards asks the one before it for its picture', () => {
  const by = board(
    { sim: made('video'), shape: made('video', 'text'), cover: made('video'), room: made() },
    { shape: 'sim', cover: 'shape', room: 'cover' },
  );
  assert.deepEqual(
    ['room', 'cover', 'shape', 'sim'].map(by),
    ['cover', 'shape', 'sim', null],
    'or the first one rests once it’s out of sight',
  );
});
test('filters between are passed over, and a webcam is no drawing', () => {
  const by = board(
    { sim: made('video'), blur: { app: 'filter' }, room: made(), cam: { app: 'camera' }, looks: made('video') },
    { blur: 'sim', room: 'blur', looks: 'cam' },
  );
  assert.deepEqual(['room', 'blur', 'looks'].map(by), ['sim', 'sim', null]);
});
test('a circle of cords ends', () => {
  const by = board(
    { a: made('video'), b: made('video'), x: { app: 'filter' }, y: { app: 'filter' } },
    { a: 'a', b: 'b', x: 'y', y: 'x' },
  );
  assert.deepEqual(['a', 'b', 'x'].map(by), [null, null, null]);
});
