// A press on a Website card (website.js), taken the way its page takes it (src/site/page.js): the top card of the chain that has something at that place gets it,
// and only what that card lets go on is a click on the page. So an arrow that changes the channel doesn't change the colors too.

/** chain: the cards of the picture, the first one first. visit(id, how): asks the page of a card (custom/visit.js), null when it doesn't answer.
 *  place: { at, press, ratio }. Answers { passes, link }: whether it's a click on the page, and the address the page would open. */
export async function pressChain(chain, visit, place) {
  const all = await Promise.all(
    chain.map(async (id, i) => {
      const last = i === chain.length - 1,
        r = await visit(id, { ...place, last });
      return r?.on ? { id, last, z: Number(r.z) || 0, i } : null;
    }),
  );
  const [top] = all.filter(Boolean).toSorted((a, b) => b.z - a.z || b.i - a.i);
  if (!top) return { passes: true, link: '' };
  const r = await visit(top.id, { ...place, last: top.last, go: true });
  return { passes: r?.passes === true, link: typeof r?.link === 'string' ? r.link : '' };
}

/** The site an address leads to, as it's said on the board, or '' for what isn't a website. */
export function siteOf(link) {
  try {
    const u = new URL(link);
    return u.protocol === 'https:' ? u.hostname.slice(0, 80) : '';
  } catch {
    return '';
  }
}
