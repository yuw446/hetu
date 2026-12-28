// The pictures a Style card gives on by one cord, from its image outlet: all it has, in their order, for a card that works from pictures.
// Its style cord is for what should look like them. How many go along depends on what takes them. No page in here, only the rules.

/** Whether a card gives several pictures by one cord. */
export const givesSeveral = (p) => p?.app === 'style';
/**
 * How many pictures of each cord go along. has: how many each cord brings, in their order. most: how many there's room for in all. Every cord that
 * brings any gets one in first, and the room that's left goes to the first cords.
 */
export function sharesOf(has, most) {
  let left = Math.max(0, most - has.filter(Boolean).length);
  return has.map((n) => {
    const more = Math.min(left, Math.max(0, n - 1));
    left -= more;
    return Math.min(n, 1) + more;
  });
}
/** What a picture is called when its cord brings several. */
export const eachAs = (name, i, of) => (of > 1 ? `${name} ${i + 1}` : name);

/** The cords that bring a Style card's pictures, for a page from before v76, which knows no such outlet. */
export function keepPassed(sent, stored, same) {
  if (sent.v >= 76 || !Array.isArray(sent.panes)) return sent;
  const from = new Set((stored.panes || []).filter(givesSeveral).map((p) => p.id)),
    had = (stored.cables || []).filter((c) => from.has(c.from) && c.out === 'image');
  if (!had.length) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    cables: [
      ...cables,
      ...had.filter((c) => there.has(c.from) && there.has(c.to) && !cables.some((x) => x && same(x, c))),
    ],
  };
}
