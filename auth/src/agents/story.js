// The Story of a card: what was changed on it, what Fran decided and why, one short entry at a time. The talk that led there is the Work chat
// (talks.js), and goes after a while (agent.js); this stays, and is what the next agent reads first.
//
// - An entry comes with a version: an agent writes it with its change (version-notes.js), its kind first, like a commit's message. For a change it only suggests,
//   it's in the Story once Fran uses that, never before. Or Fran keeps a message of the chat.
// - What Fran said is copied by Hetu from what was typed on the desk. An agent can't write it, so its account and Fran's words are never mixed up.
// - It goes by the custom card's code, so every card of that kind has the same one, or by the card itself when it has no code of its own.
// - It's on this server only: not in the board's layout, so a file, a pack, a copy or a board somebody else gets never brings it along.
import crypto from 'node:crypto';
import { KINDS } from '../../desk/agents/kinds-of-change.js';

const MOST = 200,
  WHAT = 400,
  WHY = 600,
  SAID = 600,
  KEPT = 4000,
  READ = 12; // READ: the entries an agent gets
class No extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const tidy = (v, max) => {
  const t = (typeof v === 'string' ? v : '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** talks: at(email, card) says which card is there, and said(email, card) what's in its chat. code(email, artifact, n): the code of a version, or null.
 *  waits(email, artifact): the id of the change that waits there, or ''. told(email): something changed. */
export function makeStory({ db, talks, code = () => null, waits = () => '', told = () => {}, now = Date.now }) {
  // thing: the artifact, or the card. by: ai, or you when Fran kept or wrote it. offer: the change it goes with, while that waits.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_story (id TEXT PRIMARY KEY, email TEXT NOT NULL, thing TEXT NOT NULL, card TEXT NOT NULL DEFAULT '', what TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', said TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 0, by TEXT NOT NULL, offer TEXT NOT NULL DEFAULT '', edited INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_story_thing ON desk_story (email, thing, at);`);
  // kind: one of KINDS. asked: what Fran asked for as the agent tells it. Hetu can't check that, so it's never mixed with said.
  if (
    !db
      .prepare('PRAGMA table_info(desk_story)')
      .all()
      .some((c) => c.name === 'kind')
  )
    db.exec(
      "ALTER TABLE desk_story ADD COLUMN kind TEXT NOT NULL DEFAULT ''; ALTER TABLE desk_story ADD COLUMN asked TEXT NOT NULL DEFAULT ''",
    );
  // so_far: the agent's line for all the tries together, on the newest of them. whole: on the note of a saved version, the first of the tries in it (../custom/made-tries.js).
  if (
    !db
      .prepare('PRAGMA table_info(desk_story)')
      .all()
      .some((c) => c.name === 'whole')
  )
    db.exec(
      "ALTER TABLE desk_story ADD COLUMN so_far TEXT NOT NULL DEFAULT ''; ALTER TABLE desk_story ADD COLUMN whole INTEGER NOT NULL DEFAULT 0",
    );
  const q = {
    all: db.prepare('SELECT * FROM desk_story WHERE email = ? ORDER BY at, rowid'),
    of: db.prepare('SELECT * FROM desk_story WHERE email = ? AND thing = ? ORDER BY at, rowid'),
    get: db.prepare('SELECT * FROM desk_story WHERE email = ? AND id = ?'),
    add: db.prepare(
      'INSERT INTO desk_story (id, email, thing, card, what, why, said, version, by, offer, at, kind, asked, so_far, whole) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    words: db.prepare('UPDATE desk_story SET what = ?, why = ?, edited = 1 WHERE id = ?'),
    keep: db.prepare("UPDATE desk_story SET offer = '', version = ?, at = ? WHERE id = ?"),
    drop: db.prepare('DELETE FROM desk_story WHERE email = ? AND id = ?'),
    unkept: db.prepare("DELETE FROM desk_story WHERE email = ? AND thing = ? AND offer != ''"),
    people: db.prepare('SELECT DISTINCT email FROM desk_story'),
    dropAll: db.prepare('DELETE FROM desk_story WHERE email = ? AND thing = ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    began = now(),
    thingOf = (at) => at.p.made || at.p.id;
  let turn = began;
  const moved = (e) => {
    turn++;
    told(e);
  };
  /** Fran wrote it, edited it, or kept it from the chat: an AI's message they kept has no kind, and a note always has one. */
  const hers = (r) => r.by === 'you' || !!r.edited || (r.by === 'ai' && !r.kind);
  const add = (e, thing, x) => {
    // An agent's note never pushes out what Fran wrote, kept or edited. Those go only when they fill it all and they add one more.
    const had = q.of.all(e, thing),
      over = Math.max(0, had.length - MOST + 1),
      others = had.filter((r) => !hers(r) && !r.offer),
      out = others.slice(0, over);
    if (x.by === 'you' || x.keeps)
      out.push(...had.filter(hers).slice(0, Math.max(0, had.filter(hers).length - MOST + 1)));
    for (const old of out) q.drop.run(e, old.id);
    const id = crypto.randomBytes(8).toString('hex');
    q.add.run(
      id,
      e,
      thing,
      x.card || '',
      x.what,
      x.why || '',
      x.said || '',
      x.version || 0,
      x.by,
      x.offer || '',
      now(),
      Object.hasOwn(KINDS, x.kind || '') ? x.kind : '',
      x.asked || '',
      x.soFar || '',
      x.whole || 0,
    );
    return id;
  };
  const shown = (r) => ({
    id: r.id,
    what: r.what,
    ...(r.why ? { why: r.why } : {}),
    ...(r.kind ? { kind: r.kind } : {}),
    ...(r.said ? { said: r.said } : r.asked ? { asked: r.asked } : {}),
    ...(r.version ? { version: r.version } : {}),
    ...(r.so_far ? { soFar: r.so_far } : {}),
    ...(r.whole ? { whole: r.whole } : {}),
    by: r.by,
    ...(r.edited ? { edited: true } : {}),
    at: r.at,
  });

  // ---------- with a change to a card's code ----------
  /** An agent suggested a change: its entry waits with it. said: Fran's own words, from the desk. It takes the place of the one before. */
  function suggested(email, { artifact, card, offer, kind, what, why, said, asked, soFar }) {
    const e = lower(email),
      w = tidy(what, WHAT);
    if (!w) throw new No('changes is needed: what your change does, in a sentence.');
    q.unkept.run(e, artifact);
    add(e, artifact, {
      card,
      kind,
      what: w,
      why: tidy(why, WHY),
      said: tidy(said, SAID),
      asked: tidy(asked, SAID),
      soFar: tidy(soFar, WHAT),
      by: 'ai',
      offer,
    });
    moved(e);
  }
  /** An agent saved a version, with its note. said: Fran's own words, from a message on the card. asked: what the agent says Fran asked elsewhere. */
  function saved(email, { artifact, card, version, kind, what, why, said, asked, soFar }) {
    const e = lower(email);
    add(e, artifact, {
      card,
      kind,
      version,
      what: tidy(what, WHAT),
      why: tidy(why, WHY),
      said: tidy(said, SAID),
      asked: tidy(asked, SAID),
      soFar: tidy(soFar, WHAT),
      by: 'ai',
    });
    moved(e);
  }
  /** The owner saved the tries from one version to another as one, with this note. suggested: whether the words are the agent's own. */
  function whole(email, { artifact, from, version, kind, what, suggested: theirs }) {
    const e = lower(email),
      its = q.of
        .all(e, artifact)
        .filter((r) => !r.offer && r.kind && r.by !== 'you' && r.version >= from && r.version <= version),
      began = its.find((r) => r.said || r.asked) || its[0]; // what it all came from: the words that were asked for stay with it
    add(e, artifact, {
      card: began?.card,
      kind,
      what: tidy(what, WHAT),
      why: theirs ? its.find((r) => r.why)?.why : '',
      said: began?.said,
      asked: began?.asked,
      version,
      whole: from,
      by: theirs ? 'ai' : 'you',
      keeps: !theirs,
    });
    moved(e);
  }
  /** An agent brought back an older version, without a word on why. */
  function wentBack(email, artifact, to, version) {
    const e = lower(email);
    add(e, artifact, { kind: 'back', what: `Went back to version ${to}.`, version, by: 'hetu' });
    moved(e);
  }
  /** Whether a version has a note already. A message Fran kept there isn't one. */
  const has = (email, artifact, version) =>
    q.of.all(lower(email), artifact).some((r) => !r.offer && r.version === version && r.kind);
  /** Fran used a change, or saved code with some of it in: its entry stays. from: what the saved code was made of, versions by number and changes by id. Answers the card in whose chat it was asked for, or ''. */
  function used(email, artifact, from, version) {
    const e = lower(email),
      all = q.of.all(e, artifact),
      it = all.find((r) => r.offer && from.includes(r.offer));
    let n = 0;
    if (it) {
      q.keep.run(version, now(), it.id);
      n++;
    }
    // An older version, brought back as it was, has a line of its own.
    const back =
      !it &&
      from.find(
        (x) =>
          Number.isSafeInteger(x) &&
          x > 0 &&
          x < version - 1 &&
          code(e, artifact, x) !== null &&
          code(e, artifact, x) === code(e, artifact, version),
      );
    if (back) {
      add(e, artifact, { kind: 'back', what: `Went back to version ${back}.`, version, by: 'hetu' });
      n++;
    }
    if (n) moved(e);
    return it ? it.card : '';
  }
  function left(email, artifact) {
    const e = lower(email);
    if (q.unkept.run(e, artifact).changes) moved(e);
  }

  // ---------- for the desk ----------
  /** Everything, by what it goes by: { [artifact or card]: { kept: [entries], next: the entry that waits with a change, or nothing } }. */
  function list(email) {
    const e = lower(email),
      by = {};
    for (const r of q.all.all(e)) {
      if (r.offer && waits(e, r.thing) !== r.offer) continue;
      const t = (by[r.thing] ||= { kept: [] });
      if (r.offer) t.next = { ...shown(r), offer: r.offer };
      else t.kept.push(shown(r));
    }
    return by;
  }
  const tried = (fn) => {
    try {
      return { status: 200, ...fn() };
    } catch (err) {
      if (err instanceof No) return { status: err.status, error: err.message };
      throw err;
    }
  };
  const act = (email, method, b) =>
    tried(() => {
      const e = lower(email),
        a = b && typeof b === 'object' ? b : {};
      if (method === 'POST') {
        const at = typeof a.card === 'string' && talks.at(e, a.card);
        if (!at) throw new No('That card isn’t on the board any more.', 404);
        const m = talks
          .said(e, a.card)
          .find((x) =>
            typeof a.keep === 'string'
              ? x.text !== undefined && x.id === a.keep
              : x.text === undefined && x.id === a.keep,
          );
        if (!m) throw new No('That message isn’t there any more.', 404);
        const typed = m.text !== undefined,
          words = tidy(typed ? m.text : m.words, KEPT);
        if (!words) throw new No('There are no words in it to keep.');
        if (!q.of.all(e, thingOf(at)).some((r) => r.what === words))
          add(e, thingOf(at), {
            card: a.card,
            what: words,
            by: typed ? 'you' : 'ai',
            keeps: true,
            version: m.version || 0,
          });
      } else {
        const r = q.get.get(e, String(a.id));
        if (!r) throw new No('That entry is gone already.', 404);
        if (method === 'DELETE') q.drop.run(e, r.id);
        else {
          const what = tidy(a.what, KEPT);
          if (!what) throw new No('Write something, or delete the entry.');
          q.words.run(what, tidy(a.why, WHY), r.id);
        }
      }
      moved(e);
      return {};
    });

  /** What an agent reads on a card whose chat it may read. Whose words are whose is told apart. */
  // Cards with the same code share a Story, so each entry goes by its own card too: none from one that's closed to agents by now, or gone. What
  // Hetu noted itself has no card, and none is needed unless Fran wrote in it since.
  const open = (email, r) => (r.card ? talks.at(email, r.card)?.closed === false : r.by === 'hetu' && !r.edited);
  const forAgent = (email, at) =>
    q.of
      .all(lower(email), thingOf(at))
      .filter((r) => !r.offer && open(email, r))
      // What was tried on the way to a saved version is told by that version's own note.
      .filter(
        (r, _, all) =>
          r.whole || r.by === 'you' || !all.some((x) => r.version >= x.whole && r.version <= x.version && x.whole),
      )
      .slice(-READ)
      .map((r) => ({
        at: new Date(r.at).toISOString().slice(0, 10),
        ...(r.version ? { version: r.version } : {}),
        ...(r.kind ? { kind: r.kind } : {}),
        [r.by === 'you' ? 'fran_wrote' : r.by === 'hetu' ? 'hetu_noted' : 'an_ai_wrote']: r.what,
        ...(r.why ? { why: r.why } : {}),
        ...(r.said ? { fran_had_asked: r.said } : r.asked ? { an_ai_says_fran_asked: r.asked } : {}),
      }));
  /** Once a day: one whose card can't come back goes. stays(email): what may still be there, artifacts and cards. */
  async function clean(stays) {
    for (const { email } of q.people.all()) {
      const there = await stays(email);
      for (const thing of new Set(q.all.all(email).map((r) => r.thing)))
        if (!there.has(thing)) {
          q.dropAll.run(email, thing);
          turn++;
        }
    }
  }
  const rev = () => (turn === began ? undefined : turn);
  return { suggested, saved, whole, wentBack, has, used, left, list, act, forAgent, clean, rev };
}
