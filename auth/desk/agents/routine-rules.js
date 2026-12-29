// A Routine card (routine-card.js), as the board keeps it: only which routine it starts. Its name, steps and runs are the server's (src/agents/routines.js), and only its owner
// gets them, so a board that others see, a board file or a copy says nothing of them. Shared by the desk and the server.

/** The security check, which comes with Hetu and has no id of its own. */
export const CHECK = 'check';
export const isRoutine = (v) => typeof v === 'string' && /^(?:r-[0-9a-f]{16}|check)$/.test(v);
/** The field as the board keeps it. */
export const routineOf = (p) => (p.app === 'routine' && isRoutine(p.routine) ? { routine: p.routine } : {});

/** A page from before version 88 doesn't know it: what it sends keeps what's stored. */
export function keepRoutines(sent, stored) {
  if (!stored || !sent || sent.v >= 88 || !Array.isArray(sent.panes)) return sent;
  const had = new Map(
    (stored.panes || []).filter((p) => p.app === 'routine' && p.routine).map((p) => [p.id, p.routine]),
  );
  return had.size
    ? {
        ...sent,
        panes: sent.panes.map((p) => (p?.app === 'routine' && had.has(p.id) ? { ...p, routine: had.get(p.id) } : p)),
      }
    : sent;
}

/** What it does, step by step: a line for each, without the number or dash somebody typed before it. */
export const stepsOf = (words) =>
  String(words ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:\d{1,2}[.)]|[-*•])\s+/, '').trim())
    .filter(Boolean);
