// A board as a file, to give to someone with a Hetu of their own, and the other way: putting such a file on this Hetu.
//
// The file holds how a board is made and none of what's in it: its cards and where they sit, their settings, its cords, what
// its AI cards are asked, and its custom cards' code. It's built from the lists below. What isn't on them stays out, so a new
// kind of card or a new setting leaves this Hetu only once somebody adds it here. Never in a file: keys, webhook addresses, answers,
// past runs, notes (their titles neither), which key a Key card stands for, a Records card's rows and columns, usage, whether something
// is on, a time zone, a router or a computer that answers its cards, and the ids of this Hetu. An app or a note leaves an empty
// place, where whoever installs it plugs in one of theirs. What a custom card saved goes along only for the cards they tick,
// after seeing it, and never from a card that people's feedback or a Records card's rows have reached. A private card goes only when they tick it (boardfile-marks.js).
//
// A file from outside is a stranger's. Only what's on the same lists is taken from it, each value has to be one this Hetu would
// have saved itself, and anything else turns the whole file down. What it brings always gets new ids, so it can't replace
// anything; nothing on it is on; and its custom cards wait until they're let run (made.js, held).
//
// The file also says which version of the board it is, and has a tag for the board and for each card, so that a copy knows where it
// came from (origin.js).
// The format is described in desk/boards/keeping.md, "Board files". Another field or kind of card is another version.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { USUAL, cordsOf } from '../../desk/boards/grow-rules.js';
import { MAX_HINT, MODEL, migrate } from '../../desk/boards/layout.js';
import {
  EVENTS,
  MAX_AS,
  MAX_FOR,
  NOTES,
  MAX_CONTROLS,
  STARTERS,
  STEPS,
  asksOne,
  cordNotes,
  dropControls,
  clash,
  madePorts,
  plugged,
  portsOf,
  refusal,
  safeControls,
} from '../../desk/cords/patch.js';
import { wentWith } from '../../desk/cords/switch-rules.js';
import { readSchema } from '../../desk/custom/schema.js';
import { MAX_KIND_LINE } from '../../desk/cords/text-kinds.js';
import { MAX_NAME as MAX_LABEL, POINTS, repointed } from '../../desk/boards/front-rules.js';
import { patchFiles, readPatch } from '../../desk/sound/pd-patch.js';
import { groupsOf } from '../../desk/boards/stack.js';
import { running } from '../../desk/agents/board-ai.js';
import { CARD_ICONS, COLOURS, dressOf, MAX_CALLED, TITLED, cleanName } from '../../desk/cards/dress.js';
import { WAYS } from '../../desk/custom/board-sites.js';
import { HOST } from '../people/keys.js';
import { MINDS, deciderOf } from '../../desk/agents/minds.js';
import { PAINTERS } from '../cards/painters.js';
import { MAX_ASK } from '../agents/ai.js';
import { blanksFor, filledIn, safeBlanks } from '../../desk/agents/blanks.js';
import { wordsOf } from '../../desk/agents/field-rules.js';
import { GUEST_CODE, GUESTS_CODE, MAX_CODE, MAX_KEPT } from '../custom/made.js';
import { askAgain } from '../../desk/cards/happen-rules.js';
import { MAX_HOWTO } from '../../desk/cards/howto.js';
import { isSocket } from '../../desk/agents/uses.js';
import { portSays } from '../../desk/cords/port-says.js';
import { Trouble, waysIn } from '../custom/bring.js';
import { TAG, makeOrigins } from './origin.js';
import { makeFileMarks } from './boardfile-marks.js';
import { around, looksIn, whoseWords } from './whose-words.js';
import { withoutTheirs } from '../../desk/cards/dial-rules.js';
import { saidIn } from '../../desk/cards/places-rules.js';
import { isPlace } from '../../desk/cards/source-rules.js';
import { namesOf } from '../../desk/cords/joined.js';

export const FORMAT = 'hetu-board',
  VERSION = 28; // 2 added howto to a custom card, 3 what a card saved, 4 the tags and versions of origin.js, 5 the Loop card, 6 a card's border, 7 the controls that cords go into, 8 a folder's front, 9 what a socket is for, 10 the name somebody gave a card, 11 the lists that steps go into, 12 what the text in a socket is, 13 the forms a socket knows, 14 that a card is private, 15 a Switch’s question and up to 24 options, and a card that lies over another on a front, 16 how many cords a socket takes, 17 the Website card, 18 how far a Slider and a socket's numbers go, 19 the shapes of screen a Website card is tuned for, and the Picture boxes card, 20 what a Source card reads, 21 one that searches the web, 22 when a website asks before a link opens, and the API call card, 23 a custom card’s File socket, with the endings it opens, 24 which sites a board lets its cards ask, 25 the blocks of an answer that cords leave from, 26 the outputs a Semantic card always gives, 27 how a Slider reads and looks, 28 the fields of a prompt, how its card is arranged and how wide its column is. Older files still install.
export const MAX_FILE = 4_000_000; // characters
const MAX_BOARDS = 8,
  MAX_NAME = 60,
  MAX_ABOUT = 600;
// Someone who isn't an owner can put a file on their own desk too. They share this server with its owner, so they get less of it: the
// characters of custom cards' code each may keep, and all of them together (made.js), how many of their files wait here at once,
// and how often in an hour one of them may open or install a file, one at a time: reading a big one holds up everyone here.
const GUESTS_WAITING = 3,
  GUEST_TURNS = 30,
  HOUR = 3_600_000;
const PIECE = 60 * 1024,
  PIECES = 40,
  KEEP = 30 * 60_000,
  MAX_WAITING = 3; // a file on its way in: nginx lets 64 KB through at once here

// ---------- what may be in a file ----------
/** Of any card: how it sits and looks. */
export const SITS = [
  'x',
  'y',
  'w',
  'h',
  'collapsed',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'name',
  'controls',
  'sockets',
  'off',
  'frozen',
];
/** The kinds of card, and which of their settings go along. A Browser card's address doesn't: it says where its owner goes. Nor a Website card's: that's its owner's page. A prompt, a custom card's code, a patch, a chain's board and the
 *  folder a card is in are added by hand below. */
export const KINDS = {
  camera: ['framing'],
  screen: [],
  media: [],
  capture: [],
  filter: ['filter'],
  lights: ['value'],
  homelight: [],
  happen: ['when', 'mark', 'way', 'also'],
  act: ['does'],
  mic: ['value'],
  mouse: [],
  slider: ['value', 'low', 'high', 'dial'],
  wave: ['value', 'shape', 'flip'],
  range: ['flip', 'low', 'high'],
  midi: ['knob'],
  pd: ['value'],
  piano: ['octave'],
  osc: ['shape', 'octave', 'knobs'],
  env: ['knobs'],
  tone: ['mode', 'knobs'],
  scope: ['span'],
  spectrum: [],
  volume: ['knobs'],
  pads: [],
  sample: ['knobs', 'pad', 'mode', 'shape'],
  ai: ['folded', 'column', 'blanks', 'blocks', 'fields', 'arrange', 'evolve'],
  paint: ['folded', 'blanks', 'fields', 'arrange', 'frame', 'fine'],
  ask: [],
  send: [],
  api: ['does', 'at', 'sends', 'blanks', 'fills', 'heads', 'picks', 'keyed', 'most'],
  job: [],
  source: ['from'], // GitHub, a web page or a search. Which repo, address or words stay with whoever made it
  route: ['ways', 'question', 'by', 'sure'],
  chain: [],
  loop: ['title', 'rounds'],
  enter: ['part'],
  leave: ['verdict'],
  button: ['busy'],
  timer: ['every', 'daily', 'busy'],
  arrival: ['watch', 'busy'],
  spot: ['look', 'busy'],
  listen: ['lang', 'busy'],
  hook: ['busy'],
  repo: [],
  ais: [],
  usage: ['what', 'limit', 'of'],
  shot: [], // its prompt, pictures and clips stay with whoever made them; only the title, the start of the prompt, is on the board
  places: ['frame', 'behind', 'boxes'],
  style: ['title'], // the start of its look, which they're shown first. The rest of its words, and its pictures, stay too
  made: [],
  file: ['file'],
  records: ['title'],
  inventory: ['part'], // its boxes, items and photos aren't on the board (src/cards/inventory.js): whoever adds the file sees their own
  key: ['service'],
  browser: [],
  site: ['shapes', 'leaving'],
  apppage: [], // which page it shows isn't on the board (src/agents/app-cards.js)
  folder: ['title', 'open', ...POINTS],
};
/** What only its owner has, besides the apps. (A 'part' of a map stays too, with nothing in its place: what it says is kept apart from the board, and which
 *  repo a Repo card reads isn't in KINDS, since it may be a private one. A Guide stays as well: each Hetu has its own. So do Item and Items cards: their names, boxes and tags say what they own, and a Tasks card, which shows one of the owner’s lists. So does an Entry card, which shows one of the owner’s things. An Invite tree card stays too: who let whom in is for the owner alone.) */
const OWN = ['note', 'notes', 'feedback'];
/** Fields of a card that aren't its pane's own. */
const MORE = {
  ai: ['prompt', 'who', 'model'],
  paint: ['prompt', 'who', 'model'],
  route: ['who', 'model'],
  made: ['code', 'saved'],
  pd: ['patch'],
  chain: ['board'],
  source: ['app', 'hint'],
};

const lines = (text) => text.split('\n'),
  joined = (list) => list.join('\n');
class No extends Error {}

// ---------- what to look at before it's shared, or installed ----------
// A text can be 256 KB of anything, and this server has one thread: no pattern here may read a long stretch again from every
// place in it. So each has a fixed length, and an email address is looked for from its @.
const SECRETS = [
  [
    /\bsk-ant-[\w-]{20}|\bsk-proj-[\w-]{20}|\bsk-or-v1-[a-f0-9]{32}|\bsk-[A-Za-z0-9]{32}|\bAIza[\w-]{35}|\bAKIA[A-Z0-9]{16}\b|\bgh[pousr]_\w{36}|\bgithub_pat_\w{40}|\bxox[abprs]-[\w-]{20}/,
    'an API key',
  ],
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/, 'a private key'],
  [/\/hook\/[a-f0-9]{48}/, 'the address of a webhook, which is its secret'],
];
/** A sign-in token: three parts with dots between, the first starting with eyJ. */
const hasToken = (text) =>
  text
    .split(/[^\w.-]/)
    .some(
      (run) =>
        run.includes('eyJ') &&
        run
          .split('.')
          .some((x, i, all) => /(?:^|-)eyJ[\w-]{10}/.test(x) && all[i + 1]?.length >= 10 && all[i + 2]?.length >= 10),
    );
/** What kind of secret a text has in it, in words, or ''. */
export const secretKind = (text) =>
  SECRETS.find(([re]) => re.test(text))?.[1] || (hasToken(text) && 'a sign-in token') || '';
/** Characters nobody sees, or that turn round how a line reads. Not the joiner in emoji, nor one variation selector where it
 *  belongs (after an emoji, or a Chinese or Japanese character): several in a row, or one after a plain letter, can spell out hidden text. */
export const UNSEEN =
  /[\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{2}|(?<=[\p{Script=Latin}\s.,;:!?'"()-])[\uFE00-\uFE0F]|(?<!\p{Script=Han})[\u{E0100}-\u{E01EF}]/u;
export const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
/** Whether any name or text in some data has a character that nobody sees. */
export function hidden(data) {
  let any = false;
  const odd = (s) => CONTROL.test(s) || UNSEEN.test(s);
  JSON.stringify(data ?? null, (k, v) => {
    any ||= odd(k) || (typeof v === 'string' && odd(v));
    return v;
  });
  return any;
}
const MAX_CORDS = cordsOf(null); // of a board in a file

/**
 * desk, made, patches, ai, keys: the desk's parts, as in server.js. ai or keys may be null.
 * isOwner(email): whether this Hetu is theirs. Anyone else can only install, on their own desk. connects(email): whether they may connect an AI.
 * sources(email): the apps this person has, by name, with 'notes' when they have notes. hasKey(email, service).
 */
export function makeBoardFiles({
  db,
  desk,
  made,
  patches,
  ai = null,
  keys = null,
  sends = null,
  sent = () => null, // the boards that agents sent (sent.js)
  boardSites = null, // which sites a board lets its cards ask (custom/board-sites.js): its setting goes in a file, and never the lists
  sources = () => [],
  isOwner = () => true,
  connects = isOwner,
  base = '',
  now = Date.now,
}) {
  const origins = makeOrigins({ db, now }),
    marks = makeFileMarks({ desk });

  // ---------- out ----------
  const sitesOf = (email, board) =>
    ((way) => (way === 'usual' ? {} : { sites: way }))(boardSites?.wayOf(email, board) || 'usual');
  /** The whole board as a file, every card in it, with what their page says about each card. leave: cards to leave out, saved: those whose
   *  saved contents go along, ticked: the private ones that go in (null: all, to show them), hints: all by their id here, since those in the file count on. Of every card that could, saves has them: { text, stamp, stop, looks }. */
  function gather(
    email,
    id,
    {
      leave = new Set(),
      saved = new Set(),
      ticked = null,
      hints = {},
      name,
      about = '',
      by = '',
      checked = new Map(),
    } = {},
  ) {
    const apps = new Set([...sources(email), ...Object.keys(EVENTS)]),
      shut = marks.closed(email);
    const boards = [],
      codes = new Map(),
      notes = {},
      skipped = [],
      saves = {},
      inside = new Set([...desk.privateCards(email), ...desk.rowCards(email)]),
      panesOf = new Map(),
      known = new Map(); // known: a board's id here → its id in the file
    let cards = 0,
      texts = [];
    const mine = whoseWords(email, base);
    /** What a text holds that shouldn't leave: stop when it can't, looks for them to judge. Each text is read once (checked), however many cards share it. */
    const check = (where, text) => {
      if (!checked.has(text)) checked.set(text, search(text));
      const { stop, looks } = checked.get(text);
      return { stop: stop && `${where} has ${stop} in it.`, looks: looks.map((x) => ({ ...x, where })) };
    };
    const search = (text) => {
      const stop =
        secretKind(text) ||
        (keys?.inside(email, text) && 'one of your API keys') ||
        (sends?.inside(email, text) && 'the address of one of your webhooks') ||
        '';
      return { stop, looks: looksIn(text, mine) };
    };
    const noted = (card, list) => {
      const n = (notes[card] ||= { stop: '', looks: [] });
      for (const [where, text] of list) {
        if (!text) continue;
        const c = check(where, text);
        n.stop ||= c.stop;
        n.looks.push(...c.looks);
      }
    };

    function add(boardId) {
      if (known.has(boardId)) return known.get(boardId);
      const b = running(desk.history.present(email, boardId)); // who runs the board's AI isn't in a file, so each card says it
      if (!b) return null;
      if (boards.length >= MAX_BOARDS)
        throw new No(`Its chains run on more than ${MAX_BOARDS - 1} other boards. That’s too many for one file.`);
      const at = `b${boards.length + 1}`,
        { layout } = b,
        doc = { id: at, name: shut.name(b), ...dressOf(layout), ...sitesOf(email, boardId), cards: [], cords: [] };
      known.set(boardId, at);
      boards.push(doc);
      const ids = new Map(),
        order = groupsOf(layout)
          .flatMap((g) => g.ids)
          .map((x) => layout.panes.find((p) => p.id === x));
      for (const p of order) {
        ids.set(p.id, `c${++cards}`);
        panesOf.set(`c${cards}`, p.id);
      }
      const went = [];
      for (const p of order) {
        const card = ids.get(p.id),
          app = p.app.replace(/_staging$/, ''),
          sits = Object.fromEntries(SITS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
        if (leave.has(p.id) || (ticked && shut.has(p) && !ticked.has(p.id))) continue;
        if (sits.name && !p.empty && Object.hasOwn(KINDS, app)) noted(card, [['The name you gave it', p.name]]);
        if (p.controls) noted(card, [['The names of its controls', p.controls.map((c) => c.label).join('\n')]]);
        if (p.blocks)
          noted(card, [
            ['The names of the parts of its answer', p.blocks.flatMap((x) => [x.name, ...(x.of || [])]).join('\n')],
          ]);
        let more = null;
        if (p.empty || OWN.includes(app) || apps.has(app)) {
          const hint = String(hints[p.id] ?? p.hint ?? '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, MAX_HINT);
          more = { kind: 'source', app, ...(hint ? { hint } : {}) };
          delete sits.name; // it may say what they have there, as a note's title does
          noted(card, [['The line on what goes here', hint]]);
        } else if (app === 'folder' && p.board) {
          // A whole board as a card (desk/boards/nest.js) doesn't go in a file yet, and they're told so.
        } else if (Object.hasOwn(KINDS, app)) {
          more = {
            kind: app,
            ...Object.fromEntries(
              KINDS[app]
                .filter((k) => p[k] !== undefined && !POINTS.includes(k))
                .map((k) => [k, structuredClone(k === 'dial' ? withoutTheirs(p).dial : p[k])])
                .filter(([, v]) => v !== undefined),
            ),
          };
          if (['ai', 'paint'].includes(app)) {
            const ask = b.asks[p.id] || '';
            if (ask) more.prompt = lines(ask);
            noted(card, [
              ['Its prompt', ask],
              ['Its fields', wordsOf(p.fields)],
              ...(app === 'paint' ? namesOf(b.layout, p.id) : []),
            ]);
          }
          if (app === 'places') noted(card, [['What its boxes say', saidIn(p)], ...namesOf(b.layout, p.id)]);
          if (app === 'route') noted(card, [['What it looks for', [p.question, ...p.ways].filter(Boolean).join('\n')]]);
          // Which AI answers goes along when anyone can have it. A router or a model of their own is theirs: the card asks for another.
          if (app === 'paint' ? !p.who || Object.hasOwn(PAINTERS, p.who) : Object.hasOwn(MINDS, p.who || 'claude')) {
            if (p.who) more.who = p.who;
            if (p.model) {
              more.model = p.model;
              noted(card, [['Its model', p.model]]);
            }
          } else if (p.who) (notes[card] ||= { stop: '', looks: [] }).mind = true;
          if (['folder', 'records', 'loop', 'style'].includes(app)) noted(card, [['Its name', p.title]]);
          if (app === 'folder')
            noted(card, [
              [
                'The names on its front',
                [...(p.front || []).flatMap((r) => r.pieces), ...(p.names || [])]
                  .map((x) => x.name || '')
                  .filter(Boolean)
                  .join('\n'),
              ],
            ]);
          if (app === 'pd') {
            const patch = patches.get(email, p.id);
            if (patch.status === 200) {
              more.patch = {
                main: patch.main,
                files: Object.fromEntries(Object.entries(patch.files).map(([n, t]) => [n, lines(t)])),
              };
              noted(
                card,
                Object.entries(patch.files).map(([n, t]) => [`Its patch ${n}`, `${n}\n${t}`]),
              );
            }
          }
          if (app === 'made') {
            const a = p.made && made.get(email, p.made, b.made[p.made] ?? null);
            if (!a) more = null;
            else {
              const how = made.howto(email, a.id).text;
              if (!codes.has(a.id))
                codes.set(a.id, {
                  id: `a${codes.size + 1}`,
                  name: a.name,
                  ...(a.about ? { about: a.about } : {}),
                  ...(how ? { howto: lines(how) } : {}),
                  ...dressOf(a),
                  ...(a.hosts.length ? { services: a.hosts } : {}),
                  inlets: a.ports.in.map(portSays),
                  outlets: a.ports.out.map(portSays),
                  code: lines(a.code),
                });
              more.code = codes.get(a.id).id;
              noted(card, [
                ['Its name', a.name],
                ['What it says about itself', a.about],
                ['Its how-to', how],
                [
                  'Its sockets',
                  [...a.ports.in, ...a.ports.out]
                    .flatMap((x) => [
                      x.label,
                      ...(x.about ? [x.about] : []),
                      ...(x.schema ? [JSON.stringify(x.schema)] : []),
                    ])
                    .join('\n'),
                ],
                ['The service it asks', a.hosts.join('\n')],
                ['Its code', a.code],
              ]);
              const state = inside.has(p.id) ? null : made.card(email, p.id).state;
              if (state !== null) {
                const text = JSON.stringify(state);
                saves[card] = { text, stamp: stampOf(text), ...check('What it saved', text) };
                if (saved.has(p.id)) {
                  more.saved = text;
                  noted(card, [['What it saved', text]]);
                }
              }
            }
          }
          if (app === 'chain' && p.board) {
            const inner = add(p.board);
            if (inner) more.board = inner;
          }
        }
        if (!more) {
          skipped.push({ board: at, kind: app, title: p.app === 'made' || p.board ? p.title || '' : '' });
          continue;
        }
        const { kind, ...rest } = more;
        doc.cards.push({ id: card, kind, ...rest, ...sits, ...(shut.has(p) ? { private: true } : {}) });
        went.push([p, doc.cards.at(-1)]);
      }
      // A folder with nothing left in it goes too.
      for (let i; (i = went.findIndex(([p]) => p.app === 'folder' && !went.some(([x]) => x.folder === p.id))) >= 0;)
        doc.cards.splice(doc.cards.indexOf(went.splice(i, 1)[0][1]), 1);
      const here = new Set(went.map(([p]) => p.id));
      for (const [p, c] of went) {
        if (p.folder && here.has(p.folder)) c.folder = ids.get(p.folder);
        if (!['folder', 'places'].includes(p.app)) continue;
        Object.assign(
          c,
          repointed(p, (x) => (here.has(x) ? ids.get(x) : null)),
        );
      }
      // Only cords that can be plugged in again. Tools aren't: which cards one may use is for whoever has the board to say. One whose socket is gone from its card is left behind.
      let l = {
        panes: went.map(([p]) => (p.app === 'note' || !Object.hasOwn(KINDS, p.app) ? { ...p, empty: true } : p)),
        cables: [],
      };
      for (const c of layout.cables)
        if (here.has(c.from) && here.has(c.to) && !isSocket(l, c.to, c.in) && !refusal(l, c))
          l = { ...l, cables: plugged(l, c) };
      doc.cords = l.cables.map((c) => ({
        from: ids.get(c.from),
        out: c.out,
        to: ids.get(c.to),
        in: c.in,
        ...cordNotes(c),
      }));
      if (doc.cards.length > USUAL || doc.cords.length > MAX_CORDS)
        throw new No(
          `“${b.name}” is too big for a file, which holds ${USUAL} cards and ${MAX_CORDS} cords of a board. Move some cards to another board first.`,
        );
      return at;
    }
    if (!add(id)) throw new No('There’s no board by that id.');
    if (name !== undefined) boards[0].name = short(name, MAX_NAME) || 'Board';
    texts = [
      ['Its name', boards[0].name],
      ['What it’s for', long(about)],
      ['Who made it', short(by, MAX_NAME)],
      ...boards.slice(1).map((b) => [`The name of the board “${b.name}”`, b.name]),
    ];
    noted('file', texts);
    if (!boards[0].cards.length) return { doc: null, notes, skipped, saves };
    const doc = {
      format: FORMAT,
      version: VERSION,
      ...(texts[1][1] ? { about: texts[1][1] } : {}),
      ...(texts[2][1] ? { by: texts[2][1] } : {}),
      boards,
      code: [...codes.values()],
    };
    return { doc, notes, skipped, saves, boardsOf: new Map([...known].map(([here, at]) => [at, here])), panesOf };
  }
  /** Put in a file which version of each board it is, what that board was itself made from, and the tags. boardsOf, panesOf: their ids here, by those in the file. */
  function marked(email, doc, { boardsOf, panesOf }) {
    return {
      ...doc,
      boards: doc.boards.map(({ id, name, cards, cords, ...look }) => {
        const here = boardsOf.get(id),
          version = desk.history.fix(email, here),
          from = origins.of(email, here),
          taken = new Set();
        if (!version) throw new No('This board’s version couldn’t be kept. Try again in a moment.');
        return {
          id,
          name,
          ...look,
          origin: {
            tag: origins.tagOf(email, 'board', here),
            version,
            ...(from ? { from: { tag: from.tag, version: from.version } } : {}),
          },
          cards: cards.map((c) => {
            const tag = origins.tagOf(email, 'card', panesOf.get(c.id), taken);
            taken.add(tag);
            return { ...c, tag };
          }),
          cords,
        };
      }),
    };
  }
  const short = (v, max) =>
      String(v ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max),
    long = (v) =>
      String(v ?? '')
        .replace(/\r\n?/g, '\n')
        .trim()
        .slice(0, MAX_ABOUT);
  /** What they were shown: a file is only made of that same board. The names and hints they fill in come after. */
  const stampOf = (doc) => crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex').slice(0, 32);

  /** Everything that would go in a file of this board. */
  function look(email, id) {
    return tried(() => {
      const { doc, notes, skipped, saves } = gather(email, id);
      if (!doc) return { status: 400, error: 'There’s nothing on this board that can go in a file yet.' };
      return { status: 200, doc, notes, skipped, saves, stamp: stampOf(doc) };
    });
  }
  /** The file itself. body: { stamp, leave, private: the private cards that go in, hints, name, about, by, saved: { a card: the stamp of what they saw it had saved } }. */
  function make(email, id, body) {
    return tried(() => {
      const b = body && typeof body === 'object' ? body : {},
        checked = new Map(),
        whole = gather(email, id, { checked });
      if (!whole.doc || b.stamp !== stampOf(whole.doc))
        return { status: 409, error: 'The board has changed since you opened this. Close it and look again.' };
      const take = Object.entries(b.saved && typeof b.saved === 'object' ? b.saved : {});
      if (take.some(([card, stamp]) => whole.saves[card]?.stamp !== stamp))
        return { status: 409, error: 'A card has saved something new since you opened this. Close it and look again.' };
      const here = (list) =>
        new Set((Array.isArray(list) ? list : []).map((c) => whole.panesOf.get(String(c))).filter(Boolean));
      const { doc, notes, ...ids } = gather(email, id, {
        saved: here(take.map(([card]) => card)),
        leave: here(b.leave),
        ticked: here(b.private),
        hints: Object.fromEntries(
          Object.entries(b.hints && typeof b.hints === 'object' ? b.hints : {}).map(([c, t]) => [
            whole.panesOf.get(c),
            t,
          ]),
        ),
        name: b.name ?? undefined,
        about: b.about,
        by: b.by,
        checked,
      });
      if (!doc) return { status: 400, error: 'Every card is left out, so there’s nothing to save.' };
      const stop = Object.values(notes).find((n) => n.stop);
      if (stop) return { status: 400, error: `${stop.stop} Take it out, or leave that card out.` };
      const text = `${JSON.stringify(marked(email, doc, ids), null, 2)}\n`;
      read(text); // it has to be one that Hetu itself would take
      return {
        status: 200,
        file: text,
        name: `${
          doc.boards[0].name
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[^\p{L}\p{N}]+/gu, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40) || 'board'
        }.hetu.json`,
      };
    });
  }

  // ---------- in ----------
  const sayAt = (at, what) => {
    throw new No(`This file can’t be installed: ${at} ${what}`);
  };
  function only(o, allowed, at) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) sayAt(at, 'isn’t what it should be.');
    for (const k of Object.keys(o))
      if (!allowed.includes(k))
        sayAt(
          at,
          `has “${k.replace(/[^\w .-]/g, '?').slice(0, 40)}”, which this Hetu doesn’t know. It may come from a newer Hetu.`,
        );
    return o;
  }
  /** One line of text, with nothing in it that can't be seen. */
  function line(v, max, at, need = false) {
    if (v === undefined && !need) return '';
    if (
      typeof v !== 'string' ||
      v.length > max ||
      (need && !v.trim()) ||
      v !== v.trim() ||
      /[\n\r\t]/.test(v) ||
      CONTROL.test(v) ||
      UNSEEN.test(v)
    )
      sayAt(at, 'isn’t a plain line of text.');
    return v;
  }
  function textOf(v, max, at) {
    if (!Array.isArray(v) || !v.length || v.some((x) => typeof x !== 'string' || x.includes('\n')))
      sayAt(at, 'should be a list of lines.');
    const t = joined(v);
    if (t.length > max) sayAt(at, 'is too long.');
    if (t.includes('\u0000')) sayAt(at, 'isn’t text.');
    return t;
  }
  const listOf = (v, max, at) => {
    if (!Array.isArray(v) || v.length > max) sayAt(at, `should be a list of at most ${max}.`);
    return v;
  };
  const dressed = (o, at) => {
    if (
      (o.icon !== undefined && !CARD_ICONS.includes(o.icon)) ||
      (o.colour !== undefined && !Object.hasOwn(COLOURS, o.colour))
    )
      sayAt(at, 'has an icon or a colour this Hetu doesn’t know.');
    return dressOf(o);
  };

  /** A board's tag and version, or a version of what it was made from. */
  function origin(o, at, more = []) {
    only(o, ['tag', 'version', ...more], at);
    if (
      typeof o.tag !== 'string' ||
      !TAG.test(o.tag) ||
      !Number.isInteger(o.version) ||
      o.version < 1 ||
      o.version > 1e9
    )
      sayAt(at, 'isn’t what it should be.');
    return o;
  }

  /** Read a file. Answers { doc, boards: [{ id, name, look, layout, asks, patches, saved }], codes: Map(id → what to make) }, or throws No.
   *  The layouts are as this Hetu saves them, but with the file's own ids, and every source an empty place. */
  function read(text) {
    if (typeof text !== 'string' || text.length > MAX_FILE) throw new No('That file is too big to be a board.');
    let doc = null;
    try {
      doc = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {}
    if (doc?.format === 'hetu-package')
      throw new No(
        'That’s a package with types of card, not a board. Open it under Packages of cards, in the Hetu menu.',
      );
    if (!doc || typeof doc !== 'object' || doc.format !== FORMAT) throw new No('That isn’t a board file from Hetu.');
    if (!Number.isInteger(doc.version) || doc.version < 1 || doc.version > VERSION)
      throw new No(
        Number(doc.version) > VERSION
          ? 'This file comes from a newer Hetu. Update this one first.'
          : 'This file’s version isn’t one Hetu knows.',
      );
    only(doc, ['format', 'version', 'about', 'by', 'boards', 'code'], 'the file');
    if (
      doc.about !== undefined &&
      (typeof doc.about !== 'string' ||
        doc.about.length > MAX_ABOUT ||
        CONTROL.test(doc.about) ||
        UNSEEN.test(doc.about))
    )
      sayAt('what it’s for', 'isn’t plain text.');
    line(doc.by, MAX_NAME, 'who made it');

    const codes = new Map(),
      used = new Set();
    for (const [i, a] of listOf(doc.code, USUAL * MAX_BOARDS, 'its code').entries()) {
      const at = `custom card ${i + 1}`;
      only(
        a,
        [
          'id',
          'name',
          'about',
          ...(doc.version > 1 ? ['howto'] : []),
          'icon',
          'colour',
          'services',
          'inlets',
          'outlets',
          'code',
        ],
        at,
      );
      if (a.id !== `a${i + 1}`) sayAt(at, 'is out of order.');
      const ports = {};
      for (const [side, list] of [
        ['in', a.inlets],
        ['out', a.outlets],
      ]) {
        for (const p of listOf(list, 5, `${at}’s sockets`)) {
          only(
            p,
            [
              'name',
              'type',
              'label',
              ...(doc.version > 8 ? ['about'] : []),
              ...(doc.version > 11 ? ['kind', 'schema'] : []),
              ...(doc.version > 12 ? ['forms'] : []),
              ...(doc.version > 15 ? ['takes'] : []),
              ...(doc.version > 22 ? ['opens'] : []),
              ...(doc.version > 16 ? ['from', 'to'] : []),
            ],
            `${at}’s socket`,
          );
          line(p.label, 40, `${at}’s socket`, true);
          line(p.about, MAX_FOR, `what ${at}’s socket is for`);
          line(p.kind, MAX_KIND_LINE, `what ${at}’s socket holds`);
          if (hidden(p.schema)) sayAt(at, 'has a socket whose schema isn’t plain text.');
        }
        const r = madePorts(list, side, readSchema);
        if (r.problem) sayAt(at, `has a socket that can’t be: ${r.problem}`);
        ports[side] = r.ports;
      }
      if (clash(ports)) sayAt(at, `has a socket that can’t be: ${clash(ports)}`);
      const services = a.services === undefined ? [] : listOf(a.services, 3, `${at}’s services`);
      if (services.some((h) => typeof h !== 'string' || !HOST.test(h)) || new Set(services).size !== services.length)
        sayAt(at, 'names a service that can’t be.');
      if (
        a.about !== undefined &&
        (typeof a.about !== 'string' || a.about.length > 300 || CONTROL.test(a.about) || UNSEEN.test(a.about))
      )
        sayAt(at, 'says something about itself that isn’t plain text.');
      const how = a.howto === undefined ? '' : textOf(a.howto, MAX_HOWTO, `${at}’s how-to`);
      const code = textOf(a.code, MAX_CODE, `${at}’s code`);
      if (!code.trim()) sayAt(at, 'has no code.');
      codes.set(a.id, {
        name: line(a.name, MAX_NAME, `${at}’s name`, true),
        about: a.about || '',
        ...(how ? { howto: how } : {}),
        ...dressed(a, at),
        hosts: services,
        ports,
        code,
      });
    }

    const names = listOf(doc.boards, MAX_BOARDS, 'its boards').map((b) => b?.id),
      runs = new Map(),
      seen = new Set();
    if (!names.length) sayAt('it', 'has no board.');
    const boards = doc.boards.map((b, i) => {
      const at = `board ${i + 1}`;
      const tagged = doc.version > 3,
        tags = new Set();
      only(
        b,
        [
          'id',
          'name',
          'icon',
          'colour',
          ...(tagged ? ['origin'] : []),
          ...(doc.version > 22 ? ['sites'] : []),
          'cards',
          'cords',
        ],
        at,
      );
      if (b.sites !== undefined && !(b.sites !== 'usual' && WAYS.includes(b.sites)))
        sayAt(at, 'has a setting for sites that this Hetu doesn’t know.');
      if (tagged && origin(b.origin, `where ${at} comes from`, ['from']).from !== undefined)
        origin(b.origin.from, `what ${at} was made from`);
      if (b.id !== `b${i + 1}`) sayAt(at, 'is out of order.');
      const name = line(b.name, MAX_NAME, `${at}’s name`, true),
        look = dressed(b, at),
        asks = {},
        kept = {},
        saved = {},
        panes = [];
      for (const c of listOf(b.cards, USUAL, `${at}’s cards`)) {
        const kind = c && typeof c === 'object' && typeof c.kind === 'string' ? c.kind : '',
          source = isPlace(c) || (kind === 'source' && doc.version < 20); // the Source card itself came with version 20
        if (!source && (!Object.hasOwn(KINDS, kind) || (kind === 'loop' && doc.version < 5)))
          sayAt(
            at,
            `has a kind of card this Hetu doesn’t know${/^[a-z]{1,20}$/.test(kind) ? `: “${kind}”` : ''}. It may come from a newer Hetu.`,
          );
        if (typeof c.id !== 'string' || !/^c[1-9]\d{0,3}$/.test(c.id) || seen.has(c.id))
          sayAt(at, 'has a card without a name of its own.');
        seen.add(c.id);
        const where = `card ${c.id}`,
          own = source ? [] : KINDS[kind].filter((k) => doc.version > 7 || !['front', 'names'].includes(k));
        only(
          c,
          [
            'id',
            'kind',
            ...(tagged ? ['tag'] : []),
            ...SITS.filter(
              (k) =>
                (k !== 'name' || (!source && !TITLED.has(kind))) &&
                doc.version >
                  (k === 'name' ? 9 : k.startsWith('edge') ? 5 : ['controls', 'sockets'].includes(k) ? 6 : 0),
            ),
            'folder',
            ...(doc.version > 13 ? ['private'] : []),
            ...own,
            ...((kind !== 'source' || source) && MORE[kind] ? MORE[kind] : []).filter(
              (k) => k !== 'saved' || doc.version > 2,
            ),
          ],
          where,
        );
        if (tagged && (typeof c.tag !== 'string' || !TAG.test(c.tag) || tags.size === tags.add(c.tag).size))
          sayAt(where, 'has no tag of its own.');
        if (c.private !== undefined && c.private !== true) sayAt(where, 'is private or it isn’t.');
        const pane = {
          id: c.id,
          app: kind,
          ...Object.fromEntries([...SITS, 'folder', ...own].filter((k) => c[k] !== undefined).map((k) => [k, c[k]])),
        };
        if (source) {
          if (typeof c.app !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(c.app) || Object.hasOwn(KINDS, c.app))
            sayAt(where, 'stands for an app that can’t be.');
          Object.assign(
            pane,
            { app: c.app, empty: true },
            c.hint === undefined ? {} : { hint: line(c.hint, MAX_HINT, `${where}’s hint`, true) },
          );
        }
        if (c.who !== undefined && !Object.hasOwn(kind === 'paint' ? PAINTERS : MINDS, c.who))
          sayAt(where, 'is answered by an AI this Hetu doesn’t know.');
        for (const k of ['who', 'model'])
          if (['ai', 'paint', 'route'].includes(kind) && c[k] !== undefined) pane[k] = c[k];
        if (['folder', 'records', 'loop', 'style'].includes(kind) && c.title !== undefined)
          line(c.title, 300, `${where}’s name`, true);
        if (c.name !== undefined && line(c.name, MAX_CALLED, `${where}’s name`, true) !== cleanName(c.name))
          sayAt(where, 'has a name that can’t be.');
        if (kind === 'route')
          for (const w of [c.question ?? '', c.ways ?? []].flat()) line(w, 200, `what ${where} looks for`);
        if (['ai', 'paint'].includes(kind) && c.prompt !== undefined) {
          const t = textOf(c.prompt, MAX_ASK, `${where}’s prompt`);
          asks[c.id] = t;
          const title = titled(t);
          if (title) pane.title = title;
        }
        if (['ai', 'paint'].includes(kind)) {
          const own = blanksFor(asks[c.id] || '', safeBlanks(c.blanks));
          if (c.blanks === undefined) {
            if (own.length) pane.blanks = own;
          } else if (JSON.stringify(own) !== JSON.stringify(c.blanks))
            sayAt(where, 'has a setting that can’t be: blanks.');
        }
        if (kind === 'made') {
          const a = codes.get(c.code);
          if (!a) sayAt(where, 'has no code.');
          used.add(c.code);
          Object.assign(pane, { title: a.name, ports: a.ports, ...(a.hosts.length ? { api: true } : {}) });
        }
        if (c.saved !== undefined) {
          let ok = typeof c.saved === 'string' && c.saved.length <= MAX_KEPT;
          try {
            ok &&= JSON.stringify(JSON.parse(c.saved)).length <= MAX_KEPT;
          } catch {
            ok = false;
          }
          if (!ok) sayAt(where, 'comes with something saved that can’t be.');
          saved[c.id] = c.saved;
        }
        if (kind === 'chain' && c.board !== undefined) {
          if (!names.includes(c.board)) sayAt(where, 'runs a board that isn’t in it.');
          runs.set(b.id, [...(runs.get(b.id) || []), c.board]);
          pane.board = c.board;
          pane.title = doc.boards[names.indexOf(c.board)].name;
        }
        if (kind === 'pd' && c.patch !== undefined) {
          only(c.patch, ['main', 'files'], `${where}’s patch`);
          const files =
            c.patch.files && typeof c.patch.files === 'object' && !Array.isArray(c.patch.files) ? c.patch.files : {};
          const p = patchFiles(
            Object.fromEntries(
              Object.entries(files).map(([n, t]) => [
                line(n, 90, `a file of ${where}’s patch`, true),
                textOf(t, MAX_FILE, `${where}’s patch`),
              ]),
            ),
            String(c.patch.main),
          );
          if (p.problem || p.main !== c.patch.main)
            sayAt(where, `has a patch that can’t be opened. ${p.problem || ''}`.trim());
          kept[c.id] = p;
          let ports;
          try {
            ({ ports } = readPatch(p));
          } catch {
            sayAt(where, 'has a patch that can’t be read.');
          }
          Object.assign(pane, { title: p.main.slice(0, -3), ports });
        }
        panes.push(pane);
      }
      const cords = listOf(b.cords, MAX_CORDS, `${at}’s cords`);
      for (const c of cords) {
        only(c, ['from', 'out', 'to', 'in', ...NOTES], `a cord on ${at}`);
        if (c.as !== undefined) line(c.as, MAX_AS, `a picture’s name on ${at}`, true);
        const into = ['paint', 'places'].includes(panes.find((p) => p.id === c.to)?.app)
          ? cordNotes(c)
          : cordNotes({ ...c, in: '' });
        for (const k of NOTES)
          if (c[k] !== undefined && c[k] !== into[k]) sayAt(`a cord on ${at}`, `has a setting that can’t be: ${k}.`);
      }
      // A folder inside itself, or a card in a folder that isn't there, would be quietly mended below. Here it turns the file down.
      const layout = migrate({ panes: panes.map((p) => (p.daily ? { ...p, tz: 'UTC' } : p)) });
      const same = (a, z) => JSON.stringify(a) === JSON.stringify(z);
      for (const p of panes) {
        const got = layout.panes.find((x) => x.id === p.id);
        if (p.controls) {
          // kept only with their cords, which come below
          for (const c of listOf(p.controls, MAX_CONTROLS, `card ${p.id}’s controls`))
            line(
              only(c, ['name', 'type', 'label'], `a control of card ${p.id}`).label,
              40,
              `a control of card ${p.id}`,
              true,
            );
          if (doc.version < 11 && p.controls.some((c) => c.type === 'list'))
            sayAt(`card ${p.id}`, 'has a kind of control its file can’t have.');
          if (got && same(safeControls(p.controls, p.app), p.controls)) got.controls = p.controls;
        }
        for (const k of Object.keys(p))
          if (!got || !same(k === 'ports' ? portsOf(got) : got[k], k === 'ports' ? portsOf(p) : p[k]))
            sayAt(`card ${p.id}`, got ? `has a setting that can’t be: ${k}.` : 'can’t be on a board.');
        if (p.app === 'folder')
          for (const x of [...(p.front || []).flatMap((r) => r.pieces), ...(p.names || [])])
            if (x.name !== undefined) line(x.name, MAX_LABEL, `a name on the front of card ${p.id}`, true);
        if (p.app === 'folder')
          for (const x of [p.view === 'none' ? undefined : p.view, ...(p.faces || []).map((f) => f.split(' ')[1])])
            if (x !== undefined && !panes.some((q) => q.id === x))
              sayAt(`card ${p.id}`, 'shows a card that isn’t there.');
      }
      layout.panes = panes.map((p) => layout.panes.find((x) => x.id === p.id));
      for (const c of cords) {
        const no = isSocket(layout, c.to, c.in) ? 'gives a card tools' : refusal(layout, c);
        if (
          no ||
          layout.cables.length !==
            (layout.cables = plugged(layout, { from: c.from, out: c.out, to: c.to, in: c.in, ...cordNotes(c) }))
              .length -
              1
        )
          sayAt(
            at,
            `has a cord that can’t be plugged in, from card ${short(c.from)} (${short(c.out)}) to card ${short(c.to)} (${short(c.in)}). ${no}`.trim(),
          );
      }
      dropControls(layout);
      return { id: b.id, name, look, layout, asks, patches: kept, saved };
    });
    // Nothing that no card shows: every board but the first is run by a chain card, and never by one inside itself.
    const reached = new Set(),
      walk = (id, up) => {
        if (up.includes(id)) sayAt('it', 'has a chain that runs itself.');
        reached.add(id);
        for (const x of new Set(runs.get(id) || [])) walk(x, [...up, id]);
      };
    walk('b1', []);
    if (reached.size !== boards.length || used.size !== codes.size)
      sayAt('it', 'has something in it that none of its cards uses.');
    return { doc, boards, codes };
  }
  const tried = (fn) => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof No) return { status: 400, error: e.message };
      throw e;
    }
  };

  // A file comes in pieces and is held in memory until it's installed, so what they were shown is what goes on.
  const waiting = new Map(); // id → { email, pieces, of, at, text }
  function piece(email, id, n, of, bytes) {
    for (const [k, w] of waiting) if (w.at < now() - KEEP) waiting.delete(k);
    if (
      !/^[a-f0-9]{32}$/.test(id) ||
      !Number.isInteger(of) ||
      !Number.isInteger(n) ||
      of < 1 ||
      of > PIECES ||
      n < 0 ||
      n >= of ||
      !bytes.length ||
      bytes.length > PIECE
    )
      return { status: 400, error: 'That file didn’t arrive whole. Try again.' };
    let w = waiting.get(id);
    if (!w) {
      const hers = [...waiting].filter(([, x]) => x.email === email);
      if (hers.length >= (isOwner(email) ? MAX_WAITING : 1)) waiting.delete(hers[0][0]);
      const guests = isOwner(email) ? [] : [...waiting].filter(([, x]) => !isOwner(x.email));
      if (guests.length >= GUESTS_WAITING) waiting.delete(guests[0][0]);
      waiting.set(id, (w = { email, pieces: [], of, at: now(), text: null }));
    }
    if (w.email !== email || w.of !== of || w.text !== null)
      return { status: 400, error: 'That file didn’t arrive whole. Try again.' };
    w.pieces[n] = bytes;
    return { status: 200 };
  }
  function waits(email, id) {
    const w = waiting.get(String(id));
    if (!w || w.email !== email || w.at < now() - KEEP) throw new No('Choose the file again.');
    return w;
  }
  async function textIn(w) {
    if (w.text === null) {
      if (w.pieces.filter(Boolean).length !== w.of) throw new No('That file didn’t arrive whole. Try again.');
      const whole = Buffer.concat(w.pieces);
      try {
        w.text = (await promisify(gunzip)(whole, { maxOutputLength: MAX_FILE * 2 })).toString('utf8');
      } catch (e) {
        throw new No(
          e.code === 'ERR_BUFFER_TOO_LARGE'
            ? 'That file is too big to be a board.'
            : 'That file didn’t arrive whole. Try again.',
        );
      }
      w.pieces = [];
    }
    return w.text;
  }

  const turns = new Map(); // someone who isn't an owner → { busy, at: when each of their last turns was }
  /** Do this in someone's turn. An owner has no such limit. */
  async function inTurn(email, work) {
    if (isOwner(email)) return work();
    const e = String(email).toLowerCase(),
      since = now() - HOUR;
    for (const [k, t] of turns) if (!t.busy && t.at.at(-1) <= since) turns.delete(k);
    const t = turns.get(e) || { busy: false, at: [] };
    t.at = t.at.filter((x) => x > since);
    if (t.busy) return { status: 429, error: 'Your last file is still being read. Try again in a moment.' };
    if (t.at.length >= GUEST_TURNS)
      return { status: 429, error: 'That’s many board files in one hour. Try again later.' };
    t.busy = true;
    t.at.push(now());
    turns.set(e, t);
    try {
      return await work();
    } finally {
      t.busy = false;
    }
  }

  /** What's in a file, and what it would use here. */
  const open = (email, id) => inTurn(email, () => opened(email, id));
  async function opened(email, id) {
    const from = sent()?.look(email, id); // one that an agent sent (sent.js)
    let text;
    try {
      text = from ? from.text : await textIn(waits(email, id));
    } catch (e) {
      if (e instanceof No) return { status: 400, error: e.message };
      throw e;
    }
    return tried(() => {
      const { doc, boards, codes } = read(text),
        notes = {};
      const look = (card, where, t) => {
        const m = UNSEEN.exec(t) || CONTROL.exec(t);
        if (m)
          (notes[card] ||= { stop: '', looks: [] }).looks.push({
            what: 'characters you can’t see',
            where,
            at: around(t, m.index, 1).replace(new RegExp(`${UNSEEN.source}|${CONTROL.source}`, 'gu'), '▯'),
          });
      };
      for (const b of doc.boards)
        for (const c of b.cards) {
          if (c.prompt) look(c.id, 'Its prompt', joined(c.prompt));
          if (c.kind === 'made') {
            look(c.id, 'Its how-to', codes.get(c.code).howto || '');
            look(c.id, 'Its code', codes.get(c.code).code);
            look(c.id, 'What it comes with', c.saved || '');
          }
          if (c.patch) for (const [n, t] of Object.entries(c.patch.files)) look(c.id, `Its patch ${n}`, joined(t));
        }
      const hosts = [...new Set([...codes.values()].flatMap((a) => a.hosts))],
        saved = new Set((keys?.list(email) || []).filter((k) => k.works).map((k) => k.host));
      return {
        status: 200,
        doc,
        notes,
        ...(from ? { sentBy: from.by } : {}),
        services: hosts.map((host) => {
          const a = [...codes.values()].find((x) => x.hosts.includes(host)),
            way = waysIn(a.code)[host];
          return { host, key: saved.has(host), by: a.name, ...(way ? { way } : {}) };
        }),
        minds: mindsOf(email),
        places: placesOf(email, boards),
        ...(isOwner(email) ? {} : { guest: true, wont: wontOf(email, doc, codes) }),
      };
    });
  }
  /** What of a file won't work for someone who isn't an owner, by the card's id in the file, in words. The server refuses each of these by itself: this only says so beforehand. */
  function wontOf(email, doc, codes) {
    const no = {
      shot: 'Can’t make clips',
      arrival: 'Can’t wait for news from an app',
      hook: 'Gets no web address',
      send: 'Can’t send anything',
      api: 'Can’t ask a web service',
      job: 'Can’t give an agent work',
      source: 'Can’t look at anything outside Hetu',
      repo: 'Can’t open a repo',
      ...(sources(email).includes('notes') ? {} : { file: 'Can’t keep a file' }),
      ...(connects(email) ? {} : { ais: 'Has no AIs to show' }),
    };
    return Object.fromEntries(
      doc.boards
        .flatMap((b) => b.cards)
        .flatMap((c) => {
          const hosts = c.kind === 'made' ? codes.get(c.code).hosts : [],
            why = Object.hasOwn(no, c.kind)
              ? no[c.kind]
              : hosts.length
                ? `Opens, but can’t ask ${hosts.join(' or ')}`
                : '';
          return why ? [[c.id, why]] : [];
        }),
    );
  }
  /** Whether there's room for this much more code from someone who isn't an owner: null, or the answer that says why not. When there would be without the
   *  cards from files that are on none of their boards any more, it names those (spare), and they go only once the person says so: drop, the
   *  ids they were shown. Then it's { drop }, the ones to delete. Nothing is deleted here. */
  function noRoom(email, size, drop) {
    if (isOwner(email) || !size) return null;
    const guests = made.sizes(isOwner),
      mine = guests.find((x) => x.email === String(email).toLowerCase())?.size || 0,
      all = guests.reduce((n, x) => n + x.size, 0);
    const fits = (freed) => mine - freed + size <= GUEST_CODE && all - freed + size <= GUESTS_CODE;
    if (fits(0)) return null;
    const spare = made.unplaced(email);
    if (!spare.length || !fits(spare.reduce((n, x) => n + x.size, 0)))
      return {
        status: 400,
        error:
          mine + size > GUEST_CODE
            ? 'There’s no room for this board’s custom cards. Delete a board that has some, then try again.'
            : 'This Hetu has no more room for custom cards just now.',
      };
    if (Array.isArray(drop) && spare.every((x) => drop.includes(x.id))) return { drop: spare.map((x) => x.id) };
    const names =
        spare
          .slice(0, 3)
          .map((x) => `“${x.name}”`)
          .join(', ') + (spare.length > 3 ? ` and ${spare.length - 3} more` : ''),
      one = spare.length === 1;
    return {
      status: 409,
      spare: spare.map((x) => x.id),
      error: `There’s only room if ${one ? 'a custom card that’s' : `${spare.length} custom cards that are`} on none of your boards any more ${one ? 'is' : 'are'} deleted for good: ${names}. Undo and older versions of a board can’t bring ${one ? 'it' : 'them'} back then.`,
    };
  }
  const mindsOf = (email) => ai?.state(email, desk.list(email)[0]?.id).minds || [];
  /** For each source of a file: what of theirs can go there. One with cords needs an app that has something to give them. */
  function placesOf(email, boards) {
    const has = sources(email);
    return Object.fromEntries(
      boards.flatMap((b) =>
        b.layout.panes
          .filter((p) => p.empty)
          .map((p) => {
            const cords = b.layout.cables.some((c) => c.from === p.id || c.to === p.id);
            return [p.id, p.app === 'note' ? [] : has.filter((a) => !cords || Object.hasOwn(EVENTS, a))];
          }),
      ),
    );
  }

  /**
   * Put a file's boards on the desk. body: { plug: { a source's id in the file: an app of hers }, mind: { who, model } for
   * every card an AI answers, or none to leave them as the file says, tz, drop: cards to delete when there's no room otherwise (noRoom) }. Everything or nothing. Answers { board: the first one's id, marked: its private cards, boards, places: the note places' new ids, by their id in the file }.
   */
  const install = (email, id, body) => inTurn(email, () => installed(email, id, body));
  async function installed(email, id, body) {
    if (sent()?.look(email, id)) return sent().add(email, id, (s) => putOn(email, s, body, false, s.conn));
    // Out of waiting before anything else, so that two presses at once put one copy on the desk. Back when it didn't go on.
    let w;
    try {
      w = waits(email, id);
    } catch (e) {
      return { status: 400, error: e.message };
    }
    waiting.delete(String(id));
    let r = null;
    try {
      r = await putOn(email, w, body);
    } finally {
      if (r?.status !== 200) waiting.set(String(id), w);
    }
    return r;
  }
  /** Put one of Hetu's own boards on the desk (ours.js). text: its file. Its cards are nobody's stranger, so they may run, and a card whose very code is here already isn't made again. */
  const ours = (email, text) => putOn(email, { text, pieces: [] }, {}, true);
  /** agents: the connection of the agent that sent it, so its chains wait for Start, as those it makes with its tools do, and where it says it came from isn't kept. */
  // copy: whose code and words these are, when they go from one profile to the other (work-copy.js): { codes: Map(its id → { given, linked, held }), given: Set of ids }.
  async function putOn(email, w, body, own = false, agents = '', copy = null) {
    let file,
      step = '';
    try {
      file = read(await textIn(w));
      for (const a of file.codes.values()) {
        step = a.name;
        made.check(a.code);
        await new Promise(setImmediate);
      } // what it loads comes only once they let it run (made.js, letRun). Others get a turn between two cards.
    } catch (e) {
      if (e instanceof No) return { status: 400, error: e.message };
      if (e instanceof Trouble) return { status: 400, error: `“${step}” can’t be installed. ${e.message}` };
      throw e;
    }
    const b = body && typeof body === 'object' ? body : {},
      plug = b.plug && typeof b.plug === 'object' ? b.plug : {},
      can = placesOf(email, file.boards);
    if (!ai && file.boards.some((x) => Object.keys(x.asks).length))
      return { status: 400, error: 'AI cards aren’t set up on this Hetu.' };
    const mind = b.mind?.who ? mindsOf(email).find((m) => m.id === b.mind.who) : null,
      model = String(b.mind?.model || '');
    if (b.mind?.who && (!mind || (model && !MODEL.test(model))))
      return { status: 400, error: 'That AI isn’t in Settings any more. Choose another.' };
    const many = marks.tooMany(email, file.doc);
    if (many) return { status: 400, error: many };
    const full = noRoom(
      email,
      copy ? 0 : [...file.codes.values()].reduce((n, a) => n + a.code.length, 0), // its room is one with Personal's
      b.drop,
    );
    if (full?.error) return full;
    const fresh = (p) => `${p}-${crypto.randomBytes(8).toString('hex')}`,
      done = (r) => {
        if (r.status !== 200) throw new No(r.error || r.message);
        return r;
      };
    const boardIds = new Map(file.boards.map((x) => [x.id, fresh('b')])),
      cardIds = new Map(file.boards.flatMap((x) => x.layout.panes.map((p) => [p.id, fresh('p')]))),
      codeIds = new Map();
    const had = new Set(own ? made.list(email).map((a) => a.id) : []),
      undo = () => {
        for (const x of codeIds.values()) if (own && !had.has(x)) made.remove(email, x);
      };
    if (own)
      for (const [k, a] of file.codes) {
        const r = await made.bringBack(email, '', {
          name: a.name,
          about: a.about,
          code: a.code,
          hosts: a.hosts,
          ports: a.ports,
          dress: dressOf(a),
          ...(a.howto ? { howto: a.howto, howtoBy: 'you' } : {}),
          ...copy?.codes.get(k),
        });
        if (r.status !== 200) {
          undo();
          return { status: 400, error: `“${a.name}” can’t be added. ${r.error}` };
        }
        codeIds.set(k, r.made.id);
      }
    let marked = [];
    db.exec('SAVEPOINT install');
    try {
      for (const x of full?.drop || []) done(made.remove(email, x));
      if (!own)
        for (const [k, a] of file.codes)
          codeIds.set(
            k,
            done(
              made.takeIn(email, {
                name: a.name,
                about: a.about,
                ...(a.howto ? { howto: a.howto } : {}),
                code: a.code,
                hosts: a.hosts,
                inlets: a.ports.in,
                outlets: a.ports.out,
                ...dressOf(a),
              }),
            ).artifact,
          );
      let position = Math.max(0, ...desk.list(email).map((x) => x.position));
      for (const x of file.boards) {
        const from = new Map(file.doc.boards.find((d) => d.id === x.id).cards.map((c) => [c.id, c]));
        const panes = x.layout.panes.map((p) => {
          const n = { ...p, id: cardIds.get(p.id) },
            c = from.get(p.id),
            app = Object.hasOwn(plug, p.id) ? plug[p.id] : '';
          if (p.empty && app) {
            if (!can[p.id].includes(app)) throw new No('One of the apps you chose can’t go there. Choose again.');
            n.app = app;
            delete n.empty;
            delete n.hint;
          }
          if (p.folder) n.folder = cardIds.get(p.folder);
          Object.assign(
            n,
            repointed(p, (x) => cardIds.get(x)),
          );
          if (p.board) n.board = boardIds.get(p.board);
          if (c.kind === 'made') n.made = codeIds.get(c.code);
          if (mind && (p.app === 'ai' || asksOne(p))) {
            if (p.by === 'model' && !deciderOf(mind.id)) {
              n.by = 'claude';
              delete n.sure;
            }
            delete n.who;
            delete n.model;
            if (mind.id !== 'claude') n.who = mind.id;
            if (model) n.model = model;
          }
          if (p.daily) n.tz = String(b.tz || 'UTC');
          if (agents && (STEPS.has(n.app) || STARTERS.includes(n.app))) n.wait = true;
          return n;
        });
        const layout = askAgain(
          migrate({ ...x.look, camera: { x: 48, y: 96, scale: 0.8 }, panes, deck: panes.map((p) => p.id), cables: [] }),
        );
        for (const p of panes) if (p.controls) layout.panes.find((q) => q.id === p.id).controls = p.controls; // migrate keeps none without a cord
        for (const c of x.layout.cables.filter((c) => !wentWith(layout, c, cardIds.get(c.from)))) {
          const cord = { ...c, from: cardIds.get(c.from), to: cardIds.get(c.to) },
            no = refusal(layout, cord);
          if (no) throw new No(`A cord can’t be plugged in again. ${no}`);
          layout.cables = plugged(layout, cord);
        }
        // Prompts and patches first, so the board's first version has them.
        for (const [card, ask] of Object.entries(x.asks)) done(ai.save(email, cardIds.get(card), { ask }));
        done(desk.put(email, boardIds.get(x.id), { name: x.name, position: ++position, layout }));
        boardSites?.came(email, boardIds.get(x.id), {
          way: file.doc.boards.find((d) => d.id === x.id).sites,
          blocked: copy?.blocked?.get(x.id),
        });
        for (const [card, patch] of Object.entries(x.patches)) done(patches.put(email, cardIds.get(card), patch));
        for (const [card, state] of Object.entries(x.saved)) done(made.keep(email, cardIds.get(card), { state }));
      }
      made.cameWith(email, file.doc.boards, codeIds, had);
      for (const [id, x] of [...boardIds, ...cardIds])
        if (!own || copy?.given.has(id)) desk.markGiven(email, [x], agents);
      // Where it came from. Its first version stays as it was installed, to tell later what was changed here.
      for (const d of file.doc.boards) {
        desk.history.fix(email, boardIds.get(d.id));
        if (!d.origin || agents || copy) continue;
        origins.set(email, boardIds.get(d.id), { ...d.origin, name: d.name, by: file.doc.by });
        for (const c of d.cards) origins.setTag(email, 'card', cardIds.get(c.id), c.tag);
      }
      marked = marks.give(email, file.doc, cardIds);
      db.exec('RELEASE install');
    } catch (e) {
      db.exec('ROLLBACK TO install; RELEASE install');
      undo();
      if (e instanceof No) return { status: 400, error: e.message };
      throw e;
    }
    const mine = new Set(boardIds.values());
    return {
      status: 200,
      board: boardIds.get('b1'),
      marked,
      made: made.list(email),
      boards: desk.list(email).filter((x) => mine.has(x.id)),
      places: Object.fromEntries(
        file.boards.flatMap((x) =>
          x.layout.panes.filter((p) => p.empty && p.app === 'note').map((p) => [p.id, cardIds.get(p.id)]),
        ),
      ),
    };
  }

  /** A file from an agent, before anyone sees it: { name, cards }, or what's wrong with it. */
  async function check(email, text) {
    let file;
    try {
      file = read(text);
      const patched = file.boards.flatMap((b) => Object.keys(b.patches))[0],
        no = patched
          ? `card ${patched}: a Pd card from an agent comes without a patch. Fran opens one on the card.`
          : marks.inFile(file.doc).length
            ? 'Only Fran marks a card as private. Leave “private” out of the file.'
            : made.mayBring(email, file.boards);
      if (no) throw new No(no);
      for (const a of file.codes.values()) {
        made.check(a.code);
        await new Promise(setImmediate);
      }
    } catch (e) {
      if (e instanceof No || e instanceof Trouble) return { status: 400, error: e.message };
      throw e;
    }
    return {
      status: 200,
      name: file.boards[0].name,
      cards: file.boards.reduce((n, b) => n + b.layout.panes.length, 0),
    };
  }

  /** The words of a file that came in pieces, for what else comes as one (packages.js). */
  async function take(email, id) {
    try {
      return { status: 200, text: await textIn(waits(email, id)) };
    } catch (e) {
      if (e instanceof No) return { status: 400, error: e.message };
      throw e;
    }
  }

  return { look, make, read, check, piece, open, install, ours, take, parts: { gather, putOn, stampOf, tried } };
}
/** A Claude card's title: the start of its prompt, as on the desk (ai.js). */
const titled = (ask) => {
  const first = filledIn(ask, (name) => name)
    .trim()
    .split('\n')[0];
  return first.length > 48 ? `${first.slice(0, 47).trimEnd()}…` : first;
};
