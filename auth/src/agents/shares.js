// Work that a board's Claude Code (board-chat.js) hands to several cards of its board at once. It makes a list, 2 to 4 cards with the part of each, and nothing
// begins until the owner has read all of it, with how many runs it takes, and pressed Start.
//
// - Start carries a stamp of what was read. If a card was renamed, changed, closed or went since, nothing begins, and the list shows as it is now.
// - Each card then gets one run in its own chat (agent.js, by agent-duty.js). The owner's own message goes along, and beside it the part, as the
//   agent's words. That run works on its card alone: it moves nowhere, changes no board and hands out nothing, and its change waits for Use it.
// - Once all are over there's one more run in the board's chat, which hears what came of them. So a list takes as many runs as it has cards, and one.
//   That last run may make another list, which waits for Start again: at most STARTS for one message of the owner's, within a day.
// - What was read on the way goes along both ways: the cards, so that closing one ends what heard of it, and whether text from outside Hetu was among it.
// - It ends as a whole: by Stop on the list, when everything is stopped, when the message it's for is taken off, when a card that it's about is
//   closed, when its computer goes, and after a day.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { WAY } from './agent-duty.js';
import { chatOf } from './board-chat.js';
import { lined, sentences, shown } from './board-lines.js';
import { MAX_FOUND } from './handed.js';
import { makeNamed } from './named.js';

const DAY = 86_400_000,
  KEPT = 9 * DAY, // longer than the changes wait that say they belong together
  FEWEST = 2,
  MOST = 4,
  STARTS = 3,
  WHY = 600,
  NOTE = 160,
  ANSWER = 4000;
const CHANGED = 'Something on the board changed since, so nothing was started. Look at the list again.',
  CUT = 'Hetu started anew meanwhile.';
const oneLine = (v) => sentences(typeof v === 'string' ? v.replace(/\s+/g, ' ') : '', NOTE);
const hash = (v) => crypto.createHash('sha256').update(v).digest('hex').slice(0, 32);
const AFTER = ['done', 'failed', 'stopped'];

/** talks, made, clients: as in agent.js. near: neighbours.js. work, endRun, takeBack: agent-duty.js. runs(email): those under way. No: the error whose words the AI gets. told(email): something changed for an open page. together: together.js, which hears when a list is over. */
export function makeShares({
  db,
  talks,
  made,
  near,
  clients,
  work,
  endRun,
  takeBack,
  halted = () => 0,
  trail = NO_TRAIL,
  told,
  together = null,
  No,
  now = Date.now,
}) {
  // state: waits, on, after (the run in the board's chat), done, stopped, cancelled. root: the owner's message it's for. parts: [{ card, note, part, state, why, words, wish, looked, offer, version }], offer being the change to its code that its run left, and version the one it was made to. back: the message of that last run.
  // wary: text from outside Hetu was read for it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_shares (email TEXT NOT NULL, id TEXT NOT NULL, board TEXT NOT NULL, root TEXT NOT NULL, said TEXT NOT NULL, computer TEXT NOT NULL, why TEXT NOT NULL,
      parts TEXT NOT NULL, looked TEXT NOT NULL, wary INTEGER NOT NULL, state TEXT NOT NULL, back TEXT NOT NULL DEFAULT '', began INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (email, id));
    -- When runs of Claude Code began, for a day, so that the owner can see how many there were.
    CREATE TABLE IF NOT EXISTS desk_agent_began (email TEXT NOT NULL, at INTEGER NOT NULL);`);
  // named: what its runs may read of other boards, which the owner sees in the list: [{ what, id }] (elsewhere.js). far: the boards that were read for it (heard.js).
  for (const name of ['named', 'far'])
    if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_shares') WHERE name = ?").get(name))
      db.exec(`ALTER TABLE desk_shares ADD COLUMN ${name} TEXT NOT NULL DEFAULT '[]'`);
  const { boardName, open, say } = makeNamed({ talks, made });
  const q = {
    add: db.prepare(
      "INSERT INTO desk_shares (email, id, board, root, said, computer, why, parts, looked, wary, named, far, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waits', ?)",
    ),
    get: db.prepare('SELECT * FROM desk_shares WHERE email = ? AND id = ?'),
    all: db.prepare('SELECT * FROM desk_shares WHERE email = ? ORDER BY at'),
    live: db.prepare("SELECT * FROM desk_shares WHERE state IN ('on', 'after') ORDER BY began"),
    keep: db.prepare(
      'UPDATE desk_shares SET parts = ?, looked = ?, wary = ?, far = ?, state = ?, back = ?, began = ? WHERE email = ? AND id = ?',
    ),
    drop: db.prepare("DELETE FROM desk_shares WHERE email = ? AND board = ? AND state = 'waits'"),
    old: db.prepare("DELETE FROM desk_shares WHERE at < ? AND state NOT IN ('on', 'after')"),
    began: db.prepare('INSERT INTO desk_agent_began (email, at) VALUES (?, ?)'),
    runs: db.prepare('SELECT count(*) AS n FROM desk_agent_began WHERE email = ? AND at > ?'),
    oldRuns: db.prepare('DELETE FROM desk_agent_began WHERE at < ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    read = (r) =>
      r && {
        ...r,
        why: lined(r.why),
        parts: JSON.parse(r.parts).map((p) => ({
          ...p,
          part: lined(p.part),
          ...(p.words ? { words: lined(p.words) } : {}),
        })),
        looked: JSON.parse(r.looked),
        named: JSON.parse(r.named),
        far: JSON.parse(r.far),
      },
    keep = (s) =>
      q.keep.run(
        JSON.stringify(s.parts),
        JSON.stringify(s.looked),
        s.wary ? 1 : 0,
        JSON.stringify(s.far),
        s.state,
        s.back,
        s.began,
        s.email,
        s.id,
      ),
    all = (e) => q.all.all(e).map(read),
    get = (e, id) => read(q.get.get(e, id)),
    running = (s) => s.state === 'on' || s.state === 'after';
  const nameOf = (e, at) => shown(at.p.name || at.p.title || made.get(e, at.p.made)?.name || 'A card', 80);
  // Runs that a restart cut off: their messages go, and aren't taken up as if the owner had just written them.
  for (const s of q.live.all().map(read)) {
    for (const p of s.parts)
      if (p.state === 'on') {
        takeBack(s.email, p.wish);
        Object.assign(p, { state: 'failed', why: CUT });
      }
    if (s.back) {
      takeBack(s.email, s.back);
      s.state = 'done';
      s.back = '';
    }
    keep(s);
  }

  // ---------- the list, from the agent ----------
  /** A card that can have a part: { p, b }, or the agent hears why not. */
  function takes(e, at, id) {
    const to = near.one(e, at, id);
    if (!to?.p.made)
      throw new No(
        `Card ${id} has no code of its own, so there’s nothing to do in its chat. Say in your answer what Fran can set on it.`,
      );
    if (near.isNew(e, to)) throw new No(`Card ${id} is new and still empty. Its own chat makes it.`);
    return to;
  }
  /** a run r in the chat of the board at { p, b } gives { give: [{ card, note: what the part is about in a line for the owner, part }], why }. looked: the cards it has read. wary, named, far: as above. */
  function suggest(r, at, a, looked, wary, { named = [], far = [] } = {}) {
    const e = r.email;
    if (!at.board) throw new No('Only the chat of the board can hand work to several cards.');
    if (at.spot) throw new No('Leave a plan instead: card_suggest with only plan. Fran takes it to the board’s chat.');
    if (Object.keys(a).some((k) => !['give', 'why'].includes(k)))
      throw new No('To hand work out, pass only give and why. Other changes go in a call of their own.');
    if (!Array.isArray(a.give) || a.give.length < FEWEST || a.give.length > MOST)
      throw new No(`give is a list of ${FEWEST} to ${MOST} cards, each { card, part }. For one card, use move_to.`);
    if (a.give.some((x) => typeof x?.part !== 'string' || !shown(x.part, 9)))
      throw new No('Each card needs its part: what to do there, in a few plain sentences.');
    if (a.give.some((x) => x.part.length > MAX_FOUND)) throw new No(`A part has ${MAX_FOUND} characters at most.`);
    const cards = a.give.map((x) => takes(e, at, x.card)),
      codes = cards.map((c) => c.p.made);
    if (new Set(codes).size < codes.length)
      throw new No('Two of them are the same card, or copies of it with the same code. Give that work to one of them.');
    const before = all(e);
    if (before.some((s) => s.board === at.b.id && running(s) && s.back !== r.wish))
      throw new No('What was handed out on this board before is still under way.', 409);
    const from = before.find((s) => s.back === r.wish),
      root = from?.root || r.wish,
      asked = talks.said(e, chatOf(at.b.id)).find((m) => m.id === root);
    if (!asked || now() - asked.at > DAY) throw new No('Fran’s message for this is gone or too old. Ask Fran first.');
    if (before.filter((s) => s.root === root && s.began).length >= STARTS)
      throw new No(`Work was handed out ${STARTS} times for this message. Say in your answer what’s left.`);
    q.drop.run(e, at.b.id);
    const id = crypto.randomBytes(12).toString('hex');
    trail.act({ do: 'agent-shares', who: e, board: at.b.id, id, n: cards.length });
    q.add.run(
      e,
      id,
      at.b.id,
      root,
      asked.text,
      r.computer,
      sentences(a.why, WHY),
      JSON.stringify(
        cards.map((c, i) => ({
          card: c.p.id,
          note: oneLine(a.give[i].note),
          part: sentences(a.give[i].part, MAX_FOUND),
          state: 'waits',
        })),
      ),
      JSON.stringify([...new Set(looked)].slice(0, 40)),
      wary ? 1 : 0,
      JSON.stringify(named),
      JSON.stringify(far),
      now(),
    );
    told(e);
    return cards.length;
  }

  // ---------- for the desk ----------
  const boardAt = (e, s) => talks.at(e, chatOf(s.board));
  /** The cards of a list as they are now: [{ at, name }], or null when one of them, or one that was read for it, is closed or gone. */
  function cardsOf(e, s) {
    const board = boardAt(e, s);
    if (!board || talks.closedAny(e, [...s.looked, ...s.parts.map((p) => p.card)])) return null;
    const cards = s.parts.map((p) => {
      const at = talks.at(e, p.card);
      return at?.b.id === s.board && at.p.made ? { at, name: nameOf(e, at) } : null;
    });
    return cards.every(Boolean) ? cards : null;
  }
  const rooted = (e, s) => talks.said(e, chatOf(s.board)).some((m) => m.id === s.root);
  /** Whether a list that waits can be started: a stamp of all that's shown, or ''. */
  function stampOf(e, s) {
    const cards = cardsOf(e, s);
    return cards && now() - s.at <= DAY && rooted(e, s) && clients.has(e, s.computer)
      ? hash(
          JSON.stringify([
            s.id,
            s.said,
            s.why,
            say(e, s.named, s.board),
            s.parts.map((p, i) => [
              p.card,
              cards[i].name,
              p.part,
              p.note || '',
              made.get(e, cards[i].at.p.made)?.version,
            ]),
          ]),
        )
      : '';
  }
  /** What the desk shows, the newest of each board: { id, card: that chat, state, why, parts: [{ card, name, note, part, state, why }], wary: as above, from: the boards it read from, may: what its runs may read elsewhere, runs, today, stamp }. */
  function list(email) {
    const e = lower(email),
      newest = new Map(
        all(e)
          .filter((s) => s.state !== 'cancelled' && (running(s) || now() - Math.max(s.at, s.began) <= DAY))
          .map((s) => [s.board, s]),
      );
    return [...newest.values()].flatMap((s) => {
      if (!boardAt(e, s)) return [];
      const stamp = s.state === 'waits' ? stampOf(e, s) : '';
      return [
        {
          id: s.id,
          card: chatOf(s.board),
          state: s.state,
          ...(s.why ? { why: s.why } : {}),
          parts: s.parts.map((p) => {
            const at = talks.at(e, p.card);
            return {
              card: p.card,
              name: at?.p.made ? nameOf(e, at) : 'A card that’s gone',
              ...(p.note ? { note: p.note } : {}),
              part: p.part,
              state: p.state,
              ...(p.why ? { why: p.why } : {}),
              ...(p.suggested ? { suggested: true } : {}),
            };
          }),
          ...(s.wary ? { wary: true } : {}),
          ...(s.far.length ? { from: s.far.map((x) => boardName(e, x)) } : {}),
          ...(s.named.length ? { may: say(e, s.named, s.board) } : {}),
          ...(s.state === 'waits' ? { runs: s.parts.length + 1, today: q.runs.get(e, now() - DAY).n, stamp } : {}),
        },
      ];
    });
  }
  /** The owner's press: { do: 'start', id, stamp } or { do: 'drop', id }, which cancels a list or stops all of it. */
  function answer(email, a) {
    const e = lower(email),
      s = get(e, String(a?.id ?? ''));
    if (a.do === 'drop') {
      if (!s || !['waits', 'on', 'after'].includes(s.state)) return { status: 409, error: 'It’s over already.' };
      trail.tell({ do: 'agent-shares-stopped', who: e, board: s.board, id: s.id });
      if (s.state === 'waits') {
        s.state = 'cancelled';
        keep(s);
      } else end(s, 'You stopped it.');
      told(e);
      return { status: 200 };
    }
    if (s?.state !== 'waits') return { status: 409, error: 'That doesn’t wait any more.' };
    if (halted(e)) return { status: 409, error: 'You stopped everything. Press “Let it go on” at the top first.' };
    if (!a.stamp || stampOf(e, s) !== a.stamp) {
      told(e);
      return { status: 409, error: CHANGED };
    }
    try {
      trail.act({ do: 'agent-shares-started', who: e, board: s.board, id: s.id, n: s.parts.length });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    Object.assign(s, { state: 'on', began: now() });
    keep(s);
    told(e);
    go(e);
    return { status: 200 };
  }
  /** End all of it: what's under way, and what waits in line. */
  function end(s, why) {
    const { email: e, id } = s,
      runs = [...s.parts.filter((p) => p.state === 'on').map((p) => p.wish), s.back].filter(Boolean);
    for (const p of s.parts) if (!AFTER.includes(p.state)) Object.assign(p, { state: 'stopped', why });
    s.state = 'stopped';
    keep(s);
    for (const wish of runs) endRun(e, wish);
    trail.tell({ do: 'agent-shares-over', who: e, id });
  }

  // ---------- the runs ----------
  /** Why a list that's under way can't go on, or ''. */
  function over(e, s) {
    if (halted(e)) return 'Everything was stopped.';
    if (!clients.has(e, s.computer)) return 'Its computer isn’t connected to Hetu any more.';
    if (now() - s.began > DAY) return 'It took longer than a day.';
    if (!rooted(e, s)) return 'Your message for it was taken off.';
    if (!cardsOf(e, s)) return 'A card that it was about was closed, or is gone.';
    return '';
  }
  /** What a refused start means: '' to wait on, else why it doesn't come. */
  const refused = (no) =>
    ({ halted: 'Everything was stopped.', chat: 'Its chat is full.' })[no] || (no === 'away' ? '' : WAY[no] || '');
  function part(e, s, p) {
    const no = work(e, {
      card: p.card,
      from: chatOf(s.board),
      goal: s.said,
      found: p.part,
      note: p.note,
      wish: s.root,
      looked: s.looked,
      part: 'part',
      named: open(e, s.named, s.board),
      share: { part: p.part, wary: !!s.wary, far: s.far },
      only: [p.card],
      at: (wish) => at(e, s.id, p.card, wish),
      over: (x) => came(e, s.id, p.card, x),
    });
    return no;
  }
  /** Which message its run is on, kept as it begins. */
  function at(e, id, card, wish) {
    const s = get(e, id),
      p = s?.parts.find((x) => x.card === card);
    if (!p || AFTER.includes(p.state)) return;
    Object.assign(p, wish ? { state: 'on', wish } : { state: 'waits', wish: '' });
    keep(s);
  }
  /** A card's run ended. */
  function came(e, id, card, { how, words = '', why = '', suggested, looked = [], wary, far = [] }) {
    const s = get(e, id),
      p = s?.parts.find((x) => x.card === card);
    if (!p) return;
    if (!AFTER.includes(p.state))
      Object.assign(
        p,
        how === 'done'
          ? { state: 'done', words: sentences(words, ANSWER) }
          : {
              state: how === 'stopped' ? 'stopped' : 'failed',
              why: why || (how === 'stopped' ? 'It was stopped.' : 'It ended without an answer.'),
            },
      );
    if (suggested) {
      const id = talks.at(e, card)?.p.made;
      Object.assign(p, { suggested: true, offer: made.waitsOn(e, id)?.id || '', version: made.get(e, id)?.version });
    }
    p.looked = looked.slice(0, 40);
    if (wary) s.wary = 1;
    s.far = [...new Set([...s.far, ...far])];
    keep(s);
    told(e);
  }
  /** What the run in the board's chat hears of a list: how each card's part went. What a closed card's run said is left out. */
  const results = (e, s) =>
    s.parts.map((p) => ({
      card: p.card,
      part: p.part,
      how: p.state,
      ...(p.why ? { why: p.why } : {}),
      ...(p.suggested ? { its_change: 'waits for Fran, or was answered already' } : {}),
      ...(p.words && !talks.closedAny(e, [p.card, ...(p.looked || [])]) ? { an_ai_wrote: p.words } : {}),
    }));
  function look(e, s) {
    const looked = [...new Set([...s.looked, ...s.parts.flatMap((p) => [p.card, ...(p.looked || [])])])];
    return work(e, {
      card: chatOf(s.board),
      from: chatOf(s.board),
      goal: s.said,
      found: `The work in ${s.parts.length} cards is over: ${s.parts.filter((p) => p.state === 'done').length} done.`,
      wish: s.root,
      looked: looked.filter((id) => !talks.closedAny(e, [id])),
      part: 'back',
      share: {
        results: results(e, s),
        parts: s.parts.map((p) => ({ ...p, how: p.state })),
        wary: !!s.wary,
        far: s.far,
      },
      only: [],
      at: (wish) => {
        const x = get(e, s.id);
        if (x.state === 'stopped') return;
        Object.assign(x, wish ? { state: 'after', back: wish } : { state: 'on', back: '' });
        keep(x);
      },
      over: () => {
        const x = get(e, s.id);
        if (x.state === 'after') x.state = 'done';
        keep(x);
        if (x.state === 'done') together?.over(e, x);
        told(e);
      },
    });
  }
  /** Begin what can begin now. It's asked whenever a run is over, and on every tick. */
  let going = false;
  function go(email) {
    const e = lower(email);
    if (going) return;
    going = true;
    try {
      for (const { id } of all(e).filter(running)) {
        const s = get(e, id),
          why = over(e, s);
        if (why) {
          end(s, why);
          told(e);
          continue;
        }
        if (s.state === 'after') continue;
        for (const { card } of s.parts.filter((p) => p.state === 'waits')) {
          const no = part(
              e,
              get(e, id),
              s.parts.find((p) => p.card === card),
            ),
            fails = no && refused(no);
          if (fails) came(e, id, card, { how: 'failed', why: fails });
        }
        const is = get(e, id);
        if (is.state !== 'on' || !is.parts.every((p) => AFTER.includes(p.state))) continue;
        const no = is.parts.some((p) => p.state === 'done') ? look(e, is) : 'none',
          fails = no && (no === 'none' || refused(no));
        if (fails) {
          is.state = 'done';
          keep(is);
          together?.over(e, is);
          told(e);
        }
      }
    } finally {
      going = false;
    }
  }
  /** Everything was stopped (halt.js), or Claude Code was switched off. */
  function stopAll(email, why = 'Everything was stopped.') {
    const e = lower(email);
    for (const s of all(e)) if (running(s)) end(s, why);
    for (const s of all(e)) if (s.state === 'waits') q.drop.run(e, s.board);
    told(e);
  }
  together?.knows((e) => all(e).filter((s) => s.began));
  return {
    suggest,
    list,
    answer,
    go,
    stopAll,
    began: (e) => q.began.run(lower(e), now()),
    tidy() {
      q.old.run(now() - KEPT);
      q.oldRuns.run(now() - 2 * DAY);
    },
  };
}
