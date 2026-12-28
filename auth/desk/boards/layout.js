// The shape of a board, for the server (src/boards/desk.js) and for the open board, which keeps its boards in the browser (local.js).
//
// Layout document, version 47:
//   { v: 47, icon?, colour?, camera: { x, y, scale }, panes: [{ id, app, x, y, w, h, piece?, title?, filter?, collapsed?, value?, shape?,
//     every?, daily?, tz?, watch?, look?, what?, limit?, of?, on?, busy?, folded?, pinned?, made?, ports?, ways?, by?, who?, model?, board?, blanks?, evolve?,
//     frame?, fine?, folder?, open?, view?, faces?, front?, names?, icon?, colour?, edge?, edgeColour?, name?, repo?, part?, empty?, hint?, url?, key?, service?, api?, from?, item?, box?, tags?,
//     picks?, follow?, skips?, wait?, knobs?, octave?, mode?, controls?, sockets?, flip?, low?, high?, span? }], deck: [paneId, …],
//     cables: [{ from, out, to, in, wireless?, nth?, as?, style? }] }
// app 'notes' is the desk's own Notes pane; app 'note' is a card holding one note, whose pieces id is piece.
// camera and pane positions are the wide-screen board; deck lists the same panes, in the order they were added. (The
// phone's order comes from the cords and the positions: stack.js.)
// cables are cords between cards (desk/cords/patch.js): from a pane's outlet to another pane's inlet. Version 1 had none.
// app 'camera' is a live webcam (which one is each device's own to know); app 'filter' changes video, and version 3 added
// its filter: { kind, amount }, a name from desk/video/filters.js and 0 to 1.
// Version 4 added collapsed: true, a pane showing only its bar. Its w and h stay the size it opens to.
// Version 5 added value, 0 to 1: where a slider is, how fast a wave goes, how sensitive a mic is, and shape, a wave's (desk/cards/numbers.js).
// Version 6 added timers (every: minutes between triggers, or daily: "08:00" in the time zone tz; on: true while it
// runs), app 'arrival', an Event trigger (watch: the kind of new thing it waits for in the app plugged into it; on), app 'spot' (look: the object
// it looks for in video; on), busy on any card that starts a chain (what happens if the last one is still going), and app 'ai', a
// Semantic card (title: the start of its ask; folded: its ask is folded away; pinned: it keeps its answer and passes it on without asking again). The ask and the answer aren't in the board but in ai.js, by the pane's id.
// Version 7 added app 'made', a custom card (made.js): made, the artifact it shows; its name as title; and ports, what it takes in and gives out: { in: [{ name, type, label }], out: […] }.
// Version 8 added knob: the one a MIDI card follows (app 'midi'), by channel and number (desk/sound/midi.js).
// Version 9 added app 'folder', cards folded into one (desk/boards/folder.js): open, view (the card it shows, or 'none') and faces (the
// loose ports it shows, as 'in <card> <port>'); and folder on any pane, the id of the folder it's in. Version 10 added app 'usage' (what: a name from METERS in patch.js; limit: a number; of: 'all' when it counts every board; on).
// app 'route' is an If or a Switch: ways, what to look for, one for each way out before the last; by: 'claude' when an AI decides (any: see who).
// Version 13 added who, the AI that answers a Semantic card or decides for a Switch (a name from minds.js, 'key-…' for a router from
// Settings, 'client' for a model on their own computer; none is Claude), and model, its id there (none is that AI's usual one).
// Version 16 added app 'browser', a web page (url: the address last typed there, not where links led from it). app 'listen' turns speech into text (lang: the language; on).
// The layout's own icon and colour, also from version 13, are the board's: on its tab, and in its main buttons. icon and colour are what this one card was given in place of its type's own (dress.js).
// app 'hook' is a webhook (on; its secret address is kept in ai.js). app 'send' sends text to an address outside Hetu. That, and how the text goes out, are kept in src/cards/sends.js, by the pane's id.
// app 'feedback' lists what people sent about Hetu (feedback.js), for an owner. app 'chain' runs the cards of another board (board, its id; title: its name when it was put here), between that board's 'enter' and 'leave' cards.
// Version 14 added app 'repo', which reads a repository and makes a board of it (src/repos/repo.js; repo: owner/name), and app 'part',
// one part of such a map (src/boards/map.js): part, the map's id and the part's number in it; its name as title.
// Version 15 added empty: true, on a pane that stands for an app or a note nobody has chosen yet (desk/cards/empty.js), as on a board from
// someone else (src/boards/boardfile.js), and hint, a line on what belongs there.
// It also added app 'records', rows kept on the server (title: their name for it). The rows aren't in the board but in src/cards/records.js, by the pane's id.
// Version 17 added blanks, on a Semantic card: [{ port, name }], which inlet is for which placeholder in its prompt (desk/agents/blanks.js).
// Version 19 added app 'paint', a Picture card (who and model: who makes it; frame: 'wide' or 'tall', none is square; fine: true for more detail; title,
// pinned, folded and hurry as on a Semantic card). Its words and its pictures aren't in the board but in ai.js and pictures.js, by the pane's id.
// Version 16 added by: 'model' on a Switch, when an AI made only for deciding picks the way (who, model), and sure, how sure it has to be (none is 0.9).
// It also added part on an 'enter' card and verdict on a 'leave' card, for the board that decides what agents may do (src/agents/judge.js).
// app 'ais' shows what the AIs connected over the MCP do now (desk/agents/ais.js); nothing of that is in the board.
// app 'guide' is a few pages on how a board works (desk/boards/welcome.js), on the board a new person starts with (src/boards/welcome.js).
// app 'terms' is the privacy notice in short, with links to it and to the user agreement (desk/settings/terms.js); nothing of that is in the board.
// Version 20 added evolve: true, on a Semantic card whose runs change its last result, with a chat to say how (src/agents/evolve.js).
// Version 21 added alone: true, on a Semantic card that timers and such may start while its board is closed though it can use other cards, and rounds,
// how many calls to its AI such a card may make in 24 hours (none is the usual; src/agents/tooling.js).
// Version 22 added board on a folder: the card is that whole board (desk/boards/nest.js), which has no cards here. An end of a cord, view and faces may then
// name a card in it, as '<card>.<inner card>', any number deep. And inside: true, on a board made to be a card, which has no tab while it's one.
// Version 23 added app 'key', a Key card (desk/cards/key.js): key, the id of a key in Settings, never the key itself; and service, whose it is, which is all
// that a board file carries. api: true on a custom card that asks a service, so it has an inlet for a key. The cords from a Key card aren't
// enough by themselves: what each may use is kept in src/cards/keycards.js.
// Version 24 added app 'item', one thing from an app, and app 'items', a list of them (desk/cards/items.js): from, the app; item, its number there; or the
// list's box, tags, picks, follow and skips (desk/cards/items-rules.js). What the things are isn't in the board; title is the item's name as last seen.
// Version 25 added app 'loop' (rounds: how many times at most), and wait: true on a card of a chain that an agent put here or
// changed: it doesn't run until Start is pressed on the board.
// Version 26 added the synth cards (desk/sound/synth.js; what each keeps is in desk/sound/synth-rules.js): apps 'piano', 'osc', 'env', 'tone', 'scope', 'spectrum' and 'volume'. knobs: their
// settings, 0 to 1, by name; octave, how high an oscillator or a Piano is, or 'slow'; mode, what a sound filter lets through.
// Version 27 added app 'file', a File card (desk/cards/file.js): piece, the note that holds its one file, title, and file, which kind of file it is
// (FILE_ICONS in file-icons.js). Without a piece nothing has been chosen yet.
// Version 28 added inlets for pictures on custom cards (type 'image'), and a loop's Wait inlet.
// Version 29 added the sampler's cards (desk/sound/sample.js): apps 'pads' and 'sample'. A sample keeps knobs; pad, the one pad it answers, 1 to 16; mode, how it plays
// (PLAYS in desk/sound/synth-rules.js); and its sound: piece, the note that holds its file, with title, or shape, one of the drums made in code.
// Version 30 added the bends of an Envelope to its knobs: attackBend, decayBend and releaseBend, 0.5 for a straight slope. Without them it
// sounds as it did.
// Version 31 added edge and edgeColour, on any card: the border it was given to tell it apart, and that border's colour (desk/cards/edge.js).
// Without them it has its thin edge only, and a border is grey.
// Version 32 added controls, on any card with sliders or pads a cord can go into: those that have one, [{ name, type, label }]
// (CONTROLS in patch.js), each an inlet by that name; and sockets: true, a card that shows the sockets of its controls (sides.js).
// Version 33 added front, on a folder: the rows of cards and controls it shows while it's folded, in place of view; and names, what its
// ports are called (desk/boards/front-rules.js).
// Version 34 added app 'lights', a Lights card (desk/cards/lights.js), whose value is how bright it is.
// Version 35 added app 'source', a card fed by something outside Hetu (desk/cards/source-rules.js): from, what it reads, and for GitHub, repo.
// Version 36 added app 'tasks', a Tasks card (desk/cards/tasks.js), and what it shows: 'today', 'upcoming', 'inbox' or 'list:' and a list's id in the to-do app.
// Version 37 added two types of port on a custom card, touch and light (desk/cords/signals.js).
// Version 38 added another, power (desk/cords/power.js).
// Version 39 added app 'invites', an Invite tree card (desk/cards/invites.js).
// Version 40 added collapsed: 'brief', a card showing only its essentials (BRIEF_H in desk/boards/space.js).
// Version 41 added two: app 'flyer', an Invite page card (desk/cards/flyer.js), whose title is that of its page, and app 'gmail', a Gmail card that makes
// drafts (desk/cards/gmail.js).
// Version 42 added app 'style', a Style card (desk/cards/style.js), and its type of port.
// Version 43 let a Picture card join several pictures: a cord into its image inlet may say its place among them (nth), what its picture is (as), and that only its style counts (style).
// Version 44 added app 'range', which gives a number on changed (desk/cards/numbers.js): low and high, 0 to 1, what it gives out at least and at most; flip: true, on it
// or on a wave, which turns what goes out upside down; and span, how many seconds of a number a Scope shows (desk/cards/number-rules.js).
// Version 45 gave Video cards two inlets, text and image. What comes in there is only offered (desk/cards/shot.js).
// Version 46 added app 'system', a card that shows Hetu itself (desk/cards/system.js), and which of its sides: 'mods', 'performance' or 'computers', in shows.
// Version 47 added off: true, on a card or a stack that is passed by: what comes in goes straight on, and its cords stay plugged in (desk/boards/layers.js).
// Version 48 added app 'homelight', a Real light card (desk/cards/home-light.js). Where that light is stays in the browser.
// Version 49 added around, on a stack: which card in it goes around the others as a frame, showing only its bar (desk/boards/folder.js).
// Version 50 added name, on any card but those in TITLED: what they call that one card, over its own title (desk/cards/dress.js).
// Version 51 added two: app 'happen', a Desk event card (when, mark, way and also), and app 'act', a Desk action card (does and goes). See desk/cards/happen-rules.js.
// Version 52 added app 'entry', one thing from Fran's apps or a note (desk/notes/words.js): of, its id in the graph.
// Version 53 added two (desk/cards/garden.js): app 'thoughts', a Garden card, and which subject it shows: 'loose' or a thought's id in the garden; and app 'thought',
// one thought as a card: thought, its id, and its title.
// Version 54 added collapsed: 'aside', a card that shows only its bar because the next card shows its picture as well (desk/cards/shown.js).
// Version 55 added a type of port on a custom card, sound (desk/custom/made-sound.js).
// Version 56 added many icons a card and a board can have (desk/shared/icon-names.js).
// Version 57 added framing, on a Webcam card: how its picture is mirrored, turned, cut and lit before it goes on (desk/video/framing.js).
// Version 58 added a side of Hetu a System card can show, 'trust': the agents trusted now. Only the System board holds it (homeOnly in desk/cards/system-rules.js).
// Version 59 added a type of control on a custom card, list: one that steps go into (stepsIn in patch.js).
// Version 60 added frozen, on any card but a stack: when they froze it, in ms. It's a picture until they unfreeze it (desk/cards/frozen-rules.js).
// Version 61 added fits, on a custom card that Hetu may size (fitMade in desk/desk.js): the version it was last fitted to, or 0. Without it, somebody sized it.
// Version 62 added keeps: true, on a custom card that goes on drawing while nobody sees it (keepPace in desk/custom/made.js).
// Version 63 added app 'step', a Step card (desk/agents/step-rules.js): step, which one it is, and says, what an agent is told in place of the usual words.
// Version 64 added app 'inventory' (desk/cards/inventory.js), and part, which card of it one is: 'boxes', 'items', 'item' or 'add'.
// Version 65 added app 'job', a Job card (desk/agents/job.js). What it may do is in src/agents/job-cards.js, not in the board, so that no agent can change it.
// Version 66 added a side of Hetu a System card can show, 'mappings', and kind on a custom card's text ports: what that text is (desk/cords/text-kinds.js).
// Version 67 added forms on a custom card's ports: how it gives or takes what the socket does (desk/cords/forms.js).
// Version 68 added most, on a board that may hold more than 40 cards (desk/boards/grow-rules.js).
// Version 69 added app 'told', what a board's agent is told (desk/agents/step-rules.js): told, usual, says, off and only.
// Version 70 added question on app 'route', what an AI is asked there, and up to 24 ways instead of 5 (desk/cords/switch-rules.js).
// It also added sheet, on a piece of a stack's front: the card that lies over that one (desk/boards/front-rules.js).
// Version 71 added app 'site', a Website card (desk/cards/website.js). Which page it's on is kept on the server (src/cards/site.js), so that no copy has it.
// Version 72 added low and high to a Slider and let both, and those of a Range card, lie outside 0 to 1, with a Slider's value between them; and from and to on a custom card's
// number ports: how far its numbers go (desk/cards/number-rules.js).
// Version 73 added the reader 'door' among the 'told' cards, and start and who on an instruction (desk/agents/door-rules.js).
// Version 74 gave File cards with a picture, a video or a sound sockets to give it out by (FILE_OUT in desk/cords/patch.js).
// Version 75 added app 'places', a Picture boxes card (its boxes, behind and frame: desk/cards/places-rules.js).
// Version 76 gave a Style card an outlet for its pictures (desk/cords/passed.js).
// Version 77 added shapes, on a Website card: the ratios it's tuned for besides wide and upright (desk/cards/shape-rules.js).
// Version 78 gave app 'browser' two outlets, text and image (src/cards/browser-taken.js). What they give out isn't on the board.
// Version 79 added app 'apppage', a card that shows a page of a connected app (desk/cards/app-page.js). Which page is kept on the server, so that no copy of the board has it.
// Version 80 let a Source card read a web page: from 'web', with its address in url (desk/cards/source-rules.js).
// Version 81 let one search the web: from 'search', with its words in words. A yes to it, and to a Semantic card that searches, is on the server (src/cards/web-search.js).
// Version 82 added leaving, on a Website card: when its page asks before a link opens (desk/cards/leaving-rules.js).
// Version 83 added app 'api', an API call card (desk/cards/api-rules.js): does, at, sends, blanks, fills, heads, keyed, picks and most.
// Version 84 gave every File card a File socket, and a custom card one to take it (desk/cords/file-ports.js).
// Version 85 added opened, on a Note, Sample, Pd or custom card: the kept file it's open with, { piece, file, title }; and asNote on a File card, the note its
// text was open in before (desk/cards/open-rules.js).
// Every change of shape bumps LAYOUT_VERSION and adds a step to migrate(), in the same change.

import { MIN_SCALE, MAX_SCALE } from './camera.js';
import { keptFraming } from '../video/framing.js';
import { BRIEF_H } from './space.js';
import {
  CONTROL,
  CONTROLS,
  EVENTS,
  KEY_IN,
  KEY_OUT,
  MAX_ROUNDS,
  METERS,
  STARTERS,
  STEPS,
  dropControls,
  madePorts,
  pdPorts,
  safeControls,
  sameCord,
  cordNotes,
} from '../cords/patch.js';
import { safeBlanks } from '../agents/blanks.js';
import { tidy } from './folder.js';
import { TOP, USUAL, cordsOf, keepGrown, mostOf } from './grow-rules.js';
import { PICTURES } from '../cards/shown.js';
import { keepSheets, safeFront, safeNames } from './front-rules.js';
import { dressOf, TITLED, cleanName } from '../cards/dress.js';
import { FILE_ICONS } from '../cards/file-icons.js';
import { ICONS } from '../shared/icons.js';
import { keepOpened, openedOf } from '../cards/open-rules.js';
import { isEdge, isEdgeColour } from '../cards/edge.js';
import { isPart, keepInventory } from '../cards/inventory-rules.js';
import { isItemCard, itemFields } from '../cards/items-rules.js';
import { THING_ID } from '../notes/words-rules.js';
import { keepPages, sourceFields } from '../cards/source-rules.js';
import { apiFields, keepCalls } from '../cards/api-rules.js';
import { synthOf } from '../sound/synth-rules.js';
import { addressOf } from '../cards/browser-rules.js';
import { SPAN, SPANS, heldIn, limitsOf } from '../cards/number-rules.js';
import { isShow, keepSide } from '../cards/system-rules.js';
import { isFrozen } from '../cards/frozen-rules.js';
import { keepDoor } from '../agents/door-rules.js';
import { keepSteps, keepTold, stepOf, toldOf } from '../agents/step-rules.js';
import { keepPlaces, placesOf } from '../cards/places-rules.js';
import { keepPassed } from '../cords/passed.js';
import { keepLeaving, leavingField } from '../cards/leaving-rules.js';
import { keepShapes, safeShapes } from '../cards/shape-rules.js';
import { zone } from './zone.js';
import { keepHappens, keepJoined, keepOffers, keepStyles } from './keep-old.js';
import { keepSwitches, switchOf } from '../cords/switch-rules.js';
import { keepJobs } from '../agents/job-rules.js';
import { happenOf, isDeskCard, joins as mayJoin } from '../cards/happen-rules.js';

export const LAYOUT_VERSION = 85;
export const MAX_BOARDS = 300,
  MAX_DESK_BYTES = 3e6; // the layouts of all of a person's boards together, which the server reads into its memory at once
export const MAX_HINT = 120;
export const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** An artifact's id (made.js). */
export const MADE_ID = /^[a-z0-9]{6,40}$/;
/** Who answers a card, and with which model. */
export const WHO = /^(claude|openai|gemini|client|key-[0-9a-f]{12})$/,
  MODEL = /^[A-Za-z0-9][A-Za-z0-9._:\/@+~-]{0,99}$/;
const PORT = /^(?:[a-z][a-z0-9_]{0,19}|key-in|key-out|at-[a-z0-9_]{1,19})$/;
/** The services a Key card can say it's for: those in src/people/keys.js. */
export const KEY_SERVICE = /^(anthropic|openai|gemini|openrouter|router|other)$/,
  KEY_ID = /^key-[0-9a-f]{12}$/;
/** A card, or one inside a board card: the way to it. */
const WAY = /^[a-z0-9][a-z0-9-]{0,39}(\.[a-z0-9][a-z0-9-]{0,39}){0,8}$/;
const FACE =
    /^(in|out) [a-z0-9][a-z0-9-]{0,39}(\.[a-z0-9][a-z0-9-]{0,39}){0,8} (?:[a-z][a-z0-9_]{0,19}|key-in|key-out|at-[a-z0-9_]{1,19})$/,
  MAX_FACES = 40;

/** What a Tasks card shows. */
const THOUGHT = /^[a-z0-9]{4,64}$/i; // a thought's id in the garden
const TASKS_VIEW = /^(today|upcoming|inbox|list:[A-Za-z0-9_-]{1,64})$/;

export const num = (v, d, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

/** What an Event trigger (app 'arrival') can wait for: types of record in Hetu's graph. */
export const WATCHED = Object.values(EVENTS).flatMap((e) => Object.keys(e));

/** What a Usage card reads, its limit, and whether it counts every board. */
function usageOf(p) {
  const what = Object.hasOwn(METERS, String(p.what)) ? String(p.what) : 'cost',
    m = METERS[what],
    limit = num(p.limit, m.limit, m.least, 1e9);
  return {
    what,
    limit: what === 'cost' ? Math.round(limit * 100) / 100 : Math.round(limit),
    ...(p.of === 'all' ? { of: 'all' } : {}),
  };
}

/** The ports of these types on custom cards, and their cords, for a page that took them out because it doesn't know them. */
function keepPorts(sent, stored, types) {
  if (!Array.isArray(sent.panes)) return sent;
  const isNew = (p, side, name) => p?.ports?.[side]?.some((x) => x.name === name && types.includes(x.type));
  const had = new Map(
    (stored.panes || [])
      .filter(
        (p) =>
          p.app === 'made' && [...(p.ports?.in || []), ...(p.ports?.out || [])].some((x) => types.includes(x.type)),
      )
      .map((p) => [p.id, p]),
  );
  if (!had.size) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) =>
      had.has(p?.id) && p.made === had.get(p.id).made ? { ...p, ports: had.get(p.id).ports } : p,
    ),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) =>
          there.has(c.from) &&
          there.has(c.to) &&
          (isNew(had.get(c.from), 'out', c.out) || isNew(had.get(c.to), 'in', c.in)) &&
          !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
/** A page from before v84 doesn’t know a custom card's File socket, that a drawing is a kind of file, nor that a File card with that, a model or any other file gives something. */
function keepFiles(sent, stored) {
  const had = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'file' && ['drawing', 'model', 'other'].includes(p.file))
      .map((p) => [p.id, p]),
  );
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Map(sent.panes.map((p) => [p?.id, p])),
    same = (id) => had.has(id) && there.get(id)?.piece === had.get(id).piece,
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (same(p?.id) ? { ...p, file: had.get(p.id).file } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => same(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
/** What a Range card, a wave and a Scope keep since version 44, and a Slider since version 72. */
function rangeOf(p) {
  const { low, high } = limitsOf(p);
  return {
    ...(['wave', 'range'].includes(p.app) && p.flip === true ? { flip: true } : {}),
    ...(['range', 'slider'].includes(p.app) ? { ...(low !== 0 ? { low } : {}), ...(high !== 1 ? { high } : {}) } : {}),
    ...(p.app === 'scope' && SPANS.includes(p.span) && p.span !== SPAN ? { span: p.span } : {}),
  };
}
/** What a custom card's sockets are for and hold, for a page opened before they said it. No page takes it off a card. */
function keepUses(sent, stored) {
  if (!stored || !Array.isArray(sent?.panes)) return sent;
  const had = new Map(
    (stored.panes || [])
      .filter(
        (p) =>
          p.app === 'made' &&
          [...(p.ports?.in || []), ...(p.ports?.out || [])].some(
            (x) => x.about || x.kind || x.forms || x.takes || x.to !== undefined,
          ),
      )
      .map((p) => [p.id, p]),
  );
  if (!had.size) return sent;
  const side = (mine, its) =>
    Array.isArray(mine)
      ? mine.map((x) => {
          const { about, kind, forms, takes, from, to } = its?.find((y) => y.name === x?.name) || {};
          return {
            ...x,
            ...(about && !x?.about ? { about } : {}),
            ...(kind && !x?.kind ? { kind } : {}),
            ...(forms && !x?.forms ? { forms } : {}),
            ...(takes && !x?.takes ? { takes } : {}),
            ...(to !== undefined && x?.to === undefined ? { from, to } : {}),
          };
        })
      : mine;
  return {
    ...sent,
    panes: sent.panes.map((p) => {
      const its = had.get(p?.id);
      return its && p.made === its.made && p.ports
        ? { ...p, ports: { ...p.ports, in: side(p.ports.in, its.ports?.in), out: side(p.ports.out, its.ports?.out) } }
        : p;
    }),
  };
}
/** A sent layout from a page opened before v55 doesn’t know the sound ports of custom cards, one from before v52 doesn’t know what an Entry card stands for, one from before v47 doesn’t know which cards are passed by, one from before v46 doesn’t know which side of Hetu a System card shows, one from before v45 the inlets of Video cards, one from before v44 what a Range card is set to, an inverted wave or how long a Scope shows, one from before v43 doesn’t know the order and names of joined pictures, one from before v42 doesn’t know Style cards, one from before v38 doesn’t know a custom card's ports for power, one from before v37 those for touch and light, one from before v36 which view a Tasks card shows, one from before v35 what a Source card reads, one from before v34 how bright a Lights card is, one from before v33 a folder's front, one from before v32 which controls have a cord, one from before v30 the bends of an Envelope, one from before v29 a Sample card's sound and settings, one from before v28 a custom card's inlets for pictures (it gives such a card none at all) or a loop's Wait, one from before v27 which file a File card shows, one from before v26 a synth card's settings, one from before v25 which cards wait for Start, one from before v24 doesn’t know which items a card shows, one from before v23 doesn’t know Key cards or their cords, one from before v22 doesn't know of board cards, one from before v21 doesn’t know the limits of a card with tools, one from before v20 doesn’t know which cards evolve, one from before v18 of Switches that ask a decision model, or what a deciding board's ends stand for, one from before v17 of placeholders in prompts, one from before v15 of empty places, one from before v14 which cords are wireless, and one from
 *  before v13 the board's look, or who answers a card: they stay as they are. */
/** The icons a page from before v56 knew are among these: all of Hetu's own. */
const OLD_ICONS = new Set(Object.keys(ICONS));
/** A page from before v59 doesn't know the lists that steps go into, nor their cords. */
function keepLists(sent, stored) {
  const had = new Map(
    (stored.panes || [])
      .map((p) => [p.id, { made: p.made, lists: (p.controls || []).filter((c) => c.type === 'list') }])
      .filter(([, x]) => x.lists.length),
  );
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    same = (p) => p?.app === 'made' && had.get(p.id)?.made === p.made,
    cables = Array.isArray(sent.cables) ? sent.cables : [],
    back = new Set();
  const panes = sent.panes.map((p) => {
    if (!same(p)) return p;
    const now = Array.isArray(p.controls) ? p.controls : [],
      lists = had.get(p.id).lists.filter((c) => !now.some((x) => x?.name === c.name));
    for (const c of lists) back.add(`${p.id} ${c.name}`);
    return lists.length ? { ...p, controls: [...now, ...lists] } : p;
  });
  return {
    ...sent,
    panes,
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => back.has(`${c.to} ${c.in}`) && there.has(c.from) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
export function keepLook(sent, stored) {
  sent = keepLeaving(sent, stored);
  sent = keepPages(keepShapes(keepPlaces(keepUses(sent, stored), stored, sameCord), stored), stored);
  if (!stored || !sent) return sent;
  if (!(sent.v >= 85)) sent = keepOpened(sent, stored, sameCord);
  if (!(sent.v >= 84)) sent = keepFiles(keepPorts(sent, stored, ['file']), stored);
  if (!(sent.v >= 83)) sent = keepCalls(sent, stored);
  if ((sent = keepPassed(sent, stored, sameCord)).v >= 71) return sent;
  sent = keepDoor(sent, stored, sameCord);
  if (sent.v >= 70) return sent;
  sent = keepSwitches(sent, stored, sameCord);
  sent = keepSheets(sent, stored);
  if (sent.v >= 69) return sent;
  sent = keepTold(sent, stored, sameCord);
  if (sent.v >= 68) return sent;
  sent = keepGrown(sent, stored);
  if (sent.v >= 66) return sent; // v67 added only what keepUses keeps
  sent = keepSide(sent, stored, 'mappings'); // a page from before v66 doesn’t know the Mappings card
  if (sent.v >= 65) return sent;
  sent = keepJobs(sent, stored, sameCord);
  if (sent.v >= 64) return sent;
  sent = keepInventory(sent, stored, sameCord);
  if (sent.v >= 63) return sent;
  sent = keepSteps(sent, stored, sameCord); // a page from before v63 doesn’t know Step cards
  if (sent.v >= 62) return sent;
  const keeps = new Set((stored.panes || []).filter((p) => p.keeps).map((p) => p.id)); // a page from before v62 doesn’t know which cards go on out of view
  if (keeps.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (keeps.has(p?.id) ? { ...p, keeps: true } : p)) };
  if (sent.v >= 61) return sent;
  const fitted = new Map(
    (stored.panes || []).filter((p) => p.app === 'made' && p.fits !== undefined).map((p) => [p.id, p]),
  ); // a page from before v61 doesn’t know which cards Hetu may size. One that it gave another size was sized by hand
  if (fitted.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => {
        const had = p?.app === 'made' && fitted.get(p.id);
        return had && had.w === p.w && had.h === p.h ? { ...p, fits: had.fits } : p;
      }),
    };
  if (sent.v >= 60) return sent;
  const frozen = new Map((stored.panes || []).filter((p) => p.frozen).map((p) => [p.id, p.frozen])); // a page from before v60 doesn’t know that a card is frozen, and would start it
  if (frozen.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (frozen.has(p?.id) ? { ...p, frozen: frozen.get(p.id) } : p)) };
  if (sent.v >= 59) return sent;
  sent = keepLists(sent, stored);
  if (sent.v >= 58) return sent;
  sent = keepSide(sent, stored, 'trust'); // a page from before v58 doesn’t know the Trusted agents card
  if (sent.v >= 57) return sent;
  const framed = new Map((stored.panes || []).filter((p) => p.framing).map((p) => [p.id, p.framing])); // a page from before v57 doesn’t know how a webcam's picture is framed
  if (framed.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p?.app === 'camera' && framed.has(p.id) ? { ...p, framing: framed.get(p.id) } : p)),
    };
  if (sent.v >= 56) return sent;
  // One from before v56 drops the icons it doesn't know. An icon chosen there counts.
  const worn = new Map((stored.panes || []).filter((p) => p.icon && !OLD_ICONS.has(p.icon)).map((p) => [p.id, p.icon]));
  if (sent.v >= 13 && stored.icon && !OLD_ICONS.has(stored.icon) && !sent.icon) sent = { ...sent, icon: stored.icon };
  if (worn.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p && !p.icon && worn.has(p.id) ? { ...p, icon: worn.get(p.id) } : p)),
    };
  if (sent.v >= 55) return sent;
  sent = keepPorts(sent, stored, ['sound']);
  if (sent.v >= 54) return sent;
  const aside = new Set((stored.panes || []).filter((p) => p.collapsed === 'aside').map((p) => p.id)); // a page from before v54 sees it open, and says so
  if (aside.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (aside.has(p?.id) && p.collapsed === undefined ? { ...p, collapsed: 'aside' } : p)),
    };
  if (sent.v >= 53) return sent;
  const grown = new Map(
    (stored.panes || []).filter((p) => ['thoughts', 'thought'].includes(p.app)).map((p) => [p.id, p]),
  ); // nor one from before v53 which thoughts a card shows
  if (grown.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => {
        const g = grown.get(p?.id);
        return g && p.app === g.app
          ? { ...p, ...Object.fromEntries(['shows', 'thought', 'title'].filter((k) => g[k]).map((k) => [k, g[k]])) }
          : p;
      }),
    };
  if (sent.v >= 52) return sent;
  const things = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'entry' && p.of)
      .map((p) => [p.id, { of: p.of, ...(p.title ? { title: p.title } : {}) }]),
  );
  if (things.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p?.app === 'entry' && things.has(p.id) ? { ...p, ...things.get(p.id) } : p)),
    };
  if (sent.v >= 51) return sent;
  sent = keepHappens(sent, stored);
  if (sent.v >= 50) return sent;
  const called = new Map((stored.panes || []).filter((p) => p.name).map((p) => [p.id, p.name])); // a page from before v50 doesn’t know the names they gave cards
  if (called.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (called.has(p?.id) ? { ...p, name: called.get(p.id) } : p)) };
  if (sent.v >= 47) return sent;
  const past = new Set((stored.panes || []).filter((p) => p.off).map((p) => p.id));
  if (past.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (past.has(p?.id) ? { ...p, off: true } : p)) };
  if (sent.v >= 46) return sent;
  const sides = new Map((stored.panes || []).filter((p) => p.app === 'system' && p.shows).map((p) => [p.id, p.shows]));
  if (sides.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p?.app === 'system' && sides.has(p.id) ? { ...p, shows: sides.get(p.id) } : p)),
    };
  if (sent.v >= 45) return sent;
  sent = keepOffers(sent, stored);
  if (sent.v >= 44) return sent;
  const ranges = new Map((stored.panes || []).map((p) => [p.id, rangeOf(p)]).filter(([, x]) => Object.keys(x).length));
  if (ranges.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (ranges.has(p?.id) ? { ...p, ...ranges.get(p.id) } : p)) };
  if (sent.v >= 43) return sent;
  sent = keepJoined(sent, stored);
  if (sent.v >= 42) return sent;
  sent = keepStyles(sent, stored);
  if (sent.v >= 40) return sent;
  const brief = new Set((stored.panes || []).filter((p) => p.collapsed === 'brief').map((p) => p.id));
  if (brief.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (brief.has(p?.id) && p.collapsed === undefined ? { ...p, collapsed: 'brief' } : p)),
    };
  if (sent.v >= 38) return sent;
  sent = keepPorts(sent, stored, ['power']);
  if (sent.v >= 37) return sent;
  sent = keepPorts(sent, stored, ['touch', 'light']);
  if (sent.v >= 36) return sent;
  const looks = new Map((stored.panes || []).filter((p) => p.app === 'tasks' && p.shows).map((p) => [p.id, p.shows]));
  if (looks.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p?.app === 'tasks' && looks.has(p.id) ? { ...p, shows: looks.get(p.id) } : p)),
    };
  if (sent.v >= 35) return sent;
  const sources = new Map((stored.panes || []).filter((p) => p.app === 'source').map((p) => [p.id, sourceFields(p)]));
  if (sources.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p?.app === 'source' && sources.has(p.id) ? { ...p, ...sources.get(p.id) } : p)),
    };
  if (sent.v >= 34) return sent;
  const lights = new Map(
    (stored.panes || []).filter((p) => p.app === 'lights' && p.value !== undefined).map((p) => [p.id, p.value]),
  );
  if (lights.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (p?.app === 'lights' && lights.has(p.id) ? { ...p, value: lights.get(p.id) } : p)),
    };
  if (sent.v >= 33) return sent;
  const fronts = new Map(
    (stored.panes || [])
      .filter((p) => p.front || p.names)
      .map((p) => [p.id, { ...(p.front ? { front: p.front } : {}), ...(p.names ? { names: p.names } : {}) }]),
  );
  if (fronts.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (fronts.has(p?.id) ? { ...p, ...fronts.get(p.id) } : p)) };
  if (sent.v >= 32) return sent;
  if (Array.isArray(sent.panes)) {
    const had = new Map((stored.panes || []).filter((p) => p.controls || p.sockets).map((p) => [p.id, p])),
      there = new Set(sent.panes.map((p) => p?.id)),
      cables = Array.isArray(sent.cables) ? sent.cables : [];
    const same = (p) => had.has(p?.id) && p.app === had.get(p.id).app && p.made === had.get(p.id).made,
      kept = new Set(sent.panes.filter(same).map((p) => p.id));
    if (kept.size)
      sent = {
        ...sent,
        panes: sent.panes.map((p) =>
          same(p)
            ? {
                ...p,
                ...Object.fromEntries(
                  ['controls', 'sockets'].filter((k) => had.get(p.id)[k]).map((k) => [k, had.get(p.id)[k]]),
                ),
              }
            : p,
        ),
        cables: [
          ...cables,
          ...(stored.cables || []).filter(
            (c) =>
              CONTROL.test(c.in) && kept.has(c.to) && there.has(c.from) && !cables.some((x) => x && sameCord(x, c)),
          ),
        ],
      };
  }
  if (sent.v >= 31) return sent;
  const edges = new Map(
    (stored.panes || [])
      .filter((p) => p.edge)
      .map((p) => [p.id, { edge: p.edge, ...(p.edgeColour ? { edgeColour: p.edgeColour } : {}) }]),
  );
  if (edges.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (edges.has(p?.id) ? { ...p, ...edges.get(p.id) } : p)) };
  if (sent.v >= 30) return sent;
  const bends = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'env' && p.knobs)
      .map((p) => [p.id, Object.fromEntries(Object.entries(p.knobs).filter(([k]) => k.endsWith('Bend')))])
      .filter(([, x]) => Object.keys(x).length),
  );
  if (bends.size && Array.isArray(sent.panes))
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (bends.has(p?.id) ? { ...p, knobs: { ...bends.get(p.id), ...p.knobs } } : p)),
    };
  if (sent.v >= 29) return sent;
  const samples = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'sample')
      .map((p) => [
        p.id,
        { ...synthOf(p), ...(p.piece ? { piece: p.piece } : {}), ...(p.title ? { title: p.title } : {}) },
      ]),
  );
  if (samples.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (samples.has(p?.id) ? { ...p, ...samples.get(p.id) } : p)) };
  if (sent.v >= 28) return sent;
  if (Array.isArray(sent.panes)) {
    const takes = new Map(
        (stored.panes || [])
          .filter((p) => p.app === 'made' && p.ports?.in?.some((x) => x.type === 'image'))
          .map((p) => [p.id, p]),
      ),
      loops = new Set((stored.panes || []).filter((p) => p.app === 'loop').map((p) => p.id));
    const there = new Set(sent.panes.map((p) => p?.id)),
      cables = Array.isArray(sent.cables) ? sent.cables : [];
    const unseen = (stored.cables || []).filter(
      (c) =>
        (takes.has(c.to) || (loops.has(c.to) && c.in === 'wait')) &&
        there.has(c.from) &&
        there.has(c.to) &&
        !cables.some((x) => x && sameCord(x, c)),
    );
    if (takes.size || unseen.length)
      sent = {
        ...sent,
        panes: sent.panes.map((p) =>
          takes.has(p?.id) && p.made === takes.get(p.id).made ? { ...p, ports: takes.get(p.id).ports } : p,
        ),
        cables: [...cables, ...unseen],
      };
  }
  if (sent.v >= 27) return sent;
  const files = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'file')
      .map((p) => [
        p.id,
        Object.fromEntries(['piece', 'title', 'file'].filter((k) => p[k] !== undefined).map((k) => [k, p[k]])),
      ]),
  );
  if (files.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (files.has(p?.id) ? { ...p, ...files.get(p.id) } : p)) };
  if (sent.v >= 26) return sent;
  const synths = new Map(
    (stored.panes || [])
      .map((p) => [p.id, { ...synthOf(p), ...(p.app === 'osc' && p.shape ? { shape: p.shape } : {}) }])
      .filter(([, x]) => Object.keys(x).length),
  );
  if (synths.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => ({ ...p, ...synths.get(p?.id) })) };
  if (sent.v >= 25) return sent;
  // Only a page that shows the Start bar can say that Start was pressed.
  const later = new Map(
    (stored.panes || [])
      .filter((p) => p.wait || p.app === 'loop')
      .map((p) => [
        p.id,
        {
          ...(p.wait ? { wait: true } : {}),
          ...(p.app === 'loop' ? { rounds: p.rounds, ...(p.title ? { title: p.title } : {}) } : {}),
        },
      ]),
  );
  if (later.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (later.has(p?.id) ? { ...p, ...later.get(p.id) } : p)) };
  if (sent.v >= 24) return sent;
  const shown = new Map(
    (stored.panes || [])
      .filter(isItemCard)
      .map((p) => [p.id, { ...itemFields(p), ...(p.title ? { title: p.title } : {}) }]),
  );
  if (shown.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (shown.has(p?.id) ? { ...p, ...shown.get(p.id) } : p)) };
  if (sent.v >= 23) return sent;
  const keyed = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'key' || p.api)
      .map((p) => [
        p.id,
        Object.fromEntries(['key', 'service', 'api'].filter((k) => p[k] !== undefined).map((k) => [k, p[k]])),
      ]),
  );
  if (keyed.size && Array.isArray(sent.panes)) {
    const cords = (stored.cables || []).filter((c) => c.out === KEY_OUT && c.in === KEY_IN),
      sentCords = Array.isArray(sent.cables) ? sent.cables : [];
    sent = {
      ...sent,
      panes: sent.panes.map((p) => (keyed.has(p?.id) ? { ...p, ...keyed.get(p.id) } : p)),
      cables: [...sentCords, ...cords.filter((c) => !sentCords.some((x) => x && sameCord(x, c)))],
    };
  }
  if (sent.v >= 22) return sent;
  // It doesn't know of board cards: it would leave empty folders, whose cords go nowhere.
  const nests = new Map((stored.panes || []).filter((p) => p.app === 'folder' && p.board).map((p) => [p.id, p])),
    into = (c) => [c.from, c.to].some((x) => x.includes('.'));
  if (nests.size && Array.isArray(sent.panes)) {
    const there = new Set(sent.panes.map((p) => p?.id)),
      cables = Array.isArray(sent.cables) ? sent.cables : [];
    sent = {
      ...sent,
      panes: [
        ...sent.panes.map((p) =>
          nests.has(p?.id)
            ? {
                ...p,
                ...Object.fromEntries(
                  ['board', 'view', 'faces'].filter((k) => nests.get(p.id)[k]).map((k) => [k, nests.get(p.id)[k]]),
                ),
              }
            : p,
        ),
        ...[...nests.values()].filter((p) => !there.has(p.id)),
      ],
      cables: [...cables, ...(stored.cables || []).filter((c) => into(c) && !cables.some((x) => x && sameCord(x, c)))],
    };
  }
  if (stored.inside) sent = { ...sent, inside: true };
  if (sent.v >= 21) return sent;
  const agents = new Map(
    (stored.panes || [])
      .filter((p) => p.alone || p.rounds)
      .map((p) => [p.id, { ...(p.alone ? { alone: true } : {}), ...(p.rounds ? { rounds: p.rounds } : {}) }]),
  );
  if (agents.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (agents.has(p?.id) ? { ...p, ...agents.get(p.id) } : p)) };
  if (sent.v >= 20) return sent;
  const grows = new Set((stored.panes || []).filter((p) => p.evolve).map((p) => p.id));
  if (grows.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (grows.has(p?.id) ? { ...p, evolve: true } : p)) };
  if (sent.v >= 19) return sent;
  // One from before v19 doesn't know what a Picture card is set to: without it, their words would go to another company.
  const paints = new Map(
    (stored.panes || [])
      .filter((p) => p.app === 'paint')
      .map((p) => [
        p.id,
        Object.fromEntries(
          ['who', 'model', 'frame', 'fine', 'title', 'pinned', 'folded', 'hurry']
            .filter((k) => p[k] !== undefined)
            .map((k) => [k, p[k]]),
        ),
      ]),
  );
  if (paints.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (paints.has(p?.id) ? { ...p, ...paints.get(p.id) } : p)) };
  if (sent.v >= 18) return sent;
  const deciding = new Map(
    (stored.panes || []).map((p) => [
      p.id,
      {
        ...(p.by === 'model' ? { by: p.by } : {}),
        ...Object.fromEntries(
          ['sure', ...(p.app === 'enter' ? ['part'] : []), 'verdict']
            .filter((k) => p[k] !== undefined)
            .map((k) => [k, p[k]]),
        ),
      },
    ]),
  );
  if (Array.isArray(sent.panes)) sent = { ...sent, panes: sent.panes.map((p) => ({ ...p, ...deciding.get(p?.id) })) };
  if (sent.v >= 17) return sent;
  const newer = new Map(
    (stored.panes || [])
      .filter((p) => p.blanks || p.hurry)
      .map((p) => [p.id, { ...(p.blanks ? { blanks: p.blanks } : {}), ...(p.hurry ? { hurry: true } : {}) }]),
  );
  if (newer.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (newer.has(p?.id) ? { ...p, ...newer.get(p.id) } : p)) };
  if (sent.v >= 15) return sent;
  const none = new Map(
    (stored.panes || [])
      .filter((p) => p.empty)
      .map((p) => [p.id, { empty: true, ...(p.hint ? { hint: p.hint } : {}) }]),
  );
  if (none.size && Array.isArray(sent.panes))
    sent = { ...sent, panes: sent.panes.map((p) => (none.has(p?.id) ? { ...p, ...none.get(p.id) } : p)) };
  if (sent.v >= 14) return sent;
  const hidden = (stored.cables || []).filter((c) => c.wireless);
  if (hidden.length && Array.isArray(sent.cables))
    sent = {
      ...sent,
      cables: sent.cables.map((c) => (c && hidden.some((x) => sameCord(x, c)) ? { ...c, wireless: true } : c)),
    };
  if (sent.v >= 13) return sent;
  // Who answers a card matters most: without it, words meant for one AI would go to another.
  const was = new Map(
    (stored.panes || [])
      .filter((p) => p.who || p.model)
      .map((p) => [p.id, { ...(p.who ? { who: p.who } : {}), ...(p.model ? { model: p.model } : {}) }]),
  );
  return {
    ...sent,
    ...dressOf(stored),
    ...(Array.isArray(sent.panes)
      ? { panes: sent.panes.map((p) => (was.has(p?.id) ? { ...p, ...was.get(p.id) } : p)) }
      : {}),
  };
}
/** Bring a stored or sent layout to the current shape, dropping anything it doesn't know. */
export function migrate(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  // v1 → v2 added cables; a v1 board simply has none. v2 → v3 added a filter card's filter, which older boards don't have.
  // v3 → v4 added collapsed: an older board's panes are all open.
  // v4 → v5 added value, on kinds of card older boards don't have.
  // v5 → v6 added a timer's every, daily, tz and on, and watch on arrivals, which older boards don't have.
  // v6 → v7 added made and ports, on a kind of card older boards don't have.
  // v7 → v8 added knob, on a kind of card older boards don't have.
  // v8 → v9 added folders, which older boards don't have.
  // v9 → v10 added what, limit and of, on a kind of card older boards don't have.
  // v10 → v11 added icon and colour: without them a card has its type's.
  // v11 → v12 added pd, a kind of card older boards don't have: its ports, as its patch gave them.
  // v12 → v13 added who and model (an older board's cards are all answered by Claude, which is what none means), and the board's own
  // icon and colour (without them it's grey, and its name stands alone).
  // v13 → v14 added wireless, on a cord whose line is hidden (an older board shows them all), and repo and part, kinds of card
  // older boards don't have.
  // v14 → v15 added empty and hint, and records, a kind of card: older boards have none of them.
  // v15 → v16 added url, on a kind of card older boards don't have.
  // v16 → v17 added blanks: an older board's prompts have no placeholders with inlets. And hurry, which none has.
  // v17 → v18 added by: 'model' and sure on a Switch, part on an In card and verdict on an Out card: older boards have none of them.
  // v18 → v19 added frame and fine, on a kind of card older boards don't have.
  // v19 → v20 added evolve: an older board's cards each write their answer anew.
  // v20 → v21 added alone and rounds: an older board's cards have no tools.
  // v21 → v22 added board on a folder, ends of cords inside one, and inside: older boards have none of them.
  // v22 → v23 added key and service, on a kind of card older boards don't have, and api, which a custom card's page adds (desk/custom/made.js).
  // v23 → v24 added items from an app, on kinds of card older boards don't have.
  // v24 → v25 added the Loop card, which older boards don't have, and wait, which nothing on an older board does.
  // v25 → v26 added knobs, octave and mode, on kinds of card older boards don't have.
  // v26 → v27 added piece and file, and v28 → v29 pad, on kinds of card older boards don't have.
  // v30 → v31 added edge: an older board's cards have no border of their own.
  // v31 → v32 added controls and sockets: no cord on an older board goes into a control.
  // v32 → v33 added front and names: an older board's folders show one card, and their ports have their cards' names.
  // v33 → v34 added the Lights card, which older boards don't have.
  // v34 → v35 added the Source card, which older boards don't have.
  // v35 → v36 added the Tasks card, which older boards don't have.
  // v36 → v37 added touch and light, which no port on an older board has.
  // v37 → v38 added power, which no port on an older board has.
  // v38 → v39 added the Invite tree card, which older boards don't have.
  // v39 → v40 added collapsed: 'brief', which no card on an older board has.
  // v40 → v41 added the Invite page card and the Gmail card, which older boards don't have.
  // v41 → v42 added the Style card, which older boards don't have.
  // v42 → v43 added nth, as and style on cords into a Picture card, which older boards don't have.
  // v43 → v44 added the Range card, which older boards don't have, flip (an older board's waves are the right way up) and span.
  // v44 → v45 gave Video cards inlets, which no cord on an older board goes into.
  // v45 → v46 added the System card, which older boards don't have.
  // v46 → v47 added off: on an older board no card is passed by.
  // v47 → v48 added the Real light card, which older boards don't have.
  // v48 → v49 added around, which no stack on an older board has.
  // v49 → v50 added name, which no card on an older board has.
  // v50 → v51 added the Desk event and Desk action cards, which older boards don't have.
  // v51 → v52 added the Entry card, which older boards don't have.
  // v52 → v53 added the Garden card and thoughts as cards, which older boards don't have.
  // v53 → v54 added collapsed: 'aside', which no card on an older board has.
  // v54 → v55 added sound ports on custom cards, which none on an older board has.
  // v55 → v56 added icons, which no card or board on an older one has.
  // v56 → v57 added framing on Webcam cards, which none on an older board has.
  // v57 → v58 added the Trusted agents card, which no older board has.
  // v58 → v59 added lists that steps go into, which no custom card on an older board has.
  // v59 → v60 added frozen, which no card on an older board has.
  // v60 → v61 added fits on custom cards. One on an older board may have been sized by hand, so it has none.
  // v61 → v62 added keeps, which no custom card on an older board has.
  // v62 → v63 added the Step card, v63 → v64 the inventory cards, and v64 → v65 the Job card, which older boards don't have.
  // v65 → v66 added the Mappings card and kind, and v66 → v67 forms, which no older board has.
  // v67 → v68 added most: an older board holds as many cards as all did.
  // v68 → v69 added the cards that say what a board's agent is told, and v69 → v70 question and more ways on a Switch and sheet,
  // which no older board has. v70 → v71 added the Website card, which older boards don't have.
  // v71 → v72 let a Slider have ends, and numbers lie outside 0 to 1, which no older board does.
  // v72 → v73 added the reader of every connected AI, which no older board has.
  // v73 → v74 added sockets to File cards, so no cord of an older board goes into one.
  // v74 → v75 added the Picture boxes card, which no older board has.
  // v75 → v76 added an outlet for a Style card's pictures, so no cord of an older board starts there.
  // v76 → v77 added shapes on Website cards, which no older board has.
  // v77 → v78 added outlets to Browser cards, so no cord of an older board starts there.
  // v78 → v79 added the card for a page of a connected app, which no older board has.
  // v79 → v80 let a Source card read a web page, and v80 → v81 let one search the web, which none on an older board does.
  // v81 → v82 added leaving on Website cards, which no older board has.
  // v82 → v83 added the API call card, which no older board has.
  // v83 → v84 added the File socket and more sockets on File cards, so no cord of an older board uses one.
  // v84 → v85 added the file a card is open with, which no older board has.
  // (A v86 would start here: if (d.v === 85) { …; d.v = 86; })
  const cam = d.camera || {},
    most = mostOf(d);
  let panes = (Array.isArray(d.panes) ? d.panes : [])
    .slice(0, TOP)
    .filter((p) => p && ID.test(String(p.id)) && /^[a-z0-9_]{1,40}$/.test(String(p.app)))
    .map((p) => ({
      id: String(p.id),
      app: String(p.app),
      x: num(p.x, 0, -1e6, 1e6),
      y: num(p.y, 0, -1e6, 1e6),
      w: num(p.w, 480, p.app === 'midi' ? 360 : 240, 4000),
      h: num(p.h, 360, 160, 4000),
      ...(['mic', 'slider', 'wave', 'pd', 'lights'].includes(p.app) && Number.isFinite(p.value)
        ? { value: p.app === 'slider' ? heldIn(p.value, limitsOf(p)) : num(p.value, 0.5, 0, 1) }
        : {}),
      ...(['wave', 'osc'].includes(p.app) && /^[a-z]{1,20}$/.test(p.shape ?? '') ? { shape: String(p.shape) } : {}),
      ...synthOf(p),
      ...rangeOf(p),
      ...happenOf(p),
      ...stepOf(p),
      ...toldOf(p),
      ...placesOf(p),
      ...(p.app === 'midi' && /^\d{1,2}:\d{1,3}$/.test(p.knob ?? '') ? { knob: String(p.knob) } : {}),
      ...(p.app === 'browser' && addressOf(p.url) ? { url: addressOf(p.url) } : {}),
      ...(p.app === 'timer'
        ? {
            every: Math.round(num(p.every, 60, 5, 1440)),
            ...(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.daily) && zone(p.tz) ? { daily: p.daily, tz: p.tz } : {}),
          }
        : {}),
      ...(p.app === 'arrival' ? (WATCHED.includes(p.watch) ? { watch: p.watch } : {}) : {}),
      ...(p.app === 'listen' && /^[a-z]{2}-[A-Z]{2}$/.test(p.lang ?? '') ? { lang: String(p.lang) } : {}),
      ...(p.app === 'spot' && /^[a-z][a-z ]{1,29}$/.test(p.look ?? '') ? { look: String(p.look) } : {}),
      ...(['timer', 'arrival', 'spot', 'listen', 'hook', 'usage', 'ais'].includes(p.app) && p.on === true
        ? { on: true }
        : {}),
      ...(p.app === 'usage' ? usageOf(p) : {}),
      ...(p.app === 'ais' && typeof p.calls === 'string' && p.calls.trim()
        ? { calls: p.calls.trim().slice(0, 60) }
        : {}), // which calls set it off: 'changes', or a tool by its title
      ...(p.app === 'made'
        ? {
            ...(MADE_ID.test(String(p.made)) ? { made: String(p.made) } : {}),
            ports: { in: madePorts(p.ports?.in, 'in').ports || [], out: madePorts(p.ports?.out, 'out').ports || [] },
            ...(p.api === true ? { api: true } : {}),
            ...(Number.isInteger(p.fits) && p.fits >= 0 && p.fits < 1e6 ? { fits: p.fits } : {}),
          }
        : {}),
      ...(p.app === 'key'
        ? {
            ...(KEY_ID.test(p.key ?? '') ? { key: String(p.key) } : {}),
            ...(KEY_SERVICE.test(p.service ?? '') ? { service: String(p.service) } : {}),
          }
        : {}),
      ...(isItemCard(p) ? itemFields(p) : {}),
      ...(p.app === 'inventory' ? { part: isPart(p.part) ? p.part : 'items' } : {}),
      ...(p.app === 'entry' && THING_ID.test(p.of ?? '') ? { of: String(p.of) } : {}),
      ...(p.app === 'tasks' && TASKS_VIEW.test(p.shows ?? '') ? { shows: p.shows } : {}),
      ...(p.app === 'thoughts' && THOUGHT.test(p.shows ?? '') ? { shows: String(p.shows) } : {}),
      ...(p.app === 'thought' && THOUGHT.test(p.thought ?? '') ? { thought: String(p.thought) } : {}),
      ...(p.app === 'system' && isShow(p.shows) ? { shows: p.shows } : {}),
      ...(p.app === 'site' && safeShapes(p.shapes).length ? { shapes: safeShapes(p.shapes) } : {}),
      ...leavingField(p),
      ...(p.app === 'part' && /^m[a-f0-9]{10}-\d{1,2}$/.test(String(p.part)) ? { part: String(p.part) } : {}),
      ...(p.app === 'repo' && /^[\w-]{1,39}\/[\w.-]{1,100}$/.test(String(p.repo)) ? { repo: String(p.repo) } : {}),
      ...(p.app === 'source' ? sourceFields(p) : p.app === 'api' ? apiFields(p) : {}),
      ...(p.app === 'pd' ? { ports: { in: pdPorts(p.ports?.in, 'in'), out: pdPorts(p.ports?.out, 'out') } } : {}),
      // What a trigger does while its last run isn't over; nothing kept means it queues.
      ...(STARTERS.includes(p.app) && ['skip', 'replace', 'beside'].includes(p.busy) ? { busy: p.busy } : {}),
      ...(['ai', 'paint'].includes(p.app) && p.folded === true ? { folded: true } : {}),
      // On the board that decides what agents may do (src/agents/judge.js): which part comes in, and what an Out card stands for.
      ...(p.app === 'enter' && ['facts', 'words'].includes(p.part) ? { part: p.part } : {}),
      ...(p.app === 'leave' && ['allow', 'ask', 'no'].includes(p.verdict) ? { verdict: p.verdict } : {}),
      ...(p.app === 'chain' && ID.test(String(p.board)) ? { board: String(p.board) } : {}),
      ...(p.app === 'route' ? switchOf(p) : {}),
      ...(p.app === 'paint'
        ? {
            ...(['wide', 'tall'].includes(p.frame) ? { frame: p.frame } : {}),
            ...(p.fine === true ? { fine: true } : {}),
          }
        : {}),
      ...(['ai', 'paint', 'route'].includes(p.app)
        ? {
            ...((WHO.test(p.who ?? '') && p.who !== 'claude') || (p.app === 'paint' && p.who === 'lent')
              ? { who: String(p.who) }
              : {}),
            ...(MODEL.test(p.model ?? '') ? { model: String(p.model) } : {}),
          }
        : {}),
      ...(['ai', 'paint'].includes(p.app) && p.pinned === true ? { pinned: true } : {}),
      ...(p.app === 'ai' && p.evolve === true ? { evolve: true } : {}),
      ...(p.app === 'ai' && p.alone === true ? { alone: true } : {}),
      ...(p.app === 'ai' && Number.isFinite(p.rounds) && Math.round(p.rounds) !== 30
        ? { rounds: Math.round(num(p.rounds, 30, 5, 100)) }
        : {}),
      ...(p.app === 'ai' && safeBlanks(p.blanks).length ? { blanks: safeBlanks(p.blanks) } : {}),
      ...(['ai', 'paint'].includes(p.app) && p.who === 'client' && p.hurry === true ? { hurry: true } : {}), // says so at once when its computer is off, and doesn't wait
      ...(p.app === 'ai' && p.who === 'client' && p.auto === true ? { auto: true } : {}), // timers and loops may use the person's Claude plan, too
      ...(p.app === 'loop' ? { rounds: Math.round(num(p.rounds, 10, 1, MAX_ROUNDS)) } : {}),
      ...(p.wait === true && (STEPS.has(p.app) || STARTERS.includes(p.app) || isDeskCard(p)) ? { wait: true } : {}),
      ...(safeControls(p.controls, p.app).length ? { controls: safeControls(p.controls, p.app) } : {}),
      ...(p.sockets === true && (p.app === 'made' || Object.hasOwn(CONTROLS, p.app)) ? { sockets: true } : {}),
      ...dressOf(p),
      ...(isEdge(p.edge) ? { edge: p.edge, ...(isEdgeColour(p.edgeColour) ? { edgeColour: p.edgeColour } : {}) } : {}),
      ...(!TITLED.has(p.app) && cleanName(p.name) ? { name: cleanName(p.name) } : {}),
      ...(p.off === true ? { off: true } : {}),
      ...(p.app === 'made' && p.keeps === true ? { keeps: true } : {}),
      ...(p.app !== 'folder' && isFrozen(p.frozen) ? { frozen: Math.round(p.frozen) } : {}),
      ...(p.collapsed === true
        ? { collapsed: true }
        : p.collapsed === 'brief' && BRIEF_H[p.app]
          ? { collapsed: 'brief' }
          : p.collapsed === 'aside' && PICTURES.has(p.app)
            ? { collapsed: 'aside' }
            : {}),
      ...(ID.test(String(p.folder ?? '')) ? { folder: String(p.folder) } : {}),
      ...(p.app === 'folder'
        ? {
            ...(ID.test(String(p.board ?? '')) ? { board: String(p.board) } : p.open === true ? { open: true } : {}),
            ...(WAY.test(String(p.view ?? '')) ? { view: String(p.view) } : {}),
            ...(Array.isArray(p.faces)
              ? {
                  faces: p.faces
                    .map(String)
                    .filter((f) => FACE.test(f))
                    .slice(0, MAX_FACES),
                }
              : {}),
            ...(safeFront(p.front) ? { front: safeFront(p.front) } : {}),
            ...(safeNames(p.names).length ? { names: safeNames(p.names) } : {}),
            ...(ID.test(String(p.around ?? '')) ? { around: String(p.around) } : {}),
          }
        : {}),
      ...(p.empty === true && !(p.app === 'note' && p.piece)
        ? {
            empty: true,
            ...(typeof p.hint === 'string' && p.hint.trim() ? { hint: p.hint.trim().slice(0, MAX_HINT) } : {}),
          }
        : {}),
      // A card that holds one note keeps which note (a pieces id).
      ...(['note', 'file', 'sample'].includes(p.app) && /^[A-Za-z0-9]{4,64}$/.test(p.piece ?? '')
        ? { piece: String(p.piece) }
        : {}),
      // …and the note's last known title, so a list of cards can name them before each one loads.
      ...([
        'note',
        'ai',
        'paint',
        'made',
        'chain',
        'loop',
        'folder',
        'pd',
        'part',
        'records',
        'file',
        'item',
        'items',
        'sample',
        'shot',
        'style',
        'flyer',
        'apppage',
        'entry',
        'thought',
      ].includes(p.app) &&
      typeof p.title === 'string' &&
      p.title.trim()
        ? { title: p.title.trim().slice(0, 300) }
        : {}),
      ...openedOf(p, FILE_ICONS),
      ...(p.app === 'file' && Object.hasOwn(FILE_ICONS, String(p.file ?? '')) ? { file: String(p.file) } : {}),
      ...(p.app === 'filter' && /^[a-z]{1,20}$/.test(p.filter?.kind ?? '')
        ? { filter: { kind: String(p.filter.kind), amount: num(p.filter.amount, 0.5, 0, 1) } }
        : {}),
      ...(p.app === 'camera' && keptFraming(p.framing) ? { framing: keptFraming(p.framing) } : {}),
    }));
  const first = new Set();
  panes = panes.filter((p) => !first.has(p.id) && first.add(p.id)); // an id is one card's
  panes = tidy({ panes, deck: [], cables: [] }).panes; // no card in a folder that's gone, and no empty folder
  const ids = new Set(panes.map((p) => p.id));
  const deck = [...new Set((Array.isArray(d.deck) ? d.deck : []).map(String))].filter((id) => ids.has(id));
  for (const p of panes) if (!deck.includes(p.id)) deck.push(p.id);
  // A cord needs both its panes, and each pair of ports holds one. Which ports a pane has is the desk's to know.
  const byId = new Map(panes.map((p) => [p.id, p])),
    joins = new Set(panes.filter((p) => ['paint', 'places'].includes(p.app)).map((p) => p.id));
  const cables = [],
    seen = new Set(),
    nests = new Set(panes.filter((p) => p.app === 'folder' && p.board).map((p) => p.id));
  const there = (x) => typeof x === 'string' && (ids.has(x) || (WAY.test(x) && nests.has(x.split('.')[0]))); // in a board card, as far as this board can tell
  for (const c of Array.isArray(d.cables) ? d.cables : []) {
    if (
      !c ||
      cables.length >= cordsOf({ most }) ||
      c.from === c.to ||
      !there(c.from) ||
      !there(c.to) ||
      !PORT.test(String(c.out)) ||
      !PORT.test(String(c.in))
    )
      continue;
    if (!mayJoin(byId.get(c.from), byId.get(c.to))) continue; // what they do on the desk goes nowhere else, whatever a page sends
    const cord = { from: c.from, out: String(c.out), to: c.to, in: String(c.in) },
      key = Object.values(cord).join(' ');
    if (!seen.has(key)) {
      seen.add(key);
      cables.push({ ...cord, ...cordNotes({ ...c, in: joins.has(c.to) || c.to.includes('.') ? cord.in : '' }) });
    }
  }
  const has = (c) => panes.find((p) => p.id === c.to)?.controls?.some((x) => x.name === c.in),
    sound = cables.filter((c) => !CONTROL.test(c.in) || has(c));
  dropControls({ panes, cables: sound });
  return {
    v: LAYOUT_VERSION,
    ...dressOf(d),
    ...(d.inside === true ? { inside: true } : {}),
    ...(most > USUAL ? { most } : {}),
    camera: {
      x: num(cam.x, 0, -1e7, 1e7),
      y: num(cam.y, 0, -1e7, 1e7),
      scale: num(cam.scale, 1, MIN_SCALE, MAX_SCALE),
    },
    panes,
    deck,
    cables: sound,
  };
}
