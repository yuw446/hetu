// What an agent may see of someone's boards and notes, for the tools that hand it a picture or a file (board-pictures.js, given-files.js). One place, so that both
// refuse the same.
import { notesOf } from '../../desk/cards/open-rules.js';
import { unread, UNREAD } from '../boards/unread.js';
import { closedTo } from './xray.js';

/** Said to an agent in place of what it asked for. */
export class No extends Error {}

/** talkFiles: the way to the notes and their files. chat, closed: what's said of a file from a card's chat, and of a card that stays on the desk. */
export function makeOnBoards({ desk, made, talkFiles, chat, closed: shutWords }) {
  const low = (email) => String(email).toLowerCase();
  const paneOf = (email, id) => {
    for (const b of desk.look(low(email))) {
      const p = b.layout.panes.find((x) => x.id === id);
      if (p) return { b, p };
    }
    return null;
  };
  /** Throws when an agent may not see what's asked for. Answers the card, if it was asked for by one. */
  function allowed(email, { card, note }) {
    const shut = unread(desk, email),
      closed = closedTo(desk, made, email);
    if (card) {
      const at = paneOf(email, card);
      if (!at) throw new No('There’s no card by that id on the boards. board_get has them.');
      if (desk.isLocked(email, at.b.id)) throw new No(desk.shutTo(email, at.b.id));
      if (shut.cards.has(card)) throw new No(UNREAD);
      if (closed(at.p)) throw new No(shutWords);
      note = at.p.piece;
      card = at.p;
    }
    if (note && shut.notes.has(note)) throw new No(UNREAD);
    for (const b of note ? desk.look(low(email)) : [])
      for (const p of b.layout.panes)
        if (p.piece === note && (desk.isLocked(email, b.id) || closed(p))) throw new No(shutWords);
    return card || null;
  }
  async function textOf(email, note) {
    const r = await talkFiles.from(email, `notes/${note}`);
    if (r?.status === 404) return null;
    const got = r?.ok ? (await r.json().catch(() => null))?.note : null;
    if (!got) throw new No('The notes can’t be reached just now. Try again in a moment.');
    return got.body ?? got.content ?? '';
  }
  /** A file can be named in more than one note. If one of them is private, so is the file. One from a chat is for card_chat to show. */
  async function onlyOpen(email, file) {
    if (talkFiles.inChat(file)) throw new No(chat);
    const names = async (note) => (await textOf(email, note))?.includes(`/desk/files/${file}`),
      notes = unread(desk, email).notes,
      closed = closedTo(desk, made, email),
      others = new Set();
    for (const note of notes) if (await names(note)) throw new No(UNREAD);
    // A note on a card that's closed for another reason, or on a board that's shut to agents.
    for (const b of desk.look(low(email)))
      for (const p of b.layout.panes)
        if (closed(p) || desk.isLocked(email, b.id)) for (const n of notesOf(p)) if (!notes.has(n)) others.add(n);
    for (const note of others) if (await names(note)) throw new No(shutWords);
  }
  return { paneOf, allowed, textOf, onlyOpen };
}
