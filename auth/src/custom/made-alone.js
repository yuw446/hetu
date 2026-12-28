// Which custom cards ask for each site themselves (made.js, sites.js).

export function makeAlone({ q, desk, who, closed }) {
  /** The custom cards that ask for each site themselves, whatever sites were opened for all (sites.js): code from someone else's file, code of which it isn't known
   *  who wrote all of it (pasted, brought back, or older than what's kept), code a paused AI had a hand in, and cards that rows or people's feedback reach. */
  return function alone(email, paused = () => false) {
    const e = who(email),
      hidden = closed(e),
      seen = new Map(),
      out = new Set();
    const asks = (id) => {
      const r = q.get.get(e, id),
        all = r ? q.hands.all(e, id) : [],
        hands = all.flatMap((v) => [
          ...(v.by === 'you' && v.n > 1 ? [] : [v.conn]),
          ...(v.wrote_conn ? [v.wrote_conn] : []),
          ...JSON.parse(v.helped),
        ]);
      return !r || !!r.given || all[0]?.n !== 1 || hands.some((conn) => !conn || paused(e, conn));
    };
    for (const p of desk.look(e).flatMap((b) => b.layout.panes))
      if (p.app === 'made') {
        if (!seen.has(p.made)) seen.set(p.made, asks(p.made));
        if (seen.get(p.made) || hidden.has(p.id)) out.add(p.id);
      }
    return out;
  };
}
