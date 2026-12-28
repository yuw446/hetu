// What people may do on one board of its owner's, when it's shared live to work on together: a line for the people they invited, one for visitors, and one
// for each person that has their own. The words and levels are in desk/agents/user-levels.js, the window is desk/agents/board-users.js. The gate that
// every step of a friend goes through asks ofPerson each time. What such a step may ever be is the gate's to say: no level allows more than that.
//
// - A person's own line counts first, then "People I invited" for whom the owner let in themselves, then "Visitors". Without any of them a person only looks.
// - Someone who came without an address that was proven (by a link with a key) only looks.
// - A line for someone without an account is kept in memory only, for the show it's for. No address of theirs is stored.
// - A line belongs to the invitation it was made under. Cut off and invited again, a person starts without one.
// - A person's own AI gets what their own line says of it, never what a group has, and never more than Suggest, or more than they may do.
// - A copy of a board starts without lines. No tool reads or sets one. The desk's page does, with a fresh check each time it allows more.
import crypto from 'node:crypto';
import {
  LEVELS_PEOPLE,
  MAY_PEOPLE,
  PEOPLE,
  PERSON,
  RANK_AI,
  VISITORS,
  levelOfPeople,
  mayOfPeople,
} from '../../desk/agents/user-levels.js';
import { SYSTEM } from '../../desk/cards/system-rules.js';
import { EMAIL } from '../people/sharing.js';
import { NO_TRAIL } from '../system/trail.js';

const KEYS = Object.keys(MAY_PEOPLE),
  FEW = 40, // lines in memory on one board
  DAY = 24 * 60 * 60 * 1000; // a line in memory is forgotten after this, if no show ended before
const low = (x) => String(x ?? '').trim().toLowerCase(); // prettier-ignore
const NONE = { may: mayOfPeople(null), ai: 'no', by: '' };
const allows = (line) => !!line && (KEYS.some((k) => mayOfPeople(line)[k] === 'yes') || (line.ai || 'no') !== 'no');
const lesser = (a, b) => (RANK_AI.indexOf(a) < RANK_AI.indexOf(b) ? a : b);

/** sharing: who was let in (people/sharing.js). told(email): something changed for their open pages. */
export function makeBoardPeople({ db, desk, sharing, trail = NO_TRAIL, told = () => {}, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_board_people (email TEXT NOT NULL, board TEXT NOT NULL, who TEXT NOT NULL, level TEXT NOT NULL, may TEXT NOT NULL,
    ai TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board, who))`);
  const q = {
    of: db.prepare('SELECT * FROM desk_board_people WHERE email = ? AND board = ? ORDER BY at'),
    all: db.prepare('SELECT * FROM desk_board_people WHERE email = ? ORDER BY at'),
    put: db.prepare('INSERT OR REPLACE INTO desk_board_people VALUES (?, ?, ?, ?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_board_people WHERE email = ? AND board = ? AND who = ?'),
    whose: db.prepare('SELECT email, board FROM desk_board_people WHERE who = ?'),
    forget: db.prepare('DELETE FROM desk_board_people WHERE who = ?'),
  };
  const brief = new Map(), // 'email board' → { who: line }, for people without an account
    hears = [];
  const read = (r) => ({
    who: r.who,
    at: r.at,
    ai: r.ai,
    ...(r.level ? { level: r.level } : { may: JSON.parse(r.may) }),
  });
  const keyOf = (e, board) => `${e} ${board}`,
    briefOf = (e, board) => {
      const all = brief.get(keyOf(e, board));
      if (!all) return [];
      for (const [who, l] of all) if (l.at < now() - DAY) all.delete(who);
      return [...all.values()];
    };
  /** The lines that count on a board. since: whom the owner let in, and when. */
  const linesOf = (e, board, since) => [
    ...q.of
      .all(e, String(board))
      .map(read)
      .filter((l) => !l.who.startsWith(PERSON) || since.get(l.who.slice(PERSON.length)) <= l.at),
    ...briefOf(e, board).filter((l) => !since.has(l.who.slice(PERSON.length))),
  ];
  const said = (e, address, board) => {
    for (const fn of hears)
      try {
        fn(e, address, board);
      } catch (err) {
        console.error('a level that went down:', String(err?.message || err)); // it counts already, and the others still hear
      }
  };

  // ---------- what counts ----------
  /** What this one may do, and whose line says so. who: a group or a person's. skip: as if they had no line of their own. */
  function verdict(lines, who, since, skip = false) {
    const line = (w) => lines.find((l) => l.who === w),
      known = who === PEOPLE || since.has(who.slice(PERSON.length)),
      own = skip ? null : line(who),
      is = own || (who !== PEOPLE && known && line(PEOPLE)) || (who !== VISITORS && line(VISITORS));
    if (!is) return NONE;
    const may = mayOfPeople(is),
      most = own && known && who !== PEOPLE ? own.ai || 'no' : 'no';
    return { may, ai: KEYS.some((k) => may[k] === 'yes') ? most : lesser(most, 'look'), by: is.who };
  }
  /** What a person may do now: { use, notes, change, add } as true or false, and ai as no, look or suggest. address: what they proved is theirs, or ''. */
  function ofPerson(email, board, { address = '' } = {}) {
    const a = low(address),
      since = sharing.letIn(),
      fine = EMAIL.test(a) && !sharing.blocked(a) && !sharing.isOwner(a) && board !== SYSTEM,
      { may, ai } = fine ? verdict(linesOf(low(email), board, since), PERSON + a, since) : NONE;
    return { ...Object.fromEntries(KEYS.map((k) => [k, may[k] === 'yes'])), ai };
  }
  /** Changes with what any of these may do there, so that a check for a show counts for what its window said. */
  const stamp = (email, board, addresses = []) =>
    crypto
      .createHash('sha256')
      .update(
        JSON.stringify(
          [...new Set(addresses.map(low))]
            .sort()
            .map((a) => [a, Object.values(ofPerson(email, board, { address: a }))]),
        ),
      )
      .digest('base64url')
      .slice(0, 22);

  // ---------- for the desk ----------
  const takes = (who) => who === PEOPLE || who === VISITORS || String(who).startsWith(PERSON);
  const whoIn = (who) => (String(who).startsWith(PERSON) ? PERSON + low(String(who).slice(PERSON.length)) : who);
  function valid(e, board, who) {
    if (board === SYSTEM || !desk.list(e).some((b) => b.id === board)) return false;
    if (!who.startsWith(PERSON)) return who === PEOPLE || who === VISITORS;
    const a = who.slice(PERSON.length);
    return EMAIL.test(a) && !sharing.blocked(a) && !sharing.isOwner(a);
  }
  /** A line as the page sends it: { level } or { may }, with ai for a person, or null for none. undefined when it's neither. */
  function lineIn(b, was) {
    if (b?.level === null) return null;
    const ai = b?.ai ?? was?.ai ?? 'no';
    if (!RANK_AI.includes(ai)) return undefined;
    if (typeof b?.level === 'string') return Object.hasOwn(LEVELS_PEOPLE, b.level) ? { level: b.level, ai } : undefined;
    if (!b?.may || typeof b.may !== 'object' || KEYS.some((k) => !['no', 'yes'].includes(b.may[k]))) return undefined;
    const may = mayOfPeople({ may: b.may }),
      level = levelOfPeople(may);
    return level ? { level, ai } : { may, ai };
  }
  /** What a change comes to: the line there was and the new one, and what counts before and after. null when it's no change that can be made. */
  function weigh(email, b) {
    const e = low(email),
      who = whoIn(b?.who),
      board = String(b?.board),
      since = sharing.letIn(),
      lines = linesOf(e, board, since),
      was = lines.find((l) => l.who === who) || null;
    let line = lineIn(b, was);
    if (line && (!who.startsWith(PERSON) || !since.has(who.slice(PERSON.length)))) {
      if (b.ai && b.ai !== 'no') return null; // only one person with an account can have an AI here
      line = { ...line, ai: 'no' };
    }
    if (line === undefined) return null;
    if (line && !KEYS.some((k) => mayOfPeople(line)[k] === 'yes')) line = { ...line, ai: lesser(line.ai, 'look') }; // so that a level given later doesn't bring more for the AI
    const next = [...lines.filter((l) => l.who !== who), ...(line ? [{ who, ...line }] : [])],
      before = verdict(lines, who, since),
      after = verdict(next, who, since);
    // A yes of its own lasts when the group's goes, so it's more than one that's only the group's.
    const held = line ? mayOfPeople(was) : before.may,
      heldAi = line ? was?.ai || 'no' : before.ai,
      gets = line ? mayOfPeople(line) : after.may,
      getsAi = line ? line.ai : after.ai;
    return {
      ...{ e, who, board, since, was, line },
      more:
        KEYS.some((k) => gets[k] === 'yes' && held[k] !== 'yes') || RANK_AI.indexOf(getsAi) > RANK_AI.indexOf(heldAi),
      less:
        KEYS.some((k) => before.may[k] === 'yes' && after.may[k] !== 'yes') ||
        RANK_AI.indexOf(after.ai) < RANK_AI.indexOf(before.ai),
    };
  }
  const word = (line) =>
    !line
      ? 'none'
      : `${line.level || KEYS.map((k) => `${k} ${line.may[k]}`).join(', ')}${line.ai && line.ai !== 'no' ? `, AI ${line.ai}` : ''}`;
  /** Whether this change allows more than now, and so needs a check that it's them. */
  const loosens = (email, b) => !!weigh(email, b)?.more;
  /** What the check is for: this board, this person and this very line. As a hash, since it goes into an address. */
  const ofCheck = (b) =>
    crypto
      .createHash('sha256')
      .update(JSON.stringify([b?.board, whoIn(b?.who), b?.level ?? null, KEYS.map((k) => b?.may?.[k]), b?.ai ?? null]))
      .digest('base64url')
      .slice(0, 22);
  const lasts = (who, since) => !who.startsWith(PERSON) || since.has(who.slice(PERSON.length));
  function keep(e, board, who, line, since) {
    const k = keyOf(e, board);
    brief.get(k)?.delete(who);
    if (!line) q.drop.run(e, board, who);
    else if (lasts(who, since))
      q.put.run(e, board, who, line.level || '', line.may ? JSON.stringify(line.may) : '{}', line.ai || 'no', now());
    else {
      if (!brief.has(k)) brief.set(k, new Map());
      brief.get(k).set(who, { who, at: now(), ...line });
    }
  }
  /** Whose it is for the trail: no address of someone without an account. */
  const whose = (who, since) => (lasts(who, since) ? who : 'a guest');
  /** { board, who: 'people', 'visitors' or 'p:<address>', level or may, ai }. level null takes the line away. */
  function set(email, b, checked = {}) {
    if (!valid(low(email), b?.board, whoIn(b?.who)))
      return { status: 409, error: 'This board or this person isn’t here any more.' };
    const w = weigh(email, b);
    if (!w) return { status: 400, error: 'That isn’t a level.' };
    const { e, who, board, since, was, line } = w;
    if (line && !lasts(who, since) && !was && briefOf(e, board).length >= FEW)
      return { status: 409, error: `Only ${FEW} people without an account can have a level of their own.` };
    const entry = { do: 'board-people', who: e, board, whose: whose(who, since), was: word(was), is: word(line) };
    if (w.more) trail.act({ ...entry, ...checked }, 'grant');
    else trail.tell(entry, 'grant');
    keep(e, board, who, line, since);
    if (w.less) said(e, who.startsWith(PERSON) ? who.slice(PERSON.length) : '', board);
    told(e);
    return { status: 200 };
  }
  /** The people of a board as the window shows them: { groups, persons }, each { who, line, may, ai, by }. */
  function state(email, board) {
    const e = low(email),
      since = sharing.letIn(),
      lines = linesOf(e, board, since),
      one = (who) => {
        const l = lines.find((x) => x.who === who);
        return {
          who,
          line: l ? { ...(l.level ? { level: l.level } : { may: l.may }), at: l.at } : null,
          ...verdict(lines, who, since),
          account: lasts(who, since),
        };
      };
    return {
      groups: [PEOPLE, VISITORS].map(one),
      persons: [...new Set([...[...since.keys()].sort().map((a) => PERSON + a), ...lines.map((l) => l.who)])]
        .filter((w) => w.startsWith(PERSON))
        .map(one),
    };
  }

  // ---------- what ends ----------
  /** A line that allows something goes, or down to Look where a group's would count in its place. */
  function lower(e, board, who, why, since = sharing.letIn()) {
    const lines = linesOf(e, board, since),
      line = lines.find((l) => l.who === who);
    if (!allows(line)) return;
    const under = verdict(lines, who, since, true),
      next = KEYS.some((k) => under.may[k] === 'yes') ? { level: 'look', ai: 'no' } : null;
    keep(e, board, who, next, since);
    trail.tell(
      { do: 'board-people', who: e, board, whose: whose(who, since), was: word(line), is: word(next), why },
      'grant',
    );
    said(e, who.startsWith(PERSON) ? who.slice(PERSON.length) : '', board);
    told(e);
  }
  const boardsOf = (e) => [
    ...new Set([
      ...q.all.all(e).map((r) => r.board),
      ...[...brief.keys()].filter((k) => k.startsWith(`${e} `)).map((k) => k.slice(e.length + 1)),
    ]),
  ];
  /** Each line that allows something, for the list of what's allowed: [{ board, name, who, at }]. */
  function beyond(email) {
    const e = low(email),
      since = sharing.letIn(),
      names = new Map(desk.list(e).map((b) => [b.id, b.name]));
    return boardsOf(e)
      .filter((b) => names.has(b))
      .flatMap((board) =>
        linesOf(e, board, since)
          .filter(allows)
          .map(({ who, at }) => ({ board, name: names.get(board), who, at })),
      );
  }
  const takeBack = (email, board, who) => lower(low(email), board, who, 'person');
  /** Everything was stopped: nobody does more than look. The groups' first, so that a person's own line can go with them. */
  function endAll(email) {
    const e = low(email),
      since = sharing.letIn(),
      turn = (who) => (who === VISITORS ? 0 : who === PEOPLE ? 1 : 2);
    for (const board of boardsOf(e))
      for (const { who } of linesOf(e, board, since).sort((a, b) => turn(a.who) - turn(b.who)))
        lower(e, board, who, 'stopped', since);
  }
  /** A show ended, and with it the levels of those without an account. */
  const ended = (email, board) => void brief.delete(keyOf(low(email), board));
  /** Someone was cut off: every line of theirs goes, on everybody's boards. */
  function forget(address) {
    const who = PERSON + low(address);
    const had = q.whose.all(who);
    q.forget.run(who);
    for (const { email, board } of had) said(email, low(address), board);
    for (const [k, all] of brief)
      if (all.delete(who)) {
        const [e, board] = k.split(' ');
        said(e, low(address), board);
      }
  }
  return {
    ...{ ofPerson, stamp, takes, set, loosens, ofCheck, state, beyond, takeBack, endAll, ended, forget },
    /** fn(email, address, board): someone may do less now. address '' when it was a group's line. */
    onLower: (fn) => void hears.push(fn),
  };
}
