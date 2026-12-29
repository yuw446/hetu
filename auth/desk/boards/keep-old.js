// What a page from before some of a board's cards and cords leaves out when it saves that board (keepLook in layout.js): it's put back from what's stored.
import { sameCord } from '../cords/patch.js';
import { happenOf, isDeskCard } from '../cards/happen-rules.js';

/** What Desk event and Desk action cards are set to, their wait for Start and their cords, for a page that took them out because it doesn't know those cards. */
export function keepHappens(sent, stored) {
  const had = new Map(
    (stored.panes || []).filter(isDeskCard).map((p) => [p.id, { ...happenOf(p), ...(p.wait ? { wait: true } : {}) }]),
  );
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (had.has(p?.id) ? { ...p, ...had.get(p.id) } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => had.has(c.from) && there.has(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
/** The names of Style cards and the cords of their style, for a page that took them out because it doesn't know that card. */
export function keepStyles(sent, stored) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'style').map((p) => [p.id, p]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (had.get(p?.id)?.title && !p.title ? { ...p, title: had.get(p.id).title } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => had.has(c.from) && there.has(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
/** The cords into Video cards, for a page that took them out because it knows no such inlets. */
export function keepOffers(sent, stored) {
  const shots = new Set((stored.panes || []).filter((p) => p.app === 'shot').map((p) => p.id));
  if (!shots.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) =>
          shots.has(c.to) &&
          ['text', 'image'].includes(c.in) &&
          there.has(c.from) &&
          there.has(c.to) &&
          !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
/** What the pictures are that go into a Picture card, and their order, for a page that took that off their cords. */
export function keepJoined(sent, stored) {
  const had = (stored.cables || []).filter((c) => c.nth || c.as || c.style);
  if (!had.length || !Array.isArray(sent.cables)) return sent;
  return {
    ...sent,
    cables: sent.cables.map((c) => {
      const x = c && had.find((y) => sameCord(y, c));
      return x
        ? { ...c, ...(x.nth ? { nth: x.nth } : {}), ...(x.as ? { as: x.as } : {}), ...(x.style ? { style: true } : {}) }
        : c;
    }),
  };
}
/** A page from before v59 doesn't know the lists that steps go into, nor their cords. */
export function keepLists(sent, stored) {
  const had = new Map(
    (stored.panes || [])
      .map((p) => [p.id, { made: p.made, lists: (p.controls || []).filter((c) => c.type === 'list') }])
      .filter(([, x]) => x.lists.length),
  );
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    same = (p) => p?.app === 'made' && had.get(p.id)?.made === p.made,
    cables = Array.isArray(sent.cables) ? sent.cables : [],
    back = new Set();
  const panes = sent.panes.map((p) => {
    if (!same(p)) return p;
    const now = Array.isArray(p.controls) ? p.controls : [],
      lists = had.get(p.id).lists.filter((c) => !now.some((x) => x?.name === c.name));
    for (const c of lists) back.add(`${p.id} ${c.name}`);
    return lists.length ? { ...p, controls: [...now, ...lists] } : p;
  });
  return {
    ...sent,
    panes,
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => back.has(`${c.to} ${c.in}`) && there.has(c.from) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
