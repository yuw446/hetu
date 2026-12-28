// Who may read what a custom card had in it before (its older saves, custom/card-saves.js): the yes, and each look at whether it still holds. What is given is in saves-told.js.
//
// - A yes is for one card, one agent and one artifact, up to a time: the time that the question named (up_to). A save counts by its time and never by its number,
//   since saves within two minutes are written into the same row.
// - Newer content needs a new yes. Hetu asks only when the agent wants it, not at every save.
// - Nothing from before the card last became open again is in it (boards/opened-again.js), and nothing at all while the card is closed to AIs, on a board that friends may
//   see (in a show, or one that stays shared, also paused or held), or from someone else.
// - It ends when it's taken back, when the connection ends, when the card is emptied, its older content deleted or its artifact another, and when the card was closed since.
// - Reading only. Going back to an older one stays Fran's press.
// - Before there's a yes an agent hears only that it can ask, and of a closed card what any other tool says of it. The trail says which version was read, and never what's in it.
//
// A connected AI has a connection. Claude Code in a Work chat has none (CHAT), and its yes is for the runs of that card's own chat (chat-saves.js).
import { UNREAD, unread } from '../boards/unread.js';
import { line } from './clean.js';

export const CHAT = 'agent';
const HOUR = 3600_000,
  CONN = /^c-[0-9a-f]{16}$/,
  CARD = /^[A-Za-z0-9-]{1,64}$/;
const many = (n, one, more = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
/** Other people's and programs' words in a question: on one line, and without quotation marks of their own. */
export const quoted = (s, most = 60) =>
  `“${line(String(s ?? '').replace(/["“”„‟«»]/g, ' '), most) || 'a card without a name'}”`;

/** kind: asks.kind. there, trail, told: as in fetchers.js. closed(email): closedTo in xray.js. shown(email): the boards that friends may see now. agents(email): the connected AIs, [{ conn, name }]. opened: boards/opened-again.js. */
export function makeHistories({
  db,
  desk,
  made,
  kind,
  opened,
  closed,
  shown = () => [],
  agents = () => [],
  there = () => true,
  told = () => {},
  trail,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_histories (email TEXT NOT NULL, card TEXT NOT NULL, conn TEXT NOT NULL, made TEXT NOT NULL, up_to INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card, conn));
    -- What the question that waits names: the time it covers, and the artifact.
    CREATE TABLE IF NOT EXISTS desk_histories_due (email TEXT NOT NULL, card TEXT NOT NULL, conn TEXT NOT NULL, id TEXT NOT NULL, made TEXT NOT NULL, up_to INTEGER NOT NULL, PRIMARY KEY (email, card, conn))`);
  const q = {
      all: db.prepare('SELECT card, conn, made, up_to, at FROM desk_histories WHERE email = ? ORDER BY at'),
      one: db.prepare('SELECT made, up_to, at FROM desk_histories WHERE email = ? AND card = ? AND conn = ?'),
      put: db.prepare(
        'INSERT OR REPLACE INTO desk_histories (email, card, conn, made, up_to, at) VALUES (?, ?, ?, ?, ?, ?)',
      ),
      drop: db.prepare('DELETE FROM desk_histories WHERE email = ? AND card = ? AND conn = ?'),
      dropCard: db.prepare('DELETE FROM desk_histories WHERE email = ? AND card = ?'),
      due: db.prepare('SELECT id, made, up_to FROM desk_histories_due WHERE email = ? AND card = ? AND conn = ?'),
      putDue: db.prepare(
        'INSERT OR REPLACE INTO desk_histories_due (email, card, conn, id, made, up_to) VALUES (?, ?, ?, ?, ?, ?)',
      ),
      asked: db.prepare('UPDATE desk_histories_due SET id = ? WHERE email = ? AND card = ? AND conn = ?'),
      dropDue: db.prepare('DELETE FROM desk_histories_due WHERE email = ? AND card = ? AND conn = ?'),
      dropDues: db.prepare('DELETE FROM desk_histories_due WHERE email = ? AND card = ?'),
    },
    low = (email) => String(email).toLowerCase();

  /** The card on its board, and why no AI may read its older content: { p, b, no }. p is null when there's none by that id. */
  function look(e, card) {
    opened.note(e);
    const b = desk.look(e).find((x) => x.layout.panes.some((p) => p.id === card)),
      p = b?.layout.panes.find((x) => x.id === card) || null;
    const no = !p
      ? 'There’s no card by that id on the boards. board_get has them.'
      : desk.isLocked(e, b.id)
        ? desk.shutTo(e, b.id)
        : closed(e)(p)
          ? unread(desk, e).cards.has(card)
            ? UNREAD
            : 'What’s in this card stays on the desk, so its older content isn’t given to an AI. Go on without it.'
          : p.app !== 'made' || !p.made
            ? 'Only a custom card has older content to read here. A note’s older versions come with pieces_history.'
            : made.foreign(e, { p, b })
              ? 'This card came from someone else, so its older content isn’t given to an AI. Go on without it.'
              : shown(e).includes(b.id)
                ? 'This board is shown to friends or shared with them, so its cards’ older content isn’t given to an AI. Go on without it.'
                : opened.from(e, card) === Infinity
                  ? 'This card’s older content can’t be read just now. Go on without it.'
                  : '';
    return { p, b, no };
  }
  /** The older saves of the artifact on that card which an AI could be let read at all: those from after the card last became open again. */
  function savesOf(e, card, artifact) {
    const from = opened.from(e, card);
    return made.oldSaves.list(e, card).filter((s) => s.made === artifact && s.at >= from);
  }
  const nameOf = (e, p) => quoted(p.name || p.title || made.get(e, p.made)?.name);

  /**
   * What an agent may read of a card now: { no } when there's nothing for any agent, or { may, upTo, saves, newer }: whether it has a yes, up to when, the saves
   * in it, and those that are newer. Each use looks anew, in the same step as it reads.
   */
  function stands(email, conn, card) {
    const e = low(email);
    if (typeof card !== 'string' || !CARD.test(card)) return { no: 'Give a card’s id.' };
    if (conn !== CHAT && !(CONN.test(conn) && asked.here(e, conn)))
      return { no: 'Only an AI that’s connected to Hetu by itself can read this, so that Fran can say yes to it.' };
    const { p, no } = look(e, card);
    if (no) return { no };
    const y = q.one.get(e, card, conn);
    if (!y || y.made !== p.made || y.up_to < opened.from(e, card)) return { may: false, saves: [], newer: [] };
    const all = savesOf(e, card, p.made);
    return {
      may: true,
      upTo: y.up_to,
      saves: all.filter((s) => s.at <= y.up_to),
      newer: all.filter((s) => s.at > y.up_to),
    };
  }
  /** One save as JSON text, when that agent may read it at this moment. */
  function one(email, conn, card, n) {
    const s = stands(email, conn, card);
    return s.may && s.saves.some((x) => x.n === n) ? made.oldSaves.one(low(email), card, n) : null;
  }

  /** What a question about this says, for the time it names, or null when there's nothing to ask: { made, asks, does }. who: how the agent is called in it. */
  function question(email, conn, card, upTo, who = 'this AI') {
    const e = low(email),
      { p, no } = look(e, card);
    if (no) return null;
    const s = stands(e, conn, card),
      all = savesOf(e, card, p.made).filter((x) => x.at <= upTo),
      fresh = s.may ? all.filter((x) => x.at > s.upTo) : all;
    if (!fresh.length) return null;
    const from = opened.from(e, card),
      cut = from > 0 && made.oldSaves.list(e, card).some((x) => x.made === p.made && x.at < from),
      dark = !from && all.some((x) => x.at < opened.since());
    return {
      made: p.made,
      asks: s.may
        ? `Let ${who} read ${many(fresh.length, 'newer version')} of what ${nameOf(e, p)} had in it?`
        : `Let ${who} read what ${nameOf(e, p)} had in it before?`,
      does: [
        s.may ? '' : `It has ${many(all.length, 'older version')}.`,
        'What it reads can go to the company that runs this AI.',
        cut ? 'What the card had while it was closed to AIs isn’t in it.' : '',
        dark ? 'Hetu can’t tell if it was closed to AIs at some time before.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    };
  }
  const asked = kind({
    name: 'history',
    table: 'desk_histories_asked',
    words(e, { card, conn }) {
      const due = q.due.get(e, card, conn),
        x = due && question(e, conn, card, due.up_to);
      return x && x.made === due.made
        ? { stamp: `${x.made} ${due.up_to}`, asks: x.asks, does: x.does, upTo: due.up_to, yes: 'Let it read' }
        : null;
    },
    waits: 24 * HOUR,
    lasts: HOUR,
    noFor: HOUR,
    most: 5,
    each: 2,
    anHour: 10,
    check: 'press',
    signOut: 'ends',
    atOnce({ card, conn }, e) {
      const due = q.due.get(e, card, conn);
      give(e, conn, card, due.made, due.up_to);
      return { status: 200, said: 'It may read them now. Tell it to try again.' };
    },
  });
  function give(e, conn, card, artifact, upTo) {
    q.put.run(e, card, conn, artifact, upTo, now());
    q.dropDue.run(e, card, conn);
  }
  /** Asks Fran for a connected AI. Answers what to tell it. */
  function ask(email, conn, card, why = '') {
    const e = low(email),
      no = (message) => ({ status: 400, message }),
      s = stands(e, conn, card);
    if (s.no) return no(s.no);
    const had = q.due.get(e, card, conn),
      waits = !!had && asked.stands(e, conn, had.id)?.state === 'waits';
    // One that waits keeps its time, so that what Fran read is what a yes covers.
    if (!waits) q.putDue.run(e, card, conn, '', look(e, card).p.made, now());
    const r = asked.ask(e, conn, { card, conn }, { why: line(String(why ?? '').replace(/["“”]/g, ' '), 200) });
    if (r.no) {
      if (!waits) q.dropDue.run(e, card, conn);
      return no(
        r.no === 'changed'
          ? 'There’s nothing to ask about for this card just now. Go on without it.'
          : r.no === 'said no'
            ? 'Fran said no to this for that card, less than an hour ago. Don’t ask again unless Fran brings it up.'
            : 'Too many questions wait for Fran already. Ask Fran to answer those on the desk first.',
      );
    }
    q.asked.run(r.id, e, card, conn);
    return {
      status: 200,
      waiting: true,
      message:
        'Nothing was given yet. Hetu asked Fran whether you may read this card’s older content, up to now. Fran answers on the desk, from the gold AI icon at the top right. No tool can answer for Fran. Tell Fran that it waits there, and make the call again without ask once Fran says it’s allowed.',
    };
  }

  /** The yeses that count, each { card, conn, name, upTo, at }. One that can give nothing any more goes for good. */
  function list(email) {
    const e = low(email),
      rows = q.all.all(e);
    if (!rows.length) return [];
    opened.note(e);
    const on = new Map(desk.look(e).flatMap((b) => b.layout.panes.map((p) => [p.id, p]))),
      near = desk.near(e);
    return rows.flatMap((r) => {
      const p = on.get(r.card),
        why =
          r.conn !== CHAT && !there(e, r.conn)
            ? 'disconnected'
            : p
              ? p.made !== r.made
                ? 'changed'
                : r.up_to < opened.from(e, r.card)
                  ? 'closed'
                  : ''
              : near.has(r.card)
                ? ''
                : 'gone';
      if (why) {
        q.drop.run(e, r.card, r.conn);
        trail?.tell({ do: 'history-ended', who: e, conn: r.conn, card: r.card, why }, 'grant');
        return [];
      }
      return [{ card: r.card, conn: r.conn, name: p ? nameOf(e, p) : 'a card that’s closed', upTo: r.up_to, at: r.at }];
    });
  }
  /** For the card's own window: { up_to, may, agents, readers, opened }. up_to: the time a yes given there would name. agents: the connected AIs. readers: who has one. */
  function forCard(email, card) {
    const e = low(email),
      { p, no } = look(e, card),
      from = p ? opened.from(e, card) : 0;
    return {
      up_to: now(),
      may: !no,
      agents: agents(e).map(({ conn, name }) => ({ conn, name: line(String(name ?? ''), 60) })),
      readers: no
        ? []
        : list(e)
            .filter((r) => r.card === card)
            .map(({ conn, upTo }) => ({ conn, up_to: upTo })),
      ...(from > 0 && from < Infinity ? { opened: from } : {}),
    };
  }
  /** Fran's own yes ahead, or taking one back, from that window. up_to: the time it named. Never later than now, nor much earlier unless a question waited with it (waited). */
  function set(email, card, b, { waited = false } = {}) {
    const e = low(email),
      conn = String(b?.conn ?? ''),
      bad = (error, status = 400) => ({ status, error });
    if (typeof card !== 'string' || !CARD.test(card)) return bad('That isn’t a card.');
    if (b?.on !== true) {
      takeBack(e, card, conn);
      return { status: 200, ...forCard(e, card) };
    }
    if (conn !== CHAT && !(CONN.test(conn) && there(e, conn))) return bad('That AI isn’t connected any more.', 409);
    const upTo = b.up_to,
      { p, no } = look(e, card);
    if (no) return bad('This card is closed to AIs now, so none can read what it had before.', 409);
    if (!Number.isSafeInteger(upTo) || upTo > now() || (!waited && upTo < now() - HOUR))
      return bad('That list is from a while ago. Open it again.', 409);
    trail?.act({ do: 'history-allowed', who: e, conn, card, by: 'person' }, 'grant');
    give(e, conn, card, p.made, upTo);
    told(e);
    return { status: 200, ...forCard(e, card) };
  }
  function takeBack(email, card, conn) {
    const e = low(email);
    if (q.drop.run(e, card, conn).changes)
      trail?.tell({ do: 'history-ended', who: e, conn, card, why: 'person' }, 'grant');
    told(e);
  }
  /** The card was emptied, or its older content deleted. */
  function emptied(email, card) {
    const e = low(email);
    q.dropDues.run(e, card);
    if (q.dropCard.run(e, card).changes) trail?.tell({ do: 'history-ended', who: e, card, why: 'emptied' }, 'grant');
  }
  made.oldSaves.onDrop(emptied);
  return { stands, one, question, ask, give, list, forCard, set, takeBack, look };
}
