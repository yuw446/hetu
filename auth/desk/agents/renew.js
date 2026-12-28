// Bringing many AI cards up to date at once (ai.js).

/**
 * Bring these cards up to date. It runs whenever anything on the board changes, and a size asked for after a change makes the browser work the whole
 * board out there and then. So all sizes are asked for first, then all cards change, and what depends on their new sizes comes last, once for all.
 */
export function renew(all) {
  for (const v of all) v.wide = v.root.clientWidth;
  try {
    for (const v of all) v.refresh();
  } finally {
    for (const v of all) v.wide = undefined;
  }
  const fits = all.map((v) => v.fit?.());
  for (const fit of fits) fit?.();
}
