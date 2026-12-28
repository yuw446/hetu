// Which of the owner's computers, and which Claude model, answers in the Work chats: as chosen under a chat's field (desk/agents/talk-who.js). Without a
// choice it's whichever computer can (agentFor in ../system/clients.js).
//
// - A choice is for one chat, or for all of them. It's between the Claude Codes that are switched on at the owner's own computers, and nothing else.
// - What was chosen is kept to: a message waits for that computer, and doesn't go to another. A part that isn't offered anywhere any more, since it was
//   switched off or its computer removed, doesn't count, so no chat waits for what can't come.
// - Only the desk's page sets it, for the owner. No agent has a tool that reads or changes it.

const ANY = { computer: '', model: '' };

export function makePicks({ db, clients, now = Date.now }) {
  // card: '' for all chats.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_agent_picks (email TEXT NOT NULL, card TEXT NOT NULL, computer TEXT NOT NULL, model TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (email, card))`);
  const q = {
    of: db.prepare('SELECT computer, model FROM desk_agent_picks WHERE email = ? AND card = ?'),
    all: db.prepare("SELECT card, computer, model FROM desk_agent_picks WHERE email = ? AND card != ''"),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_agent_picks (email, card, computer, model, at) VALUES (?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_agent_picks WHERE email = ? AND card = ?'),
    clear: db.prepare('DELETE FROM desk_agent_picks WHERE email = ?'),
  };
  const fits = (x, { computer, model }) => (!computer || x.computer === computer) && (!model || x.model === model);
  /** What counts of a choice: only what's still offered. */
  function counts(offered, p) {
    if (!p) return ANY;
    const computer = offered.some((x) => x.computer === p.computer) ? p.computer : '',
      model = offered.some((x) => fits(x, { computer, model: p.model })) ? p.model : '';
    return { computer, model };
  }
  const usual = (e) => q.of.get(e, ''),
    chosen = (e, card) => (card && q.of.get(e, card)) || usual(e);
  /** The one that answers in this card's chat, as agentFor in clients.js says it. liked: the computer that has its conversation. No card: a new chat. */
  const agentFor = (e, card = '', liked = '') => clients.agentFor(e, liked, counts(clients.agents(e), chosen(e, card)));
  /** The owner chose: { card, computer, model }, '' for any, or with all, for every chat. Answers what's wrong, or ''. */
  function pick(e, { card, computer = '', model = '', all = false }) {
    if (typeof computer !== 'string' || typeof model !== 'string') return 'Choose one of your computers.';
    if ((computer || model) && !clients.agents(e).some((x) => fits(x, { computer, model })))
      return 'Claude Code isn’t switched on for that any more. Choose again.';
    if (all) {
      q.clear.run(e);
      if (computer || model) q.put.run(e, '', computer, model, now());
      return '';
    }
    const u = usual(e) || ANY;
    if (u.computer === computer && u.model === model) q.drop.run(e, card);
    else q.put.run(e, card, computer, model, now());
    return '';
  }
  /** For the desk: { who: [{ computer, name, model, called, on, needs }], all: the choice for every chat, own: { card: its own }, lost: [the chats, '' for every chat, where what was chosen isn't offered any more] }. */
  function list(e) {
    const who = clients.agents(e),
      gone = (p) => {
        const now = counts(who, p);
        return !!p && (now.computer !== p.computer || now.model !== p.model);
      };
    return {
      who: who.map(({ id: _, ...x }) => x),
      all: counts(who, usual(e)),
      own: Object.fromEntries(q.all.all(e).map(({ card, ...p }) => [card, counts(who, p)])),
      lost: [gone(usual(e)) && '', ...q.all.all(e).map((p) => gone(p) && p.card)].filter((x) => x !== false),
    };
  }
  /** Forget the choices for cards that are gone. there(card): whether it's still on a board. */
  function tidy(e, there) {
    for (const { card } of q.all.all(e)) if (!there(card)) q.drop.run(e, card);
  }
  /** What an open page compares: it changes as one of them comes, goes or lacks something. */
  const mark = (e) =>
    clients
      .agents(e)
      .map((x) => `${x.id}${x.on ? '+' : `-${x.needs}`}`)
      .sort()
      .join();
  return { agentFor, pick, list, tidy, mark };
}
