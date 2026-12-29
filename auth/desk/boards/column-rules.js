// How much of a wide Semantic card its prompt has, beside the answer: a percentage, kept on the board as column. Both have half when there is none.
export const HALF = 50;

/** It as it's kept: to a tenth, and never so much or little that one of the two is gone. */
export const columnOf = (x) => (Number.isFinite(x) ? Math.round(Math.max(10, Math.min(x, 90)) * 10) / 10 : HALF);
export const columnField = (p) => (p.app === 'ai' && columnOf(p.column) !== HALF ? { column: columnOf(p.column) } : {});

/** A page from before v90 doesn't know of it, so what it sends keeps what's stored. */
export function keepColumns(sent, stored) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'ai' && p.column).map((p) => [p.id, p.column]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  return {
    ...sent,
    panes: sent.panes.map((p) => (p?.app === 'ai' && had.has(p.id) ? { ...p, column: had.get(p.id) } : p)),
  };
}
