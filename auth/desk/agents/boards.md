# Agents on a board

How an agent makes a board, sends a whole one, moves the view, and learns what’s selected and in view. File names count from `auth/`.

- An agent makes a board (`desk.make` in `src/boards/desk.js`): with `board_make`, a new, empty, named one, after the others. Its tab comes with the
  page's usual look for changes, with a spark on it until it's opened, and the board that's open stays open. While a card fills the window it waits.
  - Which agent made it is kept (`desk_makers`) and shown in the tab's tooltip and on the board while it's empty. The name is what the
    connected program called itself when it connected (`programOf` in `src/people/core.js`), so it's only ever shown as an agent's.
  - Agents make at most 10 boards in 24 hours, all of them together and deleted ones counted, unless they allow more ("When an agent reaches a
    limit" in `README.md`). They leave the last 5 places free, always. No two get the
    same name, since the tools take a board by its name too. No tool deletes a board.
  - The call is in the trail like any other change. The board that decides (`README.md`) only looks at uses of cards.
- An agent guides the view (`src/boards/tour.js`, `desk/agents/tour.js`): with `board_show`, an agent moves the view of the desk Fran has open, card
  by card or to another board, with a caption, while they watch. It's for `OWNER_EMAILS` only, like the other board tools.
  - The desk asks first, in a bar at the bottom. Allow is for that one tour: later calls need the id its first call got, so another
    conversation has to ask again. Only the page where they pressed Allow moves. Reloading or closing it ends the tour, and so do Stop
    and ten minutes without a step. After "Not now" or Stop, no agent can ask for a minute.
  - An agent's words are always in quotes under its name, so none can pass for Hetu asking. A question takes no press in its first 0.6
    seconds, in case it appeared right under one.
  - A press, key, scroll or touch outside the bar stops the view where it is, until they press Go on. While they type, has a popup
    open or fills the window with a card, nothing moves. It asks before it leaves a board where something would end: a recording, a
    camera or mic they started, a note being edited, or an app or custom card they have pressed in.
  - It moves the view and nothing else, apart from opening a closed stack around a card it shows (folded again when it goes to another
    board or back). The agent hears whether the view arrived, never where they look. At the end, "Back to where you were" returns.
  - A move takes 0.5 to 1.3 seconds, a far one fades over, and with less motion asked for it's a plain change. A view stays 1.4 to 5
    seconds, by its caption's length, before the next. On the phone the column scrolls to the card.
  - A page hears that an agent asks with its usual look for changes. Once allowed, it keeps one request waiting (25 seconds at most, so
    nginx's 60 is enough), and sends about one more for each step.
- Someone asks Fran to come and look (`src/boards/looks.js`, `desk/agents/come-look.js`): an agent with `view_ask`, or a friend who's watching a live show, from their page
  (`src/friends/pointing.js`). It's one place, a board, some cards or a part of a board, and it waits until Fran has time.
  - The question is in the bar that tours have: who asks, what's there, and why, in quotes. **Go** brings the view there, with a ring round the cards, and **Back to where you were** returns.
    **Not now** ends it. After 20 seconds it folds to a small button that says how many wait. Several come one after another, the oldest first. A tour goes before them.
  - It shows on every open page, and the first press counts. The page it's pressed on moves. It asks before it leaves a board where something would end, as a tour does.
  - An agent's question is kept in the database (`desk_looks`) for a day, so also while the desk is closed or Hetu starts anew. Its words go with the answer, and the rest a week later.
    It goes away when the card or the board does, and when the AI is paused or disconnected.
  - The agent hears `waiting`, `went`, `not now`, `gone` or `over`, and while it waits whether the desk is open. It hears nothing of what Fran looks at then.
  - So that nobody can nag: 4 wait at once for one AI and 10 in all, 12 an hour for one AI. After a no, that place can't be asked for by any AI for an hour, and nothing by that AI for 5 minutes.
  - A friend can point only at a card they're shown, with 80 characters of their own: one waits at a time, and they may ask once a minute and 10 times an hour, also after leaving and
    coming back. A newer one takes the place of the one that waits, without ringing again. After a no they wait 5 minutes. It's in memory only, ends with the show, and their address
    stands as the one who asks, since that's what was checked. They hear only whether Fran went.
  - Quote marks in the reason become ', so that nobody can close them and go on in Hetu's voice.
- Which card is selected (`src/boards/picked.js`, `desk/boards/picked.js`): with `board_selected`, an agent Fran talks with learns what "this card" is:
  the cards they chose, the one that fills the window, the card or cord they pressed, or else the last card they pressed or typed in. A press
  on the empty board, or Escape, and it's none.
  - It gets what `board_get` says of that card, under the same rules for private ones, and what helps to find a fault: the cards it's
    plugged into, its last run's problem, with `around: true` what they're linked to (`forAgent` in `src/boards/around.js`, under X-ray's rules (`xray.md`); a stranger's thing by its id and kind), the page's size, zoom, browser and version, and an error the page noted (its kind and where in
    Hetu's code, never its words).
  - The page tells the server only when what's selected changed: with its look for changes, and as they turn to another window. The
    server keeps the latest in memory, for `OWNER_EMAILS` only; after a restart, the next look for changes asks for it again.
- A picture on a board (`src/agents/board-pictures.js`): with `board_picture` an agent looks at the picture in a File card, those in a note one by one, or the last one of a Picture card.
  It's sent as a picture, not as text (`given` in `../src/mcp.js`).
  - A card or note that's closed to agents (`closedTo` in `src/agents/xray.js`) gives none, and neither does a file that a private note names too. That's asked again just before the answer goes.
  - A file from a card's chat isn't shown, also when a note names it (`inChat` in `src/agents/talk-files.js`): `card_chat` has its own checks. Not covered: a picture that's only in an older version of
    a private note. An agent that learned its file's id while it could read the note, and writes it in an open one, sees it.
  - It goes without anything in its file but the picture (`src/cards/bare.js`): no place, no prompt. What it shows, and its name, are said to be data.
  - Over 1568px or 1.5 MB, the open page draws it smaller (`src/cards/shrinks.js`, `desk/agents/shrinking.js`), since the server can't open a picture. The page hears of it with its next look
    for changes and answers at `/desk/api/tryouts`, where nginx already lets 3 MB through. With no page open it goes as it is, up to 3.5 MB; a larger one, a GIF or an AVIF needs the open desk.
  - One picture an answer, and one such answer at a time, in one line with the files of the chats (`turn` in `src/agents/talk-files.js`), because the server has 256 MB.
- A card as it looks now (`src/agents/card-looks.js`, `desk/agents/looking.js`): `board_picture` with `live: true`. The open desk draws it with the camera of a card's chat and sends a JPEG of 1568px at most,
  the way it sends a smaller picture. It counts as reading the card: the same checks as above, before and after, also for each picture that a note or a file on it shows.
  - Only kinds that are listed there, so a new kind isn't shown until it's added.
  - Nothing that a webcam, a shared screen, a Capture or a Browser card leads to, however far along the cords, also once the cord is pulled: `src/boards/filmed.js` keeps those in the database, and
    a copy is one too. Deleting all that a card saved opens it again, unless something still leads to it.
  - Not while someone types in it or did in the last 10 seconds (`desk/agents/typing.js`; a custom card counts while it has the keyboard), not with a question on it that waits, and not with a note on it
    that isn't saved. In Hetu's own cards, fields that were typed in come out empty.
  - The page says which version of the board it drew. If that isn't the one that's saved now, there's no picture. At most 60 an hour for all agents together.
  - Only cards of the board that's open, and not collapsed or in a closed stack. Otherwise the agent hears why. With two desks open, one at another board leaves the other five seconds to answer.
  - It's a drawing, not a photo of the screen, and the answer says so. It names what couldn't be drawn: another page in the card, or an empty or black canvas, as 3D has that stands still.
    3D that's paused but drawn again now and then is caught: the picture waits up to 1.2 seconds for it. Safari gives none.
  - "Let AIs see your view" in Settings turns it off too.
- What a custom card had in it before, its older saves (`card_saves`, `src/agents/histories.js`): the list, one of them in parts of 24,000 characters, or `ask: true` with why.
  - A yes is for one card, one connection and one artifact, up to the time the question named. A save counts by its time, never by its number, since saves within two minutes share a row. For newer ones Hetu asks again, when the agent wants them and not at every save.
  - Never in it: what the card had before it last became open to AIs (`src/boards/opened-again.js`), a closed or sensitive card, a stranger's, or one on a board that friends may see: in a live show, or one that stays shared, also while that's paused or held (`shownBoards` in `src/friends/stays.js`). A closed card is refused in the same words as by any other tool.
    For cards from before this was kept, the question says that Hetu can't tell.
  - It ends when it's taken back (What's allowed, or the card's own window), when the connection ends, when the card was closed since, or is emptied, or its older content is deleted. A copy of a card starts without one.
  - Reading counts as from outside, as a web page does, also for the run in a Work chat. Keys of the owner's are taken out before the text is cut. One connection reads at most 1,000,000 characters a day.
  - Everything is looked at in the same step as the read. The trail has the card and the version's number, never what's in it.
- A file from a card or a note (`src/agents/given-files.js`): with `file_get` a text comes as text, up to 20,000 characters, and any other file as an address under `/given/` with a command that
  downloads it and looks at its SHA-256. It works in the cloud and on a computer, and large files don't go through the MCP.
  - The first time an AI asks, Hetu asks them once, with a fresh check (`src/agents/fetchers.js`). The yes is for that connection, and is in What's allowed.
  - What an agent may see there is asked by the same code as for a picture (`src/agents/on-boards.js`): when the address is made, when it's used, and once a second while a file runs. So a mark, a
    lock, a pause or a yes that's taken back stops one that's on its way.
  - An address is for one whole download, three starts and 15 minutes. It's kept in memory only. nginx has a place of its own for it without a log, so after the deploy that brings this,
    `deploy/nginx-add.sh` has to run once on the server. The trail has the card, the size and the sum, never the address or the file's name.
  - The command never has the file's own name in it, since that can hold quotes or `$( )`. The file is saved as `file-` and six letters, with an ending from a fixed list, or `.bin`.
  - A picture goes without what else is in its file, up to 10 MB. Other files go as they are, and the answer says that they can hold names and places.
  - An AI that works on a computer of theirs can have the file put there instead (`src/agents/takers.js`): the answer names the computers that take files, and `computer` picks one. The Hetu client there
    gets it over the line it has, once, into `Hetu files`, and the AI asks with `trip` for the path. It takes the switch at that computer and one in Settings, Storage, behind a fresh check.
    The same looks count while it's on its way. The path goes to that AI alone, and in no log.
  - At most 200 MB a file, 10 addresses at once, and 50 files or 2 GB in 24 hours for all agents together.
- What's in view (`src/boards/view.js`, `desk/boards/view.js`): with `board_view`, an agent learns what they see of the open board: the board, the zoom, the part of it that shows, and
  for each card whether it's in view, cut off, covered, collapsed, in a closed stack or out of sight. No picture and no words from a card. Names come from `board_get`, under its rules; of a board that's shut to
  agents it's only that it's open.
  - Nothing is sent while they move about. When an agent asks, the page that's in view hears of it with its next look for changes (4 seconds) and answers once. As they turn to another
    window, or puts the page away, it says it too, since that's when they go to the agent. With two desks open, the first to answer counts.
  - The server keeps only the last one, in memory, for an hour. "Let AIs see your view" in Settings turns it off, for the server too: what was kept goes, and an agent hears that it's off.
  - It's asked for like any other tool: the call shows on the open desk as it happens, is in the trail, and stops when that AI is paused. `board_show` still tells an agent nothing about where they look.
  - What covers a card is asked of the browser (`elementsFromPoint`, at 25 points of the part that shows). Under one of Hetu's own windows, or far out, that can't be asked, so it's left out.

## When an agent sends a whole board

`board_send` takes a board file from an agent (`src/boards/sent.js`). It waits in that AI's row, "Look at it" or "No thanks", and "Look at it" opens the same window as
a file of theirs ("Install a board"), which says in Hetu's words which AI sent it. Only its **Add this board** puts it on the desk.

- It's read on arrival. Besides the rules for any board file it goes through `mayBring` in `src/custom/made-place.js`: the cards an agent may add, their settings, no card over
  another, and every cord through the same `plugIn` as `board_make`. So a file can't get an agent what its tools refuse. No patch for a Pd card either. The agent hears what's wrong, by card.
- It installs as a stranger's: the code of its custom cards is held until they let it run, also when that agent is trusted or sends the same code again. Its chains wait for Start,
  and where the file says it comes from isn't kept.
- A file goes in the call (200,000 characters) or to an address of its own: 24 random bytes, one file of up to 1 MB, half an hour, and only while that AI is connected and not paused.
- 3 wait at once, all agents together, for 7 days. The text goes once it's added, turned down, too old, or its AI is paused or disconnected, and never changes meanwhile.
  10 files an hour are read, refused ones too, one at a time. After a no that AI waits an hour. It doesn't count toward the 10 boards a day, since each needs their press.
- An agent hears how its own ended, and nothing of another's. In the trail: `board-sent`, `sent-added`, `sent-refused`, never the address or the text.

What the card gives other cards (`src/agents/ai-outs.js`, rules in `desk/agents/ais-out.js`): **Call** (words: which AI, which tool, how it ended, when),
**Each call** and **Waits** (triggers) and **Busy** (a number, ten calls in the last minute is 1).

- The server decides what goes off, also with no page open. The cards a page runs hear of it over the same event stream, so the page keeps
  that open in the background while such a card is on and plugged in.
- An AI can set this off by calling any tool, so it counts as started by an agent. If it could run an AI, send something out or change rows,
  however far along, nothing leaves the card until the person says yes on it, for that one time. The yes is for all it reaches and all
  whose words can get there, on any board: the cards, cords, prompts, code and notes as they were when it asked. It's in the trail before
  anything runs, and ends with the hour, with a change to any of that or when that AI is paused. It doesn't cover what a custom card, a
  Records card or an earlier answer holds: that changes by itself all the time, and doesn't decide where words go. An Ask me first
  card asks by itself, so what's after one isn't asked about twice.
- **Busy** moves too often to ask about, so it's withheld from cards that could do any of that.
- At most once a minute and 30 times an hour for each person, kept in `ai_outs` through a restart. **Waits** is counted apart.
- It names an AI as the person did, or "AI 1", never as the program calls itself.
- Agents can't add, change, remove or plug in this card (`aisKept`), nor read the cards it reaches (`src/cards/private.js`). A card its words reached
  stays private after the cord is pulled.
- Inside a board card it doesn't run, like the other cards the server runs.
