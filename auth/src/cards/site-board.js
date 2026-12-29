// A whole board as a public website (site.js): the cards its owner ticks, with the cords between them, to move around in and play with. Each visitor
// plays with a copy of their own, in their own browser.
//   - What goes out is put together from what's named here, never the board with some things taken out: a card's name, place, size, colour and what it's
//     set to, its code and what it saved, and a note's words. No id, no name of the board, no version, no how-to, no chat, and no word about a card that stays.
//   - A kind of card that isn't named in KINDS never goes. Nor does a sensitive card, one that private data reached, or one that asks another site or uses a key.
//   - Notes go only when ticked one by one.
//   - A card that stays takes its cords along. A card it leads to, straight or through others, may have saved what came from it. So what that one saved stays
//     home too, and it starts as new, unless its owner ticks it after reading it.
//   - No id of Hetu's and no address of its owner goes along: that's looked for in each card and on the finished page, since what a card saved can hold one.
//   - Each custom card runs in a sealed frame of its own (site/board.js), which reaches the others only along the cords.
import { seenIn } from '../../desk/cards/shape-rules.js';
import { limitsOf } from '../../desk/cards/number-rules.js';
import { stepOf } from '../../desk/cards/dial-rules.js';
import fs from 'node:fs';
import { portsOf } from '../../desk/cords/patch.js';
import { colourCss, isColour } from '../../desk/cards/dress.js';
import { ACCENTS, LABELS } from '../../desk/cards/kinds.js';
import { valueOf } from '../../desk/cards/numbers.js';
import { isFolder } from '../../desk/boards/folder.js';
import { arrange } from '../../desk/boards/arrange.js';
import { No, escaped, inScript } from '../site/text.js';
import { unread } from '../boards/unread.js';
import { SITES_HEADERS } from './site.js';

export const MAX_BOARD_PAGE = 6 << 20,
  MAX_BOARD_CARDS = 40,
  MAX_HELD = 12 << 20; // the cards' own pages together, before what they share is taken out: all of them are in memory at once
/** All that a card takes along: what every kind does, and what each kind has besides. Nothing else of a card is ever read for the page. */
export const EVERY = ['name', 'x', 'y', 'w', 'h', 'colour'],
  KINDS = { made: ['code', 'saved'], note: ['words'], button: [], slider: ['value'] };
/** What a cord carries on the page. */
export const CARRIED = new Set(['text', 'number', 'trigger', 'video']);
const goes = (app) => Object.hasOwn(KINDS, app);
const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
/** A module of the desk as a part of the page's own script. */
export const inlined = (code) => {
  if (/^import\b/m.test(code)) throw new Error('What a website’s page takes from the desk can’t import anything.');
  return code.replace(/^export (?=const|function|let|class)/gm, '');
};
const PAGE = read('../site/board.html');
const FRAME = read('../site/frame.js');
export const STYLE = read('../site/board.css'),
  PLAYER = read('../site/board.js'),
  // Only the colours, sizes and spaces that every card starts from.
  LOOK = read('../../desk/guide/card.css').split("/* A custom card's own page")[0],
  ROUTE = `const { routes, roundPaths } = (() => {\n${inlined(read('../../desk/cords/route.js'))}\nreturn { routes, roundPaths };\n})();`;

/** One line of plain words, as someone typed it. */
const line = (v, most) =>
  [...String(v ?? '').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, ' ')].slice(0, most).join('').trim();
/** What a card is called on the page: as its owner named it, or as its artifact is. Never the title it gave itself, or a note's own: those can come from what's in it. */
const nameOn = (p, a) => line(p.name || a?.name, 80) || LABELS[p.app] || 'Card';
const exactly = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
/** What finds one of these ids in a text, or an address in any capitals and as a link writes it (fran%40example.com). A short id, like that of the first
 *  board, could be any word. One expression for all: looking for each by itself takes a second for a few large cards. */
export const finds = (ids) => {
  const list = [...new Set(ids)]
    .filter((id) => id.includes('@') || (id.length >= 10 && /\d/.test(id)))
    .map((id) =>
      id.includes('@')
        ? [...id]
            .map((c) =>
              /[a-z0-9]/i.test(c)
                ? c
                : `(?:${exactly(c)}|${exactly(encodeURIComponent(c))}|%${c.charCodeAt(0).toString(16)})`,
            )
            .join('')
        : exactly(id),
    );
  return new RegExp(list.join('|') || '(?!)', 'i');
};
/** A note's words without what only its owner can open: files and pictures in it, and addresses of Hetu and the apps beside it. host: Hetu's own. */
export function openWords(body, host = '') {
  const home = host.split('.').slice(1).join('.'),
    ours = (url) => {
      if (!/^https?:/i.test(url)) return true; // an address inside Hetu, or no web address at all
      try {
        const h = new URL(url).hostname;
        return !!home && h !== `${h.split('.')[0]}.${host}` && (h === home || h.endsWith(`.${home}`));
      } catch {
        return true;
      }
    };
  return String(body ?? '')
    .replace(/!\[([^\]\n]{0,1000})\]\([^)\n]{0,2000}\)/g, '$1')
    .replace(/\[([^\]\n]{0,1000})\]\(([^)\n]{0,2000})\)/g, (all, words, url) => (ours(url.trim()) ? words : all))
    .replace(/https?:\/\/[^\s<>()[\]"']+/gi, (url) => (ours(url) ? '(a private address)' : url));
}

/** What two cards' pages start with is mostly the same, and long. Each kind's common start and end is written once.
 *  framed: [{ kind, page }]. Answers { starts: [[head, tail]], pages: [[which, middle]] }: head + middle + tail is the page. */
export function shareStarts(framed) {
  const kinds = [...new Set(framed.map((f) => f.kind))],
    starts = kinds.map((k) => {
      const [first, ...rest] = framed.filter((f) => f.kind === k).map((f) => f.page);
      let head = first.length,
        tail = first.length;
      for (const p of rest) {
        let i = 0;
        while (i < head && p[i] === first[i]) i++;
        head = i;
        let j = 0;
        while (j < tail && p.at(-1 - j) === first.at(-1 - j)) j++;
        tail = j;
      }
      const least = Math.min(first.length, ...rest.map((p) => p.length));
      return [first.slice(0, head), first.slice(first.length - Math.min(tail, least - head))];
    });
  return {
    starts,
    pages: framed.map(({ kind, page }) => {
      const at = kinds.indexOf(kind),
        [head, tail] = starts[at];
      return [at, page.slice(head.length, page.length - tail.length)];
    }),
  };
}

/** The page. cards: [{ id, kind, name, x, y, w, h, colour, in, out, saved, text, value, framed: { kind, page } }], cords: [[from, out, to, in, type]]. */
export function buildBoard({ title, by, cards, cords }) {
  const start = '<meta charset="utf-8">',
    made = cards.filter((c) => c.framed);
  for (const c of made)
    if (!c.framed.page.includes(start))
      throw new Error('A card’s page starts in another way now: see framePage in made.js.');
  const { starts, pages } = shareStarts(
    made.map((c) => ({
      kind: c.framed.kind,
      page: c.framed.page.replace(start, () => `${start}<script>${FRAME}</script>`),
    })),
  );
  const list = cards.map(({ framed: _, ...c }) => ({
    ...c,
    ...(c.kind === 'made' ? { page: pages[made.findIndex((x) => x.id === c.id)] } : {}),
  }));
  const rules = SITES_HEADERS['Content-Security-Policy']
    .replace(/^sandbox [^;]*; /, '')
    .replace(/; frame-ancestors 'none'$/, '');
  const script = `const CARDS = ${inScript(list)}, CORDS = ${inScript(cords)}, STARTS = ${inScript(starts)};\n${ROUTE}\n${PLAYER}`;
  const parts = {
    RULES: rules,
    TITLE: escaped(title),
    LOOK,
    STYLE,
    BY: by ? `<span class="by">by ${escaped(by)}</span>` : '',
    SCRIPT: `{\n${script}\n}`,
  };
  return PAGE.replace(/%([A-Z]+)%/g, (_, name) => parts[name]);
}

/** open, madeOn: from site.js, what may be public. */
/** more: kinds that go besides those above, { app: what goes }, where it isn't a website (friends/kinds.js). */
export function makeBoards({ desk, made, host = '', readNote, open, madeOn }) {
  const boardOf = (e, id) => desk.list(e).find((b) => b.id === id) || null;
  /** The board's cards, each with why it can't go, or ''. */
  function cardsOn(e, b, more = {}) {
    const shut = new Set([...desk.privateCards(e), ...desk.rowCards(e), ...unread(desk, e).cards]),
      locked = new Set(desk.locks.list(e));
    return b.layout.panes
      .filter((p) => !isFolder(p))
      .map((p) => {
        const a = p.app === 'made' ? made.get(e, p.made) : null,
          one = { p, a, name: nameOn(p, a) };
        const why = () => {
          if (p.empty) return 'It’s empty.';
          if (!goes(p.app) && !Object.hasOwn(more, p.app)) return 'This kind of card can’t go on a website yet.';
          if (locked.has(p.id)) return 'It’s marked as sensitive.';
          if (['note', 'file'].includes(p.app) && !p.piece) return 'It’s empty.';
          open(e, p, shut);
          if (p.app === 'made') madeOn(e, p, true);
          return '';
        };
        try {
          return { ...one, why: why() };
        } catch (x) {
          if (!(x instanceof No)) throw x;
          return { ...one, why: x.message };
        }
      });
  }
  /** Every card that leads to this one, by any kind of cord, and itself. */
  function behindOf(layout, id) {
    const all = new Set([id]);
    for (const x of all) for (const c of layout.cables) if (c.to === x) all.add(c.from); // a Set takes in what's added on the way
    return all;
  }
  const covers = (list) =>
    list.some((a, i) =>
      list.slice(i + 1).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h),
    );
  /** What was ticked and typed, made whole. what: { cards, saved: { card: whether what it saved goes }, title, by, spread }. The browser only names cards:
   *  whether each can go is looked at here, each time. */
  function chosenOf(b, list, what, behind = (id) => behindOf(b.layout, id), more = {}) {
    const asked = new Set(what.cards),
      go = list.filter((c) => !c.why && asked.has(c.p.id)),
      on = new Set(go.map((c) => c.p.id)),
      feeders = new Map(go.map((c) => [c.p.id, [...behind(c.p.id)].filter((x) => !on.has(x))])), // cards that stay and lead to it
      saves = go
        .filter((c) => (KINDS[c.p.app] || more[c.p.app]).some((x) => x === 'saved' || x === 'result'))
        .map((c) => c.p.id),
      saved = Object.fromEntries(
        saves.map((id) => {
          const said = Object.hasOwn(what.saved || {}, id) ? what.saved[id] : null,
            knew = what.knew?.[id], // the cards that stayed when it was ticked: another one since, and it's asked again
            still = !knew || feeders.get(id).every((x) => knew.includes(x));
          return [id, said === null || (said && !still) ? !feeders.get(id).length : said === true];
        }),
      ),
      spread = what.spread ?? covers(go.map((c) => c.p));
    return { go, feeders, saved, title: line(what.title, 60), by: line(what.by, 40), spread: !!spread };
  }

  /** What the window shows: all cards of the board, those ticked, and what goes with each. Null without such a board. */
  async function offer(e, what, behind, words, more) {
    const b = boardOf(e, what.board);
    if (!b) return null;
    const list = cardsOn(e, b, more),
      near = what.behind ? behindOf(b.layout, what.behind) : null,
      nameOf = new Map(list.map((c) => [c.p.id, c.name])),
      byItself = (app) => app === 'note' || !!more?.[app]?.includes('result');
    // At first: those behind the card it was opened from, or all of them. Notes, answers and files only by their own tick.
    const cards =
        what.cards || list.filter((c) => !byItself(c.p.app) && (!near || near.has(c.p.id))).map((c) => c.p.id),
      { go, feeders, saved, title, by, spread } = chosenOf(b, list, { ...what, cards }, behind, more),
      on = new Set(go.map((c) => c.p.id));
    const shown = [];
    for (const { p, a, name, why } of list) {
      const one = {
        id: p.id,
        name,
        kind: LABELS[p.app] || 'Card',
        near: !near || near.has(p.id),
        at: [p.x, p.y, p.w, p.h],
      };
      if (why) Object.assign(one, { why });
      else one.on = on.has(p.id);
      if (one.on) {
        if (p.app === 'made')
          Object.assign(one, {
            by: a.given ? 'file' : made.onlyHers(e, a.id, 0) ? 'you' : 'agent',
            source: a.code,
            saved: made.card(e, p.id).state,
            keeps: saved[p.id],
            after: feeders.get(p.id).map((x) => nameOf.get(x) || 'A card'),
          });
        else if (p.app === 'note') one.words = await wordsOf(e, p, name, words);
        else if (p.id in saved)
          Object.assign(one, {
            result: true,
            keeps: saved[p.id],
            after: feeders.get(p.id).map((x) => nameOf.get(x) || 'A card'),
          });
      }
      shown.push(one);
    }
    return { cards: shown, title, by, spread };
  }
  /** words(e, piece): where more is left out than a website does (friends/notes.js). */
  async function wordsOf(e, p, name, words) {
    const own = async () => {
        const n = await readNote(e, p.piece).catch(() => null);
        return n && openWords(n.body, host);
      },
      text = await (words ? words(e, p.piece) : own());
    if (text === null) throw new No(`The note “${name}” can’t be read just now. Try again in a moment.`);
    return text;
  }

  /** The ticked cards with all that goes out of each, and the cords between them. carried: the kinds of cord that count. behind(id): every card that leads to one, where more than
   *  its own board counts (friends/shows.js). */
  async function pick(e, what, { carried = CARRIED, behind, words, more } = {}) {
    const b = boardOf(e, what.board);
    if (!b) throw new No('That board isn’t saved yet.');
    const list = cardsOn(e, b, more),
      { go, feeders, saved, title, by, spread } = chosenOf(b, list, what, behind, more);
    if (!go.length) throw new No('Tick at least one card.');
    if (go.length > MAX_BOARD_CARDS) throw new No(`A website can have ${MAX_BOARD_CARDS} cards of a board.`);
    if (!title) throw new No('Give the page a name.');
    const idOf = new Map(go.map((c, i) => [c.p.id, `c${i + 1}`])),
      nameOf = new Map(list.map((c) => [c.p.id, c.name])),
      stays = new Set(),
      cords = [];
    for (const c of b.layout.cables) {
      const from = go.find((x) => x.p.id === c.from),
        to = go.find((x) => x.p.id === c.to);
      if (!to) continue; // nothing on the page misses it
      const type = from && portsOf(from.p).out.find((x) => x.name === c.out)?.type,
        into = portsOf(to.p).in.find((x) => x.name === c.in);
      if (!from || !into || into.type !== type || !carried.has(type) || leads(cords, c.to, c.from)) {
        if (nameOf.has(c.from)) stays.add(`${nameOf.get(c.from)} into ${to.name}`);
        continue;
      }
      cords.push({ cord: [idOf.get(c.from), c.out, idOf.get(c.to), c.in, type], names: [from.name, to.name], c });
    }
    // Only the sockets that a cord on the page uses: any other would hint at what stayed.
    const used = (id, side) => {
      const at = side === 'in' ? 2 : 0;
      return new Set(cords.filter((x) => x.cord[at] === id).map((x) => x.cord[at + 1]));
    };
    const cards = [],
      parts = [],
      hers = finds(idsOf(e)),
      YOURS = 'an address or an id that belongs only to you';
    if (hers.test(title) || hers.test(by)) throw new No(`The page’s name or “By” holds ${YOURS}.`);
    let held = 0;
    for (const { p, a, name } of go) {
      const id = idOf.get(p.id),
        ports = portsOf(p),
        socket = (side) =>
          ports[side]
            .filter((x) => used(id, side).has(x.name))
            .map((x) => ({
              name: x.name,
              type: x.type,
              label: line(x.label, 40),
              ...(x.side ? { side: true } : {}),
              ...(x.to === undefined ? {} : { from: x.from, to: x.to }),
            })),
        one = {
          id,
          kind: p.app,
          name,
          x: p.x,
          y: p.y,
          w: p.w,
          h: p.h,
          colour: isColour(p.colour) ? colourCss(p.colour) : ACCENTS[p.app] || '',
          in: socket('in'),
          out: socket('out'),
        },
        kept = {
          card: p.id,
          id: a?.id || p.app,
          name,
          stamp: a?.stamp || '',
          code: a?.code || '',
          saved: null,
          texts: {},
          takes: '',
          gives: '',
        };
      if (p.app === 'made') {
        const state = saved[p.id] ? made.card(e, p.id).state : null,
          page = await made.page(e, p.made, a.version);
        if (!page) throw new No(`“${name}” can’t be read just now. Try again in a moment.`);
        one.saved = kept.saved = seenIn(state);
        held += Buffer.byteLength(page);
        if (held > MAX_HELD) throw new No('These cards are too large together. Tick fewer cards.');
        one.framed = { kind: a.kind, page };
        kept.version = a.version;
      } else if (p.app === 'note') {
        one.text = await wordsOf(e, p, name, words);
        kept.texts = { text: [{ card: p.id, from: '', label: 'Its words', text: one.text }] };
      } else if (p.app === 'slider') {
        const ends = limitsOf(p);
        Object.assign(one, ends, { step: stepOf(p), value: valueOf(p) });
        kept.saved = { value: one.value };
      }
      // Looked for in the whole card: on the finished page its code is cut where it begins to differ from another card's, and that can be inside an id.
      const { framed, ...rest } = one;
      if (hers.test(JSON.stringify(rest)) || (framed && hers.test(framed.page)))
        throw new No(`“${name}” holds ${YOURS}, in its code or in what it saved. Untick what it saved, or the card.`);
      cards.push(one);
      parts.push(kept);
    }
    place(cards, cords, spread);
    return { go, feeders, saved, title, by, spread, cards, parts, cords, stays, hers, YOURS };
  }
  /** Everything that would go out, and the page itself. */
  async function gather(e, what) {
    const { go, feeders, saved, title, by, spread, cards, parts, cords, stays, hers, YOURS } = await pick(e, what);
    const page = buildBoard({ title, by, cards, cords: cords.map((x) => x.cord) });
    if (hers.test(page)) throw new No(`The page holds ${YOURS}.`);
    if (Buffer.byteLength(page) > MAX_BOARD_PAGE)
      throw new No(`That’s more than ${MAX_BOARD_PAGE >> 20} MB. Tick fewer cards.`);
    return {
      title,
      page,
      chain: parts,
      stays: [...stays],
      credits: [],
      parts: {
        board: true,
        title,
        by,
        foot: null,
        accent: '',
        credits: [],
        cards: parts,
        cords: cords.map(({ c, names }) => ({
          key: `${c.from} ${c.out} ${c.to} ${c.in}`,
          from: names[0],
          to: names[1],
        })),
        places: Object.fromEntries(parts.map((k, i) => [k.card, ['x', 'y', 'w', 'h'].map((d) => cards[i][d])])),
        colours: Object.fromEntries(parts.map((k, i) => [k.card, cards[i].colour])),
        chosen: {
          cards: go.map((c) => c.p.id),
          saved,
          knew: Object.fromEntries(Object.keys(saved).map((id) => [id, feeders.get(id)])),
          title,
          by,
          spread,
        },
      },
    };
  }
  /** Every id of Hetu's that a page mustn't have in it, and its owner's address. */
  const idsOf = (e) =>
    [e, ...desk.list(e).flatMap((b) => [b.id, ...b.layout.panes.flatMap((p) => [p.id, p.made, p.piece])])].filter(
      Boolean,
    );
  /** Whether a cord from one card already leads to the other: one more back would make a circle, in which texts could run without end. */
  const leads = (cords, a, b) => {
    const all = new Set([a]);
    for (const x of all) for (const { c } of cords) if (c.from === x) all.add(c.to);
    return all.has(b);
  };
  /** Where the cards stand on the page: as on the board, or spread out so that none lies over another. */
  function place(cards, cords, spread) {
    if (spread) {
      const at = (id, side, port) => {
          const list = cards.find((c) => c.id === id)[side],
            x = list.find((y) => y.name === port);
          return x.side ? 0 : 24 + 48 * list.filter((y) => !y.side).indexOf(x);
        },
        got = arrange(
          cards,
          cords.map(({ cord: [from, out, to, into] }) => ({
            from,
            to,
            a: at(from, 'out', out),
            b: at(to, 'in', into),
          })),
        );
      for (const c of cards) Object.assign(c, got.at.get(c.id));
    }
    const [x0, y0] = ['x', 'y'].map((k) => Math.min(...cards.map((c) => c[k])));
    for (const c of cards) {
      c.x -= x0;
      c.y -= y0;
    }
  }
  /** hers(e): finds what tells whose a text is, such as their address and the ids of their cards. */
  return { offer, pick, gather, hers: (e) => finds(idsOf(e)) };
}
