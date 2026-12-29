// The blocks of a Semantic card's answer as an agent sees them, and plugs a cord into one (desk/agents/answer-blocks.js).
import { blocksIn } from '../../desk/agents/answer-blocks.js';
import {
  MAX_BLOCKS,
  MAX_OUTPUTS,
  OUTPUT_KINDS,
  blockAt,
  blocksWith,
  isOutput,
  outputsOf,
} from '../../desk/cords/block-ports.js';
import { valueOf } from '../../desk/agents/given-outputs.js';
import { outputFrom, withOutputs } from '../../desk/agents/output-change.js';

/** What one card's look says of them: each with the outlet that gives it out alone. */
export function blocksSaid(p, card) {
  if (p.app !== 'ai') return {};
  const outputs = outputsOf(p),
    all = blocksIn(card?.answer || '').filter((b) => !outputs.some((o) => o.port === b.port));
  return {
    ...(outputs.length
      ? {
          outputs: outputs.map((o) => ({
            ...{ outlet: o.port, name: o.name, kind: o.is },
            ...(o.from === undefined ? {} : { from: o.from, to: o.to }),
            ...(o.of ? { choices: o.of } : {}),
            ...(card?.answer ? { gives: valueOf(card.answer, o).text ?? null } : {}),
          })),
        }
      : {}),
    ...(all.length ? { blocks: all.map(({ port, name, kind }) => ({ outlet: port, name, kind })) } : {}),
  };
}
/** The outputs an agent asks for, as the card keeps them: { blocks }, or { error }. was: the card before. */
export function outputsAsked(list, was) {
  if (!Array.isArray(list) || list.length > MAX_OUTPUTS)
    return { error: `is a list of at most ${MAX_OUTPUTS}: [{ name, kind, from, to, choices }].` };
  const outputs = [];
  for (const x of list) {
    const { output, error } = outputFrom({ name: x?.name, is: x?.kind, from: x?.from, to: x?.to, of: x?.choices });
    if (error) return { error: `“${String(x?.name ?? '').slice(0, 60)}”: ${error} Kinds: ${OUTPUT_KINDS.join(', ')}.` };
    if (outputs.some((o) => o.port === output.port)) return { error: `has “${output.name}” twice.` };
    outputs.push(output);
  }
  const blocks = withOutputs(was, outputs);
  return { blocks: blocks.length ? blocks : undefined };
}
/** Whether a cord leaves an output that goes, or gives another kind of value, with this change of its card. */
export const outputsLost = (p, { blocks }, cables) => {
  const typeOf = (list, port) => {
    const b = (list || []).find((x) => x.port === port);
    return b && (b.is === 'number' ? 'number' : 'text');
  };
  return outputsOf(p).some(
    (o) =>
      cables.some((c) => c.from === p.id && c.out === o.port) && typeOf(blocks, o.port) !== typeOf(p.blocks, o.port),
  );
};
/** A card without the blocks that are plugged in: their names are words of its answer, which an agent may not read when that's private. */
export const withoutBlocks = (p) => (p.blocks ? { ...p, blocks: undefined } : p);
/** Make the block a cord leaves from an outlet of its card, as plugging it in on the desk does. answer(): the card's last one. Without such a block the layout stays as it is, and the cord is refused. */
export function pinBlock(layout, cord, answer) {
  const p = blockAt(cord.out) && layout.panes.find((x) => x.id === cord.from);
  if (!p || p.app !== 'ai' || p.blocks?.some((b) => b.port === cord.out)) return;
  const b = blocksIn(answer() || '').find((x) => x.port === cord.out);
  if (!b) return;
  if (p.blocks?.length >= MAX_BLOCKS)
    p.blocks = p.blocks.filter((x) => isOutput(x) || layout.cables.some((c) => c.from === p.id && c.out === x.port));
  if ((p.blocks?.length || 0) < MAX_BLOCKS) p.blocks = blocksWith(p, b);
}
