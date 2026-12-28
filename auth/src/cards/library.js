// The library: cards a person made well and kept, to put on any of their boards again (desk/cards/library.js).
//
// What's kept is a copy, taken from the saved board: how the cards are set, what a Semantic or Picture card is asked, a custom card's code and how-to, a
// patch, a style with its pictures, and the cords between them. Changing the card on its board later leaves the copy alone, until it's saved over it.
// It's built from the same list as a board file (KINDS in boardfile.js), so a new setting is kept only once somebody adds it
// there. Never kept: answers, past runs, what a card stored, a Records card's rows, whether it's on, a webhook's address, and
// what agents or an API key were allowed. Unlike a file it stays on this Hetu, so an app, a router and a Browser card's address
// come along. A note keeps its place, empty. What a custom card stored is kept only name by name, as they ticked it (library-keeps.js).
// What guards a card, such as being private, is kept with it (library-marks.js).
import crypto from 'node:crypto';
import { migrate } from '../../desk/boards/layout.js';
import { dropControls, plugged, refusal } from '../../desk/cords/patch.js';
import { faceKey, facesOf, insideOf, isFolder } from '../../desk/boards/folder.js';
import { POINTS, repointed } from '../../desk/boards/front-rules.js';
import { dressOf } from '../../desk/cards/dress.js';
import { asRun } from '../../desk/agents/board-ai.js';
import { asNew } from '../../desk/boards/paste-rules.js';
import { KINDS, SITS } from '../boards/boardfile.js';
import { unread } from '../boards/unread.js';
import { makeKeeps } from './library-keeps.js';
import { askAgain } from '../../desk/cards/happen-rules.js';
import { makeLibraryMarks } from './library-marks.js';

export const MAX_SAVED = 200,
  MAX_SIZE = 4_000_000,
  MAX_NAME = 60;
const DAY = 24 * 3600 * 1000;
/** What a card has besides the list, that a file leaves out or adds in its own way. */
const MINE = ['title', 'who', 'model', 'hurry', 'tz', 'url', 'ports', 'board', 'folder'];
/** What's in these is kept elsewhere, or belongs to one board: saved alone, nothing would be left. */
const HOLLOW = new Set(['note', 'notes', 'file', 'feedback', 'part', 'step', 'told', 'guide', 'terms', 'folder']);

/** Cards whose inlets and outlets are their own, so the list says them: the page asks which cards fit in a cord. */
const OWN_PORTS = new Set(['made', 'pd']);
const portsIn = (doc, p) => (p.app === 'made' ? doc.codes[p.made]?.ports : p.ports) || { in: [], out: [] };

export function makeLibrary({ db, desk, made, patches, ai = null, styles = null, uses = null, now = Date.now }) {
  const keeps = makeKeeps({ desk, made, uses });
  db.exec(`CREATE TABLE IF NOT EXISTS desk_library (email TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, look TEXT NOT NULL, doc TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (email, id));
    CREATE TABLE IF NOT EXISTS desk_library_cards (email TEXT NOT NULL, card TEXT NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));`);
  const q = {
    list: db.prepare(
      'SELECT id, name, look, updated_at FROM desk_library WHERE email = ? ORDER BY name COLLATE NOCASE, id',
    ),
    get: db.prepare('SELECT * FROM desk_library WHERE email = ? AND id = ?'),
    save: db.prepare(
      'INSERT INTO desk_library (email, id, name, look, doc, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(email, id) DO UPDATE SET name = excluded.name, look = excluded.look, doc = excluded.doc, updated_at = excluded.updated_at',
    ),
    rename: db.prepare('UPDATE desk_library SET name = ? WHERE email = ? AND id = ?'),
    look: db.prepare('UPDATE desk_library SET look = ? WHERE email = ? AND id = ?'),
    drop: db.prepare('DELETE FROM desk_library WHERE email = ? AND id = ?'),
    // Which of a board's cards came from the library, or went into it: saving one of those again offers to change what's there.
    cards: db.prepare('SELECT card, item, at FROM desk_library_cards WHERE email = ?'),
    link: db.prepare(
      'INSERT INTO desk_library_cards (email, card, item, at) VALUES (?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET item = excluded.item, at = excluded.at',
    ),
    unlink: db.prepare('DELETE FROM desk_library_cards WHERE email = ? AND card = ?'),
    unlinkAll: db.prepare('DELETE FROM desk_library_cards WHERE email = ? AND item = ?'),
  };
  const guards = makeLibraryMarks({ desk }),
    who = (email) => String(email).toLowerCase(),
    bad = (error, status = 400) => ({ status, error });
  const nameOf = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '');

  /** What's in the library, by name: { id, name, app, count, icon?, colour?, ports?, updatedAt }. app: the kind of card, or 'folder' for several. */
  const list = (email) =>
    q.list.all(who(email)).map((r) => ({ id: r.id, name: r.name, ...seenOf(who(email), r), updatedAt: r.updated_at }));
  /** What the list says of one. One saved before the list had ports gets them now, once. */
  function seenOf(e, r) {
    const seen = JSON.parse(r.look);
    if (!OWN_PORTS.has(seen.app) || seen.ports) return seen;
    const doc = JSON.parse(q.get.get(e, r.id).doc);
    seen.ports = portsIn(doc, doc.panes[0]);
    q.look.run(JSON.stringify(seen), e, r.id);
    return seen;
  }

  /** The cards asked for, with what's in their folders. Answers { b, tops, panes } or { error }. */
  function chosen(e, body) {
    const b = desk.list(e).find((x) => x.id === String(body?.board ?? '')),
      want = new Set(Array.isArray(body?.cards) ? body.cards.map(String) : []);
    if (!b) return bad('That board isn’t here any more.', 404);
    const l = b.layout,
      all = new Set(want);
    for (const id of want)
      if (isFolder(l.panes.find((p) => p.id === id))) for (const p of insideOf(l, id)) all.add(p.id);
    const panes = l.panes.filter((p) => all.has(p.id) && !['part', 'step', 'told', 'guide', 'terms'].includes(p.app)),
      ids = new Set(panes.map((p) => p.id));
    if (panes.some((p) => p.app === 'folder' && p.board))
      return bad('A board’s card can’t go in the library. To keep its cards there, go into it and save those.');
    const tops = panes.filter((p) => !p.folder || !ids.has(p.folder));
    if (!panes.length || panes.every((p) => HOLLOW.has(p.app) || p.empty))
      return bad('What’s in this card is kept in its note or its app, so there’s nothing to save here.');
    return { b, panes, tops };
  }
  /** What an agent hears of it: what each is called and does and its sockets, never its code, prompts or settings. Nothing of one with something private in it, by its
   *  marks when it was saved or those its cards have now. made: the artifact it was saved from. */
  function forAgents(email) {
    const e = who(email),
      shut = unread(desk, e);
    return q.list.all(e).flatMap((r) => {
      const doc = JSON.parse(q.get.get(e, r.id).doc),
        { kinds, marks, codes } = guards.forNew(e, doc.guards, doc.panes);
      if (
        doc.panes.some((p) => shut.cards.has(p.id) || shut.artifacts.has(p.made) || shut.notes.has(p.piece)) ||
        Object.values(kinds).includes('private') ||
        Object.values(marks).some((m) => m.by?.length) ||
        Object.values(codes).some((by) => by.length)
      )
        return [];
      const lead = doc.panes.find((p) => !p.folder) || {},
        art = doc.tops === 1 && lead.made ? doc.codes[lead.made] : null;
      return [
        {
          id: r.id,
          name: r.name,
          about: art?.about || '',
          ports: doc.tops === 1 ? portsIn(doc, lead) : { in: [], out: [] },
          ...(art ? { made: lead.made } : {}),
          ...(doc.given.length || Object.values(doc.codes).some((c) => c.given || c.linked) ? { given: true } : {}),
        },
      ];
    });
  }
  /** What of the library these cards stand for, whole: the same item for each, and as many as it has. */
  function itemOf(e, tops) {
    const links = new Map(q.cards.all(e).map((r) => [r.card, r.item])),
      item = links.get(tops[0].id),
      r = item && q.get.get(e, item);
    return r && tops.every((p) => links.get(p.id) === item) && tops.length === JSON.parse(r.doc).tops
      ? { id: r.id, name: r.name }
      : null;
  }
  /** Before saving: what these cards would be saved over, if they're in the library, and the settings they're asked about. */
  function look(email, body) {
    const e = who(email),
      c = chosen(e, body);
    return c.error ? c : { status: 200, item: itemOf(e, c.tops), rows: keeps.rows(e, c.panes) };
  }

  /** Save cards of a board. body: { board, cards, name, item?, keep? }: item is the one to save over, and keep the settings they ticked, as [card, name]. Without keep (a page from before
   *  it was asked) Hetu's own cards keep theirs and custom ones begin as new. */
  function save(email, body) {
    const e = who(email),
      c = chosen(e, body),
      name = nameOf(body?.name);
    if (c.error) return c;
    if (!name) return bad('Give it a name.');
    const over = body.item === undefined ? null : q.get.get(e, String(body.item));
    if (body.item !== undefined && !over) return bad('That was taken out of the library. Save it as a new one.', 404);
    if (!over && list(e).length >= MAX_SAVED)
      return bad(`${MAX_SAVED} is the most the library holds. Take one out first.`);
    const { b, tops } = c,
      panes = c.panes.map((p) => asRun(p, b.ai)), // on another board they'd follow that one
      ids = new Set(panes.map((p) => p.id)),
      asks = ai ? ai.asks(e) : new Map();
    const theirs = desk.given(
      e,
      new Set(
        made
          .list(e)
          .filter((a) => a.given)
          .map((a) => a.id),
      ),
    );
    const doc = {
      v: b.layout.v,
      tops: tops.length,
      panes: [],
      cables: b.layout.cables.filter((x) => ids.has(x.from) && ids.has(x.to)),
      asks: {},
      patches: {},
      codes: {},
      states: {},
      given: [],
    };
    const ticked = keeps.chosen(e, c.panes, body.keep);
    if (ticked.error) return bad(ticked.error);
    doc.states = ticked.states;
    for (const p of panes) {
      // A staging copy stands in for its app, and a note for one that's still to be chosen.
      const app = p.app.replace(/_staging$/, ''),
        n = { id: p.id, app };
      for (const k of [...SITS, ...(Object.hasOwn(KINDS, app) ? [...KINDS[app], ...MINE] : ['folder'])])
        if (p[k] !== undefined) n[k] = structuredClone(p[k]);
      if (ticked.fresh.has(p.id)) asNew(n);
      if (app === 'file') delete n.title; // its file stays with the note it's in: another is chosen for a new card
      if (n.folder && !ids.has(n.folder)) delete n.folder;
      // The cords across a folder's edge stay behind, so the ports they were in are kept as chosen: a copy shows the same ones.
      if (isFolder(p)) {
        const all = facesOf(b.layout, p.id),
          side = (s) => all[s].filter((f) => f.shown);
        if ([...side('in'), ...side('out')].some((f) => f.crossing))
          n.faces = ['in', 'out'].flatMap((s) => side(s).map((f) => faceKey(s, f)));
      }
      if (p.empty || app === 'note') {
        n.empty = true;
        delete n.name;
        if (p.hint) n.hint = p.hint;
      }
      if (['ai', 'paint'].includes(app) && asks.get(p.id)) doc.asks[p.id] = asks.get(p.id);
      if (app === 'pd') {
        const { status, main, files } = patches.get(e, p.id);
        if (status === 200) doc.patches[p.id] = { main, files };
      }
      if (app === 'made') {
        const a = p.made && made.get(e, p.made);
        if (!a) return bad('A custom card’s artifact was deleted, so there’s nothing to save of it.');
        const how = made.howto(e, a.id);
        doc.codes[a.id] ||= {
          name: a.name,
          about: a.about,
          ...(how?.text ? { howto: how.text, howtoBy: how.by } : {}),
          code: a.code,
          hosts: a.hosts,
          ports: a.ports,
          dress: dressOf(a),
          ...(a.given ? { given: true } : {}),
          ...(a.linked ? { linked: true } : {}),
          ...(a.held ? { held: true } : {}),
        };
        n.made = a.id;
      }
      if (theirs.card(p, b)) doc.given.push(p.id);
      doc.panes.push(n);
    }
    doc.guards = guards.of(e, panes);
    if (JSON.stringify(doc).length > MAX_SIZE) return bad('That’s too much to keep as one. Save fewer cards together.');
    const lead = tops[0],
      art = lead.made && doc.codes[lead.made];
    const seen = {
      app: tops.length > 1 ? 'folder' : lead.app.replace(/_staging$/, ''),
      count: panes.filter((p) => !isFolder(p)).length,
      ...(tops.length > 1
        ? {}
        : { ...art?.dress, ...dressOf(lead), ...(OWN_PORTS.has(lead.app) ? { ports: portsIn(doc, lead) } : {}) }),
    };
    const id = over?.id || `s${crypto.randomBytes(8).toString('hex')}`;
    db.exec('SAVEPOINT library');
    try {
      if (styles) {
        // their pictures stay files, which styles.js keeps for it
        const s = styles.shelve(
          e,
          id,
          doc.panes.filter((p) => p.app === 'style').map((p) => p.id),
        );
        if (s.error) {
          db.exec('ROLLBACK TO library; RELEASE library');
          return bad(s.error, s.status);
        }
        if (Object.keys(s.styles).length) doc.styles = s.styles;
      }
      q.save.run(e, id, name, JSON.stringify(seen), JSON.stringify(doc), now());
      tidy(e);
      for (const p of tops) q.link.run(e, p.id, id, now());
      db.exec('RELEASE library');
    } catch (err) {
      db.exec('ROLLBACK TO library; RELEASE library');
      throw err;
    }
    styles?.unshelve(e, id, doc.styles);
    return { status: 200, id, library: list(e) };
  }

  /**
   * New cards from one in the library, for the page to place: { panes, cables, made }. Their prompts, patches and code are here
   * already when the board with them is saved. marked: those that are sensitive, as the cards they were saved from. Nothing on them is on, and code from someone's file that was never let run still asks.
   */
  async function take(email, id) {
    const e = who(email),
      r = q.get.get(e, String(id));
    if (!r) return bad('That isn’t in the library any more.', 404);
    const doc = JSON.parse(r.doc),
      arts = new Map();
    if (!ai && Object.keys(doc.asks).length) return bad('Semantic cards aren’t set up here.');
    const full = guards.tooMany(e, guards.forNew(e, doc.guards, doc.panes));
    if (full) return bad(full);
    for (const [was, c] of Object.entries(doc.codes)) {
      const a = await made.bringBack(e, was, c, 'library');
      if (a.status !== 200) return bad(`“${c.name}” can’t be added. ${a.error}`);
      arts.set(was, a.made);
    }
    const ids = new Map(doc.panes.map((p) => [p.id, `p-${crypto.randomBytes(8).toString('hex')}`])),
      of = (x) => ids.get(x);
    const panes = doc.panes.map((p) => {
      const n = { ...p, id: of(p.id) },
        a = p.made && arts.get(p.made);
      if (a)
        Object.assign(n, {
          made: a.id,
          title: a.name,
          ports: a.ports,
          ...(doc.codes[p.made].hosts?.length ? { api: true } : {}),
        });
      if (p.folder) n.folder = of(p.folder);
      for (const k of POINTS) delete n[k];
      Object.assign(n, repointed(p, of));
      return n;
    });
    const layout = askAgain(migrate({ v: doc.v, panes, cables: [] }));
    for (const p of panes) if (p.controls) layout.panes.find((q) => q.id === p.id).controls = p.controls; // migrate keeps none without a cord
    for (const c of doc.cables) {
      const cord = { ...c, from: of(c.from), to: of(c.to) };
      if (!refusal(layout, cord)) layout.cables = plugged(layout, cord);
    }
    dropControls(layout);
    let no = '',
      marked = [];
    db.exec('SAVEPOINT library');
    try {
      for (const [card, ask] of Object.entries(doc.asks)) no ||= ai.save(e, of(card), { ask }).error || '';
      for (const [card, s] of Object.entries(doc.styles || {}))
        no ||= styles ? styles.put(e, of(card), s).error || '' : 'Style cards aren’t set up here.';
      for (const [card, patch] of Object.entries(doc.patches)) no ||= patches.put(e, of(card), patch).error || '';
      for (const [card, kept] of Object.entries(doc.states || {})) keeps.give(e, of(card), kept);
      desk.markGiven(e, doc.given.map(of));
      for (const p of doc.panes) if (!p.folder) q.link.run(e, of(p.id), r.id, now());
      if (!no) marked = guards.give(e, guards.forNew(e, doc.guards, doc.panes), of, (id) => arts.get(id)?.id);
      db.exec(no ? 'ROLLBACK TO library; RELEASE library' : 'RELEASE library');
    } catch (err) {
      db.exec('ROLLBACK TO library; RELEASE library');
      throw err;
    }
    return no
      ? bad(no)
      : { status: 200, name: r.name, panes: layout.panes, cables: layout.cables, made: made.list(e), marked };
  }

  function rename(email, id, name) {
    const e = who(email),
      to = nameOf(name);
    if (!to) return bad('Give it a name.');
    return q.rename.run(to, e, String(id)).changes
      ? { status: 200, library: list(e) }
      : bad('That isn’t in the library any more.', 404);
  }
  /** Take one out. The cards made from it stay on their boards. */
  function remove(email, id) {
    const e = who(email);
    q.drop.run(e, String(id));
    q.unlinkAll.run(e, String(id));
    styles?.unshelve(e, String(id));
    return { status: 200, library: list(e) };
  }
  /** Forget cards that are on no board. A day's grace: a new card's board may not be saved yet. */
  function tidy(e) {
    const on = new Set(desk.list(e).flatMap((b) => b.layout.panes.map((p) => p.id)));
    for (const r of q.cards.all(e)) if (!on.has(r.card) && r.at < now() - DAY) q.unlink.run(e, r.card);
  }
  return { list, forAgents, look, save, take, rename, remove };
}
