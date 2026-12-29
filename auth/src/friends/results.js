// What a card came to, for friends to look at (shows.js): the last answer of a Semantic or API call card, the picture or clip on a Picture or Video card, and the file on a File card.
//   - Only that. Never what was asked, of whom, at which address, with what key, what it cost, or what a file is called.
//   - Words go by the rules of a note's (notes.js): no address inside Hetu, and no line with an id or an address of their owner's.
//   - A picture, video or sound is made anew with nothing else in its file (cards/bare.js, bare-media.js). One that can't be read that way doesn't go.
//   - In a show a new result goes out as soon as it's there. On a board that stays shared it waits until its owner presses Update, since they may not be there to see it.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { readAt } from '../../desk/cards/api-rules.js';
import { endOf, kindOf } from '../../desk/cards/file-ends.js';
import { onlyFile } from '../../desk/cards/file-kinds.js';
import { bare } from '../cards/bare.js';
import { bareMedia } from '../cards/bare-media.js';
import { makeFiles } from './files.js';
import { MAX_TEXT } from './filter.js';
import { NO_FILE, isResult } from './kinds.js';

const MB = 1 << 20,
  MOST = 32 * MB,
  MOST_PICTURE = 16 * MB, // cleaning one takes a second copy
  MOST_TEXT = 5 * MB;
/** All the files of one show. */
export const MOST_FILES = 64 * MB;
const NO_ROOM = 'It’s too large to show live beside the others.';
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 16);
const NONE = { key: '', out: null, file: null },
  no = (key, why) => ({ ...NONE, key, no: why });

/** dir: where the cleaned files are kept (files.js). ai, shots, calls: () => agents/ai.js, cards/shots.js, cards/api-calls.js, or null. readNote(email, id) as in notes.js. readFile(email, id, most): the bytes of a file in a note, or null. within(email, text): words as friends may read them. */
export function makeResults({
  dir = '',
  ai = () => null,
  shots = () => null,
  calls = () => null,
  readNote = async () => null,
  readFile = async () => null,
  within = (e, text) => text,
}) {
  const files = makeFiles({ dir });
  const words = (key, text, as) => {
    const cut = text.length > MAX_TEXT;
    return {
      ...NONE,
      key,
      out: {
        text: cut ? text.slice(0, text.lastIndexOf('\n', MAX_TEXT) + 1 || MAX_TEXT) : text,
        as,
        ...(cut ? { cut } : {}),
      },
    };
  };
  /** kind: 'picture', 'video' or 'audio'. get(): its bytes, to be changed. */
  async function media(e, key, kind, get) {
    const got = await files.of(`${e} ${kind} ${key}`, get, kind === 'picture' ? pictureOf : bareMedia);
    if (!got) return null;
    if (got.full) return no(key, 'Too much is shared with friends already. End another board that stays shared first.');
    if (got.no || (kind === 'audio') !== got.file.kind.startsWith('audio/')) return no(key, NO_FILE);
    // The name in the address is of this very file, so that a page asks again when it's another.
    return { key, out: { [{ picture: 'picture', video: 'video', audio: 'sound' }[kind]]: got.is }, file: got.file };
  }
  function pictureOf(b) {
    const bytes = bare(b);
    if (!bytes) return null;
    const type =
      bytes[0] === 0x89
        ? 'image/png'
        : bytes[0] === 0xff
          ? 'image/jpeg'
          : bytes.toString('latin1', 8, 12) === 'WEBP'
            ? 'image/webp'
            : '';
    return type ? { bytes, type } : null;
  }
  const mostOf = (kind) => (kind === 'picture' ? MOST_PICTURE : MOST),
    tooBig = (kind) => `It’s more than ${mostOf(kind) / MB} MB, so it can’t be shown live.`;
  /** A file on this server's disk: { path, size }. */
  const onDisk = (e, key, kind, f) =>
    !f
      ? NONE
      : f.size > mostOf(kind)
        ? no(key, tooBig(kind))
        : media(e, key, kind, () => fs.readFile(f.path).catch(() => null));

  const READ = {
    async ai(e, p) {
      const text = ai()?.answerOf(e, p.id) || '';
      return text ? words(sha(text), within(e, text), 'words') : NONE;
    },
    async api(e, p) {
      const r = calls()?.last(e, p);
      if (!r || r.status < 200 || r.status > 299 || !r.hands.text) return NONE;
      const { host = '' } = readAt(p.at),
        text = host ? r.hands.text.replaceAll(host, '(its address)') : r.hands.text;
      return words(sha(r.hands.text), within(e, text), 'plain');
    },
    async paint(e, p) {
      const id = ai()?.answerOf(e, p.id);
      return id ? onDisk(e, id, 'picture', ai().drawn(e, id)) : NONE;
    },
    async shot(e, p) {
      const id = shots()?.shownOn(e, p.id);
      return id ? onDisk(e, id, 'video', shots().file(e, id)) : NONE;
    },
    async file(e, p) {
      const note = p.piece && (await readNote(e, p.piece).catch(() => null));
      if (!note) return null;
      const f = note.binned ? null : onlyFile(note.body),
        id = /^\/desk\/files\/([0-9a-f]{16})\//.exec(f?.href || '')?.[1];
      if (!id) return NONE;
      const { name } = f,
        kind = kindOf(name);
      if (['image', 'video', 'audio'].includes(kind)) {
        const as = kind === 'image' ? 'picture' : kind;
        return (await media(e, id, as, () => readFile(e, id, mostOf(as)))) || no(id, tooBig(as));
      }
      if (!['text', 'table'].includes(kind)) return no(id, NO_FILE);
      const bytes = await files.inTurn(() => readFile(e, id, MOST_TEXT));
      if (!bytes) return no(id, 'It’s too large to show live, or can’t be read just now.');
      return words(
        id,
        within(e, bytes.toString('utf8').replaceAll('\0', '')),
        kind === 'table'
          ? endOf(name) === 'tsv'
            ? 'tsv'
            : 'csv'
          : ['md', 'txt'].includes(endOf(name))
            ? 'words'
            : 'plain',
      );
    },
  };
  /** What this card has now: { key, out, file, no }. key: changes when it does. out: what a friend's page is told. file: { name, path, size, kind }, on disk. no: why it can't be shown. Null when it can't be read just now. */
  const load = async (e, p) => (isResult(p.app) ? READ[p.app](e, p).catch(() => null) : null);

  // ---------- in a show ----------
  const has = (c) => isResult(c.kind);
  /** What friends' pages get: { card: what it shows, or null }. */
  const all = (s) =>
    Object.fromEntries(s.cards.filter(has).map((c) => [c.id, c.held ? null : (c.result?.out ?? null)]));
  /** The file of a card, for whoever has its page open. */
  const fileOf = (s, id) => {
    const c = s.cards.find((x) => x.id === id);
    return c && has(c) && !c.held ? c.result?.file || null : null;
  };
  /** Look for new ones, and send them. panes: the board's now. there(): whether it's still this show. read: File cards too, whose note is asked for over the network. */
  async function look(s, panes, there, { read = false } = {}) {
    for (const c of s.cards.filter((x) => has(x) && !x.held && !x.looking)) {
      const p = panes.find((x) => x.id === c.real);
      if (!p || (c.kind === 'file' && !read && p.piece === c.piecesNote)) continue;
      c.looking = true;
      try {
        const r = await load(s.email, p);
        c.piecesNote = p.piece;
        if (!r || r.key === c.result?.key || !there() || c.held || !s.cards.includes(c)) continue;
        const others = s.cards.reduce((n, x) => n + (x === c ? 0 : x.result?.file?.size || 0), 0);
        c.result = others + (r.file?.size || 0) > MOST_FILES ? no(r.key, NO_ROOM) : r;
        s.streams.send({ shown: { [c.id]: c.result.out } });
      } finally {
        c.looking = false;
      }
    }
  }
  /** The names of the files a show has, and once in a while deleting those that none has. */
  const filesOf = (s) => s.cards.flatMap((c) => c.result?.file?.name || []);
  return { load, all, fileOf, look, filesOf, sweep: files.sweep };
}
