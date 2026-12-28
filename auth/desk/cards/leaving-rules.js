// When a public website asks before one of its links opens: set on its Website card (`leaving`), and followed on the page by src/site/leave.js.
// A card that says nothing asks before other sites. Shared by the desk and the server.
export const START = 'away';
export const LEAVING = [
  { id: 'never', name: 'Never' },
  { id: 'away', name: 'Before other sites' },
  { id: 'all', name: 'Before every link' },
];
export const isLeaving = (v) => LEAVING.some((x) => x.id === v);
export const leavingOf = (p) => (isLeaving(p?.leaving) ? p.leaving : START);
/** The field as the board keeps it: only what isn't the start. */
export const leavingField = (p) =>
  p.app === 'site' && isLeaving(p.leaving) && p.leaving !== START ? { leaving: p.leaving } : {};

/** A page from before version 82 doesn't know it: what it sends keeps what's stored. */
export function keepLeaving(sent, stored) {
  if (!stored || !sent || sent.v >= 82 || !Array.isArray(sent.panes)) return sent;
  const had = new Map((stored.panes || []).filter((p) => p.app === 'site' && p.leaving).map((p) => [p.id, p.leaving]));
  return had.size
    ? { ...sent, panes: sent.panes.map((p) => (had.has(p?.id) ? { ...p, leaving: had.get(p.id) } : p)) }
    : sent;
}
