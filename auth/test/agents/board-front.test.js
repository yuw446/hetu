// An Apply while the cards on the board only changed their order: the one that was pressed comes to the front (src/agents/board-play.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { E, boot } from './agent-boot.js';

test('a card that came to the front since doesn’t stop an Apply', async (t) => {
  const b = await boot(t),
    { desk } = b.site;
  await b.join();
  await b.offers();
  await b.write('Cut that cord');
  const job = await b.next(0),
    board = () => desk.list(E).find((x) => x.layout.panes.some((p) => p.id === b.one)),
    waits = async () => (await b.api('/desk/api/talks')).boards.find((x) => !x.done),
    press = (x) =>
      b.site.call('/desk/api/agent', {
        method: 'POST',
        body: { do: 'apply', id: x.id, stamp: x.stamp },
        headers: { origin: b.site.base },
      });
  await b.use(job, 'card_read', { board: true });
  const cut = { unplug: [{ from: b.one, out: 'out', to: b.two, in: 'x' }] };
  await b.use(job, 'card_suggest', { board: [{ tool: 'board_cords', args: cut }], why: 'You asked for it.' });
  const seen = await waits(),
    first = board().layout.panes[0].id;
  const moved = desk.change(E, board().id, (at) => void at.panes.push(at.panes.shift()));
  assert.equal(moved.status, 200);
  assert.notEqual(board().layout.panes[0].id, first);
  assert.equal((await press(seen)).status, 200);
  assert.deepEqual(board().layout.cables, []);
});
