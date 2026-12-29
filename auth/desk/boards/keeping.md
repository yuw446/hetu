# Keeping and sharing boards

Closed cards, versions and their signatures, sensitive cards, board files, a stack as code, and boards kept on a computer. File names count from `auth/`.

- Closed cards (`src/boards/closed.js`, `desk/boards/closed.js`): what was taken off a board waits in "Closed cards…", a tab of "This board", in the board's settings, its right-click menu
  and the + panel, only for that board. "Bring it back" puts the same card where it stood, with what it kept and its cords. It's one step to undo.
  - The server fills the list when a layout is saved, so cards an agent took off are there too, marked so. A card that's on a board again, by undo or an older version, leaves it.
  - Its `desk.near` counts closed cards, so prompts, saved data, patches, addresses, pictures, styles and rows aren't cleared away while a card waits. Only
    Invite page and Gmail cards still lose their contents after a week. A yes the card had ends as it does when any card leaves the boards, and it comes back off.
  - A custom card whose code changed meanwhile comes back with today's name and ports.
  - A cord comes back if its other end is there and free. One to a card that's closed as well waits with that card. A stack closed with its cards is one entry.
  - They stay until brought back or deleted, the newest 100 a board of those they closed and as many of those agents
    closed, so an agent can't push theirs out. A sensitive one is never pushed out. "Delete it for good" clears the way for the usual cleanups. Deleting a board deletes its closed cards.
    They count toward the person's storage. Blanking a version's text says so when a closed card still holds that text.
  - Deleting a sensitive one asks for the check, and so does deleting a board that has one. No tool of an agent's reads the list or changes it. The open board and an offline copy have none.
- Board version history (`src/boards/history.js`, `desk/boards/history.js`): "Board version history…" in a board's settings, under More, for anyone signed in.
  - Every change to a board's cards, settings, cords or prompts keeps the whole board as a version, with when, and whether you made it on
    the desk or Claude through the MCP. Moving, resizing, folding and sliding keep none. Your changes within two minutes are one version;
    each of Claude's is its own. Answers, notes' titles and text, API keys and webhook addresses are never in one.
    A Pd card's patch is, kept once however many versions have it. Agents can't read versions.
  - What a version changed isn't stored: it's worked out from it and the one before that can be read, so blanking one leaves no trace of it.
  - Going back makes a new version like the old one, so going back to the one before undoes it. Everything running stops and triggers come
    back off. The popup first says what won't come back: past answers, recordings, a webhook's address, a deleted artifact or board. Custom
    cards keep their newest code, since other boards may show them, and a card that's on another board by now comes back as a copy.
  - Blanking takes away what a version held, for good, and says which others hold some of the text it added. That it was, when and by whom
    stay. A Semantic card's past runs hold the prompts they were asked, and backups made before keep everything until they're gone.
  - A deleted board's versions go 30 days later. They're in `auth.db`: about 2 KB for a board of 12 cards, 15 KB for the fullest.
  - Whatever changes a board or a prompt here on the server has to say who did: `desk.put(…, by)`, `desk.asked(email, card, by)`.

## The signed history: whether a version is as it was made

`src/boards/seal.js` signs every version of a board, a custom card and a note, the moment it's kept. That window checks them when it
opens (its bottom line), and `src/boards/checked.js` puts a board together with the custom cards and notes on it.

- Each thing has a chain of its own, in the table `seals`: one entry per change, only ever added. An entry says which version, when, who
  (which account, and whether by hand, by an AI and through which connection, from a file or by Hetu), and the fingerprint of the entry before. It's signed
  with Ed25519. The notes are kept by the pieces service, so that has the same file (`pieces/src/seal.js`, a copy: change both) and a key of its own.
- An entry holds a fingerprint of the content, never the content. The fingerprint is made with a random secret that's kept beside the version
  and deleted with it, so after blanking or deleting nobody can try out what the words were. Of a deleted thing one entry stays: that it was deleted, and when.
  (A blanked version of a board keeps a mark, so that saving the same board again isn't a new version. It's made with the key, so it gives nothing away either.)
- A person is an account with a random id, together with the Hetu it's on (the fingerprint of its key). There are no email addresses or names in an entry.
- What was there before signing began was signed once, as `found`: that says how it was that day, not that it was right.
- The key is `/data/backups/history-key.pem`, made on first start. The nightly backup leaves `/data/backups` out. After a restore without it, Hetu makes a
  new one, which signs that the old one came before it, and the check says since when. If the key file is there but can't be read, versions are kept unsigned and the log says so.
  A new key vouches for every key it finds in the table, so look at the signers a check names after a restore.
- An old version that can't be read when signing begins stays unsigned, and the check says so. Nothing here keeps Hetu from starting.

**What a check proves:** nobody without the key changed, added or took out a version, or changed who made it or when. So a slip in the
database, a bad restore, or someone with only the database or a backup shows.

**What it can't prove:** Hetu's own server holds the key. Whoever controls that can write a new history and sign it, or cut off the
end. "Save a proof" gives a file with the entries and fingerprints, signed, and none of the board's words. Kept somewhere else, it shows either of those
when it's compared later. A check doesn't cover the names, icons and how-tos of custom cards, the names given to a note's versions, the files in a
note (only that the note points at them), or what other apps show on a board.

A proof can be checked without Hetu, on any computer with Node, and compared with an older one:

```bash
node auth/src/proof-check.js "Desk proof 2026-12-24.json" "Desk proof 2026-12-01.json"
```

Other Hetus holding each other's fingerprints isn't built. A proof already names the last fingerprint of each chain (`heads`), which is what they'd hold.

## Sensitive cards

"What AIs may do", in a card's menu, has two kinds of sensitive card. **Locked**: AIs read it and don't change it. **Private**: they don't read it either. Changing
a card of either kind yourself needs a fresh check (`src/people/README.md`; `src/boards/locks.js`, `src/boards/marking.js`, `desk/boards/sensitive.js`). Passing it
opens the sensitive cards of that one board, in that browser, for 10 minutes. A press on a lock closes them again, and so do signing out
and a restart. The general check doesn't count for this. Letting AIs read a private card again asks each time, for just that. Marking one more strictly asks nothing.

- **What's a change:** what the card holds, its settings and name, a slider's value, its cords in and out, closing it, moving it to another
  board, taking the mark off, what it's allowed (tools, keys, sites, a webhook's address), deleting its board, and taking its board back to
  an older version or blanking one.
- **What isn't:** where it sits, its size, folding, icon and colour, running it, its answers, and what arrives by a cord. Taking a
  permission away never waits.
- **Agents** don't change it, also while the board is open in a browser. `board_get` says `sensitive`.
- **No AI reads a private one** (`src/boards/unread.js`, the one place that answers for a card, a note and an artifact): not through Hetu's tools, the graph, X-ray or a card's
  chat. An AI hears the card's kind and which cards it's joined to. Not its name, its sockets, its size, or a "Chain: …" board's name made from its words.
  - Its note and its code are as closed as the card, so another card that shows either is closed too. All of it stays closed while the card, its stack or its board is closed.
  - No AI can use it as a tool, Semantic cards included, and an AI doesn't answer in its chat.
  - The graph drops it in the same step as it reads the boards. The desk tells the graph and pieces when a mark is made, and tries again every 30 seconds while one of them
    can't be told. Until then the card's lock says that AIs may still find it by searching (`src/cards/held-notes.js`).
  - What it gives other cards is closed too, however far along the cords, through chains and the notes it writes in (`src/boards/spread.js`): a note whole, and of another card
    what it saves and gives out, as with rows. Work chat stops there. It stays so when a cord is pulled or the private card is gone, until that card's own mark is off.
    Before marking, the desk lists those cards, and says where they're online or kept on a computer already.
  - What's closed is worked out once and kept until anything is written in the database, a second at most (`src/boards/once.js`). So whatever decides it has to be in the database.
  - A row of a kind this version doesn't know counts as private, and so does each card marked before there were kinds.
  - What an AI read before the mark can't be taken back.
  - `test/unread.test.js` puts one odd word everywhere on a private card, calls every tool, and looks for it. A new tool fails there until it's given its calls.
- **The server decides.** A save that changes such a card is answered with 428, like every step that asks for a fresh check. After a no, the page puts those
  cards back as they were saved, and saves the rest.
- **Notes** are kept by pieces, so the marks are sent there too (`src/cards/held-notes.js`), and its own tools neither read, find nor change them. The mark
  counts on the desk at once, also while pieces can't be told.
- **A File card's file** opens in a program (`src/cards/opened.js`) only after the check, since each save there changes the card. It then goes on for its
  day, also once the board is locked again. Marking a card ends what was open of it without the check. A private card's .blend isn't rendered, and marking
  a card ends a render of its file.
- **A stack** can be marked. Each card in it is then, and so is one that's put in later, before the board is saved with it. Taken out, they stay marked. An agent
  puts nothing into such a stack and takes nothing out. **Chain cards and boards on a board** can't be: mark the cards in them.
- **The mark** belongs to the card here. A board file has it only for a private card that was ticked in (below), and the library keeps it. A duplicate of a sensitive card is sensitive too, and undoing it asks for the check.
- **Live** stands beside those kinds, in the same menu, and a card can be both ("Ask me before each use"). It's for what can't be taken back: a website, a device, a message. Your own changes and
  presses, the steps you laid out and your timers ask nothing. Every Send webhook card is Live by itself; real lamps, the strip and keys keep their own rules, and stay refused.
  - **Using it:** an agent's use of it, or of a card that leads to it, waits for your yes each time (`src/agents/live-uses.js`), and so does an AI in a run that picks it as a tool. All that would be put in is
    shown, with where it goes. The deciding board can't answer for you. The question waits 5 minutes, a yes wants the fresh check, and when anything that leads there changes meanwhile it's asked anew.
  - **Changing what feeds it:** near or far, over the boards too, an agent's change is refused, and it can ask (`src/agents/live-asks.js`, by `access_ask`). You see what's there now and what would be. Words want a press;
    a cord, a card or another setting the fresh check. The question waits a day, and a yes counts once, for 5 minutes, for just that and as long as nothing that leads there changed.
  - **What newly leads there** is shown whole, a card that was on a board already too: its settings, its prompt or code, what a custom card saved, and what it gave out last, since an agent may have written that a moment before. A chain's board counts with
    all its cards. What can't be shown is refused: notes, files, rows, items, pictures, styles, clips and patches.
  - **Two things reach a Live card without a question,** once you've laid the cords: an Item card is read as Invento has it at each run, and an AI can change items there. And a new ticket sets off what you plugged into an
    Event trigger for tickets. Real safety there is not to plug them in.
  - **Not asked, only refused:** new code (you open it in the editor, and the agent's version comes there as a suggestion), a style, a clip, and a note's words, since pieces has no such question.
  - Marking asks nothing. Taking it off asks for the check. A copy, the library and a stack's new cards keep it. It isn't in a board's file.
  - An older Hetu reads a Live card as private.
- **Not stopped:** a page signed in as you can say that rows came by a cord, if that Records card has a cord into it.

A new way to change a card calls `desk.locks` first (`card`, `made`, `piece` or `whole`). A new way for an AI to read one asks `unread` first.

## Board files: giving a board to someone else

An owner can save a board as a file ("Export…" under Share in its settings). Anyone signed in can put someone else's on their own desk
("Install a board from a file"). The server side is `src/boards/boardfile.js`, the two popups `desk/boards/boardfile.js`, an empty place `desk/cards/empty.js`.

The file is JSON, made to be read: `{ format: "hetu-board", version: 24, about?, by?, boards, code }`. Version 2 added `howto`, version 3
a card's `saved`, version 4 where a board comes from, version 5 the Loop card, version 6 a card's `edge` and `edgeColour`, version 7 the `controls` that cords go into, version 8 a stack's `front`, version 9 what a socket is for, version 10 the `name` somebody gave a card, version 11 the lists that steps go into,
version 12 what the text in a socket is, version 13 the forms a socket knows, version 14 that a card is `private`, version 15 a Switch’s `question` and up to 24 `ways`, version 16 how many cords an inlet `takes`, version 17 the Website card, version 18 the `low` and `high` of a Slider, a Range card's beyond 0 and 1, and a number socket's `from` and `to`, version 19 the `shapes` a Website card is tuned for, version 20 what a Source card reads, version 21 one that searches the web, version 22 the API call card and when a website asks before a link opens, version 23 a custom card’s File socket with the endings it opens, version 24 `sites`, which sites the board lets its cards ask (`listed` or `none`, never its lists). Every file is written as version 24, which an older Hetu
refuses, saying it needs updating. A Loop card leaves with its name and its rounds, never the runs somebody allowed it.

- `boards`: the shared one first, then the ones its Chain cards run, up to 8. Each has `id`, `name`, `icon?`, `colour?`, `cards` and
  `cords` (`{ from, out, to, in, wireless? }`). A card has `id`, `kind`, its place and size, and the settings `KINDS` lists for its kind.
- `code`: its custom cards, each once: `name`, `about?`, `howto?`, `services?`, `inlets`, `outlets` and `code`. Code and prompts are lists of lines.
- A custom card can have `saved`: the JSON text it had saved, which its copy starts with. Many cards can so share one `code` and each show its own contents.
- A card for an app or a note is `{ kind: "source", app, hint? }`, and is an empty place until something is chosen for it.
- **A private card** (`src/boards/boardfile-marks.js`), and one that shows a private card's code, stays out unless its owner ticks that very card in the window, which
  names those cards and says that whoever gets the file can read it, and so can their AIs. The server leaves out what wasn't ticked, whatever the page says. A ticked one
  has `private: true`, and is private where it's installed. That only ever closes: a file can't name or open a card that's there. A file from an agent can't have it.
  A Locked card goes like any other, without its mark.
- A pack from the shelf opens in the same window, which then says which release it is and from where, and what it asks for (`desk/shelf/README.md`).
- Right after it's installed, a board too large to read whole shows its first card, the one nearest the top left corner (`firstLook` in `desk/boards/camera.js`),
  so what its maker wrote to start with goes there. After that a board opens where it was left.

- **Where it comes from** (`src/boards/origin.js`): a board has `origin`, `{ tag, version, from? }`, and a card its `tag`. Tags are random and made
  only for sharing, the first time a board is, so Hetu's own ids still stay home. `version` is the one in the board's history (`src/boards/history.js`).
  A copy keeps its cards' tags, gets a board tag of its own when it's shared on, and says in `from` which tag and version it was made from.
  So two copies can be compared card by card, for taking in changes or offering them back (neither is built yet). Two files of one board
  can be told to belong together by their tags. A shared version, and the first one of an installed board, are kept as they were, however soon
  the next change comes. A tag is only what a file says: it proves nothing about who made it, and must never allow anything.

**Going out**, the file is built from lists of what may leave, so a new kind of card or setting stays out until it's added to them (a
test fails until a new kind is decided on). Keys, webhook addresses, answers, past runs, notes, a Records card's rows and columns, usage,
time zones, routers and Hetu's own ids are never in it. What a custom card saved goes along only when the owner ticks it, for that card
or for all at once, and is shown there first; never from a card that people's feedback or a Records card's rows reach. A card with a key in its text stops the file. An email address, the
owner's name or site, and links to records are pointed out for the owner to judge: that check is a help, and can't know every private thing.

**Coming in**, the file is a stranger's. It is read strictly: an unknown field, kind or version, a cord that can't be plugged in, or
anything Hetu wouldn't have saved itself turns the whole file down. It goes on all at once or not at all, under new ids, so it can't
replace anything. Triggers are off, no key is attached, and the code of its custom cards is `held`: that version's page isn't served
until the owner lets that exact code run (on the card, or for all of a board's waiting cards at once), and the libraries it names are fetched only then. After that they're custom cards like any
other, in the same sealed frame, and can set off what they're plugged into. A prompt from a file is
someone else's words to an AI: it's shown before installing, and runs only once something on the board is started.
Connected agents are told what came in a file (`desk.given`): `board_get` and the `artifact_…` tools say so with it, and the graph has its
names, marked, and none of its prompts and descriptions.

**For someone who isn't an owner**, a file goes on their own desk, by the same rules, and reaches nothing of the owner's: apps are the ones
they may use, and AI cards take their own key. The install window lists what won't work for them, by card. These are refused by the server
wherever they're asked for, not by the file: Picture and Video cards, Event triggers, Webhooks, Send webhook, Repo cards, notes and files,
and custom cards asking other sites, with a key or without. Their custom cards run in the same sealed frame, after the same yes, with these limits:

- What a card loads from the web has to be here already (as it is when the owner has used that card). Nothing is fetched for them.
- They can change a card's code on their own desk, once they've let it run, with the same editor (`src/agents/guest-turns.js`). It's their own copy, and stays marked as someone else's. The last 10
  versions are kept, 60 tries and saves an hour and 40 smaller changes a minute are taken, and a version that asks a site for something can't be brought back. They can't paste an artifact,
  make a new card, take one from the docs, or save a board as a file.
- 4 million characters of custom cards' code each, older versions and what's in the editor counted, and 80 million for all of them together. When someone is out of room and it would do to delete the cards from files that are on none of their boards, Hetu names those and asks first.
- One file each on its way in, and 3 for all of them together. One opened or installed at a time, and 30 an hour each.

Signed out, a board file isn't opened: someone else's custom cards may not run there (`src/system/README.md`, "Without signing in"). The menu says to sign in.

A new field or kind means a new `VERSION`, and `read()` keeps taking the old ones.

Later: asking for a source by kind. A source names an app now, and whoever installs it picks one of theirs. It could instead say
what it needs, `{ kind: "source", wants: "tasks" }`, from a short list (tasks, things, thoughts, notes). Each app would say in its
settings which of these it gives, and in what shape: `tasks` as `{ title, due?, done, tags }`, say. An Event trigger would then wait
for "a new task" and not for "a new to-do item", and setup could plug in the only app that fits by itself. The shapes belong to the
contract between Hetus, so they're best decided there.

## Copying a board to Work

"Copy to Work…", under Share for a board and in a card's menu, for whoever opened Work before (`src/people/README.md`, "Personal and Work"). The server side is
`src/boards/work-copy.js`, the window `desk/boards/work-copy.js`, in the frame of a board file's. It goes through the same lists as a file (`gather` and `putOn` in `src/boards/boardfile.js`), and:

- Only kinds on the list `GOES` go. A new kind has to be put there or in the test's `STAYS`.
- A card that's marked as sensitive (locked, private or Live), shows what a private one shows, or was reached by one, never goes. The window says why. Its mark has to come off first.
- When a timer goes off and which AI answers aren't copied. A note becomes an empty place. What a custom card saved goes only when it's ticked.
- Every prompt is shown on the first page, and what each Router asks with the ways it chooses from. Another board's name in one gets a flag. Hetu can't tell people's names, and the page says so.
- Custom cards that are yours can run in Work at once, but have no key and no site there. Someone else's code is still theirs, and one that was never let run still waits.
- No tag, version or word of where it came from is kept in Work. The trail in Personal has `copied-to-work`.

## A stack as code

"Translate to code…" (under More in a stack's menu, for an owner) saves a stack as a folder that runs with Node, without Hetu. A card is an object there:
its sockets are what it takes and gives (`card.in`, `card.out`), a cord is a line (`palette.out.colors.plug(words.in.colors)`), and what it saved is in `saved.json`, as it looks on a wide screen: values of its own for another shape of screen don't go along.
The server side is `src/boards/as-code.js`, the window `desk/boards/as-code.js`, and what makes the folder run is in `src/boards/as-code/`, whose files go along as they are.

- **Goes along:** custom cards, with their code to the character, in a sealed frame that reaches no address; notes, buttons and sliders, as objects of the same kind
  (`as-code/cards.js`). Cords with text, numbers, triggers and pictures.
- **Stays, each with its reason** in the window and in the folder's README: Hetu's other built-in cards, React and whole pages, cards with a data part, ones that ask another site, use a key or
  load something, bypassed cards, cords of other kinds, and a cord that closes a circle. A card that's sensitive or private, or that private data reached, stays without its name. So does whatever has a secret in it (`secretKind` in
  `boardfile.js`). When only what a card saved has one, the card goes and starts as new.
- **Open ends:** a cord from a card that isn't in the folder becomes `board.in.<name>`, with the last text that came in (`inputs.json`), unless that card is sensitive.
- **Look before you pass it on:** the window names each card that has the owner's name, an email address, the site's address or a link into an app in its code, words, saved data or
  texts (`src/boards/whose-words.js`, as for board files), and each card from someone else's file. The owner can download anyway.
- Its small server (`serve.mjs`) answers only to `localhost` and `127.0.0.1`, so no website can read the folder through a name of its own.
- **Its tests:** `npm test` there checks the cords and the code. `check.html` compares what the cards give with what they gave last in Hetu (`recorded.json`).
- The download is what the window showed: the server puts the folder together again and compares it (`stamp`), apart from what cards saved or gave, which may change at any moment.
- A new kind of card can go along once it has a class in `as-code/cards.js`, a face in `as-code/page.js` and its settings in `partOf()`. No agent's tool makes a folder.

## The boards that come with Hetu

Neotype Lab, Light bar, Background music and 洛书, each a board file in `src/boards/`. Settings lists them on its page "Hetu’s boards" (`src/boards/ours.js`, `oursPart` in `desk/settings/settings.js`).

- Someone new finds the ones marked `start` in `FILES` as tabs after Welcome and their own empty board (`start` in `src/boards/ours.js`, from `/desk/api/state`), once, and can close
  them like any other. For now that's Neotype Lab and Light bar. So does a visitor who isn't signed in, in their browser (`src/system/README.md`, "Without signing in"). Nobody else gets one by itself.
- "Add" puts one on the desk, and from then on it's the person's to change. Its cards may run at once, since they're Hetu's own.
- Its menu says "Close board" where others have "Delete board…". Closed, it's kept as it was, with its versions, closed cards and what its cards hold (`src/boards/away.js`): no agent finds it, nothing on
  it runs, an agent can't change the code of a card on it, an invite page on it is offline, and it doesn't count towards the 300 boards. "Bring back" puts it where it was. Keys and sites its cards were allowed are asked for again, as with any card that left a board,
  and so is a yes to run by itself. The first time, a tip says where it went; after that a note has an undo.
- A closed one can be deleted for good on that page. "Start fresh" deletes theirs too, on the desk or closed, and makes a new one, after a second press.
- A newer Hetu may bring a newer file. The page then says so, and nothing changes until they start fresh.
- A board from before of the same name, with more than half of the same custom cards, counts as theirs, for the ones marked `before`. A board that others were made from, like the owner's
  own Neotype Lab, is never taken for one: "Start fresh" would delete it.
- For whoever has the docs, 洛书 goes with them: it has no tab, and a button at the end of the 洛书 Docs row opens it, as does one in the docs' window. It can't be closed there. A phone has no such row, so it's in the list.
- To make a file again, put the board on a test copy of Hetu as it should be, then `node src/boards/pack.mjs <auth.db> <email> "<board name>" > src/boards/<key>.hetu.json`.
  With `--saved` at the end, its custom cards' settings go along. A new board also needs a line in `FILES` (`src/boards/ours.js`). Everyone who signs in gets what's in the file, so it holds nothing private,
  and nothing on a `start` board needs a key, a camera, a computer or an app. Read what its cards saved first: no test knows a private word, and fonts,
  pictures and models in it must be ours or free to pass on. A note leaves an empty place, so its words go in a custom card.
- 洛书 shows the design system, so it has to follow it: `test/custom/luoshu.test.js` fails when the guide's rules, the heights of rows, the desk's menu and notices, or the guide's example
  cards have changed and the board hasn't. Then put the change in the card on the test copy, and make the file again.

## Keeping a board on a computer, to open it without internet

`src/boards/kept.js` is Hetu's side, and `home/` the program on the computer. An owner marks a board in its menu with the switch **Keep on <computer>** (`keep-switch.js`),
which only shows for a computer whose client said it keeps boards (switched on there). The client fetches each marked board as
a file (`client/CONTRACT.md`), and the Mac app starts `home/index.js <folder>`: this same server code, from that computer alone.
A page can't start that app, so **Open without internet…** in the Hetu menu says where to find it (`desk/settings/menu-says.js`).

- **What goes along** is a list, in `src/boards/kept.js`: the board and the boards its Chain cards run, prompts, last answers, Records rows, custom
  cards and what they load, patches. A new table stays out until it's on the list. Keys, sign-ins, webhook addresses, past runs, usage and
  versions never go, nor the answers of a card that people's feedback has reached. A copy is 16 MB at most.
- **What works there:** cards that need nothing from the web, and Semantic cards set to a model on that computer. The rest say that they
  need the internet, Claude through Claude Code on that computer too. Timers and other starters come in switched off, since Hetu runs its own.
- **Changes made there wait on Hetu.** `home/work.js` writes them as a file, the client sends it, and `src/boards/back.js` keeps it until the owner presses
  **Bring in** or **Leave out** (`came-back.js`, `came-back-window.js`). A computer never changes a board, no tool of an agent's reads or presses this, and Hetu Room and
  a Work profile can't.
  - What they began from is Hetu's own record of the copy it gave out (`back-base.js`). A set only names it. If Hetu doesn't have it any more, whatever differs counts as changed on both sides.
  - `joining-back.js` joins the two. Where both changed the same thing, Hetu's stays: another prompt, patch or saved state goes in a second card beside it, which
    is marked like the first, and a setting, cell or name is told. A card closed on one side and changed on the other stays, and that's told too.
  - `back-care.js` has what isn't brought in: anything on the way to a Live card, other artifacts, other boards, kinds that can't be added there, and
    cards that say what an agent is told, with what's plugged into them. A trigger that is on goes off when something on its chain changed, over boards too.
  - The window shows all of it, and the press counts for that list alone (`mark` in `back-plan.js`). If the set or a board changed since, a new list comes and nothing is applied.
  - Runs from there become past runs. They count for nothing and start nothing. An answer shows on its card only when it's newer, the card is plugged into nothing on any board and isn't marked, and the window shows it first. A run
    from later than its set came counts as from then, since that computer's clock is wrong.
  - **Private cards.** The copy doesn't know which cards are private, so it notes at each save what could get from card to card (`flowsOf` in `src/cards/private.js`), and keeps that when a
    cord is pulled again or a newer copy comes in, until Hetu has it. Before anything of the set is written, Hetu closes to AIs what a private card's words, or rows, may have got to that way, for good
    (`spread.js`). It can only close more, and only on boards kept there. 5,000 ways at most.
  - A set has 4 MB at most, unpacked, and so has all it began from together, since joining them takes many times that of the server's memory. More of what it began from counts as not known.
  - `desk_back` and `desk_given_copies` hold what's on a person's boards, by `email`. When someone's account is deleted, their rows there go too.
  - A set goes when it was dealt with, when the board isn't kept there any more, and after 30 days. The board as it was is a version.
- **On the computer** a newer copy comes in by itself, but waits while a board has changes, until they're brought in or **Drop my changes**.
  Where someone looked last, and what an AI answered, don't count as a change; what a custom card saves after a press in it does. A board that is no longer
  kept goes, unless it has changes.
- **Who gets in:** only the app, over the program's own input, can ask for an address. It works once, within a minute, and gives the
  browser a cookie, and a key in the page's own storage (`desk/boards/home.js`), because a cookie goes to every port of the computer. The
  program listens on 127.0.0.1, answers only to that exact name and to tidy addresses, and refuses what other pages ask. It fetches
  nothing itself: models answer over a line that the client opens with the token in `line.json`, new at each start.
- **To run it by itself:** `node home/index.js <folder>`, with the files in `<folder>/boards/`, then type `open`. It needs `src`, `desk`, `home`,
  `client-files/VERSION` and `package.json`, and nothing else.

## Boards that are only on a computer, without an account

`node home/index.js <folder> --mine` opens another kind of folder: boards that belong to no Hetu. It has its own port (47611) and cookie (`hetu_mine`), so it runs beside
the copies above, and lets in only the app in the same way. `S.home.mine` says so on the desk; `desk/boards/home-words.js` has `isCopy` and the words.

- **What works there:** boards are made and deleted, chains are folded, and notes keep every version. Semantic cards ask models on that computer. A paid AI, keys, files in notes and whatever needs an account don't work, and
  the + panel leaves most of those cards out.
- **Notes** (`home/notes.js`) use the store of `pieces/src` directly, through `desk-notes.js`, in `notes.db`. So the app has to carry `pieces/src` and `pieces/package.json` beside the folder that holds `src`, `desk` and `home`.
- **A visitor's file** ("Save a copy" on the open board) comes in by its path on the program's input: `{"n":1,"file":"…"}` answers `{"n":1,"open":"…"}` or `{"n":1,"error":"…"}`. `home/mine.js` treats it
  as a stranger's: new ids, nothing on, prompts open until the card has answered here, only kinds a visitor can make (`OPEN_KINDS`), and of custom cards only Hetu's own, with the code this
  program carries. A new kind of card on the open board belongs in that list too. Its boards and cards are marked (`desk.given`), and the mark goes with every copy.
- **Its app** is offered at `/mac`, which the open board links to while there's an app for everyone (`src/system/mac-page.js`).
- **Its app's update** comes without a token (`src/system/open-update.js`).
