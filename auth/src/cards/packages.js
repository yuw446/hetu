// Packages: new types of card, from a file or one that comes with Hetu, and the items those cards stand for.
//
// A type is a custom card (made.js) with a few things more: its size, which facts it knows about an item, and whether it takes one. Its
// code is sealed like any custom card's, and what came in a file waits until it's let run. A package can't name a site or a key.
//
// A card gets the one item it was given, in Hetu's own window (desk/cards/things.js), and never asks for one itself. It gets the item's name,
// count, box, tags, notes and the facts its type lists: not the price, the address, another item, or the photo, which Hetu draws over the
// card (desk/custom/made.js). From then on the card counts as one that items reach (private.js), for good, since its code can keep what it saw:
// so no agent reads it or changes its code, and its code can't be given a site.
//
// Which item a card has, and an item's facts, are kept here by the item's number. Invento isn't changed. No tool of the MCP comes here.
//
// The format is described in desk/cards/README.md, "Packages". Another field is another version.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { MAX_FOR, clash, madePorts } from '../../desk/cords/patch.js';
import { portSays } from '../../desk/cords/port-says.js';
import { readSchema } from '../../desk/custom/schema.js';
import { MAX_KIND_LINE } from '../../desk/cords/text-kinds.js';
import { CARD_ICONS, COLOURS, dressOf } from '../../desk/cards/dress.js';
import { MAX_HOWTO } from '../../desk/cards/howto.js';
import { ITEM_ID } from '../../desk/cards/items-rules.js';
import { CONTROL, UNSEEN, hidden } from '../boards/boardfile.js';
import { Trouble } from '../custom/bring.js';
import { MAX_CODE } from '../custom/made.js';

export const FORMAT = 'hetu-package',
  VERSION = 1;
export const MAX_FILE = 2_000_000,
  MAX_TYPES = 12,
  MAX_FACTS = 12,
  MAX_PACKAGES = 20,
  MAX_TEXT = 120;
const MAX_NOTES = 4000,
  SIZE = [192, 1200];
const KINDS = ['number', 'yes', 'text'],
  ID = /^[a-z][a-z0-9-]{0,29}$/,
  FACT = /^[a-z][a-z0-9_]{0,29}$/,
  HASH = /^[a-f0-9]{64}$/,
  CARD = /^[a-z0-9][a-z0-9-]{0,39}$/;

class No extends Error {}
const no = (at, what) => {
  throw new No(`This package can’t be used: ${at} ${what}`);
};
const isObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
function only(o, allowed, at) {
  if (!isObject(o)) no(at, 'isn’t what it should be.');
  for (const k of Object.keys(o))
    if (!allowed.includes(k))
      no(
        at,
        `has “${k.replace(/[^\w .-]/g, '?').slice(0, 40)}”, which this Hetu doesn’t know. It may come from a newer Hetu.`,
      );
}
function line(v, max, at, need = false) {
  if (v === undefined && !need) return '';
  if (
    typeof v !== 'string' ||
    v.length > max ||
    (need && !v) ||
    v !== v.trim() ||
    /[\n\r\t]/.test(v) ||
    CONTROL.test(v) ||
    UNSEEN.test(v)
  )
    no(at, 'isn’t a plain line of text.');
  return v;
}
const listOf = (v, max, at) => {
  if (!Array.isArray(v) || v.length > max) no(at, `should be a list of at most ${max}.`);
  return v;
};
function textOf(v, max, at) {
  if (!Array.isArray(v) || !v.length || v.some((x) => typeof x !== 'string' || x.includes('\n')))
    no(at, 'should be a list of lines.');
  const t = v.join('\n');
  if (t.length > max) no(at, 'is too long.');
  if (t.includes('\u0000') || !t.trim()) no(at, 'isn’t text.');
  return t;
}

/** Read a package. Answers it with nothing but what's known here, always in the same order, or throws No. */
function readDoc(text) {
  if (typeof text !== 'string' || text.length > MAX_FILE) throw new No('That file is too big to be a package.');
  let d = null;
  try {
    d = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {}
  if (!isObject(d) || d.format !== FORMAT) throw new No('That isn’t a package from Hetu.');
  if (d.version !== VERSION)
    throw new No(
      Number(d.version) > VERSION
        ? 'This package comes from a newer Hetu. Update this one first.'
        : 'This package’s version isn’t one Hetu knows.',
    );
  only(d, ['format', 'version', 'name', 'release', 'about', 'by', 'types'], 'the file');
  if (!Number.isInteger(d.release) || d.release < 1 || d.release > 1e6) no('its release', 'should be a whole number.');
  const seen = new Set(),
    types = listOf(d.types, MAX_TYPES, 'its types').map((t, i) => {
      const at = `type ${i + 1}`;
      only(
        t,
        [
          'id',
          'name',
          'about',
          'howto',
          'icon',
          'colour',
          'size',
          'inlets',
          'outlets',
          'item',
          'facts',
          'fits',
          'code',
        ],
        at,
      );
      if (typeof t.id !== 'string' || !ID.test(t.id) || seen.has(t.id)) no(at, 'has no id of its own.');
      seen.add(t.id);
      if (!CARD_ICONS.includes(t.icon) || typeof t.colour !== 'string' || !Object.hasOwn(COLOURS, t.colour))
        no(at, 'has an icon or a colour this Hetu doesn’t know.');
      if (
        !Array.isArray(t.size) ||
        t.size.length !== 2 ||
        t.size.some((n) => !Number.isInteger(n) || n < SIZE[0] || n > SIZE[1])
      )
        no(at, `needs a size of two whole numbers from ${SIZE[0]} to ${SIZE[1]}.`);
      const side = (list, way) => {
        for (const p of listOf(list, 5, `${at}’s sockets`)) {
          only(p, ['name', 'type', 'label', 'about', 'kind', 'forms', 'takes', 'schema'], `${at}’s socket`);
          line(p.label, 40, `${at}’s socket`, true);
          line(p.about, MAX_FOR, `what ${at}’s socket is for`);
          line(p.kind, MAX_KIND_LINE, `what ${at}’s socket holds`);
          if (hidden(p.schema)) no(at, 'has a socket whose schema isn’t plain text.');
        }
        const r = madePorts(list, way, readSchema);
        if (r.problem) no(at, `has a socket that can’t be: ${r.problem}`);
        return r.ports.map(portSays);
      };
      const mixed = clash({ in: side(t.inlets, 'in'), out: side(t.outlets, 'out') });
      if (mixed) no(at, `has a socket that can’t be: ${mixed}`);
      if (t.item !== undefined && t.item !== true) no(at, 'says something about an item that isn’t clear.');
      if (!t.item && (t.facts || t.fits)) no(at, 'has facts about an item, but takes none.');
      const names = new Set();
      const facts = listOf(t.facts ?? [], MAX_FACTS, `${at}’s facts`).map((f) => {
        const here = `a fact of ${at}`;
        only(f, ['name', 'label', 'kind', 'unit'], here);
        if (
          typeof f.name !== 'string' ||
          !FACT.test(f.name) ||
          names.has(f.name) ||
          !KINDS.includes(f.kind) ||
          (f.unit !== undefined && f.kind !== 'number')
        )
          no(here, 'isn’t what it should be.');
        names.add(f.name);
        const unit = line(f.unit, 8, `${here}, its unit,`);
        return { name: f.name, label: line(f.label, 40, here, true), kind: f.kind, ...(unit ? { unit } : {}) };
      });
      const fits = listOf(t.fits ?? [], 12, `${at}’s tags`).map((x) => line(x, 40, `a tag of ${at}`, true));
      return {
        id: t.id,
        name: line(t.name, 60, `${at}’s name`, true),
        about: line(t.about, 200, `what ${at} is`, true),
        ...(t.howto === undefined ? {} : { howto: textOf(t.howto, MAX_HOWTO, `${at}’s how-to`).split('\n') }),
        icon: t.icon,
        colour: t.colour,
        size: [...t.size],
        inlets: side(t.inlets, 'in'),
        outlets: side(t.outlets, 'out'),
        ...(t.item ? { item: true, facts, fits } : {}),
        code: textOf(t.code, MAX_CODE, `${at}’s code`).split('\n'),
      };
    });
  if (!types.length) no('it', 'has no types of card.');
  const about = line(d.about, 300, 'what it’s for'),
    by = line(d.by, 60, 'who made it');
  return {
    format: FORMAT,
    version: VERSION,
    name: line(d.name, 60, 'its name', true),
    release: d.release,
    ...(about ? { about } : {}),
    ...(by ? { by } : {}),
    types,
  };
}
/** What a package is known by: everything in it. Its name, release and maker are only what the file says. */
const hashOf = (doc) => crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex');
/** A package as its file. */
export const fileOf = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
/** The same as read(), for a test or a script: { doc, hash } or { error }. */
export function readPackage(text) {
  try {
    const doc = readDoc(text);
    return { doc, hash: hashOf(doc) };
  } catch (e) {
    if (e instanceof No) return { error: e.message };
    throw e;
  }
}

/** A package from a folder: package.json without the code, and <id>.html for each type, with card.css and card.js put where it says so. */
export function packFolder(dir) {
  const file = (f) => fs.readFileSync(new URL(f, dir), 'utf8'),
    d = JSON.parse(file('package.json')),
    shared = (name) => () => file(name).trim();
  return fileOf({
    format: FORMAT,
    version: VERSION,
    ...d,
    types: d.types.map((t) => ({
      ...t,
      code: file(`${t.id}.html`)
        .replace('/* card.css */', shared('card.css'))
        .replace('/* card.js */', shared('card.js'))
        .trimEnd()
        .split('\n'),
    })),
  });
}
/** The ones that come with Hetu. */
export const OURS = ['things'].map((name) => {
  const r = readPackage(packFolder(new URL(`../../desk/packages/${name}/`, import.meta.url)));
  if (r.error) throw new Error(`${name}: ${r.error}`);
  return r;
});

/** A fact as it's kept, or undefined when it can't be one. '' or null takes it away. */
function factOf(kind, v) {
  if (v === '' || v === null) return null;
  if (kind === 'number') return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9 ? v : undefined;
  if (kind === 'yes') return typeof v === 'boolean' ? v : undefined;
  return typeof v === 'string' &&
    v.trim().length <= MAX_TEXT &&
    !/[\n\r\t]/.test(v) &&
    !CONTROL.test(v) &&
    !UNSEEN.test(v)
    ? v.trim() || null
    : undefined;
}

/** files: boardfile.js, which takes in a file. items: items.js, or null when Invento isn't set up here. */
export function makePackages({ db, desk, made, files = null, items = null, ours = OURS, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_packages (email TEXT NOT NULL, hash TEXT NOT NULL, doc TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, hash));
    CREATE TABLE IF NOT EXISTS desk_package_types (email TEXT NOT NULL, hash TEXT NOT NULL, type TEXT NOT NULL, made TEXT NOT NULL, PRIMARY KEY (email, hash, type));
    CREATE TABLE IF NOT EXISTS desk_things (email TEXT NOT NULL, card TEXT NOT NULL, made TEXT NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_thing_facts (email TEXT NOT NULL, item TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (email, item, name));`);
  const q = {
    all: db.prepare('SELECT hash, doc FROM desk_packages WHERE email = ? ORDER BY at, rowid'),
    get: db.prepare('SELECT doc FROM desk_packages WHERE email = ? AND hash = ?'),
    add: db.prepare('INSERT OR IGNORE INTO desk_packages (email, hash, doc, at) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_packages WHERE email = ? AND hash = ?'),
    types: db.prepare('SELECT type, made FROM desk_package_types WHERE email = ? AND hash = ?'),
    setType: db.prepare('INSERT OR REPLACE INTO desk_package_types (email, hash, type, made) VALUES (?, ?, ?, ?)'),
    dropTypes: db.prepare('DELETE FROM desk_package_types WHERE email = ? AND hash = ?'),
    byMade: db.prepare(
      'SELECT t.type, p.doc FROM desk_package_types t JOIN desk_packages p ON p.email = t.email AND p.hash = t.hash WHERE t.email = ? AND t.made = ? ORDER BY p.at DESC, p.rowid DESC LIMIT 1',
    ),
    allByMade: db.prepare(
      'SELECT t.type, p.doc FROM desk_package_types t JOIN desk_packages p ON p.email = t.email AND p.hash = t.hash WHERE t.email = ? AND t.made = ?',
    ),
    thing: db.prepare('SELECT * FROM desk_things WHERE email = ? AND card = ?'),
    things: db.prepare('SELECT * FROM desk_things WHERE email = ?'),
    hand: db.prepare(
      'INSERT INTO desk_things (email, card, made, item, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email, card) DO UPDATE SET made = excluded.made, item = excluded.item, at = excluded.at',
    ),
    takeBack: db.prepare("UPDATE desk_things SET item = '' WHERE email = ? AND made = ?"),
    facts: db.prepare('SELECT name, value FROM desk_thing_facts WHERE email = ? AND item = ?'),
    setFact: db.prepare('INSERT OR REPLACE INTO desk_thing_facts (email, item, name, value) VALUES (?, ?, ?, ?)'),
    dropFact: db.prepare('DELETE FROM desk_thing_facts WHERE email = ? AND item = ? AND name = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    bad = (error, status = 400) => ({ status, error });
  const isOurs = (hash) => ours.some((x) => x.hash === hash);

  // ---------- packages ----------
  /** What the desk needs of a package, without its code. made: a type's artifact here, when it's installed. */
  function short(e, hash, doc, on = true) {
    const at = on ? new Map(q.types.all(e, hash).map((r) => [r.type, r.made])) : new Map();
    return {
      hash,
      name: doc.name,
      release: doc.release,
      about: doc.about || '',
      by: doc.by || '',
      ...(isOurs(hash) ? { ours: true } : {}),
      types: doc.types.map(({ id, name, about, icon, colour, size, item, facts, fits }) => ({
        id,
        name,
        about,
        icon,
        colour,
        size,
        ...(item ? { item, facts, fits } : {}),
        ...(at.has(id) && made.get(e, at.get(id)) ? { made: at.get(id) } : {}),
      })),
    };
  }
  const installed = (email) => {
    const e = who(email);
    return q.all.all(e).map((r) => short(e, r.hash, JSON.parse(r.doc)));
  };
  /** The installed ones, and those that come with Hetu and aren't. */
  function list(email) {
    const e = who(email),
      here = installed(e);
    return {
      status: 200,
      installed: here,
      ours: ours.filter((x) => !here.some((h) => h.hash === x.hash)).map((x) => short(e, x.hash, x.doc, false)),
    };
  }
  const docOf = (e, hash) => {
    const r = q.get.get(e, hash);
    return r ? JSON.parse(r.doc) : ours.find((x) => x.hash === hash)?.doc || null;
  };
  /** A whole package, code and all, with what in its code can't be seen. */
  const whole = (e, doc) => {
    const hash = hashOf(doc),
      here = !!q.get.get(e, hash);
    return {
      status: 200,
      hash,
      doc,
      here,
      ...(isOurs(hash) ? { ours: true } : {}),
      hidden: doc.types
        .filter((t) => t.code.concat(t.howto || []).some((l) => UNSEEN.test(l) || CONTROL.test(l.replaceAll('\t', ''))))
        .map((t) => t.id),
      // Another that says it's the same: nothing tells that they're from one maker, so it's said and never taken for an update.
      same: here
        ? []
        : [
            ...q.all.all(e).map((r) => JSON.parse(r.doc)),
            ...ours.filter((x) => x.hash !== hash).map((x) => x.doc),
          ].filter((d) => d.name.toLowerCase() === doc.name.toLowerCase()).length,
    };
  };
  function get(email, hash) {
    const e = who(email),
      doc = HASH.test(hash) && docOf(e, hash);
    return doc ? whole(e, doc) : bad('That package isn’t here any more.', 404);
  }
  async function open(email, file) {
    const t = await files.take(email, file);
    if (t.status !== 200) return t;
    const r = readPackage(t.text);
    return r.error ? bad(r.error) : whole(who(email), r.doc);
  }

  let turn = Promise.resolve(); // one at a time: two presses at once make one set of cards
  /** Put it here. from: { file } or { hash }, one of Hetu's own. seen: the hash that was shown. */
  function install(email, from) {
    const mine = turn.then(() => put(email, from));
    turn = mine.catch(() => {});
    return mine;
  }
  async function put(email, { file = '', hash = '', seen = hash }) {
    const e = who(email),
      r = file ? await open(e, file) : isOurs(hash) ? get(e, hash) : bad('That package isn’t here any more.', 404);
    if (r.status !== 200) return r;
    if (r.hash !== seen) return bad('That isn’t the package you were shown. Open it again.', 409);
    if (!r.here && q.all.all(e).length >= MAX_PACKAGES)
      return bad(`${MAX_PACKAGES} packages is the most. Remove one first.`);
    const mine = isOurs(r.hash),
      had = new Set(made.list(e).map((a) => a.id)),
      got = [],
      done = new Map();
    let why = '';
    for (const t of r.doc.types) {
      const c = {
        name: t.name,
        about: t.about,
        code: t.code.join('\n'),
        hosts: [],
        ports: { in: madePorts(t.inlets, 'in', readSchema).ports, out: madePorts(t.outlets, 'out', readSchema).ports },
        dress: dressOf(t),
        ...(t.howto ? { howto: t.howto.join('\n'), howtoBy: mine ? 'you' : 'file' } : {}),
        ...(mine ? {} : { held: true, given: true }),
      };
      let a;
      try {
        a = await made.bringBack(e, done.get(t.id) || '', c, 'package', r.doc.name);
      } catch (err) {
        if (!(err instanceof Trouble)) throw err;
        a = bad(err.message);
      }
      if (a.status !== 200) {
        why = `“${t.name}” can’t be added. ${a.error}`;
        break;
      }
      done.set(t.id, a.made.id);
      if (!had.has(a.made.id)) got.push(a.made.id);
    }
    if (why) {
      for (const id of got) made.remove(e, id);
      return bad(why);
    }
    db.exec('SAVEPOINT package');
    try {
      q.add.run(e, r.hash, JSON.stringify(r.doc), now());
      for (const [type, id] of done) q.setType.run(e, r.hash, type, id);
      db.exec('RELEASE package');
    } catch (err) {
      db.exec('ROLLBACK TO package; RELEASE package');
      throw err;
    }
    return { status: 200, hash: r.hash, packages: installed(e), made: made.list(e) };
  }
  /** Take it away. Cards on boards keep their code and lose their item; types that are on no board go. */
  function remove(email, hash) {
    const e = who(email);
    if (!HASH.test(hash) || !q.get.get(e, hash)) return bad('That package isn’t here any more.', 404);
    const types = q.types.all(e, hash).map((r) => r.made),
      on = new Set(desk.all(e).flatMap((b) => b.layout.panes.map((p) => p.made).filter(Boolean)));
    q.drop.run(e, hash);
    q.dropTypes.run(e, hash);
    for (const id of types)
      if (!q.byMade.get(e, id)) {
        q.takeBack.run(e, id);
        if (!on.has(id)) made.remove(e, id);
      }
    desk.heard(e);
    return { status: 200, packages: installed(e), made: made.list(e) };
  }

  // ---------- the item a card stands for ----------
  /** The type an artifact is, if it takes an item and could be trusted with one, or null. */
  function typeOf(e, id) {
    const r = q.byMade.get(e, id),
      t = r && JSON.parse(r.doc).types.find((x) => x.id === r.type),
      a = t?.item && made.get(e, id);
    return a && !a.hosts.length ? t : null;
  }
  const paneOf = (e, card) =>
    desk
      .look(e)
      .flatMap((b) => b.layout.panes)
      .find((p) => p.id === card && p.app === 'made');
  /** Every item with its facts, by name. */
  const factsOf = (e, item) => Object.fromEntries(q.facts.all(e, item).map((r) => [r.name, JSON.parse(r.value)]));
  const known = (t, all) =>
    Object.fromEntries(
      t.facts
        .filter((f) => Object.hasOwn(all, f.name) && factOf(f.kind, all[f.name]) === all[f.name])
        .map((f) => [f.name, all[f.name]]),
    );
  /** What these cards stand for. item is all their code gets. id, url and photo are for the desk's own page. Null: none yet. A card that takes none isn't in it. */
  async function things(email, cards) {
    const e = who(email),
      out = {};
    if (!items) return { status: 200, things: out };
    const shelf = await items.state(e);
    for (const card of cards.slice(0, 200)) {
      const p = CARD.test(card) && paneOf(e, card),
        t = p && typeOf(e, p.made);
      if (!t) continue;
      const r = q.thing.get(e, card),
        mine = r?.item && r.made === p.made ? r.item : '',
        live = mine && shelf.items.find((x) => x.id === mine),
        x = live || (mine && shelf.gone.find((g) => g.id === mine));
      // One that Invento doesn't tell of just now keeps its number, so that it isn't taken for none.
      out[card] = !mine
        ? null
        : {
            id: mine,
            url: live ? live.url : '',
            photo: live ? live.photo : '',
            item: !x
              ? shelf.ok
                ? {
                    name: '',
                    qty: 0,
                    box: '',
                    tags: [],
                    notes: '',
                    photo: false,
                    gone: true,
                    facts: known(t, factsOf(e, mine)),
                  }
                : null
              : {
                  name: x.name,
                  qty: x.qty,
                  box: x.box_name,
                  tags: x.tags,
                  notes: x.notes.slice(0, MAX_NOTES),
                  photo: !!live?.photo,
                  ...(live ? {} : { gone: true }),
                  facts: known(t, factsOf(e, mine)),
                },
          };
    }
    return { status: 200, things: out, ok: shelf.ok };
  }
  /** What's known about an item, for the window. */
  const facts = (email, item) => ({ status: 200, facts: factsOf(who(email), String(item)) });
  /** The person gives a card an item, with its facts, or takes it back (item: ''). */
  async function hand(email, card, body) {
    const e = who(email),
      p = CARD.test(card) && paneOf(e, card),
      t = p && typeOf(e, p.made);
    if (!t || !items) return bad('This card can’t take an item.', 404);
    const held = desk.locks.card(e, card);
    if (held) return held;
    const item = String(body?.item ?? '');
    if (item) {
      const shelf = await items.state(e);
      if (!ITEM_ID.test(item) || !shelf.items.some((x) => x.id === item))
        return bad('That item isn’t in Invento any more. Choose another.', 404);
      const all = isObject(body.facts) ? Object.entries(body.facts) : [],
        set = [];
      for (const [name, v] of all) {
        const f = t.facts.find((x) => x.name === name),
          value = f && factOf(f.kind, v);
        if (value === undefined) return bad(f ? `“${f.label}” can’t be that.` : 'This card doesn’t know that fact.');
        set.push([name, value]);
      }
      // The board may have changed while Invento was asked.
      const still = paneOf(e, card);
      if (still?.made !== p.made || !typeOf(e, p.made)) return bad('This card has changed. Try again.', 409);
      db.exec('SAVEPOINT hand');
      try {
        desk.reached(e, card); // first, and for good
        q.hand.run(e, card, p.made, item, now());
        for (const [name, v] of set)
          if (v === null) q.dropFact.run(e, item, name);
          else q.setFact.run(e, item, name, JSON.stringify(v));
        db.exec('RELEASE hand');
      } catch (err) {
        db.exec('ROLLBACK TO hand; RELEASE hand');
        throw err;
      }
    } else if (q.thing.get(e, card)) q.hand.run(e, card, p.made, '', now());
    desk.heard(e);
    return things(e, [card]);
  }
  /** Whether a card of this artifact has an item, or had one: then its code is only the person’s to change, and gets no site. */
  function handed(email, id) {
    const e = who(email),
      all = q.things.all(e),
      had = new Set(all.map((r) => r.card));
    // Also when that card is off its board just now: closing it can be undone.
    return (
      all.some((r) => r.made === id) ||
      (!!had.size && desk.all(e).some((b) => b.layout.panes.some((p) => p.made === id && had.has(p.id))))
    );
  }
  /** Whether cards of this artifact take an item, with one or not yet: then no agent changes its code or plugs such a card in. */
  const takesItem = (email, id) =>
    q.allByMade.all(who(email), id).some((r) => JSON.parse(r.doc).types.some((t) => t.id === r.type && t.item));
  /** The number of the item a card has, or '' : part of what a yes to send or to use something covers. */
  const itemOn = (email, card) => q.thing.get(who(email), card)?.item || '';
  return { list, installed, get, open, install, remove, things, facts, hand, handed, takesItem, itemOn };
}
