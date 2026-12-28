// Invite pages (app 'flyer'): one small page a card puts online for guests, who have no account here. What's on it is typed on the card
// or comes in by its cords, and nothing of that reaches the page by itself: the owner presses Put online, and a copy of what the
// card showed then is what guests get, picture included, until the owner presses again. No chain, timer, card's code or agent can.
//   - Every guest has an address of their own, and their page says their name. It's 128 random bits, on Hetu's own site, and whoever has
//     the link can open it. A guest taken off the list loses theirs at the next press. Search engines are told to stay away.
//   - Hetu's session cookie also goes to this address, so the page has no scripts at all: a fixed layout (desk/cards/flyer-look.js), every text
//     escaped, and a policy that lets nothing run or load but its picture and fonts. A script, a form or HTML of someone's own can never be let in here.
//   - It's online only while its card is on a board and the owner may sign in. Take offline forgets the copy and every address.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bare } from './bare.js';
import {
  CSS,
  FIELDS,
  FONTS,
  LOOKS,
  MAX_GUESTS,
  fontAt,
  isMail,
  nameOf,
  outline,
  plain,
  rowsOut,
  toHtml,
} from '../../desk/cards/flyer-look.js';

export const APP = 'flyer',
  TOKEN = /^[0-9a-f]{32}$/;
const MOST = 30,
  GONE = 7 * 24 * 3600_000; // cards a person may have filled in; how long after its card was found missing one is forgotten
const FACES = Object.entries(FONTS)
  .map(
    ([file, [name, weight]]) =>
      `@font-face{font-family:${name};src:url(${fontAt(file)}) format("woff2");font-weight:${weight};font-display:swap}`,
  )
  .join('');
const STYLE = `${FACES}html,body{height:100%;margin:0}body{container-type:inline-size}.flyer{min-height:100vh;min-height:100svh}${CSS}`;
const HASH = `'sha256-${crypto.createHash('sha256').update(STYLE).digest('base64')}'`;
const BASE = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
/** What the browser may do on a guest's page: show it. */
export const HEADERS = {
  ...BASE,
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': `default-src 'none'; style-src ${HASH}; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
};
export const PICTURE_HEADERS = {
  ...BASE,
  'Cache-Control': 'private, no-cache',
  'Content-Security-Policy': "default-src 'none'; sandbox",
};

const EMPTY = { look: LOOKS[0][0], ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, ''])) };
/** Only what a page has, as text of a length it can hold. */
const cleaned = (o, was = EMPTY) => ({
  look: LOOKS.some(([k]) => k === o?.look) ? o.look : was.look,
  ...Object.fromEntries(
    Object.entries(FIELDS).map(([k, most]) => [k, typeof o?.[k] === 'string' ? plain(o[k], most) : was[k]]),
  ),
});

/** dir: the folder for the pictures. drawn(email, id): a picture a Picture card made, { path, kind }, or null. lastOf(email, card): the id of that card's last one, or ''. may(email): whether this person may have pages. */
export function makeFlyers({
  db,
  dir,
  desk,
  drawn = () => null,
  lastOf = () => '',
  may = () => true,
  base = '',
  now = Date.now,
}) {
  // live: the page as guests see it, or ''. file: its picture, a file in dir. guests: the names typed on the card.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_flyers (email TEXT NOT NULL, card TEXT NOT NULL, page TEXT NOT NULL, guests TEXT NOT NULL DEFAULT '', live TEXT NOT NULL DEFAULT '', picture TEXT NOT NULL DEFAULT '', file TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_flyer_guests (token TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, UNIQUE (email, card, key))`);
  const q = {
    get: db.prepare('SELECT * FROM desk_flyers WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT * FROM desk_flyers WHERE email = ?'),
    keep: db.prepare(
      'INSERT INTO desk_flyers (email, card, page, guests) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET page = excluded.page, guests = excluded.guests',
    ),
    live: db.prepare(
      'UPDATE desk_flyers SET live = ?, picture = ?, file = ?, kind = ?, at = ? WHERE email = ? AND card = ?',
    ),
    gone: db.prepare('UPDATE desk_flyers SET gone = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_flyers WHERE email = ? AND card = ?'),
    people: db.prepare('SELECT DISTINCT email FROM desk_flyers'),
    guest: db.prepare('SELECT * FROM desk_flyer_guests WHERE token = ?'),
    guests: db.prepare('SELECT * FROM desk_flyer_guests WHERE email = ? AND card = ? ORDER BY n'),
    let: db.prepare(
      'INSERT INTO desk_flyer_guests (token, email, card, key, name, n) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email, card, key) DO UPDATE SET name = excluded.name, n = excluded.n',
    ),
    end: db.prepare('DELETE FROM desk_flyer_guests WHERE token = ?'),
    endAll: db.prepare('DELETE FROM desk_flyer_guests WHERE email = ? AND card = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error }),
    at = (file) => path.join(dir, file),
    newId = () => crypto.randomBytes(16).toString('hex');
  const cardsOf = (e) =>
    desk
      .look(e)
      .flatMap((b) => b.layout.panes.filter((p) => p.app === APP).map((p) => ({ id: p.id, layout: b.layout })));
  const pageOf = (r) => (r ? cleaned(JSON.parse(r.page)) : EMPTY),
    forget = (file) => {
      if (file) fs.rmSync(at(file), { force: true });
    };
  /** The guests of a page that's online, each with their address. One without a key is for everyone. */
  const linksOf = (e, card) =>
    q.guests.all(e, card).map((g) => ({ key: g.key, name: g.name, link: `${base}/i/${g.token}` }));
  const all = (fn) => {
    db.exec('SAVEPOINT flyers');
    try {
      fn();
      db.exec('RELEASE flyers');
    } catch (x) {
      db.exec('ROLLBACK TO flyers; RELEASE flyers');
      throw x;
    }
  }; // a board may be saved inside another change (moves.js)
  /** The picture plugged in now: the last one that Picture card made. */
  function plugged(e, { id, layout }) {
    const cord = layout.cables.find((c) => c.to === id && c.in === 'image'),
      from = cord && layout.panes.find((p) => p.id === cord.from);
    return from?.app === 'paint' ? lastOf(e, from.id) || '' : '';
  }
  /** A card that went is noted at once, and a week later its page is gone for good, also when an old board is put back. */
  function sweep(e, cards = cardsOf(e)) {
    const on = new Set(cards.map((c) => c.id)),
      kept = new Set(desk.away.cards(e));
    for (const r of q.all.all(e)) {
      if (kept.has(r.card)) {
        if (r.gone) q.gone.run(0, e, r.card);
        continue;
      } // on a closed board: offline, and kept
      if (r.gone && r.gone < now() - GONE) {
        forget(r.file);
        all(() => {
          q.endAll.run(e, r.card);
          q.drop.run(e, r.card);
        });
      } else if (on.has(r.card)) {
        if (r.gone) q.gone.run(0, e, r.card);
      } else if (!r.gone) q.gone.run(now(), e, r.card);
    }
  }
  desk.onChange((email) => sweep(who(email)), 'acts');
  /** For everyone, once a day (server.js). */
  const tidy = () => {
    for (const { email } of q.people.all()) sweep(email);
  };
  tidy();
  /** The card, once what's kept of cards that are gone is tidied, or null when it isn't on a saved board. */
  const here = (e, card) => {
    const cards = cardsOf(e);
    sweep(e, cards);
    return cards.find((c) => c.id === card) || null;
  };
  const MISSING = 'That card isn’t on a saved board.';

  function state(email, card) {
    const e = who(email),
      c = here(e, card);
    if (!c) return no(404, MISSING);
    const r = q.get.get(e, card);
    return {
      status: 200,
      page: pageOf(r),
      guests: r?.guests || '',
      picture: plugged(e, c),
      at: r?.live ? r.at : 0,
      live: r?.live ? { page: JSON.parse(r.live), picture: r.picture, guests: linksOf(e, card) } : null,
    };
  }
  /** change: { page, guests: names typed one to a line }. It stays on the card: guests see nothing of it yet. */
  function save(email, card, change) {
    const e = who(email);
    if (!here(e, card)) return no(404, MISSING);
    const r = q.get.get(e, card);
    if (!r && q.all.all(e).length >= MOST) return no(409, `There’s room for ${MOST} Invite pages. Delete one first.`);
    q.keep.run(
      e,
      card,
      JSON.stringify(cleaned(change?.page, pageOf(r))),
      typeof change?.guests === 'string' ? plain(change.guests, 16_000) : r?.guests || '',
    );
    return { status: 200 };
  }
  /** Put it online, or change what's there: exactly what the card showed, { page, picture, guests: [{ key, name }] }. A picture other than the one plugged in now is turned down. */
  function online(email, card, seen) {
    const e = who(email),
      c = here(e, card);
    if (!c) return no(404, MISSING);
    if (!may(e)) return no(403, 'Only whoever this Hetu belongs to can put a page online.');
    const page = cleaned(seen?.page),
      id = String(seen?.picture || ''),
      given = Array.isArray(seen?.guests) ? seen.guests : [];
    if (!page.title.trim()) return no(400, 'Give it a title first.');
    if (page.reply.trim() && !isMail(page.reply.trim()))
      return no(400, 'The address for answers doesn’t look like an email address.');
    const guests = given.map((g) => ({
      key: typeof g?.key === 'string' ? g.key.slice(0, 100) : '',
      name: nameOf(g?.name),
    }));
    if (
      guests.length > MAX_GUESTS ||
      guests.some((g) => !g.key || !g.name) ||
      new Set(guests.map((g) => g.key)).size < guests.length
    )
      return no(400, `The guest list can’t be read. It takes ${MAX_GUESTS} names at most.`);
    if (id !== plugged(e, c)) return no(409, 'The picture has changed. Look at the page again, then press once more.');
    const pic = id ? drawn(e, id) : null;
    if (id && !pic) return no(409, 'That picture isn’t kept any more. Make it again first.');
    const clean = pic ? bare(fs.readFileSync(pic.path)) : null; // without the prompt, or whatever else its maker wrote into the file
    if (pic && !clean) return no(409, 'That picture can’t be read. Make another one.');
    let r = q.get.get(e, card);
    if (!r) {
      const kept = save(e, card, { page });
      if (kept.status !== 200) return kept;
      r = q.get.get(e, card);
    }
    // The new picture gets a name of its own, so that what's online never mixes an old page with a new picture.
    const file = pic ? newId() : '';
    if (pic) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(at(file), clean, { mode: 0o600 });
    }
    try {
      all(() => {
        const list = guests.length ? guests : [{ key: '', name: '' }],
          stay = new Set(list.map((g) => g.key));
        for (const g of q.guests.all(e, card)) if (!stay.has(g.key)) q.end.run(g.token);
        list.forEach((g, n) => q.let.run(newId(), e, card, g.key, g.name, n)); // someone who was on it keeps their address
        q.live.run(JSON.stringify(page), id, file, pic?.kind || '', now(), e, card);
      });
    } catch (x) {
      forget(file);
      throw x;
    }
    forget(r.file);
    return state(e, card);
  }
  /** Take it offline. The addresses are gone for good: put online again, everyone gets another. */
  function offline(email, card) {
    const e = who(email),
      r = q.get.get(e, card);
    if (r) {
      all(() => {
        q.endAll.run(e, card);
        q.live.run('', '', '', '', 0, e, card);
      });
      forget(r.file);
    }
    return state(e, card);
  }

  /** What's behind an address that a guest opened, { r, g }, or null: also when its card was deleted, or its owner may no longer sign in. */
  function opened(token) {
    const g = TOKEN.test(String(token)) ? q.guest.get(token) : null;
    if (!g || !may(g.email)) return null;
    const cards = cardsOf(g.email),
      on = cards.some((c) => c.id === g.card),
      was = q.get.get(g.email, g.card);
    if (!on || was?.gone) sweep(g.email, cards);
    const r = on && q.get.get(g.email, g.card);
    return r?.live ? { r, g } : null;
  }
  /** The page for a guest, as HTML, or null. */
  function page(token) {
    const o = opened(token);
    if (!o) return null;
    const p = cleaned(JSON.parse(o.r.live));
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">${toHtml(['title', {}, p.title.trim()])}<style>${STYLE}</style></head><body>${toHtml(outline(p, { guest: o.g.name, picture: o.r.file ? `/i/${token}/picture?${o.r.at}` : '' }))}</body></html>`;
  }
  /** Its picture, { path, kind, size }, or null. */
  function picture(token) {
    const r = opened(token)?.r;
    if (!r?.file) return null;
    try {
      return { path: at(r.file), kind: r.kind, size: fs.statSync(at(r.file)).size };
    } catch {
      return null;
    }
  }
  /** What the card gives out while it's online: every guest with their address, as rows. */
  const textOf = (email, card) => {
    const all_ = linksOf(who(email), card);
    return all_.length ? JSON.stringify(rowsOut(all_)) : '';
  };
  /** The same words on a new card (copies.js). The page isn't online, and nobody is on its guest list. */
  function copy(email, from, card) {
    const e = who(email),
      r = q.get.get(e, from);
    if (!r) return { status: 200 };
    if (q.all.all(e).length >= MOST) return no(409, `There’s room for ${MOST} Invite pages. Delete one first.`);
    q.keep.run(e, card, r.page, '');
    return { status: 200 };
  }
  return { copy, state, save, online, offline, page, picture, textOf, tidy };
}
