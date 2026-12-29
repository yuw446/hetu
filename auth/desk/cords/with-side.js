// The board as it is once a socket on a card's side has a cord: a control and a block of an answer only become ports of their card then (side-ends.js).
import { refusal, withControl } from './patch.js';
import { MAX_BLOCKS, blockAt, blocksWith, isOutput, withBlock } from './block-ports.js';

export function makeWithSide({ board, paneById, controlOf, blocksOn }) {
  const blockOf = (id, name) => {
    const b = blockAt(name) && blocksOn(paneById(id)).find((x) => x.name === name);
    return b ? { port: b.name, name: b.label, kind: b.kind } : null;
  };
  /** A layout in which this port is there, whether or not it had a cord before. */
  function withSide(layout, id, side, name) {
    const it = side === 'in' ? controlOf(id, name) : blockOf(id, name);
    return !it ? layout : side === 'in' ? withControl(layout, id, it) : withBlock(layout, id, it);
  }
  /** Whether this cord would be one block too many for the card it leaves. */
  const crowded = ({ from, out }) => {
    const p = blockAt(out) && paneById(from);
    return !!p && !p.blocks?.some((b) => b.port === out) && inUse(p).length >= MAX_BLOCKS;
  };
  const inUse = (p) =>
    (p.blocks || []).filter(
      (b) => isOutput(b) || board().layout.cables.some((c) => c.from === p.id && c.out === b.port),
    );
  /** Keep on both cards what this cord is plugged into. A block stays there when its cord is pulled, so that taking that back finds it; it makes room for others once the card is full, which an output never does. */
  function takeSide(cord) {
    const to = paneById(cord.to),
      from = paneById(cord.from),
      control = controlOf(cord.to, cord.in),
      block = blockOf(cord.from, cord.out);
    if (control && !to.controls?.some((c) => c.name === control.name))
      to.controls = [...(to.controls || []), { name: control.name, type: control.type, label: control.label }];
    if (!block) return;
    if (from.blocks?.length >= MAX_BLOCKS) from.blocks = inUse(from);
    from.blocks = blocksWith(from, block);
  }
  /** The blocks of a card that aren't among its ports yet and could go down this cord: cord(name) is the one from that block. */
  const blocksFor = (p, cord) =>
    blocksOn(p).filter(
      (b) =>
        (!b.missing || b.kind === 'output') &&
        !refusal(withBlock(board().layout, p.id, blockOf(p.id, b.name)), cord(b.name)),
    );
  return { withSide, takeSide, crowded, blocksFor };
}
