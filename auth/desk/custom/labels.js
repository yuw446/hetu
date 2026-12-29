// What a board's cards ask for: the labels in Access (access.js), worked out from the cards themselves and never from anything their maker says.
// No page in here, only the rules, so that what offers a board from someone else can use the same ones.
//
// Every kind of card, every type of socket and every service has an entry: a label, or a reason why it has none. test/labels.test.js fails for one that's missing.

import { soundRole } from '../sound/synth-rules.js';

/** The labels: [icon, name, what it means]. out: something can leave this device by it, or it costs money. Those come first. */
export const LABELS = {
  leak: {
    icon: 'shield',
    out: true,
    name: 'Can’t be sealed here',
    says: 'This code gets something of yours, and this browser can’t stop it from sending it out. Chrome or Edge on a computer can.',
  },
  asks: {
    icon: 'globe',
    out: true,
    name: 'Asks a web service',
    says: 'What fills it goes there. It asks you before the first time.',
  },
  site: { icon: 'globe', out: true, name: 'Asks a site', says: 'It asks you before the first time.' },
  ai: {
    icon: 'spark',
    out: true,
    name: 'Sends to an AI',
    says: 'What’s plugged into it goes there. It can cost money.',
  },
  gmail: { icon: 'mail', out: true, name: 'Uses your Gmail', says: 'It reads the mails you choose, and can send one.' },
  key: {
    icon: 'key',
    out: true,
    name: 'Uses an API key',
    says: 'The cards plugged into it can send things to that service, on your account.',
  },
  send: {
    icon: 'send',
    out: true,
    name: 'Sends text out',
    says: 'To the address it’s given. It asks before it first sends.',
  },
  page: { icon: 'link', out: true, name: 'Has a public page', says: 'Whoever has the address can open it.' },
  hook: { icon: 'link', out: true, name: 'Has a web address', says: 'Whoever has the address can start it.' },
  web: { icon: 'globe', out: true, name: 'Opens websites', says: 'At the address you type.' },
  seek: {
    icon: 'search',
    out: true,
    name: 'Searches the web',
    says: 'A search company gets the words. It asks you before the first time.',
  },
  camera: { icon: 'camera', name: 'Camera', says: 'Off until you start it.', gets: 'your camera' },
  mic: { icon: 'mic', name: 'Microphone', says: 'Off until you start it.', gets: 'your microphone' },
  screen: { icon: 'screen', name: 'Screen', says: 'You choose what it sees each time.', gets: 'your screen' },
  midi: { icon: 'keys', name: 'MIDI instruments', says: 'Off until you start it.' },
  computer: {
    icon: 'laptop',
    name: 'Your computer',
    says: 'A model or a program on it answers, through the Hetu app.',
  },
  light: { icon: 'bulb', name: 'A real light', says: 'Off until you press play.' },
  yours: {
    icon: 'note',
    name: 'Something of yours',
    says: 'What it holds goes on to the cards it’s plugged into.',
    gets: 'something of yours',
  },
  code: { icon: 'code', name: 'Has code', says: 'It runs sealed off from the rest of Hetu.' },
};
const none = (why) => ({ none: why });
/** By kind of card. A function looks at the card itself. */
export const BY_KIND = {
  camera: 'camera',
  mic: 'mic',
  screen: 'screen',
  midi: 'midi',
  homelight: 'light',
  browser: 'web',
  site: 'page',
  send: 'send',
  api: (p) => (p.keyed ? ['asks', 'key'] : 'asks'),
  hook: 'hook',
  key: 'key',
  gmail: 'gmail',
  apppage: 'yours',
  routine: () => ['ai', 'computer'],
  flyer: 'page',
  made: 'code',
  listen: 'mic',
  ai: (p) => (p.who === 'client' ? ['ai', 'computer'] : 'ai'),
  paint: (p) => (['client', 'lent'].includes(p.who) ? ['ai', 'computer'] : 'ai'),
  shot: 'ai',
  job: () => ['ai', 'computer'],
  style: 'ai',
  places: none('it only says where things go, and its words are yours'),
  route: (p) => (p.by && p.by !== 'words' ? 'ai' : none('it goes by the words that come in')),
  source: (p) => ({ web: 'site', search: 'seek' })[p.from] || 'yours', // a public page is nobody's secret, and its site sees that Hetu asks
  note: 'yours',
  notes: 'yours',
  records: 'yours',
  file: 'yours',
  repo: 'yours',
  feedback: 'yours',
  item: 'yours',
  items: 'yours',
  entry: 'yours',
  tasks: 'yours',
  inventory: 'yours',
  thoughts: 'yours',
  thought: 'yours',
  invites: 'yours',
  system: 'yours',
  guide: 'yours',
  terms: 'yours',
  step: none('it only says how agents work, on the one board that’s for it'),
  told: none('it only says what a board’s agent is told, on the one board that’s for it'),
  part: 'yours',
  hetu: 'yours',
  invento: 'yours',
  garden: 'yours',
  erb: 'yours',
  todo: 'yours',
  pieces: 'yours',
  media: 'yours',
  arrival: 'yours', // it gives out what came in to one of their apps
  usage: none('it shows numbers of their own runs, and starts nothing'),
  ais: none('it shows which AIs are connected, and lets nobody in by itself'),
  pd: none('a patch makes sound here, and reaches no address'),
  act: none('it moves around on the desk, and changes no card'),
  chain: none('the cards on the board it runs have their own labels'),
  loop: none('it only counts rounds'),
  enter: none('it hands on what comes in'),
  leave: none('it hands on what goes out'),
  folder: none('the cards in it have their own labels'),
  capture: none('its pictures stay in the browser'),
  filter: none('it changes a picture that’s plugged in'),
  lights: none('it draws a room'),
  happen: none('it tells that something happened on the desk'),
  mouse: none('it gives where the pointer is on the desk'),
  slider: none('a number'),
  wave: none('a number'),
  range: none('a number'),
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
/** By type of socket on a custom card: what plugging something in there can hand to its code, or what a card with it can use. */
export const BY_PORT = {
  text: none('what brings the words has its own label'),
  number: none('a level'),
  trigger: none('a moment'),
  video: none('the camera or screen that’s plugged in has its own label'),
  midi: none('notes that are played'),
  image: none('the pictures come from a card with its own label'),
  touch: none('drawn things that meet'),
  light: none('drawn light'),
  power: none('drawn power'),
  file: none('the files come from a card with its own label'),
  sound: (p) => (soundRole(p) === 'mic' ? 'mic' : none('the microphone that’s plugged in has its own label')), // one that only gives sound out starts the microphone itself (made-sound.js)
};
const list = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x : []);
/** The keys of one card's labels. */
export function keysOf(p) {
  const of = (all, k, or) => {
    const x = Object.hasOwn(all, k) ? all[k] : or;
    return list(typeof x === 'function' ? x(p) : x);
  };
  const types = p.app === 'made' ? [...(p.ports?.in || []), ...(p.ports?.out || [])].map((x) => x.type) : [];
  const file = p.opened ? ['yours'] : []; // it's open with one, and gives it out (cards/opening.js)
  return [...new Set([...of(BY_KIND, p.app, 'yours'), ...types.flatMap((t) => of(BY_PORT, t, 'yours')), ...file])];
}

/**
 * The labels of these cards: [{ key, icon, out, name, says, cards: [ids] }], those by which something can leave first.
 * hosts(pane): the sites a custom card's code may ask. feeds(pane): the cards that reach one, however far. sealed: whether this browser can seal a custom card.
 */
export function labelsOf(panes, { hosts = () => [], feeds = () => [], sealed = true } = {}) {
  const found = new Map(),
    add = (key, card, more = {}) => {
      const at = more.host ? `${key} ${more.host}` : more.says ? `${key} ${more.says}` : key,
        x = found.get(at) || { key, ...LABELS[key], ...more, cards: [] };
      if (!x.cards.includes(card)) x.cards.push(card);
      found.set(at, x);
    };
  for (const p of panes) {
    for (const k of keysOf(p)) add(k, p.id);
    if (p.app !== 'made') continue;
    for (const host of hosts(p)) add('site', p.id, { host, name: `Asks ${host}` });
    if (sealed) continue;
    const gets = [
      ...new Set(
        feeds(p)
          .flatMap(keysOf)
          .concat(p.opened ? ['yours'] : [])
          .map((k) => LABELS[k].gets)
          .filter(Boolean),
      ),
    ];
    if (keysOf(p).includes('mic') && !gets.includes(LABELS.mic.gets)) gets.push('how loud your microphone is');
    if (gets.length)
      add('leak', p.id, {
        gets: gets.length > 1 ? `${gets.slice(0, -1).join(', ')} and ${gets.at(-1)}` : gets[0],
        says: `This code gets ${gets.length > 1 ? `${gets.slice(0, -1).join(', ')} and ${gets.at(-1)}` : gets[0]}, and this browser can’t stop it from sending it out. Chrome or Edge on a computer can.`,
      });
  }
  const order = Object.keys(LABELS);
  return [...found.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}
