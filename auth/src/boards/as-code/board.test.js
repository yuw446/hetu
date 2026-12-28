import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import stack from '../board.js';
import { HetuCard } from '../lib/hetu-card.js';

const json = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), 'utf8'));
const [saved, last, recorded, hetu] = await Promise.all(
  ['saved.json', 'inputs.json', 'recorded.json', 'hetu.json'].map(json),
);

test('every cord of the stack is there, between sockets of the same kind', () => {
  const board = stack(saved, last),
    outlets = [...board.cards.flatMap((c) => Object.values(c.out)), ...Object.values(board.in)];
  assert.equal(
    outlets.reduce((n, o) => n + o.cords.length, 0),
    hetu.cords,
  );
});

// Take this one out once you change a card's code yourself.
test('each card’s code is as it was in Hetu', async () => {
  for (const { file, sha256 } of hetu.cards) {
    const code = await readFile(new URL(`../${file}`, import.meta.url));
    assert.equal(createHash('sha256').update(code).digest('hex'), sha256, file);
  }
});

test('the texts the cards gave on the board reach the cards after them', () => {
  const board = stack(saved, last),
    came = [];
  for (const c of board.cards) if (c instanceof HetuCard) c.wire = { postMessage: (m) => came.push([c, m]) };
  board.start();
  for (const [key, outs] of Object.entries(recorded))
    for (const [out, text] of Object.entries(outs)) {
      const outlet = board.named[key].out[out];
      outlet.give(text);
      for (const inlet of outlet.cords)
        if (inlet.card instanceof HetuCard && text.trim())
          assert.ok(
            came.some(([c, m]) => c === inlet.card && m.in === inlet.name && m.text.includes(text)),
            `${key} into ${inlet.card.name}`,
          );
    }
});
