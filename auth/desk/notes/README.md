# Notes

Notes as cards, the words in them that link, and the files they hold. File names count from `auth/`.

- Notes: with `PIECES_URL` and `PIECES_DESK_TOKEN` set (see `../../../selfhost/settings.js`), owners get a Notes pane in the + panel
  and can pin a note to a board as a card (`desk/notes/notes.js`). `/desk/api/notes…` passes each call on to the pieces
  service with who is asking; the pieces service checks it's Fran. Everyone else sees no Notes.
  A note is written in the shape it's read in (`desk/notes/writer.js`, over Tiptap, which `libs/writer` builds into
  `desk/writer/engine.js.gz`) and stays Markdown: `desk/notes/markdown.js` reads it, for looking and for writing, and
  `desk/notes/markdown-out.js` writes it, leaving every block nobody touched exactly as it was. JSON, very long notes, and a
  browser where the box doesn't arrive get the plain Markdown box.
  A new note opens to write in, with the caret in its text. Its name, tags and other options stay closed behind the last button on its bar, except for a note in the bin.
  A tick in the card at rest is saved where it is, without the editor (`tickHere` in `desk/notes/notes.js`), so nothing scrolls. When only ticks
  changed, they change in place too. `stay` in `desk.js` holds the board where it is while a card is drawn again on a phone, for Safari.
  Ticks are saved one after another. Until one is in the note, `ticks` holds it, and whatever draws the card draws it too (`withTicks`). The editor
  opens, and a new card of the same note reads it, only once they're all in. The browser asks before the page closes on any that aren't.
  In play mode, and under X-ray, a note on a board is only read (`desk/notes/note-held.js`): a press on its text does nothing, so no keyboard comes up on a
  tablet. Links, files, ticks and saving what a cord brings in work as ever. Enter and a dropped file say why they do nothing.
  To write in one all the same there's a pencil on its bar in play mode (`desk/notes/note-pen.js`), and in its menu. It shows while the card is pointed at, or once the
  note was tapped, and keeps its place meanwhile. It opens that one note, with the caret where the text was last pressed, and the note is only read again as soon as
  they're done: the pencil again, or a press elsewhere. Nothing of it is saved. With locked controls and under X-ray there's none.
  A note kept by date shows each dated heading as a block of its own (`desk/notes/entries.js`: two headings or more of one level that start with a
  date, like "December 24, evening: a printed shell"). The button over the first puts the newest on top. That's only how the card
  shows it: the pieces service keeps the choice beside the note (`entries`), and the text, its versions and what goes out by its
  cords stay as written. Headings without a date keep their place, and the editor has the note as it's written.
- A code block has a button that copies it (`desk/notes/code-copy.js`), while a note is read, in play mode and while it's written. It sits in the `<pre>` beside the
  `<code>`, so the block stays one node, and is no part of the text. JSON that was written on one line is copied as it's shown, laid out.
  Code in the AIs' words in a chat and in an AI card's answer has it too (`renderWithCopy`).
- Drafts (`desk/notes/drafts.js`): every pause in typing is saved as a version, so a list of versions alone is hundreds long. "Keep draft" marks the version a
  note is at, or an older one that's being read, with a number and a line on why. That's kept beside the version (`draft` and `why`, `POST …/draft`), adds none, and can be
  taken off. The list folds what was saved between two drafts into one row (`desk/notes/draft-rules.js`). A row opens the old text to read, with what changed
  since word by word, and only "Go back to this" changes the note, as a new version. Only the desk keeps a draft: agents see them (`pieces_history`), and have no tool for it.
  A board that's only on a computer has no versions, so none of this.
- The quick view of a link (`desk/notes/quick-look.js`): with the mouse resting on it for a moment, a small box beside it shows what it leads to. A note's text; a
  card as it looks now if it's on the open board, as it was frozen if it's frozen, and else, or for a stack, where it is on its board; a board from above (`desk/boards/map.js`); an item
  with its photo; the words of anything else. It opens whole and never grows. It's for the words and links in notes, the cards and boards named in a chat (`data-quick="card:ID"` or `"board:ID"`) and any address of a
  card or a board here (`lookAt` in `desk/cards/own-apps.js`). A finger holds one whose press leaves the page. A sensitive card, or a note that such a card shows, is
  only named, since it's to be seen in its own place. A link to another site has none: Hetu would have to ask that site for it.
- Links that open a page (`desk/notes/links-out.js`): Hetu can ask first, beside the link, and names the site. "Confirm links" in Settings, Board, under Notes, says
  when: External (as it starts: whatever isn't under Hetu's own domain, by `homeOf` and `isOwn` in `desk/cards/leaving-rules.js`, which published websites go by too),
  All or None. It's one choice for all of a person's notes, kept as `noteLinks` (`src/boards/note-links.js`), and only `http` and `https` are asked about. A link that opens a card or a
  thing beside its word leaves nothing, so it never asks. In the writing box ⌘ or Ctrl and a press goes the same way (`note-link` in `desk/notes/writer.js`). It's a help
  against going somewhere by mistake, not a guard. Links in chats, AI answers and a friend's page of a live show open as before.
- Words in notes (`desk/notes/words.js`, the rules it shares in `desk/notes/words-rules.js`, `src/cards/words.js`): names the graph knows from Invento, erb
  and the garden get a faint line in a note that's read. A press opens the thing beside its word, with what mentions it, or
  offers the choices when several things go by that name. In a note that's written the browser paints the marks over the
  text (the CSS Custom Highlight API), so nothing is added to it, and they can't be pressed there.
  - The names, and what counts as one, are the graph's (`src/custom/names.js`). Both files have the same finder, and a test
    compares them: the longest name wins, two hanzi match inside text, other names need six letters and whole words, and
    an item is also found by its name up to the first comma or bracket. The desk asks for the names once a minute
    (`GET /api/words` there), and for one thing when it's opened (`GET /api/thing`). Owners only.
  - A word linked by hand, with the Link button or `[[`, is an ordinary Markdown link to the thing's own address, so it
    means that one thing and still works outside Hetu. `[[Title]]` stays what it was.
  - A `[[link]]` to a note tells which version of that note it was made at, and whether the note reads differently since: with a mouse when
    it rests on the link, and in the box a press opens. Nothing is added to the text for it. The pieces service finds the first version of
    the note that has had the link ever since, and what the other note's version was then (`GET /desk/api/notes/<id>/link`). So links made
    before this work too, and several to one title in a note count as one. The lock keeps a link on that version, which is written
    `[[Title@v3]]`; it opens the old text. Items, thoughts, herbs and formulas have no versions here, and a word marked by its name alone was never linked,
    so there nothing is said.
  - A word can also be linked to a card on any board, custom cards first in the list. The link is the card's address, `https://<this Hetu>/?card=<id>`, which
    opens its board at the card. For a custom card the version is that of its code (`GET /desk/api/made/<id>/link`), the old one shows as
    the lines that changed and can be opened in the code editor, and the lock adds `&v=3`. Other cards have no versions of their own.
  - Pinned to a board, an item becomes an item card, a note a note card, and anything else an Entry card (`entry`), which
    keeps only which thing it is (`of`, its id in the graph). It has no sockets, and stays out of board files.
- Agents write in notes too. Over the MCP it's `pieces_edit_note`, for a part, and `pieces_write_note`, for the whole text (`pieces/README.md`). In a Work chat
  Claude Code suggests it, and it waits for Apply (`desk/agents/chats.md`). Each is a version marked as Claude's. An open board shows the new text at once
  (`freshNote` in `desk/notes/notes.js`, told by `notes` in the live stream, `src/agents/live.js`). A note that's being written in is left alone: its next save
  says "Changed elsewhere", with "Keep mine" and "Show theirs".
- Friends may write in a note during a live show, once its owner ticks that. Its versions then say who, and the line at the card's foot has Go back and Changes (`desk/friends/README.md`, "Notes, and writing in them").
- Files in notes: pictures, video, sound and anything else, pasted, dropped, or picked with the bar's picture button (on a
  phone that offers the camera). `desk/notes/note-files.js` draws them and sends new ones in parts of 4 MB; `src/cards/files.js` passes
  the parts and the files through without holding them; the pieces service keeps them (`pieces/README.md`, "Files"). In the
  Markdown a picture is `![name](/desk/files/<id>/<name>#1600x900)` and anything else the same without the `!`. Every answer
  about a file is sandboxed, only well-known pictures, videos and sounds are shown, and all the rest, PDFs and SVGs too, is
  a download. nginx takes bodies over 64 KB at `/desk/api/files/uploads/` only (`deploy/nginx-hetu.conf`). A picture or
  video is as wide as the note, in a frame when it's narrower or tall, and never drawn larger than it is. A press on a picture shows it
  over the whole window (`large`), with the note's others a step away by arrow, key or swipe. Before an AI or
  an agent is given a picture from here, take its EXIF out: it can say where it was taken. No files on the open board.
  - An agent adds files with `note_add_files` (`src/cards/note-doors.js`): it gives each file's name and size, and gets
    `/desk/api/files/uploads/given/<48 hex digits>` for each, to send the file to with PUT, in parts of 4 MB (`?at=<bytes so far>`).
    The address is a secret, for that one file and half an hour. It only takes the file in, and stops when the agent is paused or cut
    off, when its person signs out, or when Hetu restarts. The last part's answer is the line of Markdown, which the agent writes with
    `pieces_edit_note`, so a note on a sensitive card stays closed to it. The limits are the pieces service's own, and agents add at
    most 500 MB in 24 hours in all, counted since Hetu last started.
