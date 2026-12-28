// What a page from before Job cards leaves out of a board when it saves it (keepLook in boards/layout.js).

/** The cords of Job cards, for a page that took them out because it doesn't know those cards. Without them their job would be over (src/agents/job-cards.js). */
export function keepJobs(sent, stored, sameCord) {
  const had = new Set((stored.panes || []).filter((p) => p.app === 'job').map((p) => p.id));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) =>
          (had.has(c.from) || had.has(c.to)) &&
          there.has(c.from) &&
          there.has(c.to) &&
          !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
