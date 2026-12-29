// The next step that Claude Code offers at the end of an answer in a Work chat: one question, like “Shall I plug it into the Meter?”, which the owner says yes
// to with a press (desk/agents/next-step.js). The question is part of the answer, so the owner reads the very thing the press agrees to.
//
// - The press sends an ordinary message of the owner's, with fixed words and none of the agent's, as if they had typed yes. So it starts a run as any message
//   does, and what that run suggests asks as always.
// - It stands only under the last answer of a chat. A later message, from anyone, ends it.
// - An offer to make one of Hetu's own open cards theirs (make_yours, desk/basics/) has a button that does that first, on the owner's desk, and says yes after
//   it. No agent can do it itself, and the button names the card, whatever the question says. That yes quotes the question, so that it says what was agreed to.
//   It's for the card as it was then (markOf): one that changed has no button any more. Not for a sensitive card, one that came from someone else, or once text
//   from outside Hetu or from another board is in the chat.
// - None from a run that nobody asked for just now, and none once a stranger's card was read: then the question is left to the answer's own words.
import { isOpenKind, markOf } from '../../desk/basics/open-kinds.js';

const LEAST = 8,
  MOST = 300;
const plain = (s) => s.toLowerCase().replace(/\s+/g, ' ');

/** talks, made: as in agent.js. outside(r): whether text from outside Hetu is in that run's chat. No: the error whose words the AI gets. */
export function makeNextSteps({ db, talks, made, outside = () => false, No }) {
  // wish: the message whose answer ends with it.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_next_steps (email TEXT NOT NULL, card TEXT NOT NULL, wish TEXT NOT NULL, PRIMARY KEY (email, card));',
  );
  // make: the card it would make theirs, mark: how that one was, words: the question.
  const there = new Set(
    db
      .prepare('PRAGMA table_info(desk_next_steps)')
      .all()
      .map((c) => c.name),
  );
  for (const k of ['make', 'mark', 'words'])
    if (!there.has(k)) db.exec(`ALTER TABLE desk_next_steps ADD COLUMN ${k} TEXT NOT NULL DEFAULT ''`);
  const q = {
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_next_steps (email, card, wish, make, mark, words) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    all: db.prepare('SELECT card, wish, make, mark, words FROM desk_next_steps WHERE email = ?'),
    drop: db.prepare('DELETE FROM desk_next_steps WHERE email = ? AND card = ?'),
  };
  /** Whether something from outside Hetu, or from another board, is in the chat by now. */
  const stray = (r) => outside(r) || !!r.readFrom?.length;
  /** The card that an offer would make theirs: one on this board, of an open kind, that agents may read. */
  function makeable(r, at, id) {
    const p = at.b.layout.panes.find((x) => x.id === id);
    if (!p || talks.at(r.email, id)?.closed !== false)
      throw new No('make_yours is the ID of a card on this board that you can read.');
    if (p.app === 'made') throw new No('That card’s code can change already. Suggest the change itself.');
    if (!isOpenKind(p.app))
      throw new No('That kind can’t be made Fran’s own. If Hetu lacks what Fran wants, use lacks.');
    made.sensitive(r.email, id);
    if (made.foreign(r.email, { p, b: at.b }))
      throw new No('That card came from someone else, so only Fran can take that up.');
    if (stray(r))
      throw new No(
        'You read something from outside this board, so say in your answer that “Make it yours” in the card’s menu would do it.',
      );
    return id;
  }
  /** card_suggest with offer. It counts once the run has answered. */
  function take(r, a, at) {
    if (Object.keys(a).some((k) => k !== 'offer' && k !== 'make_yours'))
      throw new No('Make the offer in a call of its own, with only offer, or offer and make_yours.');
    if (r.duty) throw new No('Nobody is there to say yes just now. Say in your answer what could come next.');
    if (r.strange) throw new No('You read a card from someone else, so put the question in your answer instead.');
    if (r.suggested)
      throw new No('Your change already waits for Fran, and that is the next step. Go on to your answer.');
    const words = typeof a.offer === 'string' ? a.offer.replace(/\s+/g, ' ').trim() : '';
    if (words.length > MOST) throw new No(`An offer has ${MOST} characters at most. Keep to what you’d do.`);
    if (words.length < LEAST || !/[?？]$/.test(words))
      throw new No('offer is one question that a yes answers, like “Shall I plug it into the Meter?”.');
    r.next = { card: r.card, words, make: a.make_yours === undefined ? '' : makeable(r, at, a.make_yours) };
    return { kept: true, next: 'Hetu puts it at the end of your answer. Now write the answer, without that question.' };
  }
  /** Whether the run r ends with an offer: what it suggested after making one comes first, and an offer stays with the card it was made on. */
  const has = (r) => r.next?.card === r.card && !r.suggested && !r.strange && !(r.next.make && stray(r));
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
  function keep(r) {
    if (!has(r)) return q.drop.run(r.email, r.card);
    const { make, words } = r.next;
    return q.put.run(r.email, r.card, r.wish, make, make && markOf(talks.at(r.email, make)?.p), make && words);
  }
  /** For the desk: { card: { answer, make, mark, words } }, where that answer ends with an offer and is the last thing said. make: the card a yes makes theirs, if any, as mark says it was, and words: the question. */
  function list(email) {
    const e = String(email).toLowerCase();
    return Object.fromEntries(
      q.all.all(e).flatMap(({ card, wish, make, mark, words }) => {
        const last = talks.said(e, card).at(-1);
        if (!last || last.text !== undefined || last.wish !== wish) return [];
        if (make && (!mark || markOf(talks.at(e, make)?.p) !== mark)) return []; // it was made theirs from its menu, changed, or is gone
        return [[card, { answer: last.id, ...(make ? { make, mark, words } : {}) }]];
      }),
    );
  }
  return { take, ends, keep, list };
}
