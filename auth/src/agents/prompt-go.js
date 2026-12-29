// "Apply and make": one press of Fran's that applies a new prompt an agent suggested, and lets that card run (board-offers.js). The page then presses the card's own Make.
//
// - A card that an agent changed waits for Start on the board (wait). This press stands for that Start, for this one card, since Fran has the whole
//   new prompt on the screen, and nothing else of the card changes with it.
// - So it's only there for a suggestion that is one new prompt and no more, and for a card that would run without it: one that doesn't wait yet, or
//   waits only because such a prompt was applied before, with everything else about the card and all the cords that lead to it, from however far, as they were then.
import crypto from 'node:crypto';
import { sense } from '../boards/locks.js';

const KINDS = { paint: 'make', ai: 'run' },
  ONLY = ['card', 'prompt', 'prompt_edits'];

/** desk: as in server.js. */
export function makePromptGo({ db, desk, now }) {
  // is: the card without its prompt, as it was when a prompt alone made it wait.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_prompt_waits (email TEXT NOT NULL, card TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card))',
  );
  const q = {
    get: db.prepare('SELECT state FROM desk_prompt_waits WHERE email = ? AND card = ?'),
    put: db.prepare('INSERT OR REPLACE INTO desk_prompt_waits (email, card, state, at) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_prompt_waits WHERE email = ? AND card = ?'),
    old: db.prepare('DELETE FROM desk_prompt_waits WHERE at < ?'),
  };
  const layoutOf = (e, board) => desk.look(e).find((b) => b.id === board)?.layout;
  /** A card, and every cord that leads to it, also from further up: an agent that plugs one in there makes the card wait as well (setOff). Its title follows its prompt. */
  function stateOf(layout, p) {
    const { wait, title, ...rest } = p,
      way = new Set([p.id]);
    for (const id of way) for (const c of layout.cables) if (c.to === id) way.add(c.from);
    const cords = layout.cables.filter((c) => way.has(c.to)).map((c) => JSON.stringify(Object.entries(c).sort()));
    return crypto
      .createHash('sha256')
      .update(JSON.stringify([sense(rest), cords.sort()]))
      .digest('hex');
  }
  /** The card that a suggestion gives a new prompt and nothing else, as { p, state, free }, or null. free: it would run but for this. */
  function only(e, r) {
    const steps = JSON.parse(r.steps),
      { tool, args } = steps[0] ?? {};
    if (steps.length !== 1 || r.after || r.settings || tool !== 'board_set_card') return null;
    if (Object.keys(args).some((k) => !ONLY.includes(k))) return null;
    const layout = layoutOf(e, r.board),
      p = layout?.panes.find((x) => x.id === args.card);
    if (!p || !Object.hasOwn(KINDS, p.app)) return null;
    const state = stateOf(layout, p);
    return { p, state, free: !p.wait || q.get.get(e, p.id)?.state === state };
  }
  /** What the press would do: 'make' or 'run', or nothing when it isn't there. */
  function can(e, r) {
    const x = only(e, r);
    return x?.free && !x.p.frozen && !x.p.pinned ? { go: KINDS[x.p.app] } : {};
  }
  /** Before one is applied. Answers done(go), for once it is: go lets the card run, and says why it can't, or ''. */
  function before(e, r) {
    const x = only(e, r);
    return (go) => {
      if (!go) {
        if (x?.free) q.put.run(e, x.p.id, x.state, now());
        return '';
      }
      const got = desk.change(e, r.board, (layout) => {
        delete layout.panes.find((p) => p.id === x.p.id).wait;
      });
      q.drop.run(e, x.p.id);
      return got.status === 200 ? '' : got.error;
    };
  }
  return { can, before, tidy: () => q.old.run(now() - 30 * 86_400_000) };
}
