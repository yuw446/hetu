// The versions of a board: what it was after each change that matters, who made it and when. The popup is desk/boards/history.js.
//
// A version is the whole board: its cards and where they sit, its cords, what its Semantic cards are asked, the patches of its Pd
// cards, and which version of each custom card it had. Not kept: answers, a note's title or text (notes have versions of their
// own), and what lives elsewhere, like API keys and webhook addresses. Moving, resizing, folding or sliding makes no version.
//
// Going back to one makes a new version like it, so nothing is lost and it can be undone the same way. Its triggers come back off.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { migrate } from '../../desk/boards/layout.js';
import { picturesInto, portsOf, withoutCircles } from '../../desk/cords/patch.js';
import { repointed } from '../../desk/boards/front-rules.js';
import { KINDS } from '../../desk/agents/board-ai.js';
import { makeCordsLately } from './cords-lately.js';

const TOGETHER = 2 * 60_000; // a person's changes this close together are one version
const GONE_DAYS = 30; // how long a deleted board's versions are kept, as long as a note in the bin
const PAGE = 100; // how many versions the popup gets at a time
const PLACE = 'x y w h fits collapsed sockets folded column arrange open view value wait'.split(' '); // how a card sits or stands, not what it does. Going back to one that waited for Start makes it wait again
const RECORDS = new Set(['capture', 'camera', 'screen', 'media', 'mic', 'listen']); // cards that hold a picture, a recording or a file in the page

const zip = (x) => zlib.gzipSync(JSON.stringify(x)),
  unzip = (b) => JSON.parse(zlib.gunzipSync(b).toString('utf8'));
const unpack = (b) => {
  const d = unzip(b);
  return { ...d, layout: migrate(d.layout) };
};
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const cordKey = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`;
/** A card without how it sits. Its controls, and the blocks of its answer that are plugged in, follow from its cords, which are compared by themselves. A Semantic card's title and its placeholders are from its prompt, which is compared by itself. */
const settings = (p) =>
  Object.entries(p)
    .filter(
      ([k]) =>
        !PLACE.includes(k) &&
        !['controls', 'blocks'].includes(k) &&
        !(['title', 'blanks'].includes(k) && ['ai', 'paint'].includes(p.app)),
    )
    .sort(([a], [b]) => (a < b ? -1 : 1));
const setting = (p) => JSON.stringify(settings(p));
const bare = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !PLACE.includes(k)));
/** The board's own icon and colour. */
const lookOf = ({ icon = null, colour = null }) => ({ icon, colour });
/** Who runs the AI on it, as text, by kind. */
const aiOf = ({ ai }) =>
  Object.fromEntries(
    KINDS.map((k) => [
      k,
      ai?.[k] ? [ai[k].who, ai[k].model, ai[k].hurry ? 'stops when it’s off' : ''].filter(Boolean).join(', ') : null,
    ]),
  );
const essence = (d) =>
  JSON.stringify([
    d.name,
    d.layout.panes.map(setting).sort(),
    d.layout.cables
      .map((c) =>
        c.nth || c.as || c.style ? `${cordKey(c)} ${c.nth || ''} ${c.as || ''} ${c.style || ''}` : cordKey(c),
      )
      .sort(),
    Object.entries(d.asks).sort(),
    Object.entries(d.made).sort(),
    ...(Object.keys(d.patches || {}).length ? [Object.entries(d.patches).sort()] : []),
    ...(d.layout.icon || d.layout.colour ? [lookOf(d.layout)] : []),
    ...(d.ai ? [KINDS.map((k) => aiOf(d)[k])] : []),
  ]);
/** Whether two versions are the same but for where things sit. One from before patches were kept says nothing about them. */
const same = (was, now) => essence(was) === essence(was.patches ? now : { ...now, patches: {} });

/** What changed from one version to the next: [{ kind, card, … }], a card being its pane without where it sits. */
export function changes(was, now) {
  const a = new Map(was.layout.panes.map((p) => [p.id, p])),
    b = new Map(now.layout.panes.map((p) => [p.id, p])),
    out = [];
  if (was.name !== now.name) out.push({ kind: 'renamed', was: was.name, now: now.name });
  const x = { ...lookOf(was.layout), ...aiOf(was) },
    y = { ...lookOf(now.layout), ...aiOf(now) },
    looks = Object.keys(x).filter((key) => x[key] !== y[key]);
  if (looks.length) out.push({ kind: 'set', sets: looks.map((key) => ({ key, was: x[key], now: y[key] })) });
  for (const [id, p] of b)
    if (!a.has(id)) out.push({ kind: 'added', card: bare(p), ...(now.asks[id] ? { now: now.asks[id] } : {}) });
  for (const [id, p] of a)
    if (!b.has(id)) out.push({ kind: 'removed', card: bare(p), ...(was.asks[id] ? { was: was.asks[id] } : {}) });
  for (const [id, p] of b) {
    const old = a.get(id);
    if (!old) continue;
    if ((was.asks[id] || '') !== (now.asks[id] || ''))
      out.push({ kind: 'prompt', card: bare(p), was: was.asks[id] || '', now: now.asks[id] || '' });
    if (p.made && was.made[p.made] && now.made[p.made] && was.made[p.made] !== now.made[p.made])
      out.push({ kind: 'code', card: bare(p), was: was.made[p.made], now: now.made[p.made] });
    if (was.patches && now.patches && was.patches[id] !== now.patches[id]) out.push({ kind: 'patch', card: bare(p) });
    if (setting(old) === setting(p)) continue;
    const x = Object.fromEntries(settings(old)),
      y = Object.fromEntries(settings(p)),
      sets = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
        (k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]),
      );
    out.push({
      kind: 'set',
      card: bare(p),
      sets: sets.map((key) => ({ key, was: x[key] ?? null, now: y[key] ?? null })),
    });
  }
  // What the pictures that a card joins are called, in their order. Another one plugged in is told of as that.
  const joined = (l, id) =>
      picturesInto(l, id).map((c, i) => `${c.as || `Picture ${i + 1}`}${c.style ? ' (style only)' : ''}`),
    ends = (l, id) => picturesInto(l, id).map(cordKey).sort().join('\n');
  for (const [id, p] of b)
    if (['paint', 'places'].includes(p.app) && a.has(id) && ends(was.layout, id) === ends(now.layout, id)) {
      const x = joined(was.layout, id),
        y = joined(now.layout, id),
        order = (l) => picturesInto(l, id).map(cordKey).join('\n');
      if (String(x) !== String(y) || order(was.layout) !== order(now.layout))
        out.push({ kind: 'set', card: bare(p), sets: [{ key: 'joins', was: x.join(', '), now: y.join(', ') }] });
    }
  const ca = new Set(was.layout.cables.map(cordKey)),
    cb = new Set(now.layout.cables.map(cordKey));
  // An end inside a board card (desk/boards/nest.js) is told of as that card.
  const end = (cards, id) => cards.get(id) || cards.get(id.split('.')[0]),
    cord = (kind, c, from) => {
      const f = end(from, c.from),
        t = end(from, c.to);
      return { kind, card: bare(f), out: c.out, to: bare(t), in: c.in };
    };
  for (const c of now.layout.cables) if (!ca.has(cordKey(c))) out.push(cord('plugged', c, b));
  for (const c of was.layout.cables) if (!cb.has(cordKey(c))) out.push(cord('unplugged', c, a));
  return out;
}
/** The same in short, for the list: no text that was changed, a card only by what names it, and for a cord the card at its other end too. */
const brief = ({ kind, card, to, sets }) => ({
  kind,
  ...(card ? { card } : {}),
  ...(to ? { to } : {}),
  ...(sets ? { sets: sets.map((s) => ({ key: s.key, on: !!s.now })) } : {}),
});
/** What a version changed since the last one that can be read. The first one brought all it has. */
const since = (older, doc) =>
  changes(older || { name: doc.name, layout: { panes: [], cables: [] }, asks: {}, made: {}, patches: {} }, doc);

/** Everything a version holds that someone may have typed, by where it stands. */
function typed(d) {
  const out = new Map([['name', d.name]]);
  for (const p of d.layout.panes) {
    if (p.title) out.set(`${p.id} title`, p.title);
    if (p.name) out.set(`${p.id} name`, p.name);
    if (p.hint) out.set(`${p.id} hint`, p.hint);
    if (p.look) out.set(`${p.id} look`, p.look);
    if (p.question) out.set(`${p.id} question`, p.question);
    for (const [i, x] of (p.boxes || []).entries())
      for (const k of ['name', 'words']) if (x[k]) out.set(`${p.id} box ${i} ${k}`, x[k]);
    for (const [i, w] of (p.ways || []).entries()) if (w) out.set(`${p.id} way ${i}`, w);
  }
  for (const [id, ask] of Object.entries(d.asks)) out.set(`${id} ask`, ask);
  return out;
}
const HAN = /\p{Script=Han}/u;
/** What a patch says: the text of its files without where its boxes sit and how they're joined, which every patch has. */
const said = (doc) =>
  (doc ? Object.values(JSON.parse(doc).files || {}) : []).map((t) =>
    String(t)
      .replace(/^#(?:N canvas|X connect|X coords|X restore)[^;]*;/gm, '')
      .replace(/^#X \w+ -?\d+ -?\d+/gm, ''),
  );
/** The words in what someone typed: short ones left out, since they're everywhere. Chinese has no spaces, so each two characters. */
function words(d, patchText) {
  const out = new Set();
  for (const text of [...typed(d).values(), ...Object.values(d.patches || {}).flatMap((h) => said(patchText(h)))])
    for (const w of [...text.split(/\s+/), ...text.split(/[^\p{L}\p{N}]+/u)]) {
      if (HAN.test(w)) {
        const c = [...w];
        for (let i = 0; i + 1 < c.length; i++) if (HAN.test(c[i]) && HAN.test(c[i + 1])) out.add(c[i] + c[i + 1]);
      } else if (w.length >= (/\d/.test(w) ? 3 : 4)) out.add(w);
    }
  return out;
}
/** Whether a version holds any of the words another one brought. Words, since the text around a slip is often edited later:
 *  it would rather name a version too many than miss one. */
const holds = (d, brought, patchText) => {
  const has = words(d, patchText);
  return brought.some((w) => has.has(w));
};

const thing = (id) => `board:${id}`; // a board's name in the signed history

/** seals: signs each version (seal.js), or null where nothing is signed, as in the copy on a computer. salt: what its fingerprint there was made with; it goes with doc.
 *  closedOn(email, id): the cards closed on it that can still come back (closed.js), as panes.
 *  boardOf(email, id): the board as it's saved now, { name, layout }, or null. boardsOf(email): all of them, [{ id, name, layout }]. */
export function makeHistory({ db, now = Date.now, boardOf, boardsOf, seals = null, closedOn = () => [] }) {
  // by: 'you' on the desk, 'claude' through the MCP, or '' for a board as it was when recording began. doc is empty once it's
  // blanked, and mark then tells whether the board has changed since. gone_at: when its board was deleted. back: the version it
  // went back to. fixed: it was shared or installed (origin.js), so the next change makes a new one, however soon. patches: its Pd cards' patches, { card: hash }, each kept once in desk_history_files however many versions have it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_history (email TEXT NOT NULL, board TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL,
      by TEXT NOT NULL, said TEXT NOT NULL, doc BLOB, mark TEXT NOT NULL DEFAULT '', gone_at INTEGER, PRIMARY KEY (email, board, n));
    CREATE INDEX IF NOT EXISTS desk_history_gone ON desk_history (gone_at) WHERE gone_at IS NOT NULL;
    CREATE TABLE IF NOT EXISTS desk_history_files (email TEXT NOT NULL, hash TEXT NOT NULL, doc BLOB NOT NULL, PRIMARY KEY (email, hash));`);
  const columns = new Set(
    db
      .prepare('PRAGMA table_info(desk_history)')
      .all()
      .map((c) => c.name),
  );
  if (!columns.has('back')) db.exec('ALTER TABLE desk_history ADD COLUMN back INTEGER');
  if (!columns.has('patches')) db.exec("ALTER TABLE desk_history ADD COLUMN patches TEXT NOT NULL DEFAULT '{}'");
  if (!columns.has('fixed')) db.exec('ALTER TABLE desk_history ADD COLUMN fixed INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('salt')) db.exec("ALTER TABLE desk_history ADD COLUMN salt TEXT NOT NULL DEFAULT ''");
  const q = {
    last: db.prepare('SELECT * FROM desk_history WHERE email = ? AND board = ? ORDER BY n DESC LIMIT 1'),
    before: db.prepare(
      'SELECT * FROM desk_history WHERE email = ? AND board = ? AND n < ? AND doc IS NOT NULL ORDER BY n DESC LIMIT 1',
    ),
    one: db.prepare('SELECT * FROM desk_history WHERE email = ? AND board = ? AND n = ?'),
    list: db.prepare(
      'SELECT * FROM desk_history WHERE email = ? AND board = ? AND gone_at IS NULL AND n < ? ORDER BY n DESC LIMIT ?',
    ),
    whole: db.prepare('SELECT * FROM desk_history WHERE email = ? AND board = ? ORDER BY n'),
    kept: db.prepare('SELECT n, doc FROM desk_history WHERE email = ? AND board = ? AND doc IS NOT NULL ORDER BY n'),
    rows: db.prepare('SELECT rowid AS id FROM desk_history WHERE email = ?'),
    row: db.prepare('SELECT doc FROM desk_history WHERE rowid = ?'),
    save: db.prepare(
      "INSERT OR REPLACE INTO desk_history (email, board, n, at, by, said, doc, patches, back, salt) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?)",
    ),
    again: db.prepare('UPDATE desk_history SET doc = ?, patches = ?, salt = ? WHERE email = ? AND board = ? AND n = ?'),
    fix: db.prepare('UPDATE desk_history SET fixed = 1 WHERE email = ? AND board = ? AND n = ?'),
    drop: db.prepare('DELETE FROM desk_history WHERE email = ? AND board = ? AND n = ?'),
    blank: db.prepare(
      "UPDATE desk_history SET doc = NULL, patches = '{}', salt = '', mark = ? WHERE email = ? AND board = ? AND n = ?",
    ),
    gone: db.prepare('UPDATE desk_history SET gone_at = ? WHERE email = ? AND board = ?'),
    old: db.prepare('SELECT DISTINCT email, board FROM desk_history WHERE gone_at < ?'),
    prune: db.prepare('DELETE FROM desk_history WHERE gone_at < ?'),
    every: db.prepare('SELECT * FROM desk_history ORDER BY email, board, n'),
    salted: db.prepare('UPDATE desk_history SET salt = ? WHERE email = ? AND board = ? AND n = ?'),
    file: db.prepare('SELECT doc FROM desk_history_files WHERE email = ? AND hash = ?'),
    addFile: db.prepare('INSERT OR IGNORE INTO desk_history_files (email, hash, doc) VALUES (?, ?, ?)'),
    dropFiles: db.prepare(
      'DELETE FROM desk_history_files AS f WHERE NOT EXISTS (SELECT 1 FROM desk_history h WHERE h.email = f.email AND instr(h.patches, f.hash))',
    ),
  };
  // Prompts, custom cards, patches and webhooks are kept by ai.js, made.js and patches.js, which may not be set up here.
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"),
    ready = new Map();
  const on = (table, sql) => {
    if (!ready.has(sql)) {
      if (!has.get(table)) return null;
      ready.set(sql, db.prepare(sql));
    }
    return ready.get(sql);
  };
  const from = (table, sql, ...args) => on(table, sql)?.get(...args);
  const askOf = (e, card) => from('desk_ai', 'SELECT ask FROM desk_ai WHERE email = ? AND card = ?', e, card)?.ask;
  const madeOf = (e, id) =>
    from(
      'desk_made',
      'SELECT m.version, m.name, v.ports FROM desk_made m JOIN desk_made_versions v ON v.email = m.email AND v.id = m.id AND v.n = m.version WHERE m.email = ? AND m.id = ?',
      e,
      id,
    );
  const patchOf = (e, card) =>
    from('desk_patches', 'SELECT doc FROM desk_patches WHERE email = ? AND card = ?', e, card)?.doc;
  const fileOf = (e, h) => {
    const r = q.file.get(e, h);
    return r ? unzip(r.doc) : '';
  };

  /** The board as a version keeps it. */
  function snapshot(email, { name, layout, ai }) {
    const asks = {},
      made = {},
      patches = {},
      files = new Map();
    const panes = layout.panes.map((p) => {
      if (['ai', 'paint'].includes(p.app)) {
        const ask = askOf(email, p.id);
        if (ask) asks[p.id] = ask;
      }
      if (p.app === 'pd') {
        const doc = patchOf(email, p.id);
        if (doc) {
          patches[p.id] = hash(doc);
          files.set(patches[p.id], doc);
        }
      }
      if (p.made) {
        const v = madeOf(email, p.made)?.version;
        if (v) made[p.made] = v;
      }
      if (p.app !== 'note') return p;
      const { title, ...rest } = p;
      return rest;
    });
    return { doc: { name, layout: { ...layout, panes }, ...(ai ? { ai } : {}), asks, made, patches }, files };
  }

  /** Sign version n as it's about to be kept, and answer its salt. by: whose version it is. how: 'kept' when it's the same version, only with where things sit now. */
  const sign = (e, id, n, doc, by, at, how = 'save') =>
    seals?.seal(e, thing(id), { do: how, n, text: JSON.stringify(doc), by, at }) ?? '';
  /** fn(), whole or not at all: a version is never kept without its entry in the signed history, nor the other way round. */
  function whole(fn) {
    db.exec('SAVEPOINT version');
    try {
      const r = fn();
      db.exec('RELEASE version');
      return r;
    } catch (err) {
      db.exec('ROLLBACK TO version; RELEASE version');
      throw err;
    }
  }
  // What was there before signing began is signed once, as it is that day.
  const left = new Map(); // boards that were deleted already, whose versions are still here
  seals?.begin(
    'board',
    () => q.every.all(),
    (v) => {
      if (v.gone_at) left.set(`${v.email} ${v.board}`, v);
      const salt = seals.seal(v.email, thing(v.board), {
        do: 'found',
        n: v.n,
        by: v.by,
        at: v.at,
        ...(v.doc ? { text: zlib.gunzipSync(v.doc).toString('utf8') } : { blank: true }),
      });
      if (salt) q.salted.run(salt, v.email, v.board, v.n);
    },
    () => {
      for (const v of left.values()) seals.seal(v.email, thing(v.board), { do: 'gone', by: 'you' });
    },
  );

  // What a blanked version is known by, so that the same board saved again isn't a new version. Nobody can try out from it what the words were:
  // it takes the history's key, or without one a secret that lasts until the next start. Marks from any other time go.
  const secret = crypto.randomBytes(32),
    markOf = (d) =>
      seals
        ? seals.mark(essence(d))
        : `r:${crypto.createHmac('sha256', secret).update(essence(d)).digest('base64url')}`;
  db.exec("UPDATE desk_history SET mark = '' WHERE mark <> '' AND mark NOT LIKE 's:%'");

  /** Keep a board as it is now, if it has changed. back: the version it just went back to. It never throws: a board has to save
   *  even when its history can't. */
  function record(email, id, by, back = null) {
    try {
      whole(() => recorded(email, id, by, back));
    } catch (err) {
      console.error('board history:', String(err?.message || err));
    }
  }
  function recorded(email, id, by, back) {
    const e = String(email).toLowerCase(),
      b = boardOf(e, id);
    if (!b) return;
    prune();
    let last = q.last.get(e, id);
    if (last?.gone_at) {
      q.gone.run(null, e, id);
      seals?.seal(e, thing(id), { do: 'back' });
      last = q.last.get(e, id);
    } // a device that hadn't heard brought it back
    const { doc, files } = snapshot(e, b),
      was = last?.doc ? unpack(last.doc) : null,
      patches = JSON.stringify(doc.patches);
    const keep = () => {
      for (const [h, text] of files) q.addFile.run(e, h, zip(text));
    };
    const save = (n, at) => {
      keep();
      q.save.run(e, id, n, at, by, zip(doc), patches, back, sign(e, id, n, doc, by, at));
    };
    if (!last) return save(1, now());
    if (was ? same(was, doc) : last.mark === markOf(doc)) {
      if (was && !was.patches) {
        keep();
        q.again.run(zip(doc), patches, sign(e, id, last.n, doc, last.by, last.at, 'kept'), e, id, last.n);
      }
      return;
    }
    if (!was || back || last.back || last.fixed || by !== 'you' || last.by !== 'you' || now() - last.at >= TOGETHER)
      return save(last.n + 1, now());
    // More of the same change: it joins the version before, and one that's undone again leaves none.
    const row = last.n > 1 ? q.one.get(e, id, last.n - 1) : null;
    if (row?.doc && same(unpack(row.doc), doc)) {
      q.drop.run(e, id, last.n);
      seals?.seal(e, thing(id), { do: 'undone', less: [last.n], by });
    } else save(last.n, last.at);
    q.dropFiles.run();
  }

  /** Keep the newest version as it is, since a copy elsewhere is made from it. Answers its number, or 0 when it can't be kept. */
  function fix(email, id) {
    const e = String(email).toLowerCase();
    record(e, id, q.last.get(e, id) ? 'you' : ''); // a board that hasn't changed since recording began has none yet
    const n = q.last.get(e, id)?.n || 0;
    if (n) q.fix.run(e, id, n);
    return n;
  }

  /** Versions of boards deleted long enough ago go for good, with all but the last entry of theirs in the signed history. */
  function prune() {
    const before = now() - GONE_DAYS * 86_400_000,
      old = q.old.all(before);
    if (!old.length) return;
    q.prune.run(before);
    q.dropFiles.run();
    for (const b of old) seals?.cut(b.email, thing(b.board));
  }

  /** Its board was deleted: its versions follow in a while. */
  function gone(email, id) {
    try {
      whole(() => {
        const e = String(email).toLowerCase();
        q.gone.run(now(), e, id);
        if (q.last.get(e, id)) seals?.seal(e, thing(id), { do: 'gone', by: 'you' });
      });
    } catch (err) {
      console.error('board history:', String(err?.message || err));
    }
  }

  const none = { status: 404, error: 'There’s no such version.' };
  /** Its versions, newest first, a page at a time. before: only those older than this one. what: what changed, in short. */
  function list(email, id, before = 0) {
    const rows = q.list.all(String(email).toLowerCase(), id, before || 1e12, PAGE + 1),
      more = rows.length > PAGE;
    const docs = rows.map((r) => (r.doc ? unpack(r.doc) : null));
    const origin = from(
      'desk_origins',
      'SELECT version, name, by FROM desk_origins WHERE email = ? AND board = ?',
      String(email).toLowerCase(),
      id,
    );
    return {
      status: 200,
      more,
      ...(origin ? { origin: { ...origin } } : {}),
      versions: rows.slice(0, PAGE).map((v, i) => {
        const older = docs.slice(i + 1).find(Boolean) || (more ? olderThan(v.email, id, rows.at(-1).n) : null);
        return {
          n: v.n,
          at: v.at,
          by: v.by,
          blank: !v.doc,
          ...(v.back ? { back: v.back } : {}),
          what: docs[i] ? since(older, docs[i]).map(brief) : [],
        };
      }),
    };
  }
  const olderThan = (e, id, n) => {
    const r = q.before.get(e, id, n);
    return r ? unpack(r.doc) : null;
  };

  /**
   * The board as it would be after going back to a version: { layout, asks, patches, wont }. wont: what can't come back, [{ kind, cards }].
   * Triggers are off. Custom cards keep their newest code, since other boards may show them too. A card that has moved to
   * another board since comes back as a copy, so the two don't share a prompt.
   */
  function rebuilt(e, id, d) {
    const b = boardOf(e, id),
      here = new Set(b.layout.panes.map((p) => p.id)),
      boards = boardsOf(e),
      away = new Set(boards.filter((x) => x.id !== id).flatMap((x) => x.layout.panes.map((p) => p.id)));
    const wont = new Map(),
      cannot = (kind, p) => {
        if (!wont.has(kind)) wont.set(kind, []);
        wont.get(kind).push(bare(p));
      };
    const ids = new Map(
        d.layout.panes.map((p) => [p.id, away.has(p.id) ? `p-${crypto.randomBytes(8).toString('hex')}` : p.id]),
      ),
      as = (x) => {
        const [first, ...inner] = x.split('.');
        return [ids.get(first) || first, ...inner].join('.');
      };
    const asks = {},
      patches = {},
      panes = [];
    let loose = false;
    for (const old of d.layout.panes) {
      const { on: was, ...p } = structuredClone(old),
        again = !here.has(old.id),
        a = p.made ? madeOf(e, p.made) : null;
      if (p.made && !a) {
        cannot('deleted', old);
        continue;
      }
      if (was) cannot('off', old);
      if (ids.get(old.id) !== old.id) cannot('copy', old);
      if (a && d.made[p.made] !== a.version) {
        cannot('code', old);
        Object.assign(p, { title: a.name, ports: JSON.parse(a.ports) });
        loose = true;
      }
      if (['chain', 'folder'].includes(p.app) && p.board && !boards.some((x) => x.id === p.board)) cannot('board', old);
      if (p.app === 'hook' && !from('desk_hooks', 'SELECT 1 FROM desk_hooks WHERE email = ? AND card = ?', e, as(p.id)))
        cannot('address', old);
      if (p.app === 'send' && !from('desk_sends', 'SELECT 1 FROM desk_sends WHERE email = ? AND card = ?', e, as(p.id)))
        cannot('sendto', old);
      if (['ai', 'paint'].includes(p.app)) {
        asks[as(p.id)] = d.asks[p.id] || '';
        if (again && askOf(e, as(p.id)) === undefined) cannot('answers', old);
      }
      if (p.app === 'pd') {
        const h = d.patches?.[p.id],
          text = h && fileOf(e, h);
        if (text || (d.patches && !h)) patches[as(p.id)] = text || '';
        else cannot('patch', old);
      }
      if (
        a &&
        again &&
        !from('desk_made_cards', 'SELECT 1 FROM desk_made_cards WHERE email = ? AND card = ?', e, as(p.id))
      )
        cannot('saved', old);
      if (again && RECORDS.has(p.app)) cannot('recordings', old);
      // A note's title is the note's: what the card shows now, until the note loads.
      const title = p.app === 'note' && b.layout.panes.find((x) => x.id === p.id)?.title;
      panes.push({
        ...p,
        ...(title ? { title } : {}),
        id: as(p.id),
        ...(p.folder ? { folder: as(p.folder) } : {}),
        ...repointed(p, as),
      });
    }
    const typeAt = (card, side, port) =>
      portsOf(panes.find((p) => p.id === card))[side].find((x) => x.name === port)?.type;
    const cables = d.layout.cables
      .map((c) => ({ ...c, from: as(c.from), to: as(c.to) }))
      .filter((c) => {
        if (!loose || ![c.from, c.to].some((x) => panes.find((p) => p.id === x)?.made)) return true;
        const t = typeAt(c.from, 'out', c.out);
        if ([c.from, c.to].some((x) => x.includes('.'))) return !!(t || typeAt(c.to, 'in', c.in)); // the other end is another board's to know
        return !!t && t === typeAt(c.to, 'in', c.in);
      });
    return {
      name: d.name,
      ai: d.ai || null,
      layout: migrate({
        ...d.layout,
        camera: b.layout.camera,
        panes,
        deck: d.layout.deck.map(as),
        // Cards with the sockets of today may stand in a circle that nobody could plug in now.
        cables: loose ? withoutCircles({ ...d.layout, panes, cables }) : cables,
      }),
      asks,
      patches,
      wont: [...wont].map(([kind, cards]) => ({ kind, cards })),
    };
  }
  /** What the board would be, to compare with what it is. */
  const asDoc = (e, r) => {
    const { doc } = snapshot(e, r);
    return {
      ...doc,
      asks: Object.fromEntries(Object.entries(r.asks).filter(([, t]) => t)),
      patches: Object.fromEntries(
        Object.entries({
          ...doc.patches,
          ...Object.fromEntries(Object.entries(r.patches).map(([c, t]) => [c, t && hash(t)])),
        }).filter(([, h]) => h),
      ),
    };
  };

  /** What going back to it would change: nothing when it's how the board is, even if that has a trigger on. */
  const undoing = (e, doc, present, then) => (same(doc, present) ? [] : changes(present, asDoc(e, then)));

  /** One version: what changed in it; for blanking, which other versions hold some of the text it brought, and whether the board
   *  does; and for going back, what that would change (back, empty when the board is like it) and what can't come back (wont).
   *  undo: whether the board as it is now is kept, so that going back can be undone. */
  function look(email, id, n) {
    const e = String(email).toLowerCase(),
      r = q.one.get(e, id, n),
      b = boardOf(e, id);
    if (!r || r.gone_at || !b) return none;
    if (!r.doc) return { status: 400, error: 'That version is blank.' };
    const older = olderThan(e, id, n),
      doc = unpack(r.doc),
      text = (h) => fileOf(e, h),
      present = snapshot(e, b);
    const off = snapshot(e, { name: '', layout: { panes: closedOn(e, id), cables: [] } }),
      keeps = (d, brought) => holds(d.doc, brought, (h) => d.files.get(h) || '');
    const before = older ? words(older, text) : new Set(),
      brought = [...words(doc, text)].filter((w) => !before.has(w)),
      then = rebuilt(e, id, doc);
    return {
      status: 200,
      what: since(older, doc),
      also: q.kept
        .all(e, id)
        .filter((v) => v.n !== n && holds(unpack(v.doc), brought, text))
        .map((v) => v.n),
      still: keeps(present, brought),
      closed: keeps(off, brought),
      back: undoing(e, doc, present.doc, then).map(brief),
      wont: then.wont,
      undo: !!q.last.get(e, id)?.doc,
    };
  }

  /** Blank a version for good: that it was, when and by whom stay. all: also the others that hold some of the text it brought. */
  function blank(email, id, n, all = false) {
    const e = String(email).toLowerCase(),
      found = look(e, id, n);
    if (found.status !== 200) return found;
    const which = [n, ...(all ? found.also : [])];
    db.exec('SAVEPOINT blanking');
    try {
      for (const v of which) {
        q.blank.run(markOf(unpack(q.one.get(e, id, v).doc)), e, id, v);
        seals?.seal(e, thing(id), { do: 'blank', n: v, by: 'you' });
      }
      q.dropFiles.run();
      db.exec('RELEASE blanking');
    } catch (err) {
      db.exec('ROLLBACK TO blanking; RELEASE blanking');
      throw err;
    }
    return { status: 200, blanked: which, still: found.still, closed: found.closed };
  }

  /** The board as a version of it would be kept now, or null: what a file of it is made from (boardfile.js). */
  const present = (email, id) => {
    const e = String(email).toLowerCase(),
      b = boardOf(e, id);
    return b && snapshot(e, b).doc;
  };

  /** Go back to a version. save(board): saves { name, layout, ai } as the board and records it, answering { status, board }. */
  function goBack(email, id, n, save) {
    const e = String(email).toLowerCase(),
      r = q.one.get(e, id, n),
      b = boardOf(e, id);
    if (!r || r.gone_at || !b) return none;
    if (!r.doc) return { status: 400, error: 'That version is blank, so there’s nothing to go back to.' };
    const doc = unpack(r.doc),
      then = rebuilt(e, id, doc),
      last = q.last.get(e, id),
      present = snapshot(e, b);
    if (!undoing(e, doc, present.doc, then).length)
      return { status: 400, same: true, error: 'The board is like that already.' };
    db.exec('SAVEPOINT going');
    try {
      // The newest version may be older than the last move: keep where things sit now, for coming back to it.
      if (last?.doc && same(unpack(last.doc), present.doc)) {
        for (const [h, text] of present.files) q.addFile.run(e, h, zip(text));
        q.again.run(
          zip(present.doc),
          JSON.stringify(present.doc.patches),
          sign(e, id, last.n, present.doc, last.by, last.at, 'kept'),
          e,
          id,
          last.n,
        );
      }
      const ask = on(
        'desk_ai',
        'INSERT INTO desk_ai (email, card, ask, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET ask = excluded.ask, updated_at = excluded.updated_at',
      );
      if (ask) for (const [card, text] of Object.entries(then.asks)) ask.run(e, card, text, now());
      const patch = on(
        'desk_patches',
        'INSERT INTO desk_patches (email, card, doc, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at',
      );
      const empty = on('desk_patches', 'DELETE FROM desk_patches WHERE email = ? AND card = ?');
      if (patch)
        for (const [card, text] of Object.entries(then.patches))
          if (text) patch.run(e, card, text, now());
          else empty.run(e, card);
      const done = save({ name: then.name, layout: then.layout, ai: then.ai }),
        made = q.last.get(e, id);
      if (done.status !== 200 || made?.back !== n) {
        db.exec('ROLLBACK TO going; RELEASE going');
        return done.status !== 200
          ? done
          : { status: 500, error: 'That version couldn’t be brought back. Nothing was changed.' };
      }
      db.exec('RELEASE going');
      return { status: 200, board: done.board, n: made.n };
    } catch (err) {
      db.exec('ROLLBACK TO going; RELEASE going');
      throw err;
    }
  }

  /** Whether its versions are as they were signed (seal.js), and the same patches with them. */
  async function check(email, id) {
    const e = String(email).toLowerCase();
    if (!seals || !boardOf(e, id)) return null;
    return seals.check(
      e,
      thing(id),
      q.whole.all(e, id).map((v) => ({
        n: v.n,
        at: v.at,
        by: v.by,
        salt: v.salt,
        text: v.doc
          ? () => {
              const text = zlib.gunzipSync(v.doc).toString('utf8');
              for (const h of Object.values(JSON.parse(text).patches || {})) if (hash(fileOf(e, h)) !== h) return ''; // a patch was changed, so the version was
              return text;
            }
          : null,
      })),
    );
  }

  /** The ids of all cards in versions that can still be gone back to, on this person's boards and on those deleted lately.
   *  It reads every version, for once a day, and rests after each so that the server goes on. One kept meanwhile isn't in it: its cards are on a board then. */
  async function cardsIn(email) {
    prune();
    const ids = new Set();
    for (const { id } of q.rows.all(String(email).toLowerCase())) {
      const doc = q.row.get(id)?.doc;
      if (doc) for (const p of unzip(doc).layout.panes) ids.add(p.id);
      await new Promise((r) => {
        setTimeout(r, 10);
      }); // the server has a quarter of a processor, and people are using it
    }
    return ids;
  }

  const last = db.prepare('SELECT MAX(n) AS n FROM desk_history WHERE email = ? AND board = ?');
  /** The number of a board's newest version, or 0. */
  const newest = (email, id) => last.get(String(email).toLowerCase(), id)?.n ?? 0;

  const cordsLately = makeCordsLately({
    changes,
    now,
    newestOf: (email, id, most) =>
      q.list
        .all(String(email).toLowerCase(), id, 1e12, most)
        .filter((r) => r.doc)
        .map((r) => ({ ...r, doc: unpack(r.doc) })),
  });

  return { cordsLately, newest, check, thing, record, fix, gone, cardsIn, list, look, blank, goBack, present };
}
