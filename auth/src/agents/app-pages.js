// Pages of connected apps that Fran put on a card (desk/cards/app-page.js): which page each card shows, and its text as it was last read. It runs in the
// process that holds the sign-ins (app-apart.js), so the text is never in the desk's database or its backups.
//
// - Only Fran chooses a page, and only the steps here read one: a search, and one page. READS has the tool and the fields for each app, so nobody
//   can ask for another. It goes through the gate like an agent's use, but by none of the agents' switches.
// - A page is read once for all its cards, when a card is looked at and what's kept is older than FRESH, or on a press.
// - The text is sealed like the sign-ins, and goes with the last card that shows it, when the app is disconnected, or when the app says the page is gone.
import { readFound, readPage, pageId } from './app-page-text.js';
import { AppTrouble, clean } from './app-net.js';

export const FRESH = 60_000, // a look sooner than this after the last one shows what's kept
  SOON = 5000, // and a press sooner than this
  A_MINUTE = 30, // questions to the apps, for all cards together
  MOST_CARDS = 200;
/** For each app: how a page is found and read, and what the answer says. */
export const READS = {
  notion: {
    name: 'Notion',
    find: { tool: 'notion-search', of: (q) => ({ query: q, page_size: 10 }), read: readFound },
    page: { tool: 'notion-fetch', of: (id) => ({ id }), read: readPage },
    id: pageId,
    gone: /object_not_found|could not find|not found|"status":\s*404|restricted_resource/i,
  },
};

/** store: app-store.js. ask(app, tool, input, signal): one reading through the gate. */
export function makeAppPages({ db, store, ask, trail, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_app_cards (email TEXT NOT NULL, card TEXT NOT NULL, app TEXT NOT NULL, page TEXT NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_app_pages (app TEXT NOT NULL, page TEXT NOT NULL, at INTEGER NOT NULL, box BLOB NOT NULL, PRIMARY KEY (app, page));`);
  const q = {
    card: db.prepare('SELECT * FROM desk_app_cards WHERE email = ? AND card = ?'),
    count: db.prepare('SELECT count(*) AS n FROM desk_app_cards WHERE email = ?'),
    cards: db.prepare('SELECT card FROM desk_app_cards WHERE email = ?'),
    put: db.prepare('INSERT OR REPLACE INTO desk_app_cards (email, card, app, page) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_app_cards WHERE email = ? AND card = ?'),
    dropApp: db.prepare('DELETE FROM desk_app_cards WHERE app = ?'),
    page: db.prepare('SELECT * FROM desk_app_pages WHERE app = ? AND page = ?'),
    keep: db.prepare('INSERT OR REPLACE INTO desk_app_pages (app, page, at, box) VALUES (?, ?, ?, ?)'),
    unkeep: db.prepare('DELETE FROM desk_app_pages WHERE app = ? AND page = ?'),
    unkeepApp: db.prepare('DELETE FROM desk_app_pages WHERE app = ?'),
    orphans: db.prepare(
      'DELETE FROM desk_app_pages WHERE NOT EXISTS (SELECT 1 FROM desk_app_cards c WHERE c.app = desk_app_pages.app AND c.page = desk_app_pages.page)',
    ),
  };
  const under = new Map(), // an app and a page → the reading that's under way
    asked = new Map(), // email → when the last ones were
    no = (status, error) => ({ status, error }),
    bound = (app, page) => ['page', app, page];
  const mine = (email, id) => {
    const r = store.app(String(id));
    return r && r.email === email && Object.hasOwn(READS, r.kind) ? r : null;
  };
  const tooMany = (email) => {
    const t = (asked.get(email) ?? []).filter((at) => at > now() - 60_000);
    asked.set(email, t);
    if (t.length >= A_MINUTE) return true;
    t.push(now());
    return false;
  };
  function kept(app, page) {
    const r = q.page.get(app, page),
      is = r && store.open(bound(app, page), r.box);
    return is ? { ...is, at: r.at } : null;
  }
  const over = (r) => r.state !== 'on';
  const SIGN_IN = (r) => `Hetu’s sign-in to ${r.name} ended. Sign in again in Settings, under Connected apps.`;

  /** Read a page now. Answers { is } or { trouble, gone }. */
  function read(r, page, card) {
    const key = `${r.id} ${page}`;
    if (!under.has(key))
      under.set(
        key,
        reading(r, page, card).finally(() => under.delete(key)),
      );
    return under.get(key);
  }
  async function reading(r, page, card) {
    if (over(r)) return { trouble: SIGN_IN(r) };
    if (READS[r.kind].id(page) !== page) return { trouble: 'That isn’t a page any more. Choose it again.' };
    if (tooMany(r.email)) return { trouble: 'That’s a lot of reading at once. It goes on in a minute.' };
    const its = READS[r.kind];
    let said;
    try {
      said = await ask(r, its.page.tool, its.page.of(page));
    } catch (err) {
      if (!(err instanceof AppTrouble)) throw err;
      // An app may also say it as an error of its own.
      if (!err.said || !its.gone.test(err.said)) return { trouble: err.message };
      said = { failed: true, text: err.said };
    }
    if (!store.app(r.id)) return { trouble: 'That app was disconnected.' };
    if (said.failed) {
      if (!its.gone.test(said.text)) return { trouble: `${r.name} couldn’t give that page just now.` };
      q.unkeep.run(r.id, page);
      return { gone: true, trouble: 'That page is gone, or this sign-in can’t open it any more.' };
    }
    const is = its.page.read(said.text, page);
    if (!is) return { trouble: `What ${r.name} sent can’t be read.` };
    if (is.table) return { trouble: 'That’s a database. This card shows pages.' };
    store.used(r.id, now());
    trail.tell({ do: 'app-page', who: r.email, app: r.id, card, how: 'read', chars: is.text.length }, 'look');
    return { is };
  }
  const keep = (r, page, is) => q.keep.run(r.id, page, now(), store.seal(bound(r.id, page), is));

  /** The apps a card can show a page of. */
  const apps = (email) =>
    store
      .apps(email)
      .filter((r) => Object.hasOwn(READS, r.kind))
      .map((r) => ({ id: r.id, kind: r.kind, name: r.name, over: over(r) }));
  /** What a card shows: { apps, page }, page being null before one is chosen. */
  function shown(email, card, trouble = '') {
    const c = q.card.get(email, card),
      r = c && mine(email, c.app);
    if (!r) return { status: 200, apps: apps(email), page: null };
    const is = kept(c.app, c.page);
    return {
      status: 200,
      apps: apps(email),
      page: { app: r.name, kind: r.kind, id: c.page, ...(is ?? { title: '', url: '', text: '', edited: 0, at: 0 }) },
      ...(trouble || over(r) ? { trouble: trouble || SIGN_IN(r) } : {}),
    };
  }
  /** The card is looked at. now_: Fran pressed for it. */
  async function look(email, card, now_ = false) {
    const c = q.card.get(email, card),
      r = c && mine(email, c.app);
    if (!r) return shown(email, card);
    const had = q.page.get(c.app, c.page);
    if (had && had.at > now() - (now_ ? SOON : FRESH)) return shown(email, card);
    const got = await read(r, c.page, card),
      still = q.card.get(email, card);
    // Another page was chosen meanwhile, or the card went.
    if (got.is && still?.app === c.app && still.page === c.page) keep(r, c.page, got.is);
    if (got.is) return shown(email, card);
    if (now_ || got.gone)
      trail.tell({ do: 'app-page', who: email, app: r.id, card, how: got.gone ? 'gone' : 'failed' });
    return shown(email, card, got.trouble);
  }
  async function find(email, app, words) {
    const r = mine(email, app),
      s = clean(words, 200);
    if (!r) return no(404, 'That app isn’t connected any more.');
    if (over(r)) return no(409, SIGN_IN(r));
    if (!s) return { status: 200, found: [] };
    if (tooMany(email)) return no(429, 'That’s a lot of searching at once. Try again in a minute.');
    const its = READS[r.kind].find;
    try {
      const said = await ask(r, its.tool, its.of(s));
      if (said.failed) return no(409, `${r.name} couldn’t search just now.`);
      return { status: 200, found: its.read(said.text) };
    } catch (err) {
      if (err instanceof AppTrouble) return no(409, err.message);
      throw err;
    }
  }
  /** Fran chose a page for a card: its id or a link to it. It's read first, and only then is it the card's. */
  async function choose(email, card, app, what) {
    const r = mine(email, app);
    if (!r) return no(404, 'That app isn’t connected any more.');
    const page = READS[r.kind].id(what);
    if (!page) return no(400, `That isn’t a link to a page in ${READS[r.kind].name}.`);
    if (!q.card.get(email, card) && q.count.get(email).n >= MOST_CARDS)
      return no(409, `There’s room for ${MOST_CARDS} of these cards.`);
    const got = await read(r, page, card);
    if (!got.is) return no(409, got.trouble);
    if (!mine(email, app)) return no(404, 'That app isn’t connected any more.');
    q.put.run(email, card, r.id, page);
    keep(r, page, got.is);
    q.orphans.run();
    trail.tell({ do: 'app-page', who: email, app: r.id, card, how: 'chosen' });
    return shown(email, card);
  }
  /** Another card shows the same page: a copy. */
  function copy(email, from, card) {
    const c = q.card.get(email, from);
    if (c && q.count.get(email).n < MOST_CARDS) q.put.run(email, card, c.app, c.page);
  }
  function drop(email, cards) {
    for (const card of cards) q.drop.run(email, String(card));
    q.orphans.run();
  }
  return {
    shown,
    look,
    find,
    choose,
    copy,
    drop,
    cards: (email) => q.cards.all(email).map((r) => r.card),
    /** An app was disconnected. */
    parted(app) {
      q.dropApp.run(app);
      q.unkeepApp.run(app);
    },
    /** Signed in again, perhaps as somebody else: the cards stay, and what was read goes. */
    anew: (app) => void q.unkeepApp.run(app),
  };
}
