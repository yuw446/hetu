// An output of a Semantic card (given-outputs.js) made, changed or taken away again, with the cords that leave it. No page in here, only the rules: the server uses them too, for agents.
import { plainName } from './answer-blocks.js';
import { MAX_BLOCKS, MAX_OUTPUTS, isOutput, outputsOf, portFor, safeOutput } from '../cords/block-ports.js';
import { refusal } from '../cords/patch.js';

/** What someone filled in as an output: { output }, or { error } in words. */
export function outputFrom({ name, is, from, to, of }) {
  const called = plainName(name ?? '');
  if (!called) return { error: 'It needs a name.' };
  if (is === 'number' && (from !== undefined || to !== undefined)) {
    if (![from, to].every(Number.isFinite)) return { error: 'Give both its lowest and its highest, or neither.' };
    if (from >= to) return { error: 'Its lowest has to be below its highest.' };
  }
  const its = safeOutput({ is, from, to, of });
  if (!its) return { error: is === 'choice' ? 'Give two choices at least.' : 'That isn’t a kind of output.' };
  if (is === 'number' && from !== undefined && its.from === undefined)
    return { error: 'Its ends can lie a million from 0 at most.' };
  return { output: { port: portFor(called), name: called, kind: 'output', ...its } };
}
/** What an output starts as when it's made of a block of an answer. */
export const outputOf = (block) =>
  isOutput(block)
    ? block
    : {
        name: block.under || block.name,
        is: { table: 'table', list: 'list' }[block.kind] || 'text',
      };
/** The blocks of a card once these are its outputs: they come first, and the ones that only follow an answer after them. */
export function withOutputs(pane, outputs) {
  const rest = (pane.blocks || []).filter((b) => !isOutput(b) && !outputs.some((o) => o.port === b.port));
  return [...outputs, ...rest].slice(0, MAX_BLOCKS);
}
/**
 * A layout in which a card has this output in place of the block or output with the outlet was ('' for a new one); without one that's taken away. Its cords come along, but for those
 * that can't take what it gives now. Answers { panes, cables, lost: how many of them }, or { error }.
 */
export function withOutput(layout, id, was, output) {
  const pane = layout.panes.find((p) => p.id === id),
    had = outputsOf(pane),
    at = had.findIndex((o) => o.port === was);
  if (output && had.some((o, i) => o.port === output.port && i !== at))
    return { error: `It has an output called “${output.name}” already.` };
  if (output && at < 0 && had.length >= MAX_OUTPUTS) return { error: `${MAX_OUTPUTS} outputs is the most a card has.` };
  const outputs = at < 0 ? [...had, output] : output ? had.with(at, output) : had.toSpliced(at, 1),
    its = { ...pane, blocks: withOutputs({ ...pane, blocks: pane.blocks?.filter((b) => b.port !== was) }, outputs) };
  if (!its.blocks.length) delete its.blocks;
  const next = { ...layout, panes: layout.panes.map((p) => (p.id === id ? its : p)) },
    moved = layout.cables.map((c) =>
      output && was && c.from === id && c.out === was ? { ...c, out: output.port } : c,
    ),
    ports = [was, output?.port].filter(Boolean),
    fits = (c, i) =>
      c.from !== id ||
      !ports.includes(c.out) ||
      (!!output && !refusal({ ...next, cables: moved.filter((_, k) => k !== i) }, c)),
    cables = moved.filter(fits);
  return { panes: next.panes, cables, lost: moved.length - cables.length };
}
