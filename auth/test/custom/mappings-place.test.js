// The Mappings card names the owner's custom cards of all boards, so only the owner plugs it in (plugIn and mayBring in src/custom/made-place.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';

const E = 'fran@example.com',
  LIST = { id: 'm', app: 'system', shows: 'mappings', x: 0, y: 0, w: 408, h: 312 },
  NOTE = { id: 'n', app: 'note', empty: true, x: 600, y: 0, w: 360, h: 360 },
  CORD = { from: 'm', out: 'text', to: 'n', in: 'text' };

test('an agent can’t plug the Mappings card into anything, nor bring one in a file', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    [b] = desk.list(E),
    r = desk.put(E, b.id, { ...b, layout: { ...b.layout, panes: [LIST, NOTE], deck: ['m', 'n'], cables: [] } });
  assert.equal(r.status, 200, r.error);
  const card = made.tool(E, 'artifact_make', {
      name: 'Reader',
      code: '<p>x</p>',
      inlets: [{ name: 'in', type: 'text', label: 'In' }],
      board: b.id,
    }).card,
    plug = (cord) => made.tool(E, 'board_cords', { board: b.id, plug: [cord] });
  assert.ok(card);
  for (const cord of [CORD, { ...CORD, to: card, in: 'in' }])
    assert.match(plug(cord).message, /Only Fran plugs in a System card, on the desk\./);
  assert.deepEqual(desk.list(E)[0].layout.cables, []);

  const layout = desk.list(E)[0].layout,
    file = (panes, cables) => [{ id: 'b-new', name: 'Sent', layout: { ...layout, panes, cables } }];
  assert.match(made.mayBring(E, file([LIST, NOTE], [CORD])), /only Fran adds that card/);

  // Fran's own cord is saved as any other, and an agent's next change of that board leaves it.
  const now = desk.list(E)[0],
    mine = desk.put(E, b.id, { ...now, layout: { ...now.layout, cables: [CORD] } });
  assert.equal(mine.status, 200, mine.error);
  made.tool(E, 'board_add_card', { board: b.id, kind: 'slider' });
  assert.deepEqual(
    desk.list(E)[0].layout.cables.map((c) => [c.from, c.to]),
    [['m', 'n']],
  );
});
