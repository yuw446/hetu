// Which card a file opens in. Like the default apps of a computer: each type of file has a card it opens in, which Settings can change (settings/openers.js),
// and "Open with" in a card's menu changes one file (opening.js). The File card opens everything, so it's what's left when nothing else fits.
//
// The file is kept once, in the note its File card had. A card it's open in keeps which: opened { piece, file, title }, so going back loses nothing.
import { opensAll, opensAt } from '../cords/port-opens.js';
import { endOf, kindOf } from './file-ends.js';

export const SHORT = 60; // seconds of a sound that a Sample card uses
/** The types, each with its name in Settings, and Hetu's own card for it besides the File card. first: a file opens there when nothing else was chosen. */
export const TYPES = {
  sound: { name: 'Sounds up to a minute', app: 'sample', first: true },
  long: { name: 'Longer sounds', app: 'sample' },
  pd: { name: 'Pd patches', app: 'pd', first: true },
  text: { name: 'Text and Markdown', app: 'note', first: true },
  code: { name: 'Code and data' },
  font: { name: 'Fonts' },
  image: { name: 'Pictures' },
  drawing: { name: 'Drawings (SVG)' },
  video: { name: 'Videos' },
  pdf: { name: 'PDFs' },
  table: { name: 'Tables' },
  model: { name: '3D models' },
};
const FONTS = ['ttf', 'otf', 'woff', 'woff2'],
  WORDS = ['txt', 'md'];
/** Hetu's own cards a file can be open in. */
export const OPENERS = { file: 'File card', note: 'Note', sample: 'Sample', pd: 'Pd patch' };

/** The type of a file, by its name. seconds: how long a sound is, when that's known. One of no type above goes by its ending: 'x-blend'. */
export function typeFor(name, seconds = 0) {
  const end = endOf(name),
    kind = kindOf(name);
  if (end === 'pd') return 'pd';
  if (FONTS.includes(end)) return 'font';
  if (kind === 'audio') return seconds > SHORT ? 'long' : 'sound';
  if (kind === 'text') return WORDS.includes(end) ? 'text' : 'code';
  return kind === 'other' ? `x-${end}` : kind;
}
/** What a type is called in a sentence. */
export const typeName = (type) => TYPES[type]?.name ?? `.${type.slice(2)} files`;

/** The cards that can open a file: ['file', 'note', 'made:a1…']. made: the person's custom cards, [{ id, ports }]. */
export function openersOf(name, made = []) {
  const own = TYPES[typeFor(name)]?.app,
    end = endOf(name);
  return ['file', ...(own ? [own] : []), ...made.filter((m) => opensAt(m.ports, end)).map((m) => `made:${m.id}`)];
}
/** The one it opens in when it's let go on a board. chosen: { by: { type: opener } }, from Settings. */
export function openerFor(name, { seconds = 0, chosen = null, made = [] } = {}) {
  const type = typeFor(name, seconds),
    can = openersOf(name, made),
    picked = chosen?.by?.[type];
  return picked && can.includes(picked) ? picked : TYPES[type]?.first ? TYPES[type].app : 'file';
}
/** The types a custom card opens, for Settings. */
export const typesOf = (m) => [...new Set(opensAll(m.ports).map((end) => typeFor(`x.${end}`)))];
/** Custom cards that open files of a type nobody chose a card for yet, and weren't turned down: { m, types }. A sound has two types, and they go together. */
export const asking = (made, chosen) =>
  made
    .filter((m) => !chosen?.no?.includes(m.id))
    .map((m) => ({ m, types: typesOf(m).filter((t) => !chosen?.by?.[t] && !TYPES[t]?.app) }))
    .filter((x) => x.types.length);

const NOTE = /^[A-Za-z0-9]{4,64}$/;
export const HOLDS = ['note', 'sample', 'pd', 'made']; // the kinds of card a file can be open in, besides the File card
/** What a card keeps of the file it's open with, made safe (boards/layout.js). kinds: the kinds of file there are. */
export function openedOf(p, kinds) {
  if (p.app === 'file') return NOTE.test(p.asNote ?? '') ? { asNote: String(p.asNote) } : {};
  const o = p.opened;
  if (!HOLDS.includes(p.app) || !o || !NOTE.test(o.piece ?? '') || typeof o.title !== 'string') return {};
  if (!Object.hasOwn(kinds, String(o.file)) || !o.title.trim()) return {};
  return { opened: { piece: String(o.piece), file: String(o.file), title: o.title.trim().slice(0, 300) } };
}
/** A page from before v85 doesn't know that a card is open with a file, nor the cords from that file. */
export function keepOpened(sent, stored, same) {
  const had = new Map((stored.panes || []).filter((p) => p.opened || p.asNote).map((p) => [p.id, p]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const now = new Map(sent.panes.map((p) => [p?.id, p])),
    stays = (id) => {
      const was = had.get(id),
        p = now.get(id);
      return !!was && p?.app === was.app && p.piece === was.piece && p.made === was.made && !p.shape;
    },
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => {
      if (!stays(p?.id)) return p;
      const { opened, asNote } = had.get(p.id);
      return { ...p, ...(opened ? { opened } : {}), ...(asNote ? { asNote } : {}) };
    }),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) =>
          c.out === 'file' &&
          stays(c.from) &&
          had.get(c.from).opened &&
          now.has(c.to) &&
          !cables.some((x) => x && same(x, c)),
      ),
    ],
  };
}
/** All notes a card stands on: its own, the one that keeps the file it's open with, and the one its file's text was open in. What closes, locks or counts a card's note goes by these. */
export const notesOf = (p) => [p?.piece, p?.opened?.piece, p?.asNote].filter(Boolean);
/** Whether a card gives what's in a file of someone's: a File card, or one a file is open in. */
export const holdsFile = (p) => p?.app === 'file' || !!p?.opened;
