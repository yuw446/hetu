// Notes for the boards that live on this computer alone (mine.js). There's no pieces service here, so its store is used directly, with every version kept
// as there. The app carries ../../pieces/src for this. The rest of Hetu asks for notes by an address (src/routes/api/notes.js): here nothing goes out for it.
import fs from 'node:fs';
import path from 'node:path';
import { deskNotes } from '../../pieces/src/desk-notes.js';
import { joinNote, openStore } from '../../pieces/src/store.js';

const NOWHERE = 'http://notes.invalid'; // the start of an address that is never asked for

/** folder: where notes.db goes. owner: whose they are. now: the time. Answers what Hetu takes in place of the service: pieces and fetchImpl, readNote, and the notes of a file. */
export function makeNotes({ folder, owner, now = Date.now }) {
  const at = path.join(folder, 'notes.db');
  fs.closeSync(fs.openSync(at, 'a', 0o600)); // for this person alone, before there's anything in it
  const store = openStore(at, { now }),
    door = deskNotes(store, owner, 'You');
  const answer = ({ status, body }) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  /** In place of fetch, for notes and nothing else. */
  async function fetchImpl(address, { method = 'GET', body } = {}) {
    const url = new URL(String(address));
    if (url.origin !== NOWHERE) throw new Error('nothing is fetched here');
    if (url.pathname.startsWith('/desk/files')) {
      if (body instanceof ReadableStream) for await (const _ of body); // what was sent is let go, so whoever sends it isn't left waiting
      return answer({ status: 400, body: { error: 'Notes on this computer can’t hold files yet.' } });
    }
    return answer(await door(method, url.pathname, url.searchParams, async () => JSON.parse(String(body || 'null'))));
  }
  return {
    pieces: { url: NOWHERE, token: '-' },
    fetchImpl,
    /** What a Semantic card reads of one, or null. */
    async readNote(email, id) {
      const r = email === owner && (await door('GET', `/desk/notes/${id}`, new URLSearchParams()));
      return r && r.status === 200 ? r.body.note : null;
    },
    /** One out of a file. Answers its new id. */
    add: ({ title, body, tags, entries }) => {
      const { id } = store.createNote(owner, { text: joinNote(title, body), tags, by: 'You', note: 'From a file' });
      if (entries) store.showEntries(owner, id, entries === 'newest');
      return id;
    },
    /** Take back ones that were just added, when the rest of the file couldn't come in. */
    drop(ids) {
      for (const id of ids) store.toBin(owner, id);
    },
    /** What's in the bin for 30 days goes for good. */
    tidy: () => store.purge(),
    close: () => store.db.close(),
  };
}
