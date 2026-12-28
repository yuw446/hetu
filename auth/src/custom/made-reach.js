// What's asked about many custom cards at once, without reading their code: that's up to hundreds of KB for each version, and the server does one
// thing at a time, so everyone else waits while it reads. made.js makes the tables.

/** who(email): the email as it's kept. */
export function makeReach({ db, who }) {
  // Few versions are held, and each new card's code is looked for among them (strangeCode in made.js): without this it's compared with the code of
  // every version there is.
  db.exec('CREATE INDEX IF NOT EXISTS desk_made_held ON desk_made_versions (email) WHERE held = 1');
  const q = {
    one: db.prepare(
      'SELECT m.given, v.hosts FROM desk_made m JOIN desk_made_versions v ON v.email = m.email AND v.id = m.id AND v.n = m.version WHERE m.email = ? AND m.id = ?',
    ),
    given: db.prepare('SELECT id FROM desk_made WHERE email = ? AND given != 0'),
  };
  /** Of an artifact as it is now, the sites it may ask and whether it came from someone else: { hosts, given }, or null. Each save of a board asks this
   *  of every card, where get() in made.js would also read the code and work out its stamp. */
  function reach(email, id) {
    const r = q.one.get(who(email), String(id));
    return r ? { hosts: JSON.parse(r.hosts), given: !!r.given } : null;
  }
  /** The ids of the artifacts that came from someone else. */
  const givens = (email) => new Set(q.given.all(who(email)).map((r) => r.id));
  return { reach, givens };
}
