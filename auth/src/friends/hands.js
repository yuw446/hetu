// Where everybody points while cards are shown to friends (shows.js): each friend who follows says so, the others and the owner see it, with the name that friend typed.
//   - A place is always on one of the shown cards, or just beside one. Anything else, and any other card, is no place.
//   - One place a person, the last one, also with two pages open. It goes 10 seconds after they last moved, or when they leave or try a copy.
//   - Only while the owner presents: who works together has the desk itself as a page, which has no pointers yet.
//   - Kept in memory for as long as it's shown, and in no log. The owner can switch it off, and so can each friend.
import { REACH } from '../../desk/friends/pointers.js';
import { makeCarets } from './carets.js';
import { makeHolding } from './holding.js';
import { makeStreams } from './streams.js';

export const EVERY = 100, // ms between two updates: what everybody did since goes together
  STILL = 10_000;
const OFTEN = 14, // places one person may send in a second
  MOST_NAME = 24,
  MOST = 60, // people it remembers
  PAGES = 3; // of the owner's, that see them
const bad = (status, error) => ({ status, error });

/** One line of what someone calls themselves: it's another person's words, so no control or direction characters, and not long. */
export const nameIn = (v) =>
  [
    ...String(v ?? '')
      .slice(0, 200)
      .normalize('NFC')
      .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}<>`]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, MOST_NAME)
    .join('')
    .trim();
/** How far along a card a place is: 0 to 1 on it, a little less or more beside it. Null for none. */
const along = (n) => (Number.isFinite(n) && n >= -REACH && n <= 1 + REACH ? Math.round(n * 1e4) / 1e4 : null);
/** A place someone's page said, on this card, with nothing else in it. id: what the card is called where it goes. Null without a card. */
export function placeOn(card, m) {
  if (!card) return null;
  const [x, y] = [along(m.x), along(m.y)],
    known = x !== null && y !== null;
  return {
    card: card.id,
    x: known ? x : null,
    y: known ? y : null,
    down: known && m.down === true,
    ...(known && m.touch === true ? { touch: true } : {}),
  };
}

/** shows: email → what they show. writing: writing.js, whose pens are in a friend's hands. works(email): the cards AIs are at. */
export function makeHands({ shows, writing, works, now = Date.now }) {
  const holding = makeHolding({ works, called: (s, who, own) => called(who, s.folk.get(who), own) }),
    carets = makeCarets({
      numberOf: (s, who) => personIn(s, { who }).n,
      called: (s, who) => called(who, personIn(s, { who }), true),
      now,
    });
  const low = (s) =>
    String(s ?? '')
      .trim()
      .toLowerCase();
  const isOn = (s) => s.what.pointers !== false && !s.what.together;

  function begin(s) {
    s.folk ||= new Map(); // who → { n, name, hand, at, room, filled }
    s.moved = new Set();
    for (const p of s.folk.values()) p.hand = null; // the cards may be others now
    s.lookers ||= makeStreams({
      whole: () => {
        const x = shows.get(s.email) || s;
        return { hands: ofAll(x, true), holds: holding.ofAll(x, true), carets: carets.ofAll(x) };
      },
      now,
    });
    holding.begin(s);
    carets.begin(s);
  }
  function personIn(s, guest) {
    let p = s.folk.get(guest.who);
    if (!p) {
      // Whoever comes by the key is somebody new in each browser: those who left make room.
      if (s.folk.size >= MOST)
        for (const x of s.folk.keys())
          if (!s.moved.has(x) && !s.holders.has(x) && !s.streams.count((g) => g.who === x)) s.folk.delete(x);
      p = { n: (s.folkEver = (s.folkEver || 0) + 1), name: '', hand: null, at: 0, room: OFTEN, filled: now() };
      s.folk.set(guest.who, p);
    }
    return p;
  }
  /** What a person is called: by friends only as they typed it, never by their address. */
  const called = (who, p, own) => {
    if (who === 'you') return p.name || 'Preview';
    // Whoever has the key may type any name, so it stays said that Hetu doesn't know who that is.
    if (!who.includes('@')) return `Guest ${p.name || p.n}`;
    return p.name || (own ? who.split('@')[0].slice(0, 40) : `Friend ${p.n}`);
  };
  function seen(s, who, p, own) {
    const card = p.hand && s.cards.find((c) => c.id === p.hand.card);
    return card ? { ...p.hand, name: called(who, p, own), ...(own ? { card: card.real } : {}) } : null;
  }
  /** Everybody's place now, by their number. own: for the owner, whose cards have other ids. */
  const ofAll = (s, own = false) =>
    Object.fromEntries([...(s.folk || [])].map(([who, p]) => [p.n, seen(s, who, p, own)]).filter(([, x]) => x));
  function flush(email) {
    const s = shows.get(email);
    if (!s) return;
    s.due = 0;
    if (!s.moved.size) return;
    const of = (own) =>
      Object.fromEntries([...s.moved].map((who) => [s.folk.get(who).n, seen(s, who, s.folk.get(who), own)]));
    s.streams.send({ hands: of(false) });
    s.lookers.send({ hands: of(true) });
    s.moved.clear();
    holding.tell(s); // a name may be another now
    carets.tell(s);
  }
  function changed(s, who) {
    s.moved.add(who);
    if (s.due) return;
    s.due = setTimeout(flush, EVERY, s.email);
    s.due.unref?.();
  }
  function leaves(s, who) {
    const p = s.folk.get(who);
    if (!p?.hand) return;
    p.hand = null;
    changed(s, who);
  }

  /** A friend's page says where they point, { card, x, y, down, touch }, or nowhere, { }, and what they're called, { name }. It hears which number is theirs. */
  function point({ s, guest }, m) {
    if (!s.streams.count((g) => g === guest)) return bad(409, 'This page isn’t open here.');
    // The owner's own look at what's shown counts only in a preview: beside friends it would be one person more.
    if (guest.owner && !s.preview) return { status: 200, on: false };
    const p = personIn(s, guest),
      t = now();
    p.room = Math.min(OFTEN, p.room + ((t - p.filled) / 1000) * OFTEN);
    p.filled = t;
    if (p.room < 1) return bad(429, 'That’s too often.');
    p.room--;
    if (typeof m?.name === 'string') p.name = nameIn(m.name);
    const place = isOn(s)
        ? placeOn(
            s.cards.find((c) => c.id === m?.card),
            m,
          )
        : null,
      had = p.hand;
    p.hand = place && place.x !== null ? place : null;
    p.at = t;
    if (had || p.hand) changed(s, guest.who);
    return { status: 200, on: isOn(s), you: p.n, name: p.name };
  }
  /** The owner's page that's shown sees them too, for as long as still() says that its sign-in counts. */
  function look(email, res, still, head) {
    const s = shows.get(low(email));
    if (!s) return bad(404, 'Nothing is shown now.');
    if (s.lookers.count() >= PAGES) return bad(429, 'Too many pages are watching.');
    head();
    s.lookers.add(res, { still });
    return null;
  }
  /** Switch friends' places on or off, for all. */
  function pointers(email, on) {
    const s = shows.get(low(email));
    if (!s) return false;
    s.what.pointers = on;
    if (!on) for (const who of s.folk.keys()) leaves(s, who);
    s.streams.send({ pointers: on });
    return true;
  }
  function tick(s) {
    holding.tell(s);
    carets.tick(s);
    for (const [who, p] of s.folk) if (p.hand && now() - p.at > STILL) leaves(s, who);
    s.lookers.end((g) => !g.still());
    s.lookers.tick();
  }
  function end(s) {
    clearTimeout(s.due);
    s.lookers.end();
    s.folk.clear();
    s.holders.clear();
    s.carets.clear();
  }
  /** A friend was let into a card (has), or is done there. real: the owner's id for it. */
  function holds(s, who, real, has = true) {
    if (has) personIn(s, { who });
    else if (s.holders.get(who) !== real) return; // they went on to another
    holding.friend(s, who, has ? real : '');
    holding.tell(s);
  }
  writing?.onPen(holds);
  writing?.onCaret(carets.at);
  return {
    begin,
    ofAll,
    holds,
    /** What a friend's page that just came hears of all this. */
    whole: (s) => ({ hands: ofAll(s), holds: holding.ofAll(s), pointers: isOn(s) }),
    /** The owner's page said something: `holds` is the card in their hands. */
    heard(s, m) {
      if ('holds' in m) holding.owner(s, m.holds);
      holding.tell(s);
    },
    isOn,
    point,
    look,
    page: { hand: point, look }, // what the pages ask for
    pointers,
    tick,
    end,
    /** A page of theirs closed: with no other open, they're gone. */
    left(s, who) {
      if (s.streams.count((g) => g.who === who)) return;
      leaves(s, who);
      holding.friend(s, who, '');
      holding.tell(s);
      carets.gone(s, who);
    },
    /** What someone calls themselves, for whatever else shows it. '' until they typed something. */
    nameOf: (s, who) => s.folk.get(who)?.name || '',
  };
}
