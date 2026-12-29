// The outlets for the blocks of a Semantic card's answer (agents/answer-blocks.js), on its right side. A block's outlet is made of its name, so the
// same block of the next answer has the same one. A card keeps those that were plugged in, as blocks: [{ port, name, kind }], like the inlets of
// its placeholders (agents/blanks.js). No page in here, only the rules.
//
// An output is one of them that the card always gives, whatever its answer is like (agents/given-outputs.js): kind is 'output' then, and is: text, number, yesno,
// choice, list or table. A number may have the ends it stays between (from, to), and a choice has what it's one of (of).
import { statedEnds } from '../cards/number-rules.js';

export const MAX_BLOCKS = 12, // plugged in, on one card
  MAX_BLOCK_NAME = 60,
  MAX_OUTPUTS = 8, // of those, so that some room is left
  MAX_CHOICES = 12,
  MAX_CHOICE = 40; // characters
const PORT = /^block_[0-9a-f]{8}$/;
const KINDS = ['table', 'list', 'code', 'section'];
export const blockAt = (name) => PORT.test(name);
export const OUTPUT_KINDS = ['text', 'number', 'yesno', 'choice', 'list', 'table'];
export const isOutput = (b) => b?.kind === 'output';
export const outputsOf = (pane) => (pane?.blocks || []).filter(isOutput);

/** The outlet of a block by this name. Capitals, spaces and marks make no difference: AIs aren't exact about them. */
export function portFor(name) {
  const key =
    String(name)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '') || String(name);
  let h = 0x811c9dc5;
  for (const c of key) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
  return `block_${(h >>> 0).toString(16).padStart(8, '0')}`;
}
const UNSAFE = /[\p{Cc}\p{Cf}"“”[\]{}<>]/u;
/** What a choice is one of, made safe: each once, whatever its capitals. */
export function safeChoices(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const word = typeof x === 'string' ? x.trim() : '';
    if (!word || word.length > MAX_CHOICE || UNSAFE.test(word)) continue;
    if (!out.some((y) => y.toLowerCase() === word.toLowerCase())) out.push(word);
  }
  return out.slice(0, MAX_CHOICES);
}
/** What an output is, made safe: { is, from?, to?, of? }, or null. A choice of fewer than two is none. */
export function safeOutput(b) {
  if (!OUTPUT_KINDS.includes(b?.is)) return null;
  const of = b.is === 'choice' ? safeChoices(b.of) : null;
  if (of && of.length < 2) return null;
  return { is: b.is, ...(b.is === 'number' ? statedEnds(b) : null), ...(of ? { of } : {}) };
}
/** A stored or sent list, made safe: each outlet has to be the one of its name. */
export function safeBlocks(list) {
  const out = [];
  for (const b of Array.isArray(list) ? list.slice(0, MAX_BLOCKS) : []) {
    const name = typeof b?.name === 'string' ? b.name : '';
    if (!name || name.length > MAX_BLOCK_NAME + 12 || UNSAFE.test(name)) continue;
    const its = isOutput(b) ? out.filter(isOutput).length < MAX_OUTPUTS && safeOutput(b) : KINDS.includes(b.kind) && {};
    if (!its || b.port !== portFor(name) || out.some((x) => x.port === b.port)) continue;
    out.push({ port: b.port, name, kind: b.kind, ...its });
  }
  return out;
}
/** A block as an outlet. side: it's on the card's side, not at its bottom. */
export const blockPort = (b) => ({
  ...{ name: b.port, type: b.is === 'number' ? 'number' : 'text', label: b.name, short: b.name, side: true },
  ...(b.is === 'number' ? statedEnds(b) : null),
});
/** The board with this block of a card among its outlets, to see whether a cord may leave it. */
export const withBlock = (layout, id, block) => ({
  ...layout,
  panes: layout.panes.map((p) => (p.id === id ? { ...p, blocks: blocksWith(p, block) } : p)),
});
export const blocksWith = (p, { port, name, kind }) =>
  p.blocks?.some((b) => b.port === port) ? p.blocks : [...(p.blocks || []), { port, name, kind }];
/** Whether a cord may leave where it does: from a block only while its card keeps that one. A card inside a stack isn't here to be asked. */
export const givesIt = (panes, c) =>
  !blockAt(c.out) ||
  c.from.includes('.') ||
  !!panes.find((p) => p.id === c.from)?.blocks?.some((b) => b.port === c.out);
/** The blocks plugged in on a page from before v86, which knows none, and the outputs on one from before v87, which would drop them. Its cords stay as they are. */
export function keepBlocks(sent, stored) {
  if (sent.v >= 87 || !Array.isArray(sent.panes)) return sent;
  const had = new Map((stored.panes || []).filter((p) => p.app === 'ai' && p.blocks).map((p) => [p.id, p.blocks]));
  const kept = (p) => {
    const was = had.get(p?.id),
      outputs = was?.filter(isOutput) || [];
    if (!was || (sent.v >= 86 && !outputs.length)) return p;
    if (!(sent.v >= 86)) return { ...p, blocks: was };
    const its = (Array.isArray(p.blocks) ? p.blocks : []).filter((b) => !outputs.some((o) => o.port === b?.port));
    return { ...p, blocks: [...outputs, ...its] };
  };
  return had.size ? { ...sent, panes: sent.panes.map(kept) } : sent;
}
