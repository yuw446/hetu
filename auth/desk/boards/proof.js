// Whether a newer proof of a history (src/boards/seal.js) still has everything an older one had. The page does this itself, and so does the
// check on the command line, so neither has to take the server's word for it.

const nameOf = (c) => `${c.whose} ${c.thing}`;
/** What's in the older proof and not in the newer one as it was: [{ thing, why }]. A thing that was deleted for good has only its last entry
 *  left, which says so. When more follows after that ('anew'), it was made again, and its history from before is gone. */
export function rewritten(older, newer) {
  const has = new Map(newer.chains.map((c) => [nameOf(c), c.entries])),
    out = [];
  for (const c of older.chains) {
    const now = has.get(nameOf(c)),
      say = (why) => out.push({ thing: c.thing, why });
    if (!now) {
      say('missing');
      continue;
    }
    const at = new Map(now.map((e) => [JSON.parse(e.body).i, e.body])),
      first = JSON.parse(now[0].body);
    let deleted = false,
      changed = false;
    for (const { body } of c.entries) {
      const { i } = JSON.parse(body);
      if (at.has(i)) changed ||= at.get(i) !== body;
      else if (first.do === 'gone' && i < first.i) deleted = true;
      else changed = true;
    }
    if (changed || deleted)
      say(changed ? 'changed' : now.some((e) => JSON.parse(e.body).do !== 'gone') ? 'anew' : 'deleted');
  }
  return out;
}
