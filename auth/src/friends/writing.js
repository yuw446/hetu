// Notes in what's shown to friends (shows.js): their words as they are now, and friends who write in those whose owner ticked "Friends may write in it".
//   - A friend gets a note's lines without what only its owner can open, and gives back lines and numbers (lines.js). The title, the tags and all else can't be changed by them.
//   - One writes at a time in each note: whoever has the pen. The owner can always take it, and then the friend's last words still have a moment to arrive.
//   - Each save names the version it was made on, and the notes service compares and writes in one step. When it isn't the newest nothing is written, and the friend's page still has their words.
//   - What was written stays a version with the friend's id, and starts nothing by itself (visitors.js).
//   - All that's here is in memory and ends with the show. Whether a friend may write is looked at again at each save.
import crypto from 'node:crypto';
import { makeWords } from './notes.js';

const MINUTE = 60_000,
  FRESH = 1000; // ms that what was read counts for a page that opens
export const LIMITS = {
  idle: 30_000, // the pen is let go after this long without a word
  last: 1_500, // for a friend's last words, once the owner takes over
  rest: MINUTE, // before the same friend can take it again after that
  gap: 800, // between two saves
  saves: 40, // a minute, for one friend
  takes: 20, // a minute
  takesHour: 60,
  long: 20_000, // characters of a note that friends may write in
  added: 200_000, // new characters in one show
  bytes: 10 << 20, // of versions in one show
};
const bad = (status, error, more = {}) => ({ status, error, ...more });

/** boards: site-board.js. editNote(email, id, act, body): the notes service. fresh(email, id): the owner's open pages hear of a save. told(email): how it stands changed. tell(entry): the log. */
export function makeWriting({
  host = '',
  boards,
  visitors = null,
  readNote = async () => null,
  editNote = null,
  fresh = () => {},
  told = () => {},
  tell = () => {},
  now = Date.now,
  limits = {},
  waits = false, // a version that neither its owner's page nor a friend here saved (an agent, a chain) stays unseen until its owner says so
}) {
  const L = { ...LIMITS, ...limits };
  let lost = () => {},
    held = () => {},
    caret = () => true;
  const { linesOf, fitting, wordsOf, within, titleOf } = makeWords({ host, boards, readNote });

  // ---------- the notes of one show: s.notes, by piece ----------
  const cardsOf = (s, n) => s.cards.filter((c) => c.piece === n.piece);
  function takeIn(e, n, note) {
    if (n.v >= note.version) return false;
    n.lines = linesOf(e);
    n.opened = n.lines.open(fitting(note.body)); // one that's cut short is too long to write in
    n.text = n.opened.parts.map((x) => x.text ?? x).join('\n');
    n.v = note.version;
    n.size = note.body.length;
    n.long = n.size > L.long;
    return true;
  }
  const name = (s) => s.by || 'The one who shows it';
  /** As friends get it. pen: who has it, by a word that says something only to the page that has it. */
  const seen = (n, c) => ({
    v: n.v,
    parts: n.opened.parts,
    may: c.may && !!editNote,
    ...(n.long ? { long: true } : {}),
    pen: n.pen ? (n.pen.owner ? 'owner' : n.pen.id) : '',
  });
  const all = (s) =>
    Object.fromEntries(
      s.cards.filter((c) => c.piece && s.notes.has(c.piece)).map((c) => [c.id, seen(s.notes.get(c.piece), c)]),
    );
  function send(s, n) {
    const cards = cardsOf(s, n);
    if (cards.length) s.streams?.send({ notes: Object.fromEntries(cards.map((c) => [c.id, seen(n, c)])) });
  }
  /** Read the notes of these cards before they're shown. had: those of what was shown before, whose pens go on. Answers null when one can't be read. seenAt: the version of each that friends had, by piece. keep: those that
   *  are in had stay as they are. */
  async function begin(e, cards, had = new Map(), { seenAt = null, keep = false } = {}) {
    const notes = new Map();
    for (const { piece } of cards) {
      if (!piece || notes.has(piece)) continue;
      if (keep && had.has(piece)) {
        notes.set(piece, had.get(piece));
        continue;
      }
      const note = await readNote(e, piece).catch(() => null);
      if (!note || note.binned) return null;
      const n = had.get(piece) || { piece, v: 0, pen: null, last: null, rests: new Map() };
      if (n.waits) n.v = 0;
      n.waits = 0;
      if (seenAt && seenAt[piece] !== note.version) {
        // It changed while Hetu was away, and what it was like before isn't at hand.
        takeIn(e, n, { body: 'This note changed. Whoever shares it has to look at it first.', version: note.version });
        Object.assign(n, { long: true, waits: note.version });
      } else takeIn(e, n, note);
      notes.set(piece, n);
    }
    return notes;
  }
  /** Its newest version, for the friends. fine: its owner's own page saved it, or they said it may be seen. */
  async function read(s, n, fine = false) {
    const note = await readNote(s.email, n.piece).catch(() => null);
    if (note?.binned && s.notes.delete(n.piece)) {
      if (n.pen && !n.pen.owner) held(s, n.pen.who, n.pen.card, false);
      return void lost(s, n.piece);
    }
    if (note?.binned) return;
    if (note) news(s, n, note, fine);
  }
  function news(s, n, note, fine = false) {
    if (waits && !fine) {
      if (note.version <= Math.max(n.v, n.waits)) return;
      n.waits = note.version;
      return told(s.email);
    }
    if (n.waits) n.v = Math.min(n.v, note.version - 1); // what stood in its place had its number
    n.waits = 0;
    if (takeIn(s.email, n, note)) send(s, n);
  }

  // ---------- the pen ----------
  function letGo(s, n) {
    const p = n.pen;
    n.pen = null;
    if (p && !p.owner) held(s, p.who, p.card, false);
    if (p?.to)
      tell({ do: 'friend-wrote', who: s.email, whom: p.who, show: s.id, card: p.card, from: p.from, to: p.to });
    send(s, n);
    told(s.email);
  }
  const over = (s, n) => {
    if (n.pen && n.pen.until <= now()) letGo(s, n);
  };
  /** Whether a friend did this too often: times are kept for an hour. */
  function often(s, who, what, ...most) {
    const key = `${what} ${who}`,
      times = (s.times.get(key) || []).filter((t) => now() - t < 60 * MINUTE);
    if (most.some(([n, ms]) => times.filter((t) => now() - t < ms).length >= n)) return true;
    s.times.set(key, [...times, now()]);
    return false;
  }
  async function take(s, n, c, who) {
    if (n.long) return bad(409, `This note is too long to write in here. ${name(s)} can make it shorter.`);
    if (n.pen?.owner) return bad(409, `${name(s)} is writing here just now.`);
    if (n.pen && n.pen.who !== who) return bad(409, 'Someone else is writing here just now.');
    if ((n.rests.get(who) || 0) > now()) return bad(429, `${name(s)} took over here. Try again in a minute.`);
    if (often(s, who, 'take', [L.takes, MINUTE], [L.takesHour, 60 * MINUTE]))
      return bad(429, 'That’s often in a short time. Try again in a while.');
    if (n.pen) letGo(s, n); // their other page had it
    const pen = {
      id: crypto.randomBytes(8).toString('hex'),
      who,
      card: c.real,
      until: now() + L.idle,
      run: '',
      saved: 0,
    };
    n.pen = pen;
    await read(s, n);
    if (!s.notes.has(n.piece)) return bad(404, 'That note isn’t shown any more.');
    if (n.waits) {
      if (n.pen === pen) n.pen = null;
      return bad(409, `Something new is in this note, and ${name(s)} has to look at it first.`);
    }
    if (n.pen !== pen) return bad(409, `${name(s)} is writing here just now.`);
    send(s, n);
    held(s, who, c.real, true);
    told(s.email);
    return { status: 200, pen: pen.id, note: seen(n, c) };
  }
  async function save(s, n, c, who, b) {
    const late = n.last?.pen.id === b.pen && n.last.until > now() ? n.last : null,
      pen = late?.pen || (n.pen?.id === b.pen ? n.pen : null);
    if (!pen || pen.who !== who) return bad(409, 'You aren’t writing here any more.', { lost: true, note: seen(n, c) });
    if (b.v !== n.v) return bad(409, 'The note changed since.', { changed: true, note: seen(n, c) });
    if (pen.busy || (!b.done && !late && now() - pen.saved < L.gap)) return bad(429, 'One moment.', { wait: true });
    if (often(s, who, 'save', [L.saves, MINUTE])) return bad(429, 'That’s often in a short time.', { wait: true });
    const { body, no } = n.lines.close(n.opened, b.lines);
    if (no)
      return bad(409, `Some lines here are only for ${name(s)}, and can’t be changed.`, {
        refused: true,
        note: seen(n, c),
      });
    const grown = Math.max(0, body.length - n.size);
    if (body.length > L.long)
      return bad(413, `At most ${L.long.toLocaleString('en')} characters fit in this note.`, { full: true });
    if (s.added + grown > L.added || s.bytes + Buffer.byteLength(body) > L.bytes)
      return bad(413, 'That’s all that friends can write this time.', { full: true });
    // What they write after the owner has seen the line on the note is a turn of its own: the version before it has to stay.
    if (!pen.run || !visitors.onNote(s.email, n.piece)) pen.run = crypto.randomBytes(12).toString('hex');
    pen.busy = true;
    const from = n.v,
      r = await editNote(s.email, n.piece, 'visit', {
        only: from,
        body,
        visitor: visitors.idOf(s.email, who),
        run: pen.run,
      }).catch(() => ({ status: 502 }));
    pen.busy = false;
    pen.saved = now();
    if (r.status === 409 && r.note) {
      news(s, n, r.note);
      return bad(409, 'The note changed since.', { changed: true, note: seen(n, c) });
    }
    if (r.status !== 200)
      return bad(r.status === 423 ? 403 : 502, 'It couldn’t be saved just now.', { wait: r.status !== 423 });
    if (r.note.version > from) {
      visitors.wrote(s.email, n.piece, who, from, r.note.version);
      Object.assign(pen, { from: pen.from ?? from, to: r.note.version });
      s.added += grown;
      s.bytes += Buffer.byteLength(body);
      takeIn(s.email, n, r.note);
      if (n.waits <= n.v) n.waits = 0; // it was this very one
      fresh(s.email, n.piece);
    }
    pen.until = now() + L.idle;
    send(s, n);
    return { status: 200, note: seen(n, c) };
  }
  /** From a friend's page: { do: 'take', 'save' or 'done', card, pen, v, lines, done }, or { do: 'at', card, at } for where their caret is. */
  async function act({ s, guest }, b) {
    if (guest.owner) return bad(403, 'This is your own preview. Your friends can write here.');
    const c = s.cards.find((x) => x.id === b.card),
      n = c?.piece && s.notes.get(c.piece);
    if (!n) return bad(404, 'That note isn’t shown any more.');
    if (!c.may || !editNote || !s.people.has(guest.who))
      return bad(403, 'You can’t write in this note now.', { lost: true });
    if (b.do === 'at' && n.long) return bad(409, 'This note is too long to write in here.');
    if (b.do === 'at') return caret(s, guest.who, c.real, b.at) ? { status: 200 } : bad(429, 'That’s too often.');
    over(s, n);
    if (b.do === 'take') return take(s, n, c, guest.who);
    if (b.do === 'save') {
      const r = await save(s, n, c, guest.who, b);
      if (b.done && r.status === 200 && n.pen?.id === b.pen) letGo(s, n);
      if (n.last?.pen.id === b.pen) n.last.come();
      return r;
    }
    if (b.do === 'done') {
      if (n.pen?.id === b.pen) letGo(s, n);
      if (n.last?.pen.id === b.pen) n.last.come();
      return { status: 200 };
    }
    return bad(400, 'Not like that.');
  }

  // ---------- its owner ----------
  /** Their note is open to write in ('take', then 'keep' now and then), or not any more ('free'). Taking it waits for the last words of the friend who had it. */
  async function own(s, piece, what) {
    const n = s.notes.get(piece);
    if (!n) return { status: 200 };
    over(s, n);
    if (what === 'free') {
      if (n.pen?.owner) letGo(s, n);
      return { status: 200 };
    }
    const had = n.pen && !n.pen.owner ? n.pen : null;
    if (what === 'keep' && had) return { status: 200, lost: true };
    const isNew = !n.pen?.owner;
    n.pen = { owner: true, until: now() + L.idle };
    if (had) {
      held(s, had.who, had.card, false);
      n.rests.set(had.who, now() + L.rest);
      await new Promise((come) => {
        const timer = setTimeout(come, L.last);
        n.last = {
          pen: had,
          until: now() + L.last,
          come: () => {
            clearTimeout(timer);
            come();
          },
        };
        send(s, n); // their page sends what it has
      });
      n.last = null;
      if (had.to)
        tell({
          do: 'friend-wrote',
          who: s.email,
          whom: had.who,
          show: s.id,
          card: had.card,
          from: had.from,
          to: had.to,
        });
      told(s.email);
    } else if (isNew) {
      send(s, n);
      told(s.email);
    }
    return { status: 200, version: n.v };
  }
  /** For the owner's pages: the notes friends may write in, by piece, with who is writing there. */
  const state = (s) =>
    Object.fromEntries(
      s.cards
        .filter((c) => c.may)
        .map((c) => {
          const p = s.notes.get(c.piece)?.pen;
          return [c.piece, p ? (p.owner ? 'you' : p.who) : ''];
        }),
    );
  /** One friend isn't named any more, or what's shown is over. */
  function gone(s, who = null) {
    for (const n of s.notes?.values() ?? []) if (n.pen && (!who || n.pen.who === who)) letGo(s, n);
  }
  /** Notes change in many places, so they're looked at while someone watches. */
  function tick(s) {
    for (const n of s.notes.values()) over(s, n);
    if (s.streams.count()) look(s);
  }
  /** Read them all, unless that's going on. */
  function look(s) {
    if (s.reading || !s.notes.size) return s.reading;
    s.reading = Promise.all([...s.notes.values()].map((n) => read(s, n))).finally(() => {
      s.reading = null;
      s.looked = now();
    });
    return s.reading;
  }
  /** Before a page opens: nobody may have watched for a while. */
  const upToDate = async (s) => void (now() - (s.looked || 0) < FRESH || (await look(s)));
  /** Its owner saved a note on the desk. */
  const saved = (s, piece) => s.notes.has(piece) && read(s, s.notes.get(piece), true);
  /** The notes with a version that friends don't see yet. */
  const waiting = (s) => [...s.notes.values()].filter((n) => n.waits).map((n) => n.piece);
  return {
    /** fn(show, piece): a note that's shown went to the bin or is gone. */
    onLost: (fn) => (lost = fn),
    /** fn(show, who, card, has): a friend has the pen in this card now, or not any more. */
    onPen: (fn) => (held = fn),
    /** fn(show, who, card, at): a friend's caret is there now (carets.js). Answers false when that's too often. */
    onCaret: (fn) => (caret = fn),
    fresh: upToDate,
    wordsOf,
    within,
    titleOf,
    begin,
    all,
    act,
    own,
    state,
    gone,
    tick,
    saved,
    waiting,
  };
}
