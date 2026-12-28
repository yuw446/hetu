// Which cards came before a custom card, so that its story doesn't begin anew when it takes an older one's place: a copy that was swapped for the latest
// (made-swap.js), or a large card that was divided into smaller ones (card_history).
//
// - Only the link is kept. The older card's versions and notes stay its own, where they were signed (boards/seal.js), and are read from there.
// - A link made by a swap is that one card's, and goes when the card is swapped back. One that an agent was asked to make goes the same way.
// - Of the older card only the versions it had by then belong to the story: what's done to it after is its own.
// - One can go back to an older card's version, except where this card is a part of it. In the editor its code comes in as something that isn't this
//   card's, so it asks before it runs, and saving it is a new version here.
// - What's known of where that code came from goes along when it's saved: that it was a stranger's, who had a hand in it, and that an agent wrote it after
//   reading in an outside app.
/** Code without the line ends after it, which copies differ in. */
export const bare = (code) => code.replace(/[\r\n]+$/, '');
const MOST = 20; // cards in one story

/** q: the statements of made.js. get, versionsOf, beginning, carried: as there. notes(email, artifact): what its Story keeps. */
export function makeLineage({ db, q, who, get, versionsOf, beginning, now, carried = () => {} }) {
  // card: the one that was swapped, or '' when it's all of them. n: the older one's version then. name: what it was called, for when it's deleted.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_before (email TEXT NOT NULL, made TEXT NOT NULL, old TEXT NOT NULL, card TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL,
      name TEXT NOT NULL, part INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (email, made, old, card));
    CREATE TABLE IF NOT EXISTS desk_made_took (email TEXT NOT NULL, made TEXT NOT NULL, old TEXT NOT NULL, given INTEGER NOT NULL, hands TEXT NOT NULL, PRIMARY KEY (email, made, old));
    CREATE TRIGGER IF NOT EXISTS desk_made_took_gone AFTER DELETE ON desk_made_drafts BEGIN
      DELETE FROM desk_made_took WHERE email = OLD.email AND made = OLD.id; END;`);
  // desk_made_took: the older cards whose code is in what isn't saved yet. given: whose that card was then, as in desk_made. hands: the connections that had one in it.
  const l = {
    of: db.prepare(
      'SELECT old, MAX(n) AS n, MAX(name) AS name, MIN(part) AS part, MAX(at) AS at FROM desk_made_before WHERE email = ? AND made = ? GROUP BY old ORDER BY at DESC, old',
    ),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_made_before (email, made, old, card, n, name, part, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    cut: db.prepare('DELETE FROM desk_made_before WHERE email = ? AND made = ? AND old = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_made_before WHERE email = ? AND made = ?'),
    took: db.prepare('SELECT * FROM desk_made_took WHERE email = ? AND made = ?'),
    take: db.prepare('INSERT OR REPLACE INTO desk_made_took (email, made, old, given, hands) VALUES (?, ?, ?, ?, ?)'),
    untake: db.prepare('DELETE FROM desk_made_took WHERE email = ? AND made = ?'),
  };
  /** The cards before one, nearest first, each once: [{ old, n, name, part, at }]. part: this card is one of several that it was divided into, or comes after such a one. */
  function before(e, id) {
    const seen = new Set([id]),
      out = [],
      next = [{ id, part: false }];
    for (const x of next)
      for (const r of l.of.all(e, x.id)) {
        if (seen.has(r.old) || out.length >= MOST) continue;
        seen.add(r.old);
        const it = { ...r, part: !!r.part || x.part };
        out.push(it);
        next.push({ id: r.old, part: it.part });
      }
    return out;
  }
  /** old came before made. Answers false when it can't be, since made came before old. */
  function join(e, made, old, { card = '', part = false } = {}) {
    if (made === old || before(e, old).some((x) => x.old === made)) return false;
    const a = get(e, old);
    l.put.run(e, made, old, card, a.version, a.name, part ? 1 : 0, now());
    return true;
  }
  const cut = (e, made, old, card = '') => l.cut.run(e, made, old, card).changes > 0;
  /** A card went from one artifact over to another. Back where it came from, the link goes. */
  function swapped(e, card, from, to) {
    if (!cut(e, from, to, card)) join(e, to, from, { card });
  }

  /** For the story's window: the cards before this one, and in versions (versionsOf) which went back to one of theirs. same: it only had code that this one had too and no notes, so there's nothing of its own to see. gone: it was deleted. */
  function story(email, id, versions, notes) {
    const e = who(email),
      mine = q.whole.all(e, id),
      codes = new Set(mine.map((v) => bare(v.code)));
    // A version saved after the link with an older card's code went back to that one.
    for (const { old, n, name, at } of before(e, id))
      for (const w of q.whole.all(e, old).filter((x) => x.n <= n))
        for (const v of versions)
          if (!v.before && !v.back && v.at > at && bare(w.code) === bare(mine.find((x) => x.n === v.n)?.code || ''))
            v.before = { n: w.n, name: get(e, old)?.name || name };
    return before(e, id).map(({ old, n, name, part, at }) => {
      const a = get(e, old),
        kept = a ? q.whole.all(e, old).filter((v) => v.n <= n) : [],
        said = notes(old).filter((x) => (x.version || 0) <= n),
        same = kept.length > 0 && !said.length && kept.every((v) => codes.has(bare(v.code)));
      for (const v of kept) codes.add(bare(v.code));
      return {
        id: old,
        name: a?.name || name,
        at,
        ...(part ? { part } : {}),
        ...(!a ? { gone: true } : {}),
        ...(same ? { same } : {}),
        ...(a && !same
          ? {
              versions: versionsOf(e, old).filter((v) => v.n <= n),
              notes: said,
              began: beginning(e, old),
            }
          : {}),
      };
    });
  }
  /** A version that this card may go back to: its own by number, or an older card's as "artifact:number". */
  function versionFrom(e, id, from) {
    const [, old, n] = /^(a[0-9a-f]{12}):(\d{1,6})$/.exec(from) || [];
    if (!old) return get(e, id, from);
    return before(e, id).some((x) => x.old === old && !x.part && Number(n) <= x.n) ? get(e, old, n) : null;
  }
  /** A version was put in the editor. Once the text is wholly one of this card's own again, nothing of an older card is in it. */
  function took(e, id, from, code) {
    const v = versionFrom(e, id, from);
    if (v.id === id) return void (v.code === code && l.untake.run(e, id));
    const r = q.version.get(e, v.id, v.version),
      hands = new Set(l.took.all(e, id).flatMap((x) => (x.old === v.id ? JSON.parse(x.hands) : [])));
    for (const x of [...JSON.parse(r.helped), r.wrote_conn, r.by === 'you' ? '' : r.conn || '?'])
      if (x) hands.add(x === '?' ? '' : x);
    l.take.run(e, id, v.id, v.linked ? 2 : v.given ? 1 : 0, JSON.stringify([...hands]));
  }
  /** What was in the editor is version n now. hands: the connections that suggested something meanwhile (JSON). */
  function saved(e, id, n, hands) {
    const all = l.took.all(e, id);
    for (const x of all) {
      if (x.given) q.give.run(x.given, e, id);
      carried(e, x.old, id);
    }
    l.untake.run(e, id);
    q.helped.run(
      JSON.stringify([...new Set([hands, ...all.map((x) => x.hands)].flatMap((x) => JSON.parse(x)))]),
      e,
      id,
      n,
    );
  }
  return { took, saved, join, cut, swapped, before, story, versionFrom, forget: (e, id) => l.drop.run(e, id) };
}

/** The tool card_history. */
export function makeHistory({ No, artifact, desk, lineage }) {
  function card_history(e, a) {
    const it = artifact(e, a.artifact),
      old = artifact(e, a.before),
      locked = desk.locks.made(e, it.id);
    if (locked) throw new No(locked.error);
    if (a.undo === true) {
      if (!lineage.cut(e, it.id, old.id)) throw new No(`${old.name} wasn’t put before ${it.name} with this tool.`);
      return { artifact: it.id, before: old.id, joined: false };
    }
    if (!lineage.join(e, it.id, old.id, { part: a.part === true }))
      throw new No(it.id === old.id ? 'That’s the same card.' : `${it.name} came before ${old.name} already.`);
    return {
      artifact: it.id,
      before: { artifact: old.id, name: old.name, versions: old.version },
      joined: true,
      next: `The card version history of ${it.name} now goes on into ${old.name}’s. No code changed. undo: true takes it apart.`,
    };
  }
  return { card_history };
}
