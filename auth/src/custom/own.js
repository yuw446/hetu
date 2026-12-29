// Hetu's own open cards (src/basics/basics.js) that somebody made theirs: a custom card like any other, which knows what it began as.
//
// - What it began as is kept whole: the kind, and Hetu's code as it was then. Hetu's own file moves on, and only with the code they both come from can one say
//   later what each side changed (joining.js).
// - Once Hetu's changes went in, both come from Hetu's newest. Back at the version before that, they come from the older one again.
// - One of these that was never changed, and that no card shows any more, is used again for the next card of that kind, so trying it leaves no pile of equal ones.
//   Two cards never get the same one, or a change to one would change the other.
// - Which card shows it is on the board, and the desk's page changes that, so undo takes it back like any other change.
import { withoutTheirs } from '../../desk/cards/dial-rules.js';
import { basic, printOf } from '../basics/basics.js';
import { isOpenKind, savedOf, boardOf } from '../../desk/basics/open-kinds.js';

const CARD = /^[a-z0-9-]{1,40}$/,
  SOON = 60_000; // ms in which the page has put it on its board

/** What it needs of made.js, by the names there. row(email, id): an artifact's row. */
export function makeOwn({
  db,
  desk,
  now: clock = Date.now,
  bad,
  who,
  use,
  get,
  about,
  onCard,
  begin,
  card,
  came,
  row,
  fitting,
  sideOf,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_own (email TEXT NOT NULL, artifact TEXT NOT NULL, kind TEXT NOT NULL,
    code TEXT NOT NULL, ports TEXT NOT NULL DEFAULT '', before TEXT NOT NULL DEFAULT '', PRIMARY KEY (email, artifact))`);
  const has = db.prepare('PRAGMA table_info(desk_made_own)').all();
  for (const c of ['ports', 'before'])
    if (!has.some((x) => x.name === c)) db.exec(`ALTER TABLE desk_made_own ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  const q = {
    set: db.prepare(
      'INSERT OR REPLACE INTO desk_made_own (email, artifact, kind, code, ports, before) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    get: db.prepare('SELECT kind, code, ports, before FROM desk_made_own WHERE email = ? AND artifact = ?'),
    code: db.prepare(`SELECT v.code FROM desk_made m JOIN desk_made_versions v ON v.email = m.email AND v.id = m.id AND v.n = m.version
      WHERE m.email = ? AND m.id = ?`),
    kind: db.prepare('SELECT artifact, code FROM desk_made_own WHERE email = ? AND kind = ?'),
    tidy: db.prepare(`DELETE FROM desk_made_own WHERE email = ? AND artifact NOT IN
      (SELECT id FROM desk_made WHERE desk_made.email = desk_made_own.email)`),
  };
  const given = new Map(); // an artifact → the card it went to a moment ago, which its board may not say yet
  /** Whether another card has it. */
  const taken = (e, art, id) => {
    const last = given.get(`${e} ${art}`);
    return (
      (last && last.id !== id && clock() - last.at < SOON) ||
      desk.look(e).some((b) => b.layout.panes.some((p) => p.made === art && p.id !== id))
    );
  };
  /** Hetu's card of that kind as it is now: { kind, name, code, print, ports }, its ports as an artifact has them. */
  function newest(kind) {
    const now = basic(kind);
    return now && { ...now, ports: fitting({ in: sideOf(now.inlets, 'in'), out: sideOf(now.outlets, 'out') }) };
  }
  /** What it and Hetu's card both come from: { kind, code, ports }, or null when it isn't one of these. ports: null when they weren't kept. */
  function base(e, id) {
    const r = q.get.get(e, id);
    if (!r) return null;
    const was = r.before ? JSON.parse(r.before) : null,
      from =
        was && printOf(q.code.get(e, id)?.code ?? '') === was.mine
          ? was
          : { code: r.code, ports: r.ports && JSON.parse(r.ports) };
    return { kind: r.kind, code: from.code, ports: from.ports || null };
  }
  /** Hetu's card as it is now has been dealt with. mine: the code it went into, or '' when that stayed as it was. */
  function settle(e, id, hetu, mine) {
    const { kind, code, ports } = base(e, id);
    q.set.run(
      e,
      id,
      kind,
      hetu.code,
      JSON.stringify(hetu.ports),
      mine ? JSON.stringify({ mine: printOf(mine), code, ports }) : '',
    );
  }
  /** For what the desk knows of an artifact: { own: { kind, moved } }. moved: Hetu's card has other code by now than this one began with. */
  function told(e, id) {
    const r = base(e, id),
      now = r && basic(r.kind);
    return now ? { own: { kind: r.kind, ...(now.print !== printOf(r.code) ? { moved: true } : {}) } } : {};
  }
  /** Make that card theirs. kind: what it is on the board, and keeps: what it keeps there. Answers { made }, the artifact to show in its place. */
  async function mine(email, id, { kind, keeps } = {}) {
    const e = who(email);
    if (!CARD.test(id) || !isOpenKind(kind)) return bad('That card’s code isn’t open yet.');
    if (onCard(e, id)) return bad('That card is a custom one already.', 409);
    q.tidy.run(e);
    const now = basic(kind);
    let art = q.kind
      .all(e, kind)
      .find((r) => r.code === now.code && get(e, r.artifact)?.code === now.code && !taken(e, r.artifact, id))?.artifact;
    if (!art) {
      const { name, code, inlets, outlets, width, height, icon, colour } = now,
        r = await use(
          e,
          'artifact_make',
          { name, about: now.about, code, inlets, outlets, width, height, icon, colour, place: false },
          'you',
        );
      if (r.status !== 200) return bad(r.message);
      art = r.artifact;
      q.set.run(e, art, kind, code, JSON.stringify(get(e, art).ports), '');
      came(e, art, 'hetu', name);
    }
    given.set(`${e} ${art}`, { id, at: clock() });
    // The page sends the card as it's on its board. Only what this kind keeps there goes along, without a visitor's words: what a custom card keeps, agents read.
    const { guest } =
      desk
        .list(e)
        .flatMap((b) => b.layout.panes)
        .find((p) => p.id === id) || {};
    begin(e, id, savedOf(withoutTheirs({ ...(keeps && typeof keeps === 'object' ? keeps : {}), app: kind, guest })));
    return { status: 200, made: about(row(e, art)) };
  }
  /** What Hetu's card is to keep in place of theirs: { kind, keeps }, by the names it has on the board. */
  function back(email, id) {
    const e = who(email),
      on = onCard(e, id),
      r = on && q.get.get(e, on.id);
    if (!r || !isOpenKind(r.kind)) return bad('Hetu has no card of its own for this one.', 404);
    const { state } = card(e, id);
    return { status: 200, kind: r.kind, keeps: boardOf(r.kind, state && typeof state === 'object' ? state : null) };
  }
  return { told, mine, back, base, newest, settle };
}
