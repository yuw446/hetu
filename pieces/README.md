# Hetu's pieces

Pieces are the things Fran makes: notes now, and later images, files, links and small web apps. Every version is
kept whole, and a piece moved to the bin stays there 30 days before it's gone for good. The design is the Claude Doc
"Pieces and containers on Hetu"; this is its stage 2, notes only.

Fran adds and edits notes on Hetu's desk: the Notes pane (in the + panel) lists and finds them and starts new ones,
and "Put on board" pins one as a card, so a board can hold the notes for one subject next to its apps. Claude reads
and writes the same notes through Hetu's connector (`pieces_search`, `pieces_get`, `pieces_write_note`,
`pieces_history`, `pieces_get_version`, `pieces_restore_version`, `pieces_name_version`, `pieces_move_to_bin`,
`pieces_take_from_bin`), and Hetu's graph links notes to Invento items, garden thoughts and erb entries by tags and
`[[titles]]`. Every save, theirs or Claude's, is a version with who made it.

It uses the small kit in `kit/` for the graph's doors and its Claude tool server.

## How it fits

- `src/store.js`: pieces and their versions in SQLite (`/data/pieces.db`). A note is Markdown whose first line is
  its title.
- `src/order.js`: a note that collects texts can have the newest on top (`newest` in its meta). Turning it round moves the text
  itself, as a new version. The note's versions say which texts were saved in one go, so one with several paragraphs stays
  whole; the rest moves block by block, a heading with what's under it. A heading over all of it stays on top.
  A note with dated entries, like a journal, isn't moved: `entries` on the piece only says which the desk shows on top, with no new version.
- `src/tools.js`: the Claude tools. Every save is a new version marked as Claude's; nothing deletes for good.
- `src/seal.js`: signs every version (a copy of `auth/src/boards/seal.js`; see "The signed history" in `auth/desk/boards/keeping.md`). The key is
  `/data/backups/history-key.pem`, which the nightly backup leaves out. `GET /desk/notes/<id>/check` says whether a note's versions are as signed.
- `src/server.js`: listens on `127.0.0.1:8797` only. `GET /export/graph` (for the graph's links) and `POST /mcp`
  (Claude's tools, passed through the graph as `PIECES_OWNER`), each with its own token and only from this server.
  `/desk/notes…` is the desk's door: Hetu's sign-in server passes Fran's edits on with `DESK_TOKEN` and their address.
  `PUT /desk/held` `{ ids, locked }` says which notes are closed on the desk: Claude's tools can't read, find or change those in `ids`, and `GET /export/graph` leaves them out.
  Those in `locked` they read and don't change.
  A save names the version it was made on, and one made on an older version is refused (409) with the note as it is
  now. `GET /desk/notes/<id>/link?to=<id>&title=` says at which version of another note a `[[link]]` was made, and with `?card=<id>` since when it links to a card. nginx never sends anything here.

## Tests

```bash
npm install && npm test
```

**Files** in notes (`src/files.js`): each is kept once, in `/data/files` under the SHA-256 of what's in it, and comes in
parts through `/data/files-coming`. A file stays as long as any version of any note points at it, notes in the bin too, and
goes for good a week after nothing does. `POST /desk/files/held` says which files a card's chat on the desk has (`hold`, `drop`, `only`): those stay without a note, and go at once when
their message does, unless a note names them. An upload nobody finishes goes after a day. The limits are in `.env`: 200 MB a file
and 5 GB in all unless you change them, and 10 GB of the disk always stays free. `src/measure.js` reads a picture's
or video's size from its head, for the line in the note.
