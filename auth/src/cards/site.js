// Public websites, each at a name of its own under Hetu's address (<name>.hetu.home.test). A site is one page, published from a custom card on the owner's
// board: a card that gives out a moving picture puts that picture there, with the chain before it, and any other card is the page itself.
// It can have a second address too, such as neotype.home.test (site-alias.js).
//   - Publishing is the owner's own press on the desk, with a fresh check bound to the exact page the window showed (check.js, 'publish'). No
//     agent, chain, timer or card reaches it. The board can change as it likes afterwards: the page changes only at the next press.
//   - What goes out is one page with a copy of each card's code, what those cards saved, and the texts plugged into them. The visitor's browser
//     runs it (site/page.js). No email, no id and no name of a board is in it.
//   - A whole board can be a site too, with the cards its owner ticks (site-board.js).
//   - Earlier pages are kept, so that the owner can see what each update changed and go back to one (site-story.js).
//   - A custom card plugged into one of them that has a trigger inlet called `next` (a Palette card) runs there too, and a visitor's click sets that off. So
//     does one with a trigger inlet called `play` (a music card): the page gets a button for its sound. Any other card that gives a text goes along as the text it gave last.
//   - It runs cards' code on a neighbour of Hetu's address, where Hetu's session cookie goes too. So the page is always sent with a sandbox, by Hetu here
//     and by nginx in front of it (deploy/nginx-sites.conf, nginx-alias.conf): it has no address of its own, may ask nothing and send nothing. Its links may open
//     a new tab, outside the sandbox (site/leave.js). Never add allow-same-origin, allow-forms or allow-top-navigation to it, nor allow a frame in it to open anything.
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { portsOf, texts } from '../../desk/cords/patch.js';
import { colourCss, isColour } from '../../desk/cards/dress.js';
import { leavingOf } from '../../desk/cards/leaving-rules.js';
import { seenIn, shapesOf } from '../../desk/cards/shape-rules.js';
import { kindOf, loads } from '../custom/bring.js';
import { No, escaped, inScript } from '../site/text.js';
import { unread } from '../boards/unread.js';
import { footOf, footParts } from '../site/foot.js';
import { aloneIn, eventsOf, madeByVisitors, wiresOf } from './site-events.js';
import { RULES, SITES_HEADERS } from './site-headers.js';
import { homeOf, leaveScript } from './site-leaving.js';
import { siteChanges } from './site-changes.js';
import { kept, makeKept } from './site-kept.js';
import { isPicture, keepPictures } from './site-picture.js';
import { boundTo, makeAliases } from './site-alias.js';
import { makeBoards } from './site-board.js';
import { makeStory } from './site-story.js';
import { makeEarlier } from './site-earlier.js';
import { makePreviews } from './site-preview.js';
import { seenOf } from './site-seen.js';
import { NAME, nameFrom, nameWrong } from './site-name.js';
import { ownOf, shapesFor } from './site-shapes.js';
import { makeLetters, ownerIn } from './site-letters.js';
import { asPreview, fromFile, withBox } from './site-letter-box.js';

export { NAME, SITES_HEADERS, footOf, nameFrom };
export const MAX_PAGE = 2 << 20,
  MAX_CARD_PAGE = 6 << 20,
  MAX_CARDS = 12,
  MAX_SITES = 50;
const PAGE = fs.readFileSync(new URL('../site/page.html', import.meta.url), 'utf8'),
  PLAYER = fs.readFileSync(new URL('../site/page.js', import.meta.url), 'utf8'),
  ALONE = fs.readFileSync(new URL('../site/card.js', import.meta.url), 'utf8');

const sha = (s, as = 'hex') => crypto.createHash('sha256').update(s).digest(as);
const BREAKS = /<!--|<\/?script/i; // what would end the page's script, or change how the rest is read
/** Notices that have to stay with what a card gives out, such as those of a font. */
export function notices(code) {
  const out = [];
  for (let at = code.indexOf('/*'); at >= 0;) {
    const end = code.indexOf('*/', at + 2);
    if (end < 0) break; // nor has any after it: looking again from each would take seconds
    const c = code.slice(at, end + 2);
    if (/copyright|\blicen[cs]e/i.test(c) && !BREAKS.test(c)) out.push(c);
    at = code.indexOf('/*', end + 2);
  }
  return out;
}

const DATA = /<script\b[^>]{0,200}\btype\s*=\s*["']?hetu\/data\b/i;
/** A card's code in three parts, or why it can't go along. */
export function takeApart(code, name) {
  const t = code.replace(/\r\n?/g, '\n'),
    css = [],
    js = [],
    start = /<(style|script)>/g;
  let rest = '',
    at = 0;
  for (let m; (m = start.exec(t));) {
    // forward only, and it ends at the first that isn't closed
    const end = t.indexOf(`</${m[1]}>`, start.lastIndex);
    if (end < 0) throw new No(`The code of “${name}” has a ${m[1]} that never ends, so it can’t go on the website.`);
    (m[1] === 'style' ? css : js).push(t.slice(start.lastIndex, end));
    rest += t.slice(at, m.index);
    at = start.lastIndex = end + m[1].length + 3;
  }
  const html = (rest + t.slice(at)).trim(),
    run = js.join('\n');
  if (/<(script|link|iframe|object|embed|base|meta)\b/i.test(html))
    throw new No(`“${name}” loads something of its own, so it can’t go on the website.`);
  if (BREAKS.test(run))
    throw new No(`The code of “${name}” has a piece of a page inside its script, so it can’t go on the website.`);
  // Only read here, never run.
  try {
    new vm.Script(`(function (hetu, document, requestAnimationFrame) {${run}\n})`);
  } catch {
    throw new No(`The code of “${name}” can’t be read, so it can’t go on the website.`);
  }
  return { css: css.join('\n'), html, run };
}
const together = (css, html, run) =>
  [css && `<style>${css}</style>`, html, run && `<script>${run}</script>`].filter(Boolean).join('\n');
const inOnePiece = ({ code, name }) => {
  const { css, html, run } = takeApart(code, name);
  return together(css, html, run);
};

/** The page. chain: [{ name, code, saved, texts: { inlet: [{ title, text }] }, takes, gives }], each giving its picture to the next.
 *  sides: cards that run beside it, { name, code, saved, to, takes, gives }: the text one gives goes into the inlet `takes` of card number `to`.
 *  ids: the shapes of screen it's tuned for (desk/cards/shape-rules.js), for a page from a Website card.
 *  wires: the cords visitors' events and these cards go along (site-events.js), for a page from a Website card. Then `to` and `takes` say nothing.
 *  box: who its message box goes to, or null. leaves: { warn, home }, when its links ask first (site-leaving.js). */
export function buildPage(
  chain,
  credits = [],
  sides = [],
  title = 'Neotype Lab',
  wires = null,
  ids = [],
  box = null,
  leaves,
) {
  const { page: frame, player, rules: also } = withBox(PAGE, PLAYER, box);
  const last = chain.at(-1),
    foot = footOf(last.texts?.page);
  let own = false; // whether a card has values of its own for a shape
  const cards = [...chain, ...sides].map((c) => {
    const { css, html, run } = takeApart(c.code, c.name);
    const texts = { ...c.texts };
    if (c === last) delete texts.page; // that one is the page's own, not the card's
    const { shared, shapes } = ownOf(c.saved, c.to === undefined ? ids : []);
    if (shapes) own = true;
    return `  { saved: ${inScript(shared)}, ${shapes ? `shapes: ${inScript(shapes)}, ` : ''}texts: ${inScript(texts)}, ${c.to === undefined ? '' : `to: ${Number(c.to)}, `}takes: ${inScript(c.takes)}, gives: ${inScript(c.gives)}, css: ${inScript(css)}, html: ${inScript(html)}, run(hetu, document, requestAnimationFrame) {${run}\n  } },`;
  });
  const said =
    (chain[0].texts.words || [])
      .map((x) => x.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200) || title;
  const script = `\n${credits.map((c) => `${c}\n`).join('')}${leaveScript(leaves)}const STEP = 1, CHAIN = [\n${cards.slice(0, chain.length).join('\n')}\n], SIDES = [\n${cards.slice(chain.length).join('\n')}\n];\n${wires ? `const WIRES = ${inScript(wires)};\n` : ''}${own ? `const SHAPES = ${inScript(shapesFor(ids))};\n` : ''}${player}`;
  // The hash of this very script, inside the page: with the header's rules, both count.
  const rules = RULES.replace("script-src 'unsafe-inline'", `script-src 'sha256-${sha(script, 'base64')}'`) + also;
  return `${frame
    .replace('RULES', () => rules)
    .replace('FOOT', () => foot)
    .replace('<title>Neotype Lab', () => `<title>${escaped(title)}`)
    .replace('WORDS', () => escaped(said))}<script>${script}</script>\n`;
}

/** A card that is the page itself: as its frame on the desk gets it (made.js), with ./site/card.js in place of the board. framed: that page. */
export function buildCard({ framed, code, saved, texts, accent = '', credits = [] }, title) {
  const rules = SITES_HEADERS['Content-Security-Policy']
      .replace(/^sandbox [^;]*; /, '')
      .replace(/; frame-ancestors 'none'$/, ''),
    plain = kindOf(code) === 'part' ? rules.replace(" 'unsafe-eval'", '') : rules,
    start = '<meta charset="utf-8">';
  if (!framed.includes(start)) throw new Error('A card’s page starts in another way now: see framePage in made.js.');
  const own = /<title\b/i.test(code) ? '' : `<title>${escaped(title)}</title>`;
  return framed.replace(
    start,
    () =>
      `${start}<meta http-equiv="Content-Security-Policy" content="${plain}">${own}<script>${credits.map((c) => `${c}\n`).join('')}${leaveScript()}{ const SAVED = ${inScript(saved)}, TEXTS = ${inScript(texts)}, ACCENT = ${inScript(accent)};\n${ALONE}}</script>`,
  );
}

/** host: Hetu's own, which the sites' names go in front of. aliases: other addresses that may show one (site-alias.js). readNote(email, id): a note's { title, body }, or null. may(email): whether this person may have the website. counting: nginx's secret (site-seen.js). */
export function makeSite({
  db,
  desk,
  made,
  host = '',
  aliases = [],
  readNote = async () => null,
  may = () => true,
  now = Date.now,
  preview = false,
  counting = '',
  to = '', // this and mail: for messages from visitors (site-letters.js)
  mail = () => null,
}) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_site (name TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, title TEXT NOT NULL, page TEXT NOT NULL, hash TEXT NOT NULL, codes TEXT NOT NULL, at INTEGER NOT NULL)`,
  );
  // The cards that page was made of, for what the next update changes. They stay here: no page has them. Empty for one from before they were kept.
  if (
    !db
      .prepare('PRAGMA table_info(desk_site)')
      .all()
      .some((c) => c.name === 'parts')
  )
    db.exec("ALTER TABLE desk_site ADD COLUMN parts TEXT NOT NULL DEFAULT ''");
  keepPictures(db);
  const second = makeAliases(db, aliases),
    previews = makePreviews({ host, may, now, open: preview, gather: (...all) => gatherAny(...all) });
  const q = {
    get: db.prepare('SELECT * FROM desk_site WHERE name = ?'),
    page: db.prepare('SELECT email, page, hash FROM desk_site WHERE name = ?'), // all that a visitor's request reads
    all: db.prepare('SELECT name, title, card, at, also FROM desk_site ORDER BY name'),
    drop: db.prepare('DELETE FROM desk_site WHERE name = ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_site (name, email, card, title, page, hash, codes, at, parts, picture) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
  };
  const seen = seenOf({ db, secret: counting, now, may, q, second });
  const letters = makeLetters({ db, to, mail, now, owner: ownerIn(db, may) });
  const who = (email) => String(email).toLowerCase(),
    titleOf = (p, a) => String(p.name || p.title || a?.name || 'A card');
  const liveOf = (name) => {
    const r = q.get.get(name);
    return r ? { name, at: r.at, hash: r.hash, card: r.card, title: r.title, also: r.also } : null;
  };
  const sites = () => q.all.all().map((r) => ({ ...r }));

  /** Whether a card's insides may be public, or why not. */
  function open(e, p, shut) {
    if (shut.has(p.id) || made.isClosed(e, p.id))
      throw new No(`Private data reaches or has reached “${titleOf(p)}”, so it can’t go on the website.`);
  }
  function madeOn(e, p, alone = false) {
    const a = made.get(e, p.made),
      name = titleOf(p, a);
    if (!a) throw new No(`“${name}” has no code any more.`);
    if (a.held || a.untried)
      throw new No(`“${name}” hasn’t run here with this code yet. Let it run on the board first.`);
    if (!alone && a.kind !== 'part')
      throw new No(`“${name}” is a whole page of its own, so it can’t go on the website.`);
    if (a.hosts.length || p.api)
      throw new No(`“${name}” asks another site or uses a key, so it can’t go on the website.`);
    if (alone && DATA.test(a.code)) throw new No(`“${name}” has a data part, which can’t run on a website yet.`);
    if (alone) return a; // what it loads was fetched when it was saved, and goes along inside the page
    let more;
    try {
      more = loads(a.code);
    } catch {
      more = [1];
    }
    if (more.length) throw new No(`“${name}” loads something from another site, so it can’t go on the website.`);
    return a;
  }
  /** Everything that would go out, as the window shows it, and the page itself. */
  async function gather(e, card, site) {
    const b = desk.list(e).find((x) => x.layout.panes.some((p) => p.id === card)),
      layout = b?.layout,
      shut = new Set(b ? [...desk.privateCards(e), ...desk.rowCards(e), ...unread(desk, e).cards] : []);
    if (!b) throw new No('That card isn’t on a saved board.');
    const at = new Map(layout.panes.map((p) => [p.id, p])),
      steps = [],
      seen = new Set(),
      web = at.get(card).app === 'site' ? at.get(card) : null, // then the page is what's plugged into it
      shown = web && layout.cables.find((c) => c.to === card && c.in === 'video');
    if (web && !shown) throw new No('Plug the picture for the page into Picture first.');
    let p = at.get(web ? shown.from : card),
      gives = web ? shown.out : portsOf(p).out.find((x) => x.type === 'video')?.name;
    if (!p) throw new No('The card that was plugged into Picture is gone.');
    const alone = !gives;
    if (alone) {
      if (p.app !== 'made') throw new No(`“${titleOf(p)}” isn’t a custom card. Only those can be a website.`);
      open(e, p, shut);
      steps.push({ p, a: madeOn(e, p, true), gives: '', takes: '' });
    } else
      for (;;) {
        // from the last card back to the one that draws the first picture
        if (p.app !== 'made') throw new No(`“${titleOf(p)}” isn’t a custom card. Only those can run on the website.`);
        if (seen.has(p.id) || steps.length >= MAX_CARDS)
          throw new No(`The website can run ${MAX_CARDS} cards, one after another.`);
        seen.add(p.id);
        open(e, p, shut);
        const a = madeOn(e, p),
          video = portsOf(p)
            .in.filter((x) => x.type === 'video')
            .map((x) => x.name),
          cords = layout.cables.filter((c) => c.to === p.id && video.includes(c.in));
        if (cords.length > 1)
          throw new No(`More than one picture goes into “${titleOf(p, a)}”. The website can play one chain.`);
        steps.unshift({ p, a, gives, takes: cords[0]?.in ?? '' });
        if (!cords.length) break;
        gives = cords[0].out;
        p = at.get(cords[0].from);
        if (!p) throw new No('A cord into this chain comes from a card that’s gone.');
      }
    // The texts plugged into them: notes as they are saved now, and what custom cards last gave out.
    const notes = new Map(),
      credits = new Set(),
      stays = [],
      sides = [];
    await Promise.all(
      layout.panes
        .filter((x) => x.app === 'note' && x.piece)
        .map(async (x) => {
          notes.set(x.id, await readNote(e, x.piece).catch(() => null));
        }),
    );
    const own = (x, outlet) =>
        x.app === 'note'
          ? (notes.get(x.id)?.body ?? null)
          : x.app === 'made'
            ? (made.card(e, x.id).outs[outlet] ?? null)
            : x.app === 'site'
              ? '' // how often a page is opened stays on the board
              : null,
      into = texts(layout, own);
    const told = (p, a) => ({
      id: a.id,
      name: titleOf(p, a),
      by: a.given ? 'file' : made.onlyHers(e, a.id, 0) ? 'you' : 'agent',
      stamp: a.stamp,
      version: a.version,
      card: p.id,
      code: a.code,
      saved: made.card(e, p.id).state,
    });
    const ids = steps.map((x) => x.p.id),
      nameOf = (id) => titleOf(at.get(id), made.get(e, at.get(id)?.made)),
      events = web && eventsOf(layout, card, ids);
    if (events) aloneIn(layout, events.cords, nameOf);
    /** The texts plugged into one card: as the page has them, and whose they are. to: its number in the chain. */
    const textsFor = (p, name, to) => {
      const ports = portsOf(p).in,
        plugged = {},
        whose = {};
      for (const c of layout.cables.filter((x) => x.to === p.id)) {
        const port = ports.find((x) => x.name === c.in),
          from = at.get(c.from);
        if (!from || (port?.type === 'video' && !alone)) continue;
        if (events?.cords.some((x) => x.to === c.to && x.in === c.in && (x.from || card) === c.from && x.out === c.out))
          continue; // it runs along on the page
        if (port?.type !== 'text' || !['note', 'made'].includes(from.app)) {
          stays.push(`${titleOf(from)} into ${name}`);
          continue;
        }
        open(e, from, shut);
        if (
          !alone &&
          !web &&
          from.app === 'made' &&
          portsOf(from).in.some((x) => x.type === 'trigger' && ['next', 'play'].includes(x.name)) &&
          layout.cables.filter((x) => x.to === p.id && x.in === c.in).length === 1
        ) {
          if (sides.length >= MAX_CARDS) throw new No(`The website can run ${MAX_CARDS} cards beside the chain.`);
          const s = madeOn(e, from);
          sides.push({ ...told(from, s), texts: {}, to, takes: c.in, gives: c.out, side: true });
          for (const x of layout.cables.filter((x) => x.to === from.id))
            stays.push(`${titleOf(at.get(x.from) || {})} into ${titleOf(from, s)}`);
          continue;
        }
        if (from.app === 'made') for (const n of notices(madeOn(e, from).code)) credits.add(n);
        if (plugged[c.in]) continue;
        const parts = into(p.id, c.in);
        for (const x of parts) if (at.get(x.id)) open(e, at.get(x.id), shut);
        if (parts.some((x) => x.text === null))
          throw new No(`The text plugged into “${name}” can’t be read just now. Open its board, then try again.`);
        plugged[c.in] = parts.map((x) => ({ title: '', text: x.text })); // whose card it came from stays here
        whose[c.in] = parts.map((x) => {
          const y = at.get(x.id);
          return {
            card: x.id,
            from: titleOf(y || {}),
            label: port.label || c.in,
            text: x.text,
            ...(y?.app === 'made' ? { code: made.get(e, y.made)?.code ?? '' } : {}),
          };
        });
      }
      return { texts: plugged, whose };
    };
    const chain = steps.map(({ p, a, gives, takes }, to) => ({
      ...told(p, a),
      ...textsFor(p, titleOf(p, a), to),
      takes,
      gives,
    }));
    if (events) {
      if (events.sides.length > MAX_CARDS) throw new No(`The website can run ${MAX_CARDS} cards beside the chain.`);
      for (const id of events.sides) {
        const x = at.get(id);
        open(e, x, shut);
        const a = madeOn(e, x);
        sides.push({ ...told(x, a), ...textsFor(x, titleOf(x, a)), to: 0, takes: '', gives: '', side: true });
      }
      stays.push(...events.stays.map((c) => `${nameOf(c.from)} into ${nameOf(c.to)}`));
      // The label and links stand under the picture, whichever card they're plugged into.
      const under = textsFor(web, 'Page');
      if (under.texts.page) Object.assign(chain.at(-1), { texts: { ...chain.at(-1).texts, page: under.texts.page } });
    }
    const box = !!web && letters.wanted(e, site),
      no = box && fromFile([...chain, ...sides]);
    if (no) throw new No(no);
    const title = web?.name || chain.at(-1).name,
      p0 = steps[0].p;
    const warn = web ? leavingOf(web) : 'never';
    let page;
    if (alone) {
      const framed = await made.page(e, p0.made, steps[0].a.version);
      if (!framed) throw new No(`“${title}” can’t be read just now. Try again in a moment.`);
      page = buildCard(
        {
          framed,
          code: chain[0].code,
          saved: seenIn(chain[0].saved), // a page of its own has no shapes
          texts: chain[0].texts,
          accent: isColour(p0.colour) ? colourCss(p0.colour) : '',
          credits: [...credits],
        },
        title,
      );
    } else
      page = buildPage(
        chain,
        [...credits],
        sides,
        site === 'neotype' ? undefined : title,
        events && wiresOf(events.cords, ids, events.sides),
        web ? shapesOf(web) : [],
        box ? to : null,
        { warn, home: homeOf(host) },
      );
    const most = alone ? MAX_CARD_PAGE : MAX_PAGE;
    if (Buffer.byteLength(page) > most) throw new No(`That’s more than ${most >> 20} MB. Plug in less.`);
    return {
      title,
      alone,
      chain: [...sides, ...chain],
      parts: {
        title: !alone && site === 'neotype' ? 'Neotype Lab' : title,
        foot: alone ? null : footParts(chain.at(-1).texts.page),
        accent: alone && isColour(p0.colour) ? colourCss(p0.colour) : '',
        credits: [...credits],
        leaving: warn,
        ...(events ? { events: madeByVisitors(events.cords, nameOf) } : {}),
        ...(box ? { letters: true } : {}),
        cards: [...sides, ...chain].map((c) => ({
          card: c.card,
          id: c.id,
          name: c.name,
          version: c.version,
          stamp: c.stamp,
          code: c.code,
          saved: c.saved,
          // What the page has under its picture is `foot`. Any other inlet called `page` is a card's own.
          texts: Object.fromEntries(
            Object.entries(c.whose || {}).filter(([k]) => alone || k !== 'page' || c !== chain.at(-1)),
          ),
          takes: c.takes,
          gives: c.gives,
          ...(c.side ? { side: true, into: chain[c.to].card, intoId: chain[c.to].id } : {}),
        })),
      },
      credits: [...credits],
      page,
      hash: sha(`${site}\n${page}`),
      stays: [...new Set(stays)],
    }; // the check is for this page at this name
  }
  const boards = makeBoards({ desk, made, host, readNote, open, madeOn });
  /** What goes out: a board's ticked cards, or a card with those before it. what: a card's id, or { board, cards, saved, title, by, spread }. */
  const gatherAny = async (e, what, name) => {
    if (typeof what === 'string') return gather(e, what, name);
    const g = await boards.gather(e, what);
    return { ...g, hash: sha(`${name}\n${g.page}`) };
  };
  /** What a site is kept under: the card it was made from, or its board. No page has it. */
  const keyOf = (what) => (typeof what === 'string' ? what : `board:${what.board}`);
  const { wasOf, sitesOf, keptOf } = makeKept({ q, may, who, together, sites });
  /** What an update would change on the page that's there, or null when that can't be told. */
  function changesOf(r, g, name) {
    if (r.hash === boundTo(g.hash, r.also, sha)) return { cards: [] }; // the very same page: only its second address is another one
    return between(r, g.parts, name);
  }
  /** What differs from a page that was online to one made of these parts, or null. */
  function between(r, parts, name) {
    const was = wasOf(r, name);
    if (!was) return null;
    if (!was.board !== !parts.board) return { board: !!parts.board, cards: [] }; // one card there, and a whole board now, or the other way
    const now =
      was.old && !parts.old
        ? { ...parts, cards: parts.cards.map((c) => ({ ...c, code: inOnePiece(c) })) } // the two in the same shape, so that only what differs shows
        : parts;
    return siteChanges(was, now);
  }
  const story = makeStory({
    db,
    row: (name) => q.get.get(name),
    between,
    wasOf,
    pageHash: (name, page) => sha(`${name}\n${page}`), // as gather has it
    now,
  });
  const tried = async (fn) => {
    try {
      return await fn();
    } catch (x) {
      if (x instanceof No) return { status: 409, error: x.message };
      throw x;
    }
  };

  /** What publishing this card would put online under a name, and what's there now. Without a name: the one it has, or one to start from. */
  const look = (email, what, asked = null, also = null) =>
    typeof what === 'object' ? lookBoard(email, what, asked, also) : lookCard(email, what, asked, also);
  /** What's known of an address whatever goes there: its second address, and why it can't be used. */
  const placeOf = (name, asked, none) => {
    const also = second.pick(name, asked),
      wrong = name ? nameWrong(name) || second.wrong(name, also) : none;
    return { also, wrong, here: { also, aliases: second.all() } };
  };
  const lookCard = (email, card, asked, secondAsked) =>
    tried(async () => {
      const e = who(email),
        all = sites(),
        id = String(card),
        pane = desk
          .list(e)
          .flatMap((x) => x.layout.panes)
          .find((x) => x.id === id);
      // A new Website card starts from the address its picture is at now, so that the page doesn't end up at two.
      const { layout } = desk.list(e).find((x) => x.layout.panes.some((p) => p.id === id)) || {},
        before = pane?.app === 'site' && layout.cables.find((c) => c.to === id && c.in === 'video')?.from,
        named = before && !pane.name ? layout.panes.find((x) => x.id === before) : pane,
        free = nameFrom(named ? titleOf(named, named.made && made.get(e, named.made)) : ''),
        name =
          asked !== null
            ? String(asked)
            : all.find((x) => x.card === id)?.name ||
              all.find((x) => x.card === before)?.name ||
              (all.some((x) => x.name === free) ? '' : free);
      const live = liveOf(name),
        row = q.get.get(name),
        codes = JSON.parse(row?.codes || '{}'),
        place = placeOf(name, secondAsked, 'Give the website a name.'),
        here = { status: 200, host, name, sites: all, live, ...place.here };
      let g;
      try {
        g = await gather(e, id, name);
      } catch (x) {
        if (!(x instanceof No)) throw x;
        return { ...here, no: x.message };
      }
      const wrong = place.wrong,
        hash = boundTo(g.hash, place.also, sha);
      return {
        ...here,
        ...(wrong ? { wrong } : { hash }),
        alone: g.alone,
        size: Buffer.byteLength(g.page),
        stays: g.stays,
        notices: g.credits,
        picture: row?.picture || '',
        ...(row && !wrong && row.hash !== hash ? { changes: changesOf(row, g, name) } : {}),
        cards: g.chain.map((c) => ({
          card: c.card,
          name: c.name,
          by: c.by,
          source: c.code,
          ...(c.side ? { side: true } : {}),
          code: !live ? 'new' : !Object.hasOwn(codes, c.id) ? 'new' : codes[c.id] === c.stamp ? 'same' : 'changed',
          saved: c.saved,
          texts: Object.entries(c.texts).map(([inlet, parts]) => ({
            inlet,
            text: parts.map((x) => x.text).join('\n\n'),
          })),
        })),
      };
    });
  /** The same for a board: also its cards, with whether each can go and why not. What isn't said is as it went out last, or what's usual. */
  const lookBoard = (email, asks, asked, secondAsked) =>
    tried(async () => {
      const e = who(email),
        all = sites(),
        key = keyOf(asks),
        mine = all.find((x) => x.card === key)?.name,
        name = asked !== null ? String(asked) : mine || '',
        row = q.get.get(name),
        old = asks.cards ? null : q.get.get(name || mine || ''), // only as the window opens
        last = old?.card === key && old.parts ? JSON.parse(old.parts).chosen : {},
        what = { ...last, ...asks },
        live = liveOf(name),
        place = placeOf(name, secondAsked, 'Give the website an address.');
      const here = { status: 200, host, name, sites: all, live, board: true, ...place.here },
        set = await boards.offer(e, what);
      if (!set) return { ...here, no: 'That board isn’t saved yet.' };
      // As the window has it now, so that the press sends just this.
      const { title, by, spread } = set,
        now = { board: what.board, cards: set.cards.filter((c) => c.on).map((c) => c.id), title, by, spread };
      now.saved = Object.fromEntries(set.cards.filter((c) => 'keeps' in c).map((c) => [c.id, c.keeps]));
      let g;
      try {
        g = await gatherAny(e, now, name);
      } catch (x) {
        if (!(x instanceof No)) throw x;
        return { ...here, ...set, chosen: now, hold: x.message };
      }
      const wrong = place.wrong,
        hash = boundTo(g.hash, place.also, sha);
      return {
        ...here,
        ...set,
        chosen: now,
        ...(wrong ? { wrong } : { hash }),
        size: Buffer.byteLength(g.page),
        stays: g.stays,
        picture: row?.picture || '',
        places: g.parts.places,
        ...(row && !wrong && row.hash !== hash ? { changes: changesOf(row, g, name) } : {}),
      };
    });
  /** The page that a press now would put online, when it's still the one the window showed: hash. Else why not, as an answer. */
  const exactly = async (email, what, name, hash, also) => {
    const e = who(email),
      wrong = nameWrong(String(name)) || second.wrong(name, also);
    if (!may(e)) return { bad: { status: 403, error: 'Only whoever this Hetu belongs to can publish a website.' } };
    if (wrong) return { bad: { status: 409, error: wrong } };
    const g = await gatherAny(e, what, name);
    if (boundTo(g.hash, also, sha) === hash) return { e, g };
    const error = 'Something on the board changed since. Look at it again, then press once more.';
    return { bad: { status: 409, error, changed: true } };
  };
  /** Keep that page for its owner to look at first (site-preview.js). Nothing goes online. check: only whether it would still be the same. */
  const show = (email, what, name, hash, also = '', { on, check = false } = {}) =>
    tried(async () => {
      const { bad, e, g } = await exactly(email, what, name, hash, also);
      return bad || { status: 200, ...(!check && previews.keep(e, name, what, { ...g, page: asPreview(g.page) }, on)) };
    });
  /** Put exactly that page online at that name: hash is the one the window showed. picture: what it looks like, for its owner's window only. */
  const online = (email, what, name, hash, picture = '', also = '') =>
    tried(async () => {
      const { bad, e, g } = await exactly(email, what, name, hash, also);
      if (bad) return bad;
      const full = noRoom(name);
      if (full) return full;
      return publish(name, also, {
        email: e,
        card: keyOf(what),
        title: g.title,
        page: g.page,
        codes: JSON.stringify(Object.fromEntries(g.chain.map((c) => [c.id, c.stamp]))),
        parts: JSON.stringify({ ...g.parts, cards: g.parts.cards.map(kept) }),
        picture: isPicture(picture) ? picture : '',
        hash,
      });
    });
  const noRoom = (name) =>
    !q.get.get(name) && q.all.all().length >= MAX_SITES
      ? { status: 409, error: `This Hetu can have ${MAX_SITES} websites. Take one offline first.` }
      : null;
  /** The page is there for visitors from here on, and in the website's story. back: the one of the story it is, or 0. */
  function publish(name, also, r, back = 0) {
    db.exec('BEGIN');
    try {
      story.begin(name);
      const was = q.get.get(name);
      q.put.run(name, r.email, r.card, r.title, r.page, r.hash, r.codes, now(), r.parts, r.picture);
      second.set(name, also);
      story.add(name, was, back);
      db.exec('COMMIT');
    } catch (x) {
      db.exec('ROLLBACK');
      throw x;
    }
    seen.begin(name);
    letters.there(r.email, name, r.card, !!JSON.parse(r.parts || 'null')?.letters);
    return { status: 200, live: liveOf(name), sites: sites() };
  }
  const earlier = makeEarlier({ desk, made, q, story, second, sha, who, may, sites, host, noRoom, publish });
  function offline(name) {
    story.begin(String(name));
    if (q.drop.run(String(name)).changes) story.offline(String(name));
    previews.drop(String(name));
    seen.drop(String(name));
    letters.offline(String(name));
    return { status: 200, live: null, sites: sites() };
  }
  /** What a visitor gets: { page, hash }, or null. */
  const given = (r) => (r && may(r.email) ? { page: r.page, hash: r.hash } : null),
    page = (name) => given(q.page.get(name)),
    /** The same at a second address: its page, or null. */
    pageAt = (address) => given(second.row(address));
  /** The addresses of the websites that any of these cards is on (marking.js). */
  const holding = (ids) =>
    q.all
      .all()
      .filter(({ name, card }) =>
        [card, ...Object.keys(JSON.parse(q.get.get(name).codes || '{}'))].some((id) => ids.includes(id)),
      )
      .flatMap(({ name, also }) => [`${name}.${host}`, ...(second.has(also) ? [also] : [])]);
  /** The websites there are, the card each is kept under and how often they were opened: for the Website cards on the open board (desk/cards/website.js). */
  const names = (email) => ({ status: 200, host, sites: seen.told(sites()), boxes: letters.boxes(who(email)) });
  return {
    ...{ host, look, names, seen, show, previews, online, offline, page, pageAt },
    statsOf: seen.statsOf,
    isAlias: second.has,
    letters,
    nameAt: second.siteAt,
    holding,
    boards,
    sitesOf,
    keptOf,
    story: earlier,
  };
}
