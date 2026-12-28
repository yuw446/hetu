// The questions of connected AIs that wait for a yes, in Hetu's words: whom one wants to let in, a few more of what it may do in a day, something it was refused,
// what a connected app would get, and a board it sent. An AI's row in Connected AIs (ais.js) and the window of all that waits (ask-waits.js) both draw them from here,
// so each says the same in both. The server gives them, and takes the answers.
import { appQuestion, askLines } from './app-asks.js';
import { wouldDo } from './ais-out.js';

const line = (el, cls, ...words) => el('p', { class: cls }, ...words);

/**
 * x: what the server says of the AIs (src/agents/live.js). openSent(id): look at a board that was sent.
 * Answers [{ id, conn, icon, title: a few words, path: where the answer goes, says(): its lines, yes, no: what its buttons say, once: a yes for only this once, when
 * the first is for a session, look: what the first does instead of a yes }].
 */
export function questionsOf(el, x, { openSent }) {
  if (x.lost) return [];
  const nameOf = (conn) => x.connections.find((c) => c.conn === conn)?.name || 'An AI';
  const asked = (x.asked || []).map((a) => {
    const back = a.kind === 'unblock';
    return {
      icon: 'person',
      title: back ? `Let ${a.email} back in` : `Invite ${a.email}`,
      path: '/desk/api/ais/asked',
      says: () => [
        line(el, 'ai-wrote', back ? 'Let ' : 'Invite ', el('b', {}, a.email), back ? ' back in?' : ` to ${a.app}?`),
        a.may ? line(el, 'ai-would', 'They may invite others too.') : null,
      ],
      yes: back ? 'Let back in' : 'Invite',
      no: 'No',
      a,
    };
  });
  const more = (x.more || []).map((a) => {
    const boards = a.kind === 'boards',
      what = `${a.more} more ${boards ? 'boards' : 'feedback tickets'}`;
    return {
      icon: 'plus',
      title: what,
      path: '/desk/api/ais/more',
      says: () => [
        line(el, 'ai-wrote', `Let AIs ${boards ? 'make' : 'send'} ${what}?`),
        line(
          el,
          'ai-would',
          `They ${boards ? 'made' : 'sent'} ${a.n} in 24 hours, the most without asking you.`,
          a.its ? [' The next would be “', el('b', {}, a.its), '”.'] : null,
        ),
      ],
      yes: `Allow ${a.more} more`,
      no: 'Not now',
      a,
    };
  });
  const access = (x.access || []).map((a) => ({
    icon: 'hand',
    title: a.asks,
    path: '/desk/api/ais/access',
    says: () => askLines(el, a),
    yes: a.yes || 'Allow once',
    no: 'No',
    a,
  }));
  const apps = (x.apps || []).map((a) => {
    const [says, yes, no, , once] = appQuestion(el, a, nameOf(a.conn));
    return { icon: 'globe', title: a.asks, path: '/desk/api/linked/answer', says: () => says, yes, no, once, a };
  });
  const sent = (x.sent || []).map((a) => ({
    icon: 'board',
    title: `A board: “${a.name}”`,
    path: '/desk/api/ais/sent',
    says: () => [
      line(el, 'ai-wrote', 'It sent you a board: “', el('b', {}, a.name), '”.'),
      line(el, 'ai-would', `${a.cards} ${a.cards === 1 ? 'card' : 'cards'}. It isn’t on your desk until you add it.`),
    ],
    yes: 'Look at it',
    no: 'No thanks',
    look: () => openSent(a.id),
    a,
  }));
  return [...asked, ...more, ...access, ...apps, ...sent].map(({ a, ...q }) => ({ ...q, id: a.id, conn: a.conn }));
}

/** What a Connected AIs card would set off, which waits on that card too: the same, with the card its answer is for. nameOf(id): a card of the open board, or ''. */
export const setsOffOf = (el, x, nameOf) =>
  x.lost
    ? []
    : Object.entries(x.outs || {}).flatMap(([card, { ask: a }]) =>
        a
          ? [
              {
                id: a.id,
                conn: a.conn,
                icon: 'bolt',
                title: a.text,
                path: '/desk/api/ais/answer',
                card,
                says: () => [line(el, 'ai-wrote', a.text), line(el, 'ai-would', wouldDo(a.need, nameOf))],
                yes: 'Yes, once',
                no: 'No',
              },
            ]
          : [],
      );

/** The answer to one, as the server takes it. session: the yes is for a session. */
export const answerTo = (q, yes, session = false) => ({
  id: q.id,
  yes,
  ...(q.card ? { card: q.card } : {}),
  ...(session ? { session } : {}),
});
