// Profiles: Personal and Work, kept apart as in a browser. Personal is everything a person had before there were profiles.
//
// Two values, and nothing takes one for the other:
//
// - The person is who signed in: an email address. Signing in, passkeys, inviting, owning this Hetu and how much room there is go by the person.
// - The space is whose things these are. The desk's tables keep them in their column `email`. Personal's space is the person's address, as it always was.
//   Work's is an id made here, `space:` and 32 letters. It has no @, so it's no address, and nothing that asks for one takes it. It's nobody who owns
//   this Hetu either (isOwner), so whatever is for an owner is closed in Work until it's opened there on purpose.
//
// Which one is open is kept here for each session. A request can't say it: not in its address, its body or a cookie of its own.
// The desk's page does say whose boards it has, by a mark that it got with them, and that's only compared (another): all tabs of a browser share a
// session, so one may still show the profile that was open before.
import crypto from 'node:crypto';

const ID = /^space:[0-9a-f]{32}$/;
export const isSpace = (x) => ID.test(String(x ?? ''));

/** For the desk's page, which says it with all it asks (desk/shared/whose.js): one for each space, that tells no address. */
export const markOf = (space) => crypto.createHash('sha256').update(`whose:${space}`).digest('base64url').slice(0, 22);
/** What a check (check.js) is for, as it keeps it: a site, say, is made short. One for a single thing counts in the space it was asked in, and in no other. */
export const checkFor = (space, what) =>
  space || !/^[\w-]{0,1364}$/.test(what)
    ? crypto
        .createHash('sha256')
        .update(`${space || ''}${what}`)
        .digest('base64url')
    : what;
/** Whether this request comes from a page with another's boards than the ones open now. One that doesn't say may read, and change Personal, as before there
 *  were marks, but change nothing in Work. */
export function another(req, url, space) {
  const said = req.headers['x-hetu-whose'] || url.searchParams.get('whose');
  return said ? said !== markOf(space) : isSpace(space) && req.method !== 'GET';
}

/** Where there are none, as in the copy on a computer (../../home). */
export const NO_PROFILES = {
  inside: () => null,
  open: () => false,
  workOf: () => null,
  together: (space) => [space],
  may: () => false,
  makes: () => false,
};

/** on: whether there are profiles here (WORK_PROFILE=1). may(person): who may have one. session(req): the session { email, id }, or null, also of a browser
 *  that's kept in Work. keep: which are (keep.js). */
export function makeProfiles({ db, on = false, may = () => false, session, keep = null, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS profiles (space TEXT PRIMARY KEY, person TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (person, name));
    CREATE TABLE IF NOT EXISTS session_profiles (session TEXT PRIMARY KEY, space TEXT NOT NULL);`);
  const q = {
    add: db.prepare('INSERT OR IGNORE INTO profiles (space, person, name, at) VALUES (?, ?, ?, ?)'),
    work: db.prepare("SELECT space, name FROM profiles WHERE person = ? AND name = 'work'"),
    named: db.prepare('SELECT space FROM profiles WHERE person = ? AND name = ?'),
    of: db.prepare('SELECT space FROM profiles WHERE person = ?'),
    works: db.prepare("SELECT space FROM profiles WHERE name = 'work'"),
    whose: db.prepare('SELECT person FROM profiles WHERE space = ?'),
    open: db.prepare(
      'SELECT p.space, p.name FROM session_profiles s JOIN profiles p ON p.space = s.space WHERE s.session = ? AND p.person = ?',
    ),
    set: db.prepare('INSERT OR REPLACE INTO session_profiles (session, space) VALUES (?, ?)'),
    drop: db.prepare('DELETE FROM session_profiles WHERE session = ?'),
    clean: db.prepare('DELETE FROM session_profiles WHERE session NOT IN (SELECT id_hash FROM sessions)'),
  };
  /** The space other than Personal that this request's session has open: { space, name, person }, or null. */
  function inside(req) {
    const s = on ? session(req) : null,
      row = !s || !may(s.email) ? null : keep?.holds(s) ? q.work.get(s.email) : q.open.get(s.id, s.email);
    return row ? { ...row, person: s.email } : null;
  }
  /** Open Work or Personal in this session. Work is made the first time. Answers whether it could: Personal can't where Work is all there is. */
  function open(req, which) {
    const s = on ? session(req) : null;
    if (!s || !may(s.email) || !['personal', 'work'].includes(which)) return false;
    if (which === 'personal' && keep?.holds(s)) return false;
    q.clean.run();
    if (which === 'personal') q.drop.run(s.id);
    else {
      q.add.run(`space:${crypto.randomBytes(16).toString('hex')}`, s.email, 'work', now());
      q.set.run(s.id, q.named.get(s.email, 'work').space);
    }
    return true;
  }
  /** Whether they opened Work before. */
  const has = (person) => !!q.named.get(person, 'work');
  /** The space of their Work, once they opened it, or null. */
  const workOf = (person) => (on && may(person) && q.named.get(person, 'work')?.space) || null;
  /** Every space of the person this one belongs to, Personal first: what's counted together, such as their room. */
  function together(space) {
    const person = isSpace(space) ? q.whose.get(space)?.person : space;
    return person ? [person, ...q.of.all(person).map((r) => r.space)] : [space];
  }
  /**
   * Whether cards with code, keys and sites are for this space: an owner's Personal, and their Work. Whatever else is for an owner asks isOwner, which no
   * space is. So this is put where someone has looked, one place at a time.
   */
  function makes(space) {
    if (!isSpace(space)) return may(space);
    const person = on && q.whose.get(space)?.person;
    return !!person && may(person);
  }
  /** Every Work there is of someone who may have one. */
  const works = () => q.works.all().flatMap((r) => (makes(r.space) ? [r.space] : []));
  /** Someone signed in once more, to show it's them: what was open in this browser stays open in the new session, which this gives back. */
  function carried(req, s) {
    const was = inside(req);
    if (was?.person === s.email) q.set.run(s.id, was.space);
    return s;
  }
  return { inside, open, has, workOf, together, makes, works, carried, may: (person) => on && may(person) };
}

/**
 * What the desk's API answers in Work. Everything else isn't there, also what comes later, until someone has looked at what it tells and put it
 * here. test/people/profiles.test.js then looks for Personal's things in it.
 */
const ART = String.raw`\/desk\/api\/made\/(?!(?:paste|linked|example|trust|cards)\b)[a-z0-9]{6,40}`,
  CARD = String.raw`\/desk\/api\/made\/cards\/[a-z0-9-]{1,40}`;
const NOTE = String.raw`\/desk\/api\/notes\/[A-Za-z0-9]{4,64}`;
const IN_WORK = [
  ['GET', /^\/desk\/api\/(state|changes|profile)$/],
  ['PUT', /^\/desk\/api\/(profile|settings)$/],
  ['PUT', /^\/desk\/api\/boards\/[^/]+$/],
  ['POST', /^\/desk\/api\/(copy|move)$/], // cards, from one of Work's boards to another
  ['DELETE', /^\/desk\/api\/boards\/[^/]+$/],
  ['GET', /^\/desk\/api\/boards\/[a-z0-9-]{1,40}\/(closed|versions|versions\/\d{1,9}|storage)$/],
  ['POST', /^\/desk\/api\/boards\/[a-z0-9-]{1,40}\/(closed\/forget|versions\/\d{1,9}\/(blank|back))$/],
  // To show it's them, for what asks. Their passkeys themselves are looked at and changed in Personal.
  ['POST', /^\/desk\/api\/passkeys\/(ask|check)$/],
  // Cards with code: pasted, written, allowed to run, and what each keeps. Not trust in an agent, or its changes going in by themselves: those are Personal's.
  ['POST', /^\/desk\/api\/made\/paste$/],
  ['GET', /^\/desk\/api\/made\/backs$/],
  ['GET', new RegExp(`^${ART}(/(howto|edit|versions))?$`)],
  ['PUT', new RegExp(`^${ART}/(howto|edit|save)$`)],
  ['POST', new RegExp(`^${ART}/(run|back)$`)],
  ['DELETE', new RegExp(`^${ART}(/edit)?$`)],
  ['GET', new RegExp(`^${CARD}(/saved(/(\\d{1,9}|changed))?|/room(/piece)?|/pictures)?$`)],
  ['PUT', new RegExp(`^${CARD}(/parts/[0-9a-f]{16}|/room)?$`)],
  ['POST', new RegExp(`^${CARD}/saved/\\d{1,9}/back$`)],
  ['DELETE', new RegExp(`^${CARD}(/saved/(\\d{1,9}|older|all)|/room(/piece)?)$`)],
  // Its own notes with their versions and trash, the files in them, and the words in a File card's file.
  ['GET', new RegExp(`^${NOTE}(/(history|versions/\\d{1,6}|link))?$`)],
  ['PUT', new RegExp(`^${NOTE}(/(order|entries))?$`)],
  ['POST', new RegExp(`^${NOTE}/(restore|bin|unbin|keep|draft)$`)],
  ['GET', /^\/desk\/api\/notes$/],
  ['POST', /^\/desk\/api\/(notes|files)$/],
  ...['GET', 'PUT', 'DELETE'].map((m) => [m, /^\/desk\/api\/files\/uploads\/[0-9a-f]{32}$/]),
  ...['GET', 'PUT'].map((m) => [m, /^\/desk\/api\/filed\/[A-Za-z0-9]{4,64}$/]),
  // AI cards, which ask with Work's own keys. Not a webhook, a Send webhook card or a Job card, which are for an owner, nor allowing more runs a day.
  ['GET', /^\/desk\/api\/ai(\/(check|watch|models|cards\/[a-z0-9-]{1,40}\/history))?$/],
  ['POST', /^\/desk\/api\/ai\/(run|give|stop|decide)$/],
  ['PUT', /^\/desk\/api\/ai\/(pictures\/[a-z0-9]{16,40}|cards\/[a-z0-9-]{1,40}(\/(answer|page|search))?)$/],
  // The AIs connected to it (agents/own.js): what they do, pausing one, a yes to their changes and to a few more of them, and stopping everything.
  ['GET', /^\/desk\/api\/ais$/],
  ['PUT', /^\/desk\/api\/ais\/(boards|c-[0-9a-f]{16})$/],
  ['POST', /^\/desk\/api\/(halt|ais\/(boards|answer|more))$/],
  // The chats of its cards, which Claude Code on a computer paired with Work answers (agents/work-agent.js), and that computer (system/work-computers.js).
  ...['GET', 'POST', 'PUT', 'DELETE'].map((m) => [m, /^\/desk\/api\/talks$/]),
  ...['GET', 'PUT', 'DELETE'].map((m) => [m, /^\/desk\/api\/wishes$/]), // its messages, and one taken back, or off
  ['GET', /^\/desk\/api\/agent\/watch$/],
  ['POST', /^\/desk\/api\/(agent|tryouts|cord-values|working|jobs)$/],
  ...['POST', 'PUT', 'DELETE'].map((m) => [m, /^\/desk\/api\/story$/]),
  ['GET', new RegExp(`^${ART}/(tests|story)$`)],
  ['POST', new RegExp(`^${ART}/(offer|keep|tests)$`)],
  ['DELETE', new RegExp(`^${ART}/offer$`)],
  ['GET', /^\/desk\/api\/computers(\/files\/[\w.-]{1,60})?$/],
  ['POST', /^\/desk\/api\/computers\/code$/],
  ['DELETE', /^\/desk\/api\/computers\/pc-[a-f0-9]{8}$/],
  // Its own keys and sites, and which card may use which.
  ['GET', /^\/desk\/api\/(keys|sites)$/],
  ['POST', /^\/desk\/api\/(keys|keys\/key-[a-f0-9]{12}\/send|sites\/(send|open|blocked))$/],
  [
    'PUT',
    /^\/desk\/api\/keys\/(left|(paused|cords)\/[a-z0-9-]{1,40}|key-[a-f0-9]{12}\/(only|cards\/[a-z0-9-]{1,40}))$/,
  ],
  ['DELETE', /^\/desk\/api\/keys\/key-[a-f0-9]{12}(\/cards\/[a-z0-9-]{1,40})?$/],
  ['PUT', /^\/desk\/api\/sites\/boards\/[a-z0-9-]{1,40}\/way$/],
  ['POST', /^\/desk\/api\/sites\/boards\/[a-z0-9-]{1,40}\/(open|blocked)$/],
  ['DELETE', /^\/desk\/api\/sites\/boards\/[a-z0-9-]{1,40}\/(open|blocked)\/[a-z0-9.-]{4,253}$/],
  ['PUT', /^\/desk\/api\/sites\/(paused|mode|cards\/[a-z0-9-]{1,40}\/[a-z0-9.-]{4,253})$/],
  ['DELETE', /^\/desk\/api\/sites\/(open|blocked|cards\/[a-z0-9-]{1,40})\/[a-z0-9.-]{4,253}$/],
];
export const answersInWork = (method, path) => IN_WORK.some(([m, at]) => m === method && at.test(path));
