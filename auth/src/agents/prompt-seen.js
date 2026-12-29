// Which prompts a Work chat's Claude Code has read, as they were then, so that it hears when one is different by now: Fran may have written in it, or another agent.
// It goes on from the prompt as it is, and what changed isn't written over.
//
// - What it has read is what card_read gave it, what came with a message, and what Fran applied of its own suggestions.
// - Of the chat's own card it gets the prompt before and the one now. Of any other card only that it changed, to read it again if it still may.
// - What changed on the chat's own card is kept with the message it went along with, for Fran to see there (desk/agents/prompt-changed.js).
// - Both go with the chat, and as old as a chat gets. Those of a card that was deleted go within a day or so, as its prompt does (ai.js).
import { withBoards } from './board-chat.js';
import { withoutKeys } from './clean.js';

const KEPT = 30 * 86_400_000,
  LONG = 20_000; // characters of a prompt that go along with a message

/** promptOf(email, card): the prompt of a Semantic or a Picture card, or ''. passages(was, edits): the prompt with those made, or throws. */
export function makePromptSeen({ db, desk, promptOf, passages, now }) {
  // chat: the card, or the board's own, whose chat it is.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_prompt_seen (email TEXT NOT NULL, chat TEXT NOT NULL, card TEXT NOT NULL, prompt TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, chat, card));
    CREATE TABLE IF NOT EXISTS desk_prompt_changed (email TEXT NOT NULL, wish TEXT NOT NULL, chat TEXT NOT NULL, was TEXT NOT NULL, now TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, wish));`);
  const q = {
    put: db.prepare('INSERT OR REPLACE INTO desk_prompt_seen (email, chat, card, prompt, at) VALUES (?, ?, ?, ?, ?)'),
    one: db.prepare('SELECT prompt FROM desk_prompt_seen WHERE email = ? AND chat = ? AND card = ?'),
    of: db.prepare('SELECT card, prompt FROM desk_prompt_seen WHERE email = ? AND chat = ? AND card != ?'),
    changed: db.prepare(
      'INSERT OR IGNORE INTO desk_prompt_changed (email, wish, chat, was, now, at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    list: db.prepare('SELECT wish, was, now FROM desk_prompt_changed WHERE email = ?'),
    clear: ['desk_prompt_seen', 'desk_prompt_changed'].map((t) =>
      db.prepare(`DELETE FROM ${t} WHERE email = ? AND chat = ?`),
    ),
    kept: db.prepare(
      'SELECT email, chat, card FROM desk_prompt_seen UNION SELECT email, chat, chat FROM desk_prompt_changed',
    ),
    drop: db.prepare('DELETE FROM desk_prompt_seen WHERE email = ? AND chat = ? AND card = ?'),
    old: ['desk_prompt_seen', 'desk_prompt_changed'].map((t) => db.prepare(`DELETE FROM ${t} WHERE at < ?`)),
  };
  const asks = (p) => ['ai', 'paint'].includes(p?.app);
  const read = (e, chat, card) => q.put.run(e, chat, card, promptOf(e, card), now());

  /** What goes along with a message, for the chat of the card at { p }. wish: the message. fresh: that conversation begins with it. may(card): whether the agent may still read that one. */
  function data(e, at, wish, fresh, may) {
    const others = q.of
      .all(e, at.p.id, at.p.id)
      .filter((x) => x.prompt !== promptOf(e, x.card) && may(x.card))
      .map((x) => x.card);
    const out = others.length
      ? {
          prompts_changed_on: others.slice(0, 20),
          about_those:
            'The prompts of these cards changed since you read them. Read a card again before you change its prompt.',
        }
      : {};
    if (at.board || !asks(at.p)) return out;
    const had = q.one.get(e, at.p.id, at.p.id)?.prompt,
      is = promptOf(e, at.p.id),
      changed = had !== undefined && had !== is;
    if (changed) q.changed.run(e, wish, at.p.id, had, is, now());
    if (is.length > LONG) return { ...out, prompt: 'It’s long: card_read gives it.' };
    read(e, at.p.id, at.p.id);
    return {
      ...out,
      ...(fresh || changed || had === undefined ? { prompt: withoutKeys(is) } : {}),
      ...(changed
        ? {
            prompt_before: withoutKeys(had).slice(0, LONG),
            about_the_prompt:
              'It changed since you last had it: Fran wrote in it, or another agent did. Go on from prompt, as it is now, and keep what changed unless Fran asks for something else.',
          }
        : {}),
    };
  }
  /** Fran applied steps of its own: what it had read, with those made. What Fran wrote meanwhile isn't in there, so it still hears of that. */
  function applied(e, chat, steps) {
    for (const { tool, args } of steps) {
      if (tool !== 'board_set_card' || (args.prompt ?? args.prompt_edits) === undefined) continue;
      const had = q.one.get(e, chat, args.card)?.prompt;
      try {
        if (typeof args.prompt === 'string') q.put.run(e, chat, args.card, args.prompt.trim(), now());
        else if (had !== undefined) q.put.run(e, chat, args.card, passages(had, args.prompt_edits), now());
      } catch {} // the passage came with what Fran wrote: it hears of all of it
    }
  }
  function tidy() {
    q.old.forEach((s) => s.run(now() - KEPT));
    const there = new Map(); // email → the cards and boards there are, with those that went less than a day ago
    for (const { email: e, chat, card } of q.kept.all()) {
      if (!there.has(e)) there.set(e, withBoards(desk, e, desk.near(e)));
      if (!there.get(e).has(chat)) q.clear.forEach((s) => s.run(e, chat));
      else if (!there.get(e).has(card)) q.drop.run(e, chat, card);
    }
  }
  return {
    read,
    data,
    applied,
    /** For the owner's page: { a message: { was, now } }. */
    list: (e) => Object.fromEntries(q.list.all(e).map(({ wish, ...x }) => [wish, { ...x }])),
    cleared: (e, chat) => q.clear.forEach((s) => s.run(e, chat)),
    tidy,
  };
}
