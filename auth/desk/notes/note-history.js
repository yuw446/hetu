// Each note keeps who planted it and each time it grew or changed, with the date.
// Shared by the page (src/main.js) and Claude's tools (server/tools.js).
import { withoutDates } from './note-blocks.js';

export const wordCount = (s) => (withoutDates(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
const SAME_SITTING = 30 * 60 * 1000; // changes by one person within 30 minutes count as one

// Record that `by` planted the note (no old body) or changed it from oldBody to its new body.
export function recordChange(t, by, oldBody, now = Date.now()) {
  const history = Array.isArray(t.history) ? t.history.slice() : [];
  if (oldBody == null) {
    t.history = [...history, { at: now, by, kind: 'planted', words: wordCount(t.body) }];
    return t;
  }
  const words = wordCount(t.body) - wordCount(oldBody);
  const last = history[history.length - 1];
  if (last && last.by === by && last.kind !== 'planted' && now - last.at < SAME_SITTING) {
    const total = last.words + words;
    history[history.length - 1] = { ...last, at: now, words: total, kind: total > 0 ? 'grew' : 'edited' };
  } else {
    history.push({ at: now, by, kind: words > 0 ? 'grew' : 'edited', words });
  }
  t.history = history.slice(-500);
  return t;
}
