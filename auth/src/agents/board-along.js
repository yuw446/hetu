// What goes along with a message in a board's own chat (board-chat.js), beside the owner's words: which controls and displays the cards have, which only
// the open page knows, and what's linked to the cards in the message, once the owner added it. For Claude Code (agent-told.js) all of it is data.
//
// - What's linked is looked up anew as the message is sent (around.js), and goes only if it's word for word what the owner saw. The page sends its stamp alone.
// - Nothing of a closed card is kept, and a card that's closed by the time of a run is left out then. A stranger's card brings no controls, as their names are its maker's words.
// - It's kept with its message, since a computer may answer later, and goes with it.
// - What the owner named of other boards goes the same way, from a card's chat too (elsewhere.js).
import { safeControls, safeDisplays } from '../../desk/cords/patch.js';
import { makeElsewhere } from './elsewhere.js';
import { line, withoutKeys } from './xray.js';

const CARDS = 200, // of a board, whose controls are looked at
  ROOM = 8000, // characters of controls
  LINKED = 12; // cards in a message, as in X-ray
const HOW = { number: 'set from low to high', trigger: 'pressed', text: 'a field for text' };
/** The cards a message links to, in order. */
const linkedIn = (words) => [
  ...new Set([...String(words ?? '').matchAll(/\[\[card:([\w-]{1,64})\]\]/g)].map((m) => m[1])),
];

/** around: around.js, or null. talks, made, trail, No: as in agent.js. */
export function makeBoardAlong({ db, around, talks, made, trail, No, now = Date.now }) {
  const elsewhere = makeElsewhere({ db, talks, made, trail, No, now });
  db.exec(`CREATE TABLE IF NOT EXISTS desk_talk_along (
      email TEXT NOT NULL, wish TEXT NOT NULL, inside TEXT NOT NULL, linked TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, wish));`);
  const q = {
    put: db.prepare('INSERT OR REPLACE INTO desk_talk_along (email, wish, inside, linked, at) VALUES (?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM desk_talk_along WHERE email = ? AND wish = ?'),
    all: db.prepare("SELECT wish, linked FROM desk_talk_along WHERE email = ? AND linked <> '[]'"),
    settle: db.prepare('DELETE FROM desk_talk_along WHERE wish NOT IN (SELECT id FROM desk_wishes)'),
  };
  const lower = (email) => String(email).toLowerCase();
  /** The controls and displays of the board's cards, as the page says, made safe: [{ card, has: [{ control or display: its name, label, how }] }]. first: the cards in the message. */
  function insideOf(email, at, sent, first) {
    if (!sent || typeof sent !== 'object') return [];
    const shut = talks.shut(email),
      out = [],
      rank = (p) => (first.includes(p.id) ? 0 : 1);
    let room = ROOM;
    for (const p of at.b.layout.panes.toSorted((a, b) => rank(a) - rank(b)).slice(0, CARDS)) {
      const mine = Object.hasOwn(sent, p.id) && Array.isArray(sent[p.id]) ? sent[p.id].slice(0, 100) : [];
      if (!mine.length || shut(p) || made.foreign(email, { p, b: at.b })) continue;
      const its = (is) => mine.filter((x) => x?.is === is),
        label = (x) => line(withoutKeys(x.label), 40),
        has = [
          ...safeControls(its('control'), p.app, true).map((x) => ({
            control: x.name,
            label: label(x),
            ...(HOW[x.type] ? { how: HOW[x.type] } : {}),
          })),
          ...(p.app === 'made' ? safeDisplays(its('display')) : []).map((x) => ({ display: x.name, label: label(x) })),
        ];
      if (!has.length) continue;
      room -= JSON.stringify(has).length;
      if (room < 0) break;
      out.push({ card: p.id, has });
    }
    return out;
  }
  /** Before a message is kept. body: { card, words, inside, around: the stamp of what's linked }. Answers { status, put(): once it's kept }, or { status, error }. */
  async function take(email, body) {
    const at = typeof body?.card === 'string' ? talks.at(email, body.card) : null;
    const far = elsewhere.take(email, body);
    if (far.error) return { status: 400, error: far.error };
    /** In the same turn as the message was written, so the last of the owner's there is this one. */
    const mine = () => talks.said(email, body.card).findLast((x) => x.text !== undefined),
      putFar = (m) => m && elsewhere.put(email, m.id, far.named);
    if (!at?.board || (body.inside === undefined && body.around === undefined))
      return { status: 200, put: () => far.named.length && putFar(mine()) };
    const first = linkedIn(body.words);
    let linked = [];
    if (body.around !== undefined) {
      const is = await around?.forAi(email, at.b.id, first.slice(0, LINKED));
      if (!is || is.error)
        return { status: is?.status || 409, error: is?.error || 'What’s linked to it can’t be looked up here.' };
      if (is.stamp !== body.around)
        return {
          status: 409,
          error: 'What’s linked to it has changed since you looked, so nothing was sent. Look at it again, then send.',
        };
      linked = is.cards;
    }
    const inside = insideOf(email, at, body.inside, first);
    return {
      status: 200,
      put() {
        const m = mine();
        putFar(m);
        if (m && (inside.length || linked.length))
          q.put.run(lower(email), m.id, JSON.stringify(inside), JSON.stringify(linked), now());
      },
    };
  }
  /** What a run gets with a message, of cards that are still open: { cards: those it tells of, linked: whether any of it is from elsewhere in Hetu, data }. at: the chat it's in now. */
  function of(email, wish, at) {
    const r = q.get.get(lower(email), wish),
      far = elsewhere.told(email, wish, at);
    if (!r) return { ...far, linked: false };
    const open = (x) => !talks.closedAny(email, [x.card]),
      inside = JSON.parse(r.inside).filter(open),
      linked = JSON.parse(r.linked).filter(open);
    return {
      cards: [...new Set([...[...inside, ...linked].map((x) => x.card), ...far.cards])],
      linked: linked.length > 0,
      data: {
        ...far.data,
        ...(inside.length
          ? {
              controls_and_displays: inside,
              about_controls:
                'What stands inside the cards. To speak of one of them alone, write [[control:CARD/NAME]] or [[display:CARD/NAME]], with the card’s ID and that name: Fran sees its label, and it’s ringed on the card.',
            }
          : {}),
        ...(linked.length
          ? {
              linked_elsewhere: linked,
              about_linked:
                'Fran added this to the message: what’s linked to those cards elsewhere in Hetu. Names, and nothing more.',
            }
          : {}),
      },
    };
  }
  /** What went along of what's linked, for the desk: message → [{ card, lines }]. */
  const list = (email) => Object.fromEntries(q.all.all(lower(email)).map((r) => [r.wish, JSON.parse(r.linked)]));
  function settle() {
    q.settle.run();
    elsewhere.settle();
  }
  return { take, of, list, settle, elsewhere };
}
