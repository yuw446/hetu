// "Move" in a card's menu: to another board, into a stack or out of one, and that the arrow keys move it too.
import { group } from './fixed.js';
import { arrowsHint } from './nudging.js';
import { makeStackItems } from './stack-items.js';

export function makeMoveGroup(desk) {
  const stackItems = makeStackItems(desk);
  return (p, ids = [p.id], name = 'Move') =>
    group(name, 'open', [...desk.boardItems(ids), 'sep', ...stackItems(p, ids), ...arrowsHint(ids)]);
}
