# Hetu’s own kinds of card

Files, web pages, rows, items, tasks, the garden, lights, sources, and the cards about Hetu itself. Other kinds are with their subject: notes, sound, video, cords, agents, repos and custom. File names count from `auth/`.

- File cards (`desk/cards/file.js`): one file each, shown by what fits its kind. Drop files anywhere on the board, or pick File under +.
  - The file is kept as in a note, and the card stands for a note that holds only that file: a file no note points at is deleted
    after a week. So versions, the bin and the backup are the notes', and taking the card off the board keeps the file. A note
    with nothing but a file in it can be turned into a File card from its menu.
  - `desk/cards/file-kinds.js` says what is what: 3D models (GLB, glTF, STL, OBJ, PLY, 3MF), PDF, tables (CSV, TSV), text and code are
    fetched whole once the card is in view, up to 50, 50, 5 and 2 MB. HTML shows as code, and an SVG as a picture (an `<img>`, so nothing in it runs). Pictures, video and sound are the
    browser's own. HEIC photos only show in Safari. Anything else is a download.
  - What a card gives out goes by its file (`desk/cords/file-ports.js`): words from a PDF, a table or text; a picture and video from an image; video, a picture
    and sound from a video; sound from a recording. A 3D model gives a picture and video of how it's turned: its sealed page sends each
    new view. Every file also gives itself, by a File socket, last. That goes into a custom card's `file` inlet (`docs/files.md`), whose code gets the bytes from the desk
    (`v.file` in `desk/custom/made-asking.js`): only of a file that's plugged into it at that moment, and up to 50 MB. What
    goes out is always what the card itself shows and plays (`desk/cards/file-gives.js`), so a video goes on
    along its cord while it plays there, and nothing plays by a cord alone. The card's own sound is off while a card further on plays it. When a new version is of another kind,
    the cords that no longer fit go (`setAnywhere` in `desk/cards/dropping.js`). An agent can't plug a File card in without a yes, whatever its file.
  - The card a file opens in goes by its type, as with a computer's default apps (`desk/cards/open-rules.js` has the types and the rules, `opening.js` does it). A short sound
    opens in a Sample, a Pd patch in a Pd card, text in a note, and all else in the File card. "Open with" in a card's menu changes one file, "Always for…" its type, and Settings,
    Files, lists all types (`desk/settings/openers-page.js`, kept by `src/boards/openers.js`).
    - The file stays in the note its File card had. The card it's open in keeps `opened: { piece, file, title }`, gives the file out by a File socket too, and changes in its place, with the
      cords that still fit. What's written in the note becomes the file's next version on the way back to the File card.
    - A custom card says what it opens by `opens` on a File inlet (`docs/files.md`). It gets no file by itself before the owner pressed Allow in Settings or "Always for…".
    - Such a card counts as a File card for what an agent may do (`holdsFile`): it can't plug one in without a yes, and what a custom card makes of the file stays on the desk.
      What closes or locks a note goes by all notes a card stands on (`notesOf`).
    - The file is something that reaches the card (`hersIn` in `desk/agents/uses.js`): a question for a site or a key names it, and a yes that didn't show it is refused.
    - A file no AI may read isn't opened as a note, since until the board is saved nothing would close that note. The desk doesn't offer it, and the server refuses to make one (`of` in `src/routes/api/notes.js`).
  - A file let go on a card with sockets lands above it and is plugged into the first free one that fits (`wayIn`). If none does, the desk says so. On a stack it goes in the stack.
  - Some cards take a dropped file themselves: Notes, chats, Picture, Video and Style, and by `takeDrop` in `desk/shared/take-drop.js` Sample, Image or video, Pd patch, the
    inventory's One item and Add an item, and a File card's content version history. A new card with a file button calls `takeDrop` too. It draws the line round the card and takes what fits.
    What doesn't fit is the board's, as is what's over the most it takes (`files-left`).
  - A custom card's page gets what's dragged over it, not the desk. `desk/custom/dropped.js` there puts it in the card's file field. A card without one says so, and lets the drag
    through to the board (`desk/custom/dropping-in.js`), so the browser gives the desk the files and a card's code can never hand it any.
  - PDFs and 3D models are read by PDF.js and three.js, in a sealed page (`src/cards/viewers.js`) that gets the bytes over a channel and
    may load its one script and nothing more. `libs/viewers` builds both, with pinned versions, and sets what a file may ask for:
    how much it unpacks to, how many points, parts, pages and pixels. Several of those checks sit inside three.js's loaders, put there by
    `build.mjs`, so that they see what the loader sees. A page that stops answering is taken away, together with the other sealed
    cards that don't answer, since they may share a process; those open again. A file that didn't finish opening last time waits for a press. Look for new holes in the two libraries at each release (`npm audit` there).
  - Content version history, in the card's bar, lists the note's versions. "Replace with a new version" saves the new file as the next one, so the
    older files stay (and count towards the room files may take) and any of them can come back. Share hands the file to another app
    by the device's own list of apps (`navigator.share`), and shows only where the browser says it takes that kind of file.
  - Open in a program (`src/cards/opened.js`): a .blend, PNG, JPEG or STL opens in Blender, Preview or a slicer on the owner's own Mac, where the
    Hetu app is and the program is switched on. Until then the button is grey and says what to do (`file-program.js`; `missing` in `opened.js`
    finds out why), and the card asks again when the pointer comes back to it. Only a press on the card starts it, and the Mac asks first. What is saved there comes back in
    parts as the note's next version, for a day, 50 saves or 1 GB at most, or until someone ends it on the card or at the Mac. Of the saves from one
    such time the last 10 stay, and those with a name; the version that was opened always does (`run` in `pieces/src/store.js`).
    The computer's token gets that one file, once, within 4 minutes, and adds versions to that one note. The rules that protect the Mac are
    held there (`client-go/open.go`, `programs.go`), since Hetu itself could be broken into. nginx needs a place for
    them (`deploy/nginx-hetu.conf`).
  - Render (`desk/cards/file-render.js`, `src/cards/rendered.js`), in the same panel: Blender on the owner's Mac makes one picture of a .blend, after a yes
    there. The picture becomes a note with one file, and the first page of the desk that sees it done puts a File card for it beside the .blend. The next
    render of that .blend is the next version of the same note, unless somebody changed it. A file can attack Blender, so only a file is rendered that its
    owner picked on a card (`desk_own_files`), or that came back from Blender after such a one was opened there. No tool, chain or timer asks for one. A
    private card's file isn't rendered, since the new note wouldn't be private. What the Mac holds to is in `client-go/still.go`.
  - The words in a PDF, table or text file go out as Text. The page reads them, and `src/cards/filed.js` keeps them for chains, which run
    on the server. They count as words from outside (`textFrom` in `desk/agents/uses.js`), whoever dropped the file, and as the owner's own data
    (`src/cards/private.js`): only the owner plugs a File card in, and what its words reach is closed to agents. A chain uses them only while
    the note still holds the file they were read from.
  - Not on the open board or in the copy on a computer, and an agent can't add one. In a board file it goes as an empty File card.
- Browser cards show a web page on the board. It's the page itself in a frame
  (`desk/cards/page.js`, `src/cards/pages.js`), for everyone who signs in, on the sites that let others show them. The rest open in a tab, or as the next point says.
  - The frame sits in a small page of Hetu's own (`/desk/page`), whose policy names that one site, so nothing in it can lead back to
    Hetu. No address that the sign-in cookie goes to may be shown there. The site gets no referrer (YouTube gets Hetu's address, or it won't play).
  - An address opens by itself only on a device where someone opened that very address in that card. One from an agent, a file or
    another device is shown whole, and waits for a press. It has no inlet, because an address can carry data out.
  - To say why a page would stay empty, the server asks its site once with HEAD, without the query, by the rules of `sends.js` for
    strangers' addresses, and reads only whether it may be framed. Nothing is kept or logged.
  - A link to another site can't open in the frame. The card says where it leads (`desk/cards/page-leads.js`) and offers that site's first page, since the browser tells it the site only. Links that open a tab work.
    A page out of sight isn't drawn, and one in a folded card neither.
- A page of the owner's own is a Website card (`desk/cards/website.js`), not a Browser card: a browser shows no one what's pressed in another site's page. See Websites in [Chains](../agents/chains.md).
- A page whose site refuses frames can open in the browser of the owner's own computer (`src/cards/browsers.js`, `src/cards/client-browser.js`, `desk/cards/browser.js`,
  the Hetu client's `browser.go`), for owners only. The browser never runs on this server, which only passes on pictures of the page and what's pressed.
  - It's off until switched on at that computer, which also asks each time or until midnight. It has none of the owner's sign-ins, and can't reach the home network.
  - In travel mode (`src/system/travel.js`) no one there is asked: the owner's device signs for each opening (`desk/settings/travel-key.js`), and the computer checks that. A page opened this way can't be let to agents, and closes when another device takes it.
  - Only the page of the desk that opened it sees it. Another device says so, and shows it after a press.
  - No tool of the MCP opens it or types in it, and none sees it but `web_page_read`, once they let it (below). The board keeps the address typed last. What's typed into a page is passed on, and never kept or logged; the
    trail notes that a browser opened, closed or was taken over by another device, and on which computer, but not where it went.
  - Pictures go out one way (server-sent events), and a slow line gets the newest, not all of them. Presses go up in batches, to
    stay under nginx's limit. One page is open at a time, and one nobody looks at closes by itself after 10 minutes.
    Signing out, being cut off and "Stop everything" close it at once.
  - A page's lists and questions come up over its picture (`desk/cards/browser-asks.js`, `src/cards/asked.js`), under the site's name. A press counts once they were there
    for 0.6 seconds. What they say goes to that card only, and isn't kept or logged. Downloads and choosing files stay off, and the card says so.
  - Take gives the page's words and picture, as they are at the press, to the card's two outlets (`desk/cards/browser-take.js`, `src/cards/browser-taken.js`). Only their own press does it: no trigger, chain or agent.
    The words are kept in memory for a day at most, and go with the card, their sign-in and Stop everything. They count as text from outside and as theirs alone, so agents get neither them nor what cards
    further on make of them.
  - The eye lets agents read the page (`desk/cards/browser-let.js`, `src/cards/browser-reads.js`, `src/agents/page-reads.js`): a press on a switch that names the site, kept in memory. It ends after an
    hour, at another origin, when the page closes or another device takes it, and with the sign-in. The computer has a switch of its own for it, off at first, keeps the same yes, and decides what's in
    the answer: only what's in view, nothing typed in fields, no frames, and nothing while a password field is on the page. Each reading is in the trail with the agent and the site, and that agent
    then counts as one that read a stranger's words (`src/agents/app-after.js`), in connected apps too. The yes is on the list of what's allowed. A card that's private or on a locked board stays shut.
  - ⌘C or Ctrl+C copies what's marked in the page (`desk/cards/browser-hands.js`): only then, to the page of the desk that asked, and never from a password field. The right button is the
    page's, so the card's own menu opens from its title bar there. Where the mouse rests is sent, not each move.
  - On a tablet the keyboard comes up only where the page has a field, or with the keyboard button.
- More inputs: a Screen card shares a window or a screen, and an Image or video card plays a file from the device (chosen
  again after a reload, since it isn't uploaded). Mic, Mouse, Slider and Wave cards (`desk/cards/numbers.js`; the code of Slider, Wave, Range and Filter is open, `desk/basics/README.md`) give out numbers from
  0 to 1 (a Slider between its own Min and Max), which move a filter's slider through its second inlet, and a Wave's speed through its own: 0 to 1 there is the slider's scale,
  30 seconds to a quarter of one, each step the same ratio. The wave goes on from where it is, so a new speed never makes it jump. Its Invert
  button gives 1 minus the number. So does a Range card, for any number, which also fits it between a Min and a Max (`desk/cards/number-rules.js`).
  Those two can be any number, and it travels as it is. The inlet decides what it takes: 0 to 1, unless it's a Range card's, a Scope's or a custom card's with `from` and `to`,
  and `desk/cords/number-ends.js` keeps what arrives inside that, in one place, so a light or a filter never gets more. The desk says so when a cord can bring more than that.
  A Range card reads 0 to 1, or the scale of the card before it when that one goes outside. A Mic's sound also plugs into Capture, for recordings.
- Records (`desk/cards/records.js`, `src/cards/records.js`, and the rules both use in `desk/cards/rows.js`): a card with rows and columns (text or a tick),
  for apps made of cards and for any list. The rows are in `auth.db`, so in the nightly backup, and never in a board or its versions.
  - A page sends only what it changed, this value in this row, and the server makes each change by itself. So two open pages can't
    lose each other's changes. When both change the same value, the later one is told what it is now and chooses. Other pages
    show a change within about four seconds.
  - Offline, or when Hetu doesn't answer, changes wait on the page, which says so, and are sent again until they arrive.
  - Its Rows outlet gives a custom card all rows as JSON, `[{ "id": "…", "Name": "Rice", "Done": false }]`, and Table gives a note or a
    Semantic card a Markdown table. Its inlet takes changes as text: `{ "log": [{ "n": "…", "put": { "id": "rice", "Done": true } }, { "n": "…",
"drop": "rice" }] }`. A cord carries only the latest text, and sometimes twice. So a sender keeps its last changes in the log, each with an
    `n` of its own, and the server makes each `n` once (it remembers the last 5,000). They're only taken in while the board is open on a page.
  - What comes in stops there: what goes out is what it holds. So a cord may lead back into it (`passing` in `desk/cords/patch.js`), though not into
    any other card, and it sets nothing off. It takes at most 60 texts a minute from cords, so two cards that answer each other can't run away.
  - 1,000 rows, 12 columns, 2,000 characters a value, and 180,000 characters in all, so that a cord always carries the whole of it.
  - Newest first turns the rows round on the card, and is kept with them on the server. The outlets keep the order rows were added in.
  - Before new code from an agent may change a card's rows, a copy of them is kept: the last 3, for a month, so a few more new versions push an older copy out. "Name and columns" on the
    card puts one back, and how the rows were until then becomes a copy too (`snap` and `putBack` in `src/cards/records.js`).
  - A deleted row and a deleted column are kept for a month. A closed card keeps its rows for as long as it's among its board's closed cards, and comes back from there with them.
  - The rows of a card that can't come back (its board was deleted, or it was deleted from the closed cards) stay a month too. An empty Records card says
    only that there are some, "Rows of deleted tables…", and lists them when that's pressed, from all of that person's boards (`src/cards/leftover.js`).
    Of a sensitive one it tells just the number of rows; taking it asks for the check, and the mark goes along. One that a private card's words
    went into tells no words either, and the card that takes it stays as closed to agents as it was.
  - Signed in only. Each person's rows are their own. An agent can place the card and plug it in, but no tool reads the rows; a custom card that's
    given them can keep or pass them on, and an agent can read that.
- Items from Invento (`desk/cards/items.js`, `src/cards/items.js`, and the rules both use in `desk/cards/items-rules.js`): one item with its photo, or a list. The +
  menu and the menu of an Invento card open a window to choose them in, by box, tag, name and hand.
  - A board keeps only which items: a card's item, or a list's box, tags and picks. A list that follows (`follow`) takes in whatever fits its
    box and tags later, but for what was left out by hand (`skips`). What the items are comes from the graph service (`GET /api/items` there, with
    `ADMIN_TOKEN`), which reads Invento again when its copy is a minute old, and only while such a card is open or a chain needs it.
  - The last answer is kept in `auth.db`, so cards still show something when Invento is down, and say from when it is. An item that's deleted in
    Invento stays on its card, greyed, for as long as the card is on a board.
  - A photo isn't copied to Hetu. The page loads it from Invento's own address (`img-src` in the desk's policy), with the person's own sign-in there.
  - Owners only. They never go in a board's file, a custom card they reach counts as private like one that Records rows reach, and an
    agent can't plug them into a card, nor into a custom card by way of a card or board that has them. Reading them from an agent goes through Invento's own tools.
  - An agent may put an empty one on a board (`HERS` in `src/custom/made.js`), and an empty Tasks or Garden card. An item or list it names is left out: the card has a button to
    choose the item, or the list, and an empty item card counts as one with an item when an agent plugs cords in.
  - What goes out is text, for a note or a Semantic card. A scheduled run reads the items as they are then.
- Tasks from the to-do app (`desk/cards/tasks.js`, `desk/cards/tasks-store.js`, the views in `desk/cards/tasks-rules.js`, and `src/cards/tasks.js`): add, tick off, change and undo.
  - The tasks stay in the to-do app, which also sends the reminders. A card is one more device of it: it uses the same sync, where of two changes
    that cross the later one is kept. A change shows at once and waits in this browser (`hetu-desk:tasks:<email>`) until it's sent.
  - The way there: `/desk/api/tasks` here, `/api/tasks` in the graph service (with `ADMIN_TOKEN`), and `/export/sync` in the to-do app (with
    `TODO_RELAY_TOKEN`). None of them keeps anything. A page asks every 20 seconds while such a card is open and in sight.
  - `desk/cards/todo-when.js` and `desk/cards/todo-model.js` are the to-do app's own files (dates, quick add, repeats), so both work out the same thing. Change
    them there first, then copy them here.
  - A board keeps only which view a card shows (`shows`). Owners only. A card has no inlets or outlets, never goes in a board's file, and no agent
    reads it: agents have the to-do app's own tools.
- The thought garden (`desk/cards/garden.js`, its rules in `desk/cards/garden-rules.js`): a Garden card is the garden as a tree, to find, plant, change and check
  thoughts in, and a Thought card is one of them. An item's card lists the thoughts about that item.
  - The thoughts stay in the garden, and a card is one more device of it, the same way as a Tasks card: `tasks-store.js`, `/desk/api/garden` here,
    `/api/garden` in the graph service, and `/export/sync` in the garden (with `GARDEN_RELAY_TOKEN`). Changes wait at `hetu-desk:garden:<email>`.
  - `desk/cards/clean-thought.js`, `thought-tree.js` (there `tree.js`), `markdown-title.js`, `note-blocks.js` and `note-history.js` are the garden's own
    files (`server/` in the garden’s repository). Change them there first, then copy them here.
  - The text they edit has no title line and no dates. Only the part that changed goes back into the thought's Markdown (`rewrite`), so the dates of the rest stay.
  - Owners only, without inlets or outlets, never in a board's file. An agent may put an empty Garden card on a board, and has the garden's own tools.
- The invite tree (`desk/cards/invites.js`, where everyone goes in `desk/cards/invites-rules.js`, and `src/cards/invites.js`): who invited whom, back to the owner,
  who alone can add or see it. Press someone to see the way to them and which apps they're in. Invitations are kept per app, so a person
  stands where the first one that still counts puts them. It has no sockets, agents can't place it, and a board file leaves out what it shows.
  Its handshake draws who vouches for whom (`desk/cards/invites-vouches.js`, the curves in `vouch-curves.js`): only what both agreed to
  (`src/people/README.md`, "Vouching"). Those with someone nobody invited can't be drawn, and are counted in words.
- Lights (`desk/cards/lights.js`): video in, and a room lit to match it. The room is a pretend one, drawn on the card. The card has no outlet
  and calls nothing, so no real light can change.
  - Lamps take the picture's main colours, a new one at most once a second. Light bars follow the picture's rows, each its own side.
  - Every light's speed is held back (`toward`), so a strobe in the video or on Brightness can't make more than three flashes a
    second (WCAG 2.3.1). `test/lights.test.js` measures that. The video on the room's wall is shown as it is.
  - Good night (a trigger, or the moon) fades the bars and then one lamp after another, 22 seconds in all. A second trigger changes nothing, so a timer can't
    light the room again; the button does, or a reload.
  - Real lamps (`src/cards/lights.js`): not switched on, since no client offers any. Once one does, an owner's card gets a bulb button. Someone at the computer says yes,
    and the card shows what leads to it while they're asked. The page then sends colours once a second, and the computer decides the rest. One page drives
    the lamps at a time, and 10 seconds without a word from it lets them go. A trigger on Night dims only the pretend room; real lamps go out from a press on the moon.
  - A card that was allowed once counts as real until they take it back, also while the computer is off. Agents can't change its cords, the settings and code of the
    cards that lead to it, or the boards of a chain that does (`lampsKept` in `src/boards/desk.js`, `leadsTo` in `src/cards/lights.js`),
    and can't move a Slider that does (`src/agents/uses.js`). A custom card the owner lets agents use still runs, and so do the owner's own cords: a note, a task or a
    Records row that an agent writes can feed a card that leads to the lamps. So this keeps agents from rewiring what drives the lamps, not from every effect
    on them. The list before the yes marks the cards agents can use, their panel says that they lead to real lamps, and the limits at home hold for all of it.
  - With no video, the lights go to a low warm one. An agent can't place this card (`KINDS` in `src/custom/made.js`), and a person can.
- The Source card (`src/cards/sources.js`, `desk/cards/source.js`, `desk/cards/source-rules.js`): a card fed by something outside Hetu. From `github`, for owners only, that's a
  repo's pull requests and deploys.
  - It asks again each time its Check inlet is triggered, on the server, so a Timer keeps it going with the page closed, and a Webhook card's trigger
    makes it ask at once (GitHub's own notices can go to that address; what they say is ignored, they only mean "look"). It asks no AI and doesn't
    count towards the daily limit, but what comes after it may.
  - One look at a time for everyone, since GitHub sends whole descriptions along, and one card at most every 30 seconds unless its button is pressed. A trigger
    in between makes it look once more after that.
  - When nothing changed, the chain ends there. Data gives out everything as JSON, News only what's new, in words, and Failed what went wrong, once: the same
    failure again stays on the card.
  - From `web` it's a Web page card (`src/cards/web-page.js`, its rules at the top; `page-text.js` makes text of the page): one public page, for everyone who's signed in. Its News is the lines that
    came and went. An address is read only with a yes to all of it, which typing it on the card is and an agent's setting it isn't (`allow`, `PUT /desk/api/ai/cards/<id>/page`). `DELETE` there takes it back, as Access and "What's allowed" do.
    By a trigger it looks every 30 minutes at most, and 10 pages and 200 looks a day are one person's. The counts are in memory, so a restart begins them anew. An owner can turn all of it off in Settings, Sites (`PUT /desk/api/web`), which also stops what's being read. Agents call it `web_page`, and see its address up to the `?`.
  - From `search` it's a Web search card (`src/cards/web-search.js`, its rules at the top): fixed words, sent to Brave Search with a key from Settings. The words go out only with a
    yes to them, as with a page's address. Its News is the results it hadn't found before. What it found is forgotten after a day (`holds`), but for fingerprints of the addresses. By a trigger it searches every 30 minutes at most. A person has 10 such cards and 50 searches a day, and a key
    pays for 1,000 a month. The owner says in Settings, Sites, who else may search and with whose key (`PUT /desk/api/web/people`); with the owner's key they have 20 a day. The log has how often, and not for what. Agents call it `web_search`.
  - To read something new, add a kind to `src/cards/sources.js` (`read` and `news`) and to `SOURCES`. The rest is shared.
  - It only reads, at `api.github.com`, with the token in Settings, each time through `take()`, so the log has it. A private repo needs a fine-grained token with
    "Contents", "Pull requests" and "Actions", all Read-only. Without "Actions" the card says that what's live isn't known.
  - Titles are strangers' words, so the card counts as outside text (`desk/agents/uses.js`). Agents can't read what it holds, nor plug it into a custom card (`src/cards/private.js`).

## Desk events and Desk actions

Something the person does on the desk can set off something the desk does, as two cards joined by a cord. A **Desk event** (`happen`) waits for
a double middle click, a zoom past a mark, this board opening, or a card or cord made, closed, plugged in or pulled out. A **Desk action** (`act`) shows the whole board,
zooms to 100%, goes to a card or a board, or switches light and dark or the sounds, for this tab only. `desk/cards/happen-rules.js` holds the rules, `desk/cards/happen.js`
the page's part, `desk/shared/hand.js` tells a hand from anything else.

- **Only what the person does at this page is an event.** Not what an agent, a tour, another device, undo or an action does, and not what a custom card's page says of the wheel
  or the middle button, which it could make up: a double middle click over a custom card doesn't count.
- **The two go into each other only.** `refusal` says so on the page, and `migrate` drops any other cord from a board that's sent, so no AI, note, Records, webhook or custom card
  learns when the person does something.
- **An action moves the view and nothing more.** It's skipped, never done later, while something is held, typed, open, moving or asked, when the page isn't in front, and
  for another board when leaving would end something. After it moved the view, presses on the board do nothing until 600 ms after it came to rest.
- **A double middle click with a cord on it no longer zooms to 100%**, unless the card's tick is off (`also`) or it waits for Start.
- **A copy, a card from the library or a file, and an older version of the board wait for Start** (`askAgain`), which says what will happen. Agents can't place, change
  or plug in either card. In safe mode both are off.
- **Both work only while developer mode is on.** Off, neither is in the + panel or the quick search. Those on a board stay and say so, set off nothing, and aren't asked
  about by Start, so they go on waiting. Turning it off stops them in this browser's other tabs at once.

## The System board

A board about Hetu itself (`desk/cards/system.js`, `desk/cards/system-rules.js`), which the server makes once for an owner when the desk loads (`system()` in `src/boards/desk.js`,
id `system`). It starts with the mods in use, the server's performance, the paired computers, the connected AIs and what AI costs on all boards. The first
three are System cards, one kind of card that shows a page of Settings, drawn by the same code, so it's as live there and asks the same questions. So is the
Trusted agents card, which lists who is trusted now, each with a way to end it (`card()` in `desk/agents/trust.js`).

- It can't be deleted. Its tab stands apart from the person's own, which it can't be grouped or carried with: over 洛书 Docs at the foot of the side bar, by the book
  with the boards along the top, and at the end of the list on a phone (`showSystem` in `desk/desk.js`, `foot` in `desk/boards/tabs.js`). Its cards are the person's to arrange, close and add to, and the + panel has the System cards for any board.
  Hetu adds nothing to it later, since that would move what they put there: a new System card goes in the + panel. With 300 boards already, it isn't made.
  The one exception is the Trusted agents card, added once to boards made before it, in a free place (`trust_card` in `desk_settings`).
- The Mappings card is a System card too, for any board: it lists the custom cards by what their sockets take and give (`mappingsOf` in `desk/cords/text-kinds.js`). Only the owner plugs it in (`plugIn` in
  `src/custom/made-place.js`), and what it gives counts as text from outside, since a card's name can be a stranger's.
  It's the only one with a socket, and gives the names of cards and of kinds as a table along the cords, in the page only: the server has no text for it, so a chain gets nothing.
- The Trusted agents card works only on this board. The server takes it off any other board it's saved to (`withoutHome`), won't move it there, and it can't go in a
  board's file or the library. Agents get only its kind.
- Agents see its name, and nothing on it, and can't change it (`shutTo`). A custom card on it is private too: an agent can write new code for it, but not read
  what it saves or gives out, and its values can't be pinned to Hetu's bars.
  That holds only while it's there: moved to another board, agents can read what it saved again. An agent that names no board gets the one changed last, never this one (`latest`).
- A layout holds only which side of Hetu a System card shows (`shows`), never what it says. The figures come from the owner's own requests.
- A Mods card can stop a mod, and put back one that was in use since the page opened. Any other is put to use on its own card, where its code has run.
- The inventory cards (app `inventory`, `desk/cards/inventory.js`, `src/cards/inventory.js`) keep a person's own boxes and items in Hetu. `part` says which of the four
  a card is: Boxes, My items, One item or Add an item (`desk/cards/inventory-rules.js`). For everyone who is signed in, each with their own. The Invento app and its item cards are something else.
  - The inventory belongs to the person, not to a card or a board: closing a card loses nothing, and a board file or a copy carries only the cards.
  - A `box` and an `item` cord say which card follows what's picked on another. Those types fit nothing else, so no AI or custom card gets items this way, and no agent can add
    the cards. What's picked stays in that page.
  - Photos are made smaller in the page, which also drops where they were taken, and kept as files in `DATA_DIR/inventory`, with a small one for lists. They count toward the
    person's room. What's removed can come back for a week, then it goes with its photos. A photo that is deleted by itself goes at once.
  - All the words of one inventory take at most 4 MB, and a change is answered with only what it did, so that a large inventory doesn't fill the server's memory. New items
    and boxes need room, while words of what's there always save, up to that most. At most 2,000 boxes are ever made, since a code is never given twice.
  - Whoever may use the Invento app can copy their own things in from there, on the Boxes card (`desk/cards/inventory-bring.js`, `src/cards/from-invento.js`). It says first what
    will come. Hetu only looks in Invento, through four of its MCP's tools that only read, with a token for that person that ends within a minute. A thing comes once,
    also when it was changed or removed here since, and what's shared with them there doesn't come. Boxes keep the codes on their labels.
