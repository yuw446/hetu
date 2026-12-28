// Which card may use which saved API key. A Key card on a board (desk/cards/key.js) stands for a key in Settings, and a cord from it to
// another card means "this one may use it". The key itself stays in keys.js: no board, file, graph or agent gets it.
//
// A cord alone opens nothing, since one can come with a file, an older version or a page that puts two changes together. What
// counts is a yes kept here, from the person who plugged it in: for that board, that Key card, that card and that key, and for a
// custom card also for its code as it was then. Every use looks at the yes and at the saved board (refusal). A yes ends when
// its cord does, and doesn't come back with it.
//
// This file never has a key, so its rules also hold for the key in .env, and when keys.js can't open its own.
import { KEY_IN, KEY_OUT } from '../../desk/cords/patch.js';
import { NO_TRAIL } from '../system/trail.js';

export const ONLY = 'This key works only where it’s plugged in. Pull a cord to this card from the key’s card.';
const NO_KEY =
  'This card’s key was set to work only where it’s plugged in, and it’s gone from Settings. Add one there, or turn that off.';
const isKeyCord = (c) => c.in === KEY_IN && c.out === KEY_OUT;

/** Where a key is good for, whatever key is saved there: its service, or for one by its address, that. A new key there keeps the same switch. */
export const placeOf = ({ service, host }) => (['other', 'router'].includes(service) ? `at ${host}` : service);

/** stampOf(email, card): the stamp of a custom card's code (made.js), or null. art(email, card): { by, given, held, hosts } of it.
 *  trail: where a yes, a pause and a switch are written down (trail.js). What lets a key be used more isn't done when it can't be. */
export function makeKeyCards({ db, desk, trail = NO_TRAIL, stampOf = () => null, art = () => null, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_key_cords (email TEXT NOT NULL, board TEXT NOT NULL, via TEXT NOT NULL, card TEXT NOT NULL, key TEXT NOT NULL, stamp TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board, via, card));
    CREATE TABLE IF NOT EXISTS desk_key_paused (email TEXT NOT NULL, via TEXT NOT NULL, PRIMARY KEY (email, via));
    CREATE TABLE IF NOT EXISTS desk_key_only (email TEXT NOT NULL, place TEXT NOT NULL, PRIMARY KEY (email, place));`);
  const q = {
    get: db.prepare('SELECT * FROM desk_key_cords WHERE email = ? AND board = ? AND via = ? AND card = ?'),
    all: db.prepare('SELECT * FROM desk_key_cords WHERE email = ?'),
    add: db.prepare(
      'INSERT OR REPLACE INTO desk_key_cords (email, board, via, card, key, stamp, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_key_cords WHERE email = ? AND board = ? AND via = ? AND card = ?'),
    dropKey: db.prepare('DELETE FROM desk_key_cords WHERE email = ? AND key = ?'),
    paused: db.prepare('SELECT via FROM desk_key_paused WHERE email = ?'),
    pause: db.prepare('INSERT OR IGNORE INTO desk_key_paused (email, via) VALUES (?, ?)'),
    resume: db.prepare('DELETE FROM desk_key_paused WHERE email = ? AND via = ?'),
    only: db.prepare('SELECT place FROM desk_key_only WHERE email = ?'),
    setOnly: db.prepare('INSERT OR IGNORE INTO desk_key_only (email, place) VALUES (?, ?)'),
    unsetOnly: db.prepare('DELETE FROM desk_key_only WHERE email = ? AND place = ?'),
    forget: ['desk_key_cords', 'desk_key_paused', 'desk_key_only'].map((t) =>
      db.prepare(`DELETE FROM ${t} WHERE email = ?`),
    ),
  };
  const who = (email) => String(email).toLowerCase();
  const paused = (email) => new Set(q.paused.all(who(email)).map((r) => r.via));
  const only = (email) => new Set(q.only.all(who(email)).map((r) => r.place));
  const cordOf = (b, via, card) => b?.layout.cables.some((c) => isKeyCord(c) && c.from === via && c.to === card);

  // A yes goes with its cord, its Key card, or the key that card stood for. One plugged in again later is a new yes.
  function sweep(e) {
    const rows = q.all.all(e);
    if (!rows.length) return;
    const boards = new Map(desk.look(e).map((b) => [b.id, b]));
    for (const r of rows) {
      const b = boards.get(r.board);
      if (!cordOf(b, r.via, r.card) || b.layout.panes.find((p) => p.id === r.via)?.key !== r.key) {
        q.drop.run(e, r.board, r.via, r.card);
        trail.tell({ do: 'key-off', who: e, key: r.key, card: r.card, via: r.via, why: 'unplugged' }, 'grant');
      }
    }
  }
  desk.onChange((email) => sweep(who(email)), 'acts');
  /** The yeses of every cord into these cards end (keys.js). */
  const refuseAll = (email, cards) => {
    for (const r of q.all.all(who(email))) if (cards.includes(r.card)) q.drop.run(who(email), r.board, r.via, r.card);
  };

  /** What's wrong with one cord, in words for the card it goes to, or ''. */
  function fault(e, b, cord, id, off) {
    const via = b.layout.panes.find((p) => p.id === cord.from),
      row = q.get.get(e, b.id, cord.from, cord.to);
    if (via?.app !== 'key' || !via.key) return 'Choose a key on the Key card that’s plugged in here.';
    if (off.has(via.id)) return 'The key plugged in here is paused.';
    if (via.key !== id)
      return 'The key plugged in here isn’t for what this card asks, or it was removed from Settings.';
    const to = b.layout.panes.find((p) => p.id === cord.to);
    if (!row || row.key !== via.key) return 'Allow this card on the Key card that’s plugged in here.';
    if (!holds(e, to, row)) return 'This card’s code has changed. Allow it again on its Key card.';
    return '';
  }
  /**
   * Why a use of a key isn't allowed, in words, or '' when it is. want: { service, place, id }, id being the saved key's or ''.
   * use says what for: { card }, a card by its id; { models: true }, the list of an AI's models, which sends no one's words;
   * or { repo: true }, reading GitHub for a Repo card. Anything else is a mistake here, and refused.
   */
  function refusal(email, use, want, seen) {
    return judged(email, use, want, seen).no;
  }
  /** The boards, pauses and switches as they are now, to judge many cards by at once, for showing them. A request that carries a key reads its own. */
  const look = (email) => ({ off: paused(email), only: only(email), boards: desk.list(who(email)) });
  /** The same with plugged: whether a cord allows it, for a custom card, which otherwise needs its own yes (keys.js). */
  function judged(email, use, want, seen = null) {
    const e = who(email);
    if (use?.repo === true)
      return { no: want.service === 'github' ? '' : 'Only GitHub’s token is for that.', plugged: false };
    if (want.service === 'github')
      return { no: 'Only Repo and Source cards read GitHub with your token.', plugged: false };
    if (use?.models === true) return { no: '', plugged: false };
    const card = typeof use?.card === 'string' ? use.card : '';
    if (!card) return { no: 'No card asked for this.', plugged: false };
    const { off, only: switched, boards } = seen || look(e),
      no = !switched.has(want.place) ? '' : want.id ? ONLY : NO_KEY;
    let plugged = false;
    // A card's id is on one board. Should two boards ever have it, each has to allow it.
    for (const b of boards) {
      const pane = b.layout.panes.find((p) => p.id === card);
      if (!pane) continue;
      let cords = b.layout.cables.filter((c) => c.in === KEY_IN && c.to === card);
      // A custom card may ask several services, each with its own key. The others use one.
      if (pane.app === 'made')
        cords = cords.filter((c) => b.layout.panes.find((p) => p.id === c.from)?.key === want.id);
      else if (cords.length > 1) return { no: 'Two keys are plugged in here. Unplug one.', plugged: false };
      if (!cords.length) {
        if (no) return { no, plugged: false };
        continue;
      }
      const wrong = cords.map((c) => fault(e, b, c, want.id, off)).find(Boolean);
      if (wrong) return { no: wrong, plugged: false };
      plugged = true;
    }
    return { no: plugged ? '' : no, plugged };
  }

  /**
   * Keep a yes. The board is saved with the cord already. y: { via, card, key, and for a custom card stamp, the code the
   * person's page showed, and said: true, once they pressed Allow for code they didn't write }. host: where that key goes.
   */
  function allow(email, board, y, host) {
    const e = who(email),
      b = desk.list(e).find((x) => x.id === board),
      via = b?.layout.panes.find((p) => p.id === y?.via),
      to = b?.layout.panes.find((p) => p.id === y?.card);
    if (via?.app !== 'key' || !to || !cordOf(b, via.id, to.id))
      return { status: 409, error: 'That cord isn’t there any more.' };
    if (!host || via.key !== y.key) return { status: 409, error: 'That Key card stands for another key now.' };
    let stamp = '';
    if (to.app === 'made') {
      const a = art(e, to.id);
      stamp = stampOf(e, to.id) || '';
      if (!a || !stamp) return { status: 409, error: 'This card’s code isn’t here any more.' };
      if (a.held)
        return { status: 403, error: 'This card’s code came in a file. Let it run first, then allow the key.' };
      if (!a.hosts.includes(host)) return { status: 403, error: `This card doesn’t ask ${host}.` };
      if (y.stamp !== stamp) return { status: 409, error: 'This card’s code has changed. Look at it again.' };
      if ((a.by !== 'you' || a.given) && y.said !== true)
        return { status: 403, error: 'Press Allow first: this card’s code isn’t yours.' };
    }
    trail.act(
      {
        do: 'key-on',
        who: e,
        key: via.key,
        card: to.id,
        via: via.id,
        board: b.id,
        ...(stamp ? { version: stamp.slice(0, 16) } : {}),
      },
      'grant',
    );
    q.add.run(e, b.id, via.id, to.id, via.key, stamp, now());
    given(e, via.key, to.id);
    return { status: 200 };
  }

  /** Save a board, and with it the yeses of the cords just plugged in: both or neither. hostOf(email, key): where a key goes.
   *  A yes that can't be given leaves its cord without one, which the Key card shows; nots: those, with why. */
  function put(email, id, body, hostOf) {
    db.exec('SAVEPOINT keycords');
    try {
      const out = desk.put(email, id, body),
        nots = [];
      if (out.status === 200)
        for (const y of (Array.isArray(body?.keys) ? body.keys : []).slice(0, 40)) {
          let r;
          try {
            r = allow(email, id, y, hostOf(email, String(y?.key)));
          } catch (err) {
            if (!err.unwritten) throw err;
            r = { status: 503, error: err.message };
          } // the board is saved all the same
          if (r.status !== 200) nots.push({ via: String(y?.via), card: String(y?.card), error: r.error });
        }
      db.exec('RELEASE keycords');
      return { ...out, ...(nots.length ? { nots } : {}) };
    } catch (err) {
      db.exec('ROLLBACK TO keycords; RELEASE keycords');
      throw err;
    }
  }

  function setPaused(email, via, on) {
    const e = who(email);
    if (!desk.list(e).some((b) => b.layout.panes.some((p) => p.id === via && p.app === 'key')))
      return { status: 404, error: 'That Key card isn’t saved yet.' };
    if (on) {
      q.pause.run(e, via);
      trail.tell({ do: 'key-paused', who: e, via }, 'grant');
    } else {
      trail.act({ do: 'key-resumed', who: e, via }, 'grant');
      q.resume.run(e, via);
    }
    return { status: 200 };
  }
  // From here on the cord decides for that card: a yes of the older kind (keys.js) would otherwise still count once it's unplugged.
  let given = () => {};
  const onYes = (fn) => {
    given = fn;
  };
  /** Whether a key is plugged into a card, with a yes or without. */
  const corded = (email, key, card) =>
    desk
      .list(who(email))
      .some((b) =>
        b.layout.cables.some(
          (c) => isKeyCord(c) && c.to === card && b.layout.panes.find((p) => p.id === c.from)?.key === key,
        ),
      );
  /** Whether the key for a place works only where it's plugged in. Turning that off lets every card use it. */
  function setOnly(email, place, on) {
    const e = who(email),
      said = {
        do: on ? 'key-plugged-only' : 'key-everywhere',
        who: e,
        service: place.startsWith('at ') ? 'other' : place,
      };
    if (on) {
      q.setOnly.run(e, place);
      trail.tell(said, 'grant');
    } else {
      trail.act(said, 'grant');
      q.unsetOnly.run(e, place);
    }
    return { status: 200 };
  }

  /** A cord's yes is taken back. The cord stays, and its Key card asks again. */
  function takeBack(email, { board, via, card }) {
    const e = who(email),
      r = q.get.get(e, board, via, card);
    if (!r) return;
    q.drop.run(e, board, via, card);
    trail.tell({ do: 'key-off', who: e, key: r.key, card, via, why: 'person' }, 'grant');
  }
  /** Whether a cord's yes counts for the code of its card as it is now. */
  const holds = (e, p, row) => p?.app !== 'made' || row.stamp === stampOf(e, p.id);

  /** The yeses of cords that still count, whole. */
  function yeses(email) {
    const e = who(email),
      boards = desk.list(e);
    return q.all.all(e).filter((r) => {
      const p = boards.find((b) => b.id === r.board)?.layout.panes.find((x) => x.id === r.card);
      return !!p && holds(e, p, r);
    });
  }
  /** For the desk: the cords that have a yes that still counts, and the Key cards that are paused. */
  const state = (email) => ({
    paused: [...paused(email)],
    cords: yeses(email).map((r) => ({ board: r.board, via: r.via, card: r.card, key: r.key })),
  });
  /** The key is gone, and every yes to it. */
  const keyGone = (email, key) => {
    q.dropKey.run(who(email), key);
  };
  /** Someone was cut off. */
  const forget = (email) => {
    for (const f of q.forget) f.run(who(email));
  };

  return {
    refusal,
    judged,
    look,
    onYes,
    corded,
    allow,
    put,
    setPaused,
    setOnly,
    only,
    state,
    keyGone,
    refuseAll,
    takeBack,
    yeses,
    forget,
  };
}

/**
 * What an agent, or a new version of a custom card, may do to the keys on a board: nothing but take away a custom card that has one.
 * was and next: the layouts. drops: a cord may go too, since the card's code no longer asks that service (made.js). Answers why not, or ''.
 */
export function keysKept(was, next, { drops = false } = {}) {
  const NO = 'Only the person whose board it is adds, changes and plugs in Key cards, on the desk.';
  const pane = (l, id) => l.panes.find((p) => p.id === id),
    same = (a, b) => a.from === b.from && a.to === b.to && a.in === b.in && a.out === b.out;
  const touches = (c) => c.in === KEY_IN || c.out === KEY_OUT,
    ids = (l) =>
      l.panes
        .filter((p) => p.app === 'key')
        .map((p) => `${p.id} ${p.key || ''} ${p.service || ''}`)
        .sort()
        .join('\n');
  if (ids(was) !== ids(next)) return NO;
  if (next.cables.some((c) => touches(c) && !was.cables.some((x) => same(x, c)))) return NO;
  for (const c of was.cables.filter(touches)) {
    const old = pane(was, c.to),
      to = pane(next, c.to),
      kept = next.cables.some((x) => same(x, c));
    if (!to) {
      if (old?.app !== 'made') return NO;
      continue;
    }
    if (to.app !== old.app || to.made !== old.made || (!kept && !drops)) return NO;
  }
  return '';
}
