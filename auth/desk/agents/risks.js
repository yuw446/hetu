// What a card may do that you'd want to know of: Hetu's one list of risks, each with its symbol, word and sentence, and what every kind of card does of them.
// Hetu works them out itself, from the card and every cord away from it. Nothing a card's maker says takes one away. No page in here, only the rules: the desk
// draws them (cards/risk-marks.js), and an agent gets the same (src/agents/risks.js).
//
// They tell, and they never let anything through. Two rules read them: what a user may set off (src/agents/step-kinds.js), and what a friend's step may
// lead to (src/friends/doing.js). Both can only add a no or a question to what every other rule says, so a mistake in here can miss one of those and opens nothing.
//
// Every kind of card has an entry below: what it does itself, what happens when something goes into it, what of yours it holds, or why it has none.
// test/agents/risks.test.js fails for one that's missing, and one Hetu doesn't know is `unknown`, which counts as all of them.
import { soundRole } from '../sound/synth-rules.js';
import { blanksOf, DOES, readAt } from '../cards/api-rules.js';
import { ahead, feeders, workers } from './uses.js';

/** The hardest to take back first. They're always shown in this order. A colour is one of the set (cards/dress.js) and only helps to find a kind again: its symbol and word tell it,
 *  and none of them stands for safe or for worse. */
export const RISKS = {
  deletes: { icon: 'trash', colour: 'red', word: 'Deletes', says: 'Removes something for good.' },
  money: { icon: 'wallet', colour: 'green', word: 'Money', says: 'Can cost you money, or use up a plan.' },
  access: {
    icon: 'key',
    colour: 'orange',
    word: 'Access',
    says: 'Lets somebody in, or uses a key, until you take it back.',
  },
  sends: { icon: 'send', colour: 'blue', word: 'Sends', says: 'Puts something where other people or services get it.' },
  devices: { icon: 'lamp', colour: 'gold', word: 'Devices', says: 'Switches something real, like a lamp.' },
  computer: { icon: 'laptop', colour: 'violet', word: 'Computer', says: 'Runs something on one of your computers.' },
  personal: {
    icon: 'eye',
    colour: 'pink',
    word: 'Personal',
    says: 'Sees or hears what’s yours: mail, notes, camera, mic.',
  },
  internet: {
    icon: 'globe',
    colour: 'teal',
    word: 'Internet',
    says: 'Brings in words from outside, which can mislead an AI.',
  },
  changes: { icon: 'pencil', colour: 'brown', word: 'Changes', says: 'Adds to or changes something you keep.' },
  unknown: {
    icon: 'question',
    colour: 'grey',
    word: 'Not known',
    says: 'Hetu can’t tell, so it counts as all of these.',
  },
};
const ORDER = Object.keys(RISKS);
/** These kinds in the list's order, each once. */
export const inOrder = (kinds) => ORDER.filter((k) => kinds.includes(k));

const none = (why) => ({ none: why }),
  yours = { holds: true },
  /** An AI on one of their computers may still use up their plan with its maker. */
  runs = (p, what) =>
    p.who === 'client'
      ? { money: 'An AI on your computer may use up a plan.', computer: `${what} on your computer.` }
      : { money: `${what}. What’s plugged in goes to it.` };
/**
 * By kind of card. does: { kind: why }, what it does itself. takes: the same, for when something goes into it. holds: something of yours is in it, which
 * goes on by its cords. A function looks at the card itself, as it runs (board-ai.js).
 */
export const BY_KIND = {
  camera: { does: { personal: 'Your camera, once you start it.' } },
  screen: { does: { personal: 'Your screen, once you share it.' } },
  mic: { does: { personal: 'Your microphone, once you start it.' } },
  listen: { does: { personal: 'Your microphone, once you start it.' } },
  gmail: { does: { sends: 'Can send a mail.', personal: 'Reads the mails you choose.' } },
  homelight: { does: { devices: 'Your real lights, once you press play.' } },
  lights: { does: { devices: 'Can drive your real lamps.' } },
  browser: { does: { sends: 'What you type there goes to the site.', internet: 'Shows the site you open.' } },
  site: { does: { access: 'Whoever has the address can open it.' } },
  flyer: { does: { access: 'Whoever has the address can open it.' } },
  send: { does: { sends: 'Text goes to the address it was given.' } },
  hook: {
    does: {
      access: 'Whoever has the address can start it.',
      internet: 'What’s sent to its address comes in here.',
    },
  },
  key: { does: { access: 'Lets the cards plugged into it use your key.' } },
  ai: (p) => ({ does: runs(p, 'Runs an AI') }),
  paint: (p) => ({ does: runs(p, 'Makes a picture with an AI') }),
  shot: { does: { money: 'Makes a clip with an AI. What’s plugged in goes to it.' } },
  style: { does: { money: 'Can have an AI describe its pictures.' } },
  job: {
    does: {
      money: 'An AI on your computer may use up a plan.',
      computer: 'Gives an agent work on your computer.',
    },
  },
  route: (p) =>
    p.by && p.by !== 'words' ? { does: runs(p, 'Asks an AI') } : none('it goes by the words that come in'),
  repo: { does: { money: 'Can have an AI name the parts.', internet: 'Reads a repo on GitHub.' } },
  api: (p) => {
    const host = readAt(p.at).host || 'The service',
      changes = DOES[p.does]?.changes;
    return {
      does: {
        ...(p.does === 'DELETE' && { deletes: `Can delete something at ${host}.` }),
        ...((p.keyed || CHARGES.has(host)) && {
          money: `It goes on your account at ${host}, which can charge for it.`,
        }),
        ...(((p.does && p.does !== 'GET') || blanksOf(p).length) && { sends: `What’s filled in goes to ${host}.` }),
        internet: `Brings in what ${host} answers.`,
        ...(changes && p.does !== 'DELETE' && { changes: `Can change something at ${host}.` }),
      },
    };
  },
  source: (p) => ({
    does: {
      ...(p.from === 'search' && {
        money: 'Each search costs a little.',
        sends: 'Its words go to Brave, a search company.',
      }),
      internet: 'Reads something outside Hetu.',
    },
  }),
  apppage: {
    ...yours,
    does: { personal: 'Reads a page in an app you connected.', internet: 'Others may have written in that page.' },
  },
  routine: { does: { computer: 'Your press starts Claude Code on your computer, on your plan.' } },
  note: { ...yours, takes: { changes: 'Can put text into a note.' } },
  records: {
    ...yours,
    takes: { deletes: 'Can delete rows.', changes: 'Can add and change rows.' },
  },
  notes: yours,
  file: yours,
  feedback: { ...yours, does: { internet: 'Shows what other people wrote.' } },
  item: yours,
  items: yours,
  entry: yours,
  tasks: yours,
  inventory: yours,
  thoughts: yours,
  thought: yours,
  invites: yours,
  system: yours,
  part: yours,
  hetu: yours,
  invento: yours,
  garden: yours,
  erb: yours,
  todo: yours,
  pieces: yours,
  media: yours,
  arrival: yours, // it gives out what came in to one of their apps
  guide: none('Hetu’s own words'),
  terms: none('Hetu’s own words'),
  step: none('it only says how agents work'),
  told: none('it only says what a board’s agent is told'),
  places: none('it only says where things go'),
  usage: none('it shows numbers of their own runs'),
  ais: none('it shows which AIs are connected, and lets nobody in by itself'),
  pd: none('a patch makes sound here, and reaches no address'),
  act: none('it moves around on the desk'),
  happen: none('it tells that something happened on the desk'),
  chain: none('the cards on the board it runs have their own'),
  folder: none('the cards in it have their own'),
  loop: none('it only counts rounds, and the cards in it have their own'),
  enter: none('it hands on what comes in'),
  leave: none('it hands on what goes out'),
  capture: none('its pictures stay in the browser'),
  filter: none('it changes a picture that’s plugged in'),
  mouse: none('where the pointer is on the desk'),
  slider: none('a number'),
  wave: none('a number'),
  range: none('a number'),
  midi: none('notes that are played'),
  piano: none('sound'),
  osc: none('sound'),
  env: none('sound'),
  tone: none('sound'),
  scope: none('it draws what’s plugged in'),
  spectrum: none('it draws what’s plugged in'),
  volume: none('sound'),
  pads: none('sound'),
  sample: none('sound'),
  ask: none('it waits for a press'),
  spot: none('it looks at a picture in the browser itself'),
  button: none('a press'),
  timer: none('the time'),
};
/** Hosts that charge for what's asked of them, on the owner's key. */
const CHARGES = new Set(['api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com', 'openrouter.ai']);
const some = (list) =>
  list.length > 2 ? `${list.slice(0, 2).join(', ')} and ${list.length - 2} more` : list.join(' and ');
/** A custom card. hosts: the sites its code may ask, or null when that isn't known. Its code is sealed, so what it can reach is all there is to say. */
function made(p, hosts) {
  if (!hosts) return { does: { unknown: 'Hetu doesn’t know yet which sites it asks.' } };
  const does = {},
    pays = hosts.filter((h) => CHARGES.has(h));
  if (pays.length) does.money = `${some(pays)} can charge for it.`;
  if (hosts.length) {
    does.sends = `Asks ${some(hosts)}, which gets what it sends.`;
    does.internet = `Shows what ${some(hosts)} answers.`;
  }
  if (soundRole(p) === 'mic') does.personal = 'Your microphone, once you start it.';
  return { does };
}
const NOT_KNOWN = { does: { unknown: 'Hetu doesn’t know this kind of card.' } };
/** The entry of one card. facts.hosts(pane): the sites a custom card may ask, or null. facts.asRun(pane, board): the card with its board's AI on it. */
function entryOf(y, facts) {
  const its = plainEntry(y, facts);
  return y.pane.opened ? { ...its, holds: true } : its; // with a file of theirs open in it (cards/opening.js)
}
function plainEntry({ pane, board }, facts) {
  if (pane.app === 'made') return made(pane, facts.hosts(pane));
  const x = Object.hasOwn(BY_KIND, pane.app) ? BY_KIND[pane.app] : NOT_KNOWN;
  return typeof x === 'function' ? x(facts.asRun?.(pane, board) ?? pane) : x;
}
const listOf = (whys, by) => Object.entries(whys || {}).map(([kind, why]) => ({ kind, by, why }));
/** The cards that do a card's work: itself, those in a stack, or those of a board that's used as a card. */
const doers = (boards, { board, pane }) => {
  const at = pane.app === 'folder' && pane.board ? boards.find((b) => b.id === pane.board) : null;
  return at
    ? at.layout.panes.map((p) => ({ pane: p, board: at }))
    : workers(board.layout, pane.id).map((p) => ({ pane: p, board }));
};
const sorted = (all) => all.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
const whole = (boards, id) =>
  boards.flatMap((b) => b.layout.panes.map((pane) => ({ board: b, pane }))).find((x) => x.pane.id === id);

/** What a card does itself, or the cards in a stack: [{ kind, by (the card), why }]. Nothing about where its cords lead. */
export const risksOfPane = (boards, board, pane, facts) =>
  sorted(doers(boards, { board, pane }).flatMap((y) => listOf(entryOf(y, facts).does, y.pane.id)));
export function risksOn(boards, id, facts) {
  const x = whole(boards, id);
  return x ? risksOfPane(boards, x.board, x.pane, facts) : [];
}
/** The same with everything it can get to, on any of these boards (nest.js: joined): what each card there does, and what happens when something goes into it.
 *  fed: something goes into the card itself too. waits(pane): a card that does nothing yet with what gets to it, so it and what comes after are left out. */
export function risksAhead(boards, id, facts, { fed = false, waits = () => false } = {}) {
  const x = whole(boards, id);
  if (!x) return [];
  const own = doers(boards, x).filter((y) => !waits(y.pane)),
    mine = new Set(fed ? [] : own.map((y) => y.pane.id)),
    all = new Map([...own, ...own.flatMap((y) => ahead(boards, y.pane.id, '', waits))].map((y) => [y.pane.id, y]));
  return sorted(
    [...all.values()].flatMap((y) => {
      const its = entryOf(y, facts);
      return [...listOf(its.does, y.pane.id), ...(mine.has(y.pane.id) ? [] : listOf(its.takes, y.pane.id))];
    }),
  );
}
/** What's worse together than apart, in words, or ''. It looks at what feeds the card too: what's yours comes from there. */
export function mixOf(boards, id, facts) {
  const x = whole(boards, id);
  if (!x) return '';
  const on = risksAhead(boards, id, facts).map((r) => r.kind),
    before = doers(boards, x)
      .flatMap((y) => [y, ...feeders(boards, y.pane.id)])
      .map((y) => entryOf(y, facts)),
    fed = before.flatMap((its) => Object.keys(its.does || {}));
  if (
    !on.includes('sends') ||
    !(on.includes('personal') || fed.includes('personal') || before.some((its) => its.holds))
  )
    return '';
  return on.includes('internet') || fed.includes('internet')
    ? 'It gets what’s yours, reads strangers’ words and can send things out.'
    : 'It gets what’s yours and can send it out.';
}
/** Kinds with each card that brings them, for telling: [{ kind, by: [{ card, why }] }], in the list's order. */
export const byKind = (risks) =>
  inOrder(risks.map((r) => r.kind)).map((kind) => ({
    kind,
    by: risks.filter((r) => r.kind === kind).map((r) => ({ card: r.by, why: r.why })),
  }));
/** What says that nothing was found, where something is asked: the place is never left empty, since that would read as a promise. */
export const NONE = 'Hetu found none of its listed risks here.';
