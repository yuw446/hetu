// The next step that Claude Code offers at the end of an answer in a Work chat: one question, like “Shall I plug it into the Meter?”, which the owner says yes
// to with a press (desk/agents/next-step.js). The question is part of the answer, so the owner reads the very thing the press agrees to.
//
// - The press sends an ordinary message of the owner's, with fixed words and none of the agent's, as if they had typed yes. So it starts a run as any message
//   does, and what that run suggests asks as always.
// - It stands only under the last answer of a chat. A later message, from anyone, ends it.
// - None from a run that nobody asked for just now, and none once a stranger's card was read: then the question is left to the answer's own words.

const LEAST = 8,
  MOST = 300;
const plain = (s) => s.toLowerCase().replace(/\s+/g, ' ');

/** talks: as in agent.js. No: the error whose words the AI gets. */
export function makeNextSteps({ db, talks, No }) {
  // wish: the message whose answer ends with it.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_next_steps (email TEXT NOT NULL, card TEXT NOT NULL, wish TEXT NOT NULL, PRIMARY KEY (email, card));',
  );
  const q = {
    put: db.prepare('INSERT OR REPLACE INTO desk_next_steps (email, card, wish) VALUES (?, ?, ?)'),
    all: db.prepare('SELECT card, wish FROM desk_next_steps WHERE email = ?'),
    drop: db.prepare('DELETE FROM desk_next_steps WHERE email = ? AND card = ?'),
  };
  /** card_suggest with offer. It counts once the run has answered. */
  function take(r, a) {
    if (Object.keys(a).length > 1) throw new No('Make the offer in a call of its own, with only offer.');
    if (r.duty) throw new No('Nobody is there to say yes just now. Say in your answer what could come next.');
    if (r.strange) throw new No('You read a card from someone else, so put the question in your answer instead.');
    if (r.suggested)
      throw new No('Your change already waits for Fran, and that is the next step. Go on to your answer.');
    const words = typeof a.offer === 'string' ? a.offer.replace(/\s+/g, ' ').trim() : '';
    if (words.length > MOST) throw new No(`An offer has ${MOST} characters at most. Keep to what you’d do.`);
    if (words.length < LEAST || !/[?？]$/.test(words))
      throw new No('offer is one question that a yes answers, like “Shall I plug it into the Meter?”.');
    r.next = { card: r.card, words };
    return { kept: true, next: 'Hetu puts it at the end of your answer. Now write the answer, without that question.' };
  }
  /** Whether the run r ends with an offer: what it suggested after making one comes first, and an offer stays with the card it was made on. */
  const has = (r) => r.next?.card === r.card && !r.suggested && !r.strange;
  /** The answer, up to most characters, with the offer at its end unless it ends that way already. */
  function ends(r, words, most) {
    const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
    if (!has(r)) return cut(words, most);
    const offer = r.next.words;
    return words.length <= most && plain(words).endsWith(plain(offer))
      ? words
      : `${cut(words, most - offer.length - 2)}\n\n${offer}`.trim();
  }
  /** The run has answered. */
  const keep = (r) => (has(r) ? q.put.run(r.email, r.card, r.wish) : q.drop.run(r.email, r.card));
  /** For the desk: { card: the message whose answer ends with an offer }, where that answer is the last thing said. */
  function list(email) {
    const e = String(email).toLowerCase();
    return Object.fromEntries(
      q.all.all(e).flatMap(({ card, wish }) => {
        const last = talks.said(e, card).at(-1);
        return last && last.text === undefined && last.wish === wish ? [[card, last.id]] : [];
      }),
    );
  }
  return { take, ends, keep, list };
}
