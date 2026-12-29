// The docs for whoever makes cards, a person or an agent: one page for each subject, in ../desk/docs/. An agent reads them with
// desk_docs (made.js), a person in the desk's Docs window and beside the code editor (desk/settings/docs.js). The card guide
// (../desk/guide/) and the list of Hetu's own cards are pages here too, made from what the desk itself uses.
//
// They tell nothing that's only for the inside of Hetu, or for one person: how the server is built is in the README.md of each folder.
import fs from 'node:fs';
import { OPEN_KINDS } from '../../desk/basics/open-kinds.js';
import { HOWTOS } from '../../desk/cards/howto.js';
import { portsOf } from '../../desk/cords/patch.js';

const DESK = new URL('../../desk/', import.meta.url),
  read = (f) => fs.readFileSync(new URL(f, DESK), 'utf8');
/** The pages, in the order they're listed. */
const WRITTEN = [
  'luoshu',
  'fit',
  'start',
  'code',
  'kinds',
  'api',
  'sdk',
  'ports',
  'setting-off',
  'sliders',
  'code-field',
  'saving',
  'risks',
  'video',
  'pace',
  'quick',
  'live',
  'space',
  'charts',
  'posters',
  'mods',
  'looks',
  'sheets',
  'pictures',
  'files',
  'midi',
  'signals',
  'texts',
  'sound',
  'power',
  'services',
  'sources',
  'sealed',
  'errors',
  'artifacts',
  'tools',
  'boards',
  'links',
  'chats',
  'packages',
  'why',
];
const GUIDE = {
  look: ['guide.md', 'How a card looks', 'The design rules: laying a card out, and what to check before it’s done'],
  parts: ['parts.md', 'Parts, icons and colours', 'The ready-made parts a card is built from'],
};
/** What the desk calls a kind of card, where that isn't its own name. */
export const CALLED = {
  happen: 'Desk event',
  act: 'Desk action',
  camera: 'Webcam',
  media: 'Image or video',
  ai: 'Semantic',
  paint: 'Picture',
  shot: 'Video',
  style: 'Style',
  flyer: 'Invite page',
  apppage: 'App page',
  routine: 'Routine',
  arrival: 'Event trigger',
  spot: 'Look for',
  hook: 'Webhook',
  send: 'Send webhook',
  api: 'API call',
  job: 'Job',
  source: 'Source',
  ais: 'Connected AIs',
  ask: 'Ask me first',
  route: 'Switch',
  enter: 'In',
  leave: 'Out',
  midi: 'MIDI',
  pd: 'Pd patch',
  folder: 'Stack',
  homelight: 'Real light',
  site: 'Website',
  places: 'Picture boxes',
  osc: 'Oscillator',
  env: 'Envelope',
  tone: 'Sound filter',
};
/** Cards with no ports of their own to list: what's in them, or on them, decides. */
const OWN_PORTS = { pd: 'What its patch has', folder: 'Those of the cards in it' };

/** Every kind of card that can be plugged into something, with its ports as the desk has them. */
function cardsPage() {
  const list = (ports) => ports.map((p) => `\`${p.name}\` ${p.type}`).join(', ') || '–';
  const rows = Object.keys(HOWTOS)
    .map((app) => {
      const name = CALLED[app] || app[0].toUpperCase() + app.slice(1),
        { in: ins, out: outs } = portsOf({ app, piece: 'any' });
      if (OWN_PORTS[app]) return `| ${name} | ${OWN_PORTS[app]} | ${OWN_PORTS[app]} |`;
      return ins.length || outs.length ? `| ${name} | ${list(ins)} | ${list(outs)} |` : '';
    })
    .filter(Boolean);
  return `Each port's name, then its type. A cord joins two of the same type, so a custom card can take or give the ones that are \`text\`, \`number\`, \`trigger\`, \`video\`, \`touch\`, \`light\` or \`sound\`, and take \`midi\`, pictures (\`image\`) and files (\`file\`).

| Card | Takes in | Gives out |
| --- | --- | --- |
${rows.join('\n')}

- A Semantic card has one more inlet for each \`{{placeholder}}\` in its prompt, and a Switch has an outlet for each of its lines.
- The book on a card's bar says how to use it. An agent reads the same with \`card_howto\`.
- ${new Intl.ListFormat('en-GB').format(Object.keys(OPEN_KINDS).map((k) => k[0].toUpperCase() + k.slice(1)))} cards can be made one's own: "Make it yours…" in the card's menu keeps its place, settings and cords, and its code can change then. When someone wants more than such a card's settings do, suggest that.
- Only the owner can plug in an Item, Items, Source or Connected AIs card. An agent can’t.`;
}

/** Lines that were only broken to fit a file's width, put together again. Code, tables and lists keep theirs. */
export function unwrap(md) {
  const out = [];
  let code = false,
    open = false; // open: the last line goes on
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) {
      code = !code;
      out.push(line);
      open = false;
      continue;
    }
    if (code || !line.trim() || /^(#|\||>|---)/.test(line)) {
      out.push(line);
      open = false;
      continue;
    }
    if (open && !/^\s*([-*+]|\d+\.)\s/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
    else out.push(line);
    open = true;
  }
  return out.join('\n');
}

const EXAMPLE = /^```(html|jsx) (\{.*\})\n([\s\S]*?)^```$/gm;
/** The cards in a page that can be made as they are: { name, about, inlets, outlets, hosts, width, height, code }. */
const examplesIn = (text) => [...text.matchAll(EXAMPLE)].map(([, , about, code]) => ({ ...JSON.parse(about), code }));

const written = (id) => {
  const [, about, text] = /^<!-- (\{.*\}) -->\n([\s\S]*)$/.exec(read(`docs/${id}.md`));
  return { id, ...JSON.parse(about), text: unwrap(text).trim() };
};
const guided = (id) => {
  const [file, title, about] = GUIDE[id];
  return { id, title, about, text: unwrap(read(`guide/${file}`).replace(/^# .*\n+/, '')).trim() };
};
export const PAGES = [
  ...WRITTEN.slice(0, 8).map(written),
  guided('look'),
  guided('parts'),
  {
    id: 'cards',
    title: 'Cards to plug into',
    about: 'The inlets and outlets of every kind of card Hetu has',
    text: cardsPage(),
  },
  ...WRITTEN.slice(8).map(written),
].map((p) => ({ ...p, examples: examplesIn(p.text) }));

/** A page's parts, one for each heading. */
const partsOf = (p) =>
  p.text
    .split(/^(?=## )/m)
    .map((text) => ({ page: p.id, title: p.title, heading: /^## (.*)/.exec(text)?.[1] || '', text: text.trim() }));
const PARTS = PAGES.flatMap(partsOf);
const plain = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[’]/g, "'");
const MOST = 5,
  LONG = 3000; // parts in one answer, and characters of each
/** The parts that have all of these words, the ones with a word in a heading first. */
export function find(words) {
  const all = plain(String(words ?? '').slice(0, 200))
    .split(/[^\p{L}\p{N}_.]+/u)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!all.length) return [];
  return PARTS.map((part) => {
    const head = plain(`${part.title} ${part.heading}`),
      text = plain(part.text);
    return {
      part,
      score: all.every((w) => head.includes(w) || text.includes(w))
        ? 1 + all.filter((w) => head.includes(w)).length * 10 + Math.min(9, text.split(all[0]).length - 1)
        : 0,
    };
  })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.part);
}

const listed = () => PAGES.map(({ id, title, about }) => ({ page: id, title, about }));
/** desk_docs: { page } one page, { find } the parts with those words, or neither: the list. Answers { problem } when there's no such page. */
export function docsFor({ page, find: words } = {}) {
  if (page !== undefined && page !== '') {
    const want = plain(page).trim(),
      p = PAGES.find((x) => x.id === want) || PAGES.find((x) => plain(x.title) === want);
    return p
      ? { page: p.id, title: p.title, text: p.text }
      : { problem: `There’s no page "${String(page).slice(0, 40)}". The pages: ${PAGES.map((x) => x.id).join(', ')}.` };
  }
  if (words !== undefined && words !== '') {
    const got = find(words);
    return got.length
      ? {
          found: got
            .slice(0, MOST)
            .map((x) => ({ ...x, text: x.text.length > LONG ? `${x.text.slice(0, LONG)}…` : x.text })),
          ...(got.length > MOST
            ? { more: `${got.length - MOST} more parts have these words. Add a word, or read a page.` }
            : {}),
        }
      : { found: [], pages: listed(), next: 'Nothing has all of these words. Try fewer, or read a page.' };
  }
  return {
    pages: listed(),
    next: 'Read one with page, or look for words with find. [[A title]] in a text names another page.',
  };
}
