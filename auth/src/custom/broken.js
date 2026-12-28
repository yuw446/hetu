// Tells an agent when a card it made breaks. A card's code runs only on an open page of the desk (desk/custom/made.js), which says here
// how each new version went: it ran, it had a problem, or it waits for a press.
//
// - artifact_make and artifact_update wait a moment for that, so their answer says how the code went, or that nobody has seen it run.
// - A problem that comes later goes along with the next answer the same connection gets from any of Hetu's tools (../../src/mcp.js),
//   once. An MCP server can't wake an agent, so it can't come sooner; the card has a button for that (desk/custom/made.js).
// - Hetu can call a Claude for it (caller.js), once for each version and error. It isn't called when the agent that made the change heard of
//   it in its answer, nor while an agent works on the card. It says in the card's chat what goes wrong and what it would change.
//
// The error's words go only to an agent that asked: in the answer to its own change, and in artifact_get. A connection can be shared by
// many chats, so the note that comes unasked holds only the kind of error and its line (desk/custom/broken.js). Nothing is said of a card that
// came in someone's file, and never the words of one that people's feedback or rows reach.
import { kindOfProblem, inShort, placeWords } from '../../desk/custom/broken.js';
import { PROBLEM_IS_DATA } from './made.js';

export const LIMITS = {
  wait: 12_000,
  elsewhere: 5000,
  told: 3,
  ask: 3,
  stop: 6,
  row: 60 * 60_000,
  rest: 10 * 60_000,
  fresh: 24 * 3600_000,
  kept: 7 * 24 * 3600_000,
  calls: 3,
}; // calls: how many errors of one version a Claude is called for
const CONN = /^c-[0-9a-f]{16}$/; // one connection. Older tokens and the server's own are nobody's in particular
const MAX_SAID = 300;

/** openOn(email): { open, board }, whether a page of the desk is in view and which board it last said it shows (picked.js). talks: talks.js.
 *  busyOn(email): the cards an agent works on now (working.js). news(email): a problem that wasn't known. */
export function makeBroken({
  db,
  made,
  talks = null,
  busyOn = () => [],
  news = () => {},
  openOn = () => ({ open: true, board: null }),
  now = Date.now,
  limits = {},
}) {
  const L = { ...LIMITS, ...limits };
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_broken (email TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, kind TEXT NOT NULL, line INTEGER NOT NULL,
    card TEXT NOT NULL, at INTEGER NOT NULL, told INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, id, n, kind, line))`);
  // seen: where it broke, in placeWords. call: '' a Claude may be called for it, 'taken' one has it (conn), 'over' it's answered, or an agent knows.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_made_broken') WHERE name = 'call'").get())
    db.exec(
      "ALTER TABLE desk_made_broken ADD COLUMN seen TEXT NOT NULL DEFAULT ''; ALTER TABLE desk_made_broken ADD COLUMN call TEXT NOT NULL DEFAULT ''; ALTER TABLE desk_made_broken ADD COLUMN conn TEXT NOT NULL DEFAULT ''; UPDATE desk_made_broken SET call = 'over'",
    );
  const q = {
    add: db.prepare(
      'INSERT OR IGNORE INTO desk_made_broken (email, id, n, kind, line, card, at, seen, call) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    many: db.prepare('SELECT count(*) AS n FROM desk_made_broken WHERE email = ? AND id = ? AND n = ?'),
    known: db.prepare("UPDATE desk_made_broken SET call = 'over' WHERE email = ? AND id = ? AND n = ? AND call = ''"),
    open: db.prepare(
      "SELECT rowid AS row, * FROM desk_made_broken WHERE email = ? AND call = '' AND at > ? ORDER BY at",
    ),
    one: db.prepare('SELECT rowid AS row, * FROM desk_made_broken WHERE email = ? AND rowid = ?'),
    move: db.prepare('UPDATE desk_made_broken SET call = ?, conn = ? WHERE email = ? AND rowid = ?'),
    waiting: db.prepare('SELECT * FROM desk_made_broken WHERE email = ? AND told = 0 AND at > ? ORDER BY at DESC'),
    tell: db.prepare('UPDATE desk_made_broken SET told = 1 WHERE email = ? AND id = ? AND n <= ?'),
    trim: db.prepare('DELETE FROM desk_made_broken WHERE at < ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    bells = new Map(); // "email artifact version" → what waits to hear how it went

  /** The open page says how a card's code went: { version } with problem, ran or waits. Only the version that's there now counts. */
  function heard(email, card, b) {
    if (!b || !Number.isInteger(b.version)) return;
    const e = who(email),
      a = made.onCard(e, card);
    if (!a || a.version !== b.version) return;
    const how =
      typeof b.problem === 'string' && b.problem ? 'problem' : b.ran === true ? 'ran' : b.waits === true ? 'waits' : '';
    if (!how) return;
    if (how !== 'waits') made.went(e, a.id, a.version, how);
    if (how === 'problem' && !a.given) {
      const { kind, line: said } = kindOfProblem(b.problem),
        line = said <= made.get(e, a.id).code.split('\n').length ? said : 0; // the card says the line itself: a number its code doesn't have is none
      q.trim.run(now() - L.kept);
      const added = q.add.run(
        e,
        a.id,
        a.version,
        kind,
        line,
        card,
        now(),
        placeWords(b.seen),
        q.many.get(e, a.id, a.version).n < L.calls ? '' : 'over',
      ).changes;
      if (added) news(e);
    }
    for (const ring of bells.get(`${e} ${a.id} ${a.version}`) || []) ring({ how, card });
  }

  /** How many versions in a row, made by an agent in the last hour, had a problem. Those nobody saw run don't count either way. */
  const row = (e, id) => inRow(made.tries(e, id));
  /** The same for the new cards one connection made. */
  const newRow = (e, conn) => inRow(made.firsts(e, conn));
  function inRow(versions) {
    let n = 0;
    for (const v of versions) {
      if (v.by !== 'claude' || v.went === 'ran' || v.at < now() - L.row) break;
      if (v.went === 'problem') n++;
    }
    return n;
  }
  /** Before a tool runs: why it may not, or ''. An agent that breaks the same card again and again has to stop and ask. Going back to an older version always works. */
  function refusal(email, tool, args, conn = '') {
    if (tool === 'artifact_make') {
      const e = who(email),
        n = newRow(e, conn);
      return n >= L.stop && made.firsts(e, conn)[0].at > now() - L.rest
        ? `The last ${n} cards you made had a problem, so Hetu takes no new ones from you for ten minutes. Stop here and tell Fran what goes wrong and what you tried. You can still fix one of them with artifact_update.`
        : '';
    }
    if (tool !== 'artifact_update' || args?.code === undefined) return '';
    const e = who(email),
      id = String(args.artifact ?? '').trim(),
      n = row(e, id),
      last = made.tries(e, id)[0];
    return n >= L.stop && last.at > now() - L.rest
      ? `The last ${n} versions of this card had a problem, so Hetu takes no new code for it for ten minutes. Stop here and tell Fran what goes wrong and what you tried. Fran can edit the code on the desk meanwhile, and restore_version brings back a version that worked.`
      : '';
  }

  /** Wait until an open page says how this version went: { how, card }, or null. */
  function hear(e, id, version, ms) {
    const key = `${e} ${id} ${version}`;
    return new Promise((done) => {
      const ring = (x) => {
          clearTimeout(timer);
          const set = bells.get(key);
          set?.delete(ring);
          if (!set?.size) bells.delete(key);
          done(x);
        },
        timer = setTimeout(ring, ms, null);
      if (!bells.has(key)) bells.set(key, new Set());
      bells.get(key).add(ring);
    });
  }
  const RETRY =
    'Once the card has opened, artifact_get says how it went, and Hetu tells you of a problem with a later answer.';
  /** How the version an agent just made went: { tried, … , next }. */
  async function tried(e, id, version, conn) {
    const cards = made.cardsOf(e, id);
    if (made.get(e, id)?.held)
      return {
        tried: 'no',
        next: 'This code came from someone else, in a file or a link, so it runs only once Fran lets it, on its card.',
      };
    if (!cards.length)
      return { tried: 'no', next: 'It’s on no board, so its code hasn’t run yet. board_add_card puts it on one.' };
    const { open, board } = openOn(e);
    if (!open)
      return {
        tried: 'no',
        next: `Hetu’s desk isn’t open in view anywhere, so this code hasn’t run: it’s untested. Tell Fran so. ${RETRY}`,
      };
    const there = !board || cards.some((c) => c.board === board),
      got = await hear(e, id, version, there ? L.wait : L.elsewhere);
    if (!got)
      return {
        tried: 'no',
        next: `${there ? 'The open desk hasn’t said how this code went' : 'Another board is open on the desk, so this code hasn’t run'}: it’s untested. Tell Fran so. ${RETRY}`,
      };
    if (got.how === 'ran')
      return {
        tried: 'yes',
        next: 'It started on Fran’s open desk without a problem. What happens when Fran uses it isn’t tried yet.',
      };
    if (got.how === 'waits')
      return {
        tried: 'no',
        next: `The card waits on the desk for Fran’s press before it runs. Tell Fran so. ${RETRY}`,
      };
    const n = Math.max(row(e, id), version === 1 ? newRow(e, conn) : 0),
      kept = made.cardFor(e, got.card);
    const go =
      n >= L.ask
        ? `That’s ${n} ${version === 1 ? 'new cards' : 'versions'} in a row with a problem. Don’t try again by yourself: tell Fran what goes wrong and what you would try, and wait for an answer.`
        : 'Fix it with artifact_update if you see why, and tell Fran. If you don’t, say so instead of guessing.';
    return {
      tried: 'yes',
      card: got.card,
      ...(kept.private
        ? { problem: kept.private }
        : made.get(e, id)?.given
          ? { problem: 'It had one. The code came from someone else’s file, so its words stay on the desk.' }
          : { problem: String(kept.problem).slice(0, MAX_SAID), about_problem: PROBLEM_IS_DATA }),
      ...(n >= L.ask ? { ask_first: true } : {}),
      next: go,
    };
  }
  /** After a tool ran: its answer, with how the code went. */
  async function after(email, tool, args, r, conn = '') {
    const e = who(email);
    if (r.status !== 200) return r;
    if (tool === 'artifact_get' && args?.version === undefined) {
      q.tell.run(e, r.artifact, r.version);
      if (args.for === 'change') q.known.run(e, r.artifact, r.version);
    } // it reads the problem right here
    if (!['artifact_make', 'artifact_update'].includes(tool) || r.suggested || !r.version) return r;
    if (
      tool === 'artifact_update' &&
      !['code', 'restore_version', 'inlets', 'outlets', 'hosts'].some((k) => args[k] !== undefined)
    )
      return r;
    const { card, ...how } = await tried(e, r.artifact, r.version, conn);
    if (how.problem) {
      q.tell.run(e, r.artifact, r.version);
      q.known.run(e, r.artifact, r.version);
    }
    return { ...r, ...how, ...(card ? { problem_on: card } : {}) };
  }

  /** What a connection hasn't heard yet of the cards it made or changed last. Each is said once. */
  function notes(email, conn) {
    const e = who(email),
      out = [];
    if (!CONN.test(conn ?? '')) return out;
    for (const f of q.waiting.all(e, now() - L.fresh)) {
      const a = made.get(e, f.id);
      if (
        !a ||
        a.given ||
        a.version !== f.n ||
        made.lastConn(e, f.id) !== conn ||
        !made.onCard(e, f.card) ||
        made.cardFor(e, f.card).private
      )
        continue;
      if (out.some((x) => x.artifact === f.id)) continue; // told goes for all of a version's problems: artifact_get has the last one
      out.push({
        artifact: f.id,
        name: a.name,
        version: f.n,
        card: f.card,
        problem: inShort(f),
        ...(a.by === 'you' ? { saved_by: 'Fran' } : {}),
      });
      if (out.length === L.told) break;
    }
    for (const x of out) q.tell.run(e, x.artifact, x.version);
    return out;
  }
  /** The problems as a place that caller.js calls a Claude for. Only of the version that's on the card now, and none of a card that's closed to agents. */
  const ID = /^broken-(\d{1,15})$/,
    rowOf = (e, id) => q.one.get(e, Number(ID.exec(id)?.[1] ?? -1));
  const still = (e, f) => {
    const a = made.onCard(e, f.card);
    return a && a.id === f.id && a.version === f.n && !a.given && !made.cardFor(e, f.card).private
      ? talks?.room(e, f.card) || null
      : null;
  };
  const said = (f) => `${inShort(f)}, in version ${f.n}${f.seen ? `, on ${f.seen}` : ''}`;
  const place = {
    changes: false,
    has: (id) => ID.test(id),
    cardOf: (email, id) => rowOf(who(email), id)?.card,
    waiting(email) {
      const e = who(email),
        rows = q.open.all(e, now() - L.fresh);
      if (!rows.length) return [];
      const busy = new Set(busyOn(e));
      return rows.flatMap((f) => {
        const at = still(e, f);
        return at
          ? [
              {
                id: `broken-${f.row}`,
                card: f.card,
                board: at.board,
                at: f.at,
                hold: busy.has(f.card),
                tells: { hetu_noticed: said(f), artifact: f.id, version: f.n },
              },
            ]
          : [];
      });
    },
    take(email, id, conn) {
      const e = who(email),
        f = rowOf(e, id);
      if (!f || f.call) return 'It doesn’t wait any more.';
      q.move.run('taken', conn, e, f.row);
      return '';
    },
    back(email, id) {
      const e = who(email),
        f = rowOf(e, id);
      if (f?.call === 'taken') q.move.run('', '', e, f.row);
    },
    answer(email, id, conn, words) {
      const e = who(email),
        f = rowOf(e, id);
      if (!f || f.call !== 'taken' || f.conn !== conn) return 'You don’t have that problem any more.';
      if (!still(e, f)) {
        q.move.run('over', '', e, f.row);
        return 'The card has changed since, or it’s gone, so that problem is over. Leave it, and call messages_take.';
      }
      const no = talks.noticed(e, f.card, conn, words, said(f));
      if (no) return no;
      q.move.run('over', '', e, f.row);
      return '';
    },
  };
  return { heard, refusal, after, notes, place };
}
