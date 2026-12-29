# Around custom cards

How they start and get their size, what they may reach, their older saves, their errors, and how they can change Hetu’s looks. File names count from `auth/`.

- **A custom card stays blocked out until its page has loaded** (`wait` in `desk/custom/made.js`), or until the card asks something.
- **Custom cards start in turn** (`inTurn` in `desk/custom/made.js`): those in view first, and of each, those that draw with the graphics card (WebGL,
  three.js) last. They share one thread in most browsers, so one 3D card could hold up every other for seconds. Nobody is waited for once no card
  has got ready for 4 seconds.
  - Hetu itself goes on answering meanwhile (`desk/custom/pace.js`). Where cards share the thread of Hetu's page (Firefox, Safari) they start one at a time, elsewhere four, so a press
    gets in between. None starts in the 0.15 seconds after a press. A 3D card can stop the whole page for a second or more as it starts, so it waits for a second without a press and while a menu or a
    window is open, 20 seconds at most. One card's own start can't be split: only a process of its own takes that off Hetu's page.
  - When the page or the screen did stand still, the first press counts and the others made before the next frame are dropped, for 3 seconds at most (`desk/shared/pile.js`), so a menu pressed three times is open. It goes for buttons and the like: a double press on the board always counts.
- A comfortable size for custom cards (`fitMade` in `desk/desk.js`). The card's page measures what in it doesn't fit (`lacking` in
  `desk/custom/made-frame.js`), or its code says a size (`hetu.size`). `fits` on the card in the layout says that Hetu may size it: 0 for a new one, then
  the version of its code it was fitted to. Pulling the corner takes `fits` away, so a size given by hand stays. It isn't a step for Undo.
  - It happens as the card's page opens, once for each version of its code, never as its content grows. Not on a phone, in play mode, or
    while the card is collapsed, in a stack or fills the window.
  - With "Stable layout" on, a card's first time moves only cards that nobody sized (`fits` on each). Otherwise, and for a new version of the code, it
    takes only the room that's free (`freeRoom` in `desk/boards/room.js`).
  - "Give it a comfortable size" in the menu, for one card or all chosen, and a double-click on the corner do it for any card.
  - A card that's closed to agents (`isClosed`) is never sized this way, by hand neither, and its artifact doesn't get the size: `board_get`
    tells a card's size, and its own code could write what it knows into it. The board is saved and the server asked before and after measuring
    (`openToAgents`).
  - The artifact keeps the size (`size` in `desk_made`), so the next card of it starts there, also when an agent places it.
- Access (`desk/custom/access.js`): what each card of a board asks for, what was allowed and when, and what reaches it. The shield beside the board's name opens it, and
  counts the cards that wait; so do "Access…" in the board's settings and right-click menu (under More), a waiting card, and installing a board whose cards wait.
  - Hetu's own cards that ask on the internet are in it too (`access-links.js`): a Web page card's address, a Web search card's words, a Semantic card whose AI may search, and an API call card. Allow there is the
    card's own request, bound to the same address or words, and "Allow all" leaves them out, since each has to be seen whole. An API call card is answered on the card, which shows the whole request.
  - **Sites** (`access-sites.js`), under "The whole board", has every link of the board's cards in one list, custom cards' too: what waits, and what's allowed, with "Take back". It keeps nothing: each line is read
    from what decides. The shield counts these cards as well, when the server says how they stand (`hetu:cards`, from `agents/ai.js`).
  - Around those links stands what the board itself says (`access-board.js`, rules in `board-sites.js`, the server's side in `src/custom/board-sites.js`): As usual, Only listed or None, its own list of
    allowed sites and its blocked ones. Blocked anywhere wins, so a board can't open what Settings blocks. The list opens a site only to custom cards, for reading; every other card still asks. Of several
    boards that hold a card, each has a say and the strictest counts. A copy into Work takes the setting and what's blocked, a board file only the setting, and neither what's allowed. Agents can't read or change any of it, nor take a card, or a board that's on it, off a stricter board.
    None and the lists stop what goes through Hetu's gate (`src/system/gate.js`), not AIs, connected apps, or pages open in Browser and Website cards. The page says so.
  - What a card can use is worked out from the card itself (`desk/custom/labels.js`), never from what its maker says. `test/labels.test.js` fails when a kind of card, a service or a kind of cord isn't
    sorted there. A label says what a card asks for. It isn't a promise about what its code does, and where the browser can't seal code it says so.
  - Why it's asked is the maker's to say (`src/custom/reasons.js`, `desk/custom/why.js`). An agent's `artifact_make` and `artifact_update` are refused until `reasons` has a line, up to 120 characters, for each
    site, for `storage` (`hetu.room` in the code) and for `microphone` that the card asks for and has none for yet; why the code runs is its `about`, which a new card needs. Hetu shows them in quotes, as the maker's
    words that it hasn't checked, beside its own words and never instead. They aren't in the stamp a yes is for, but the question counts as another one when they change. A card from before says "No reason given."
    until an agent sends `reasons` alone, which makes no new version. An agent can't give them for a stranger's card, nor alter those that stand with a change that only waits. A board's file doesn't carry them.
  - The whole board's page says once, at its top, what goes for every card: that this browser can't seal them, that safe mode is on, and whose words the quotes are. What's true of every card in a list
    (a stranger wrote them, nothing is plugged in, no maker gave a reason) is said once over that list, and each card says only what's its own. Where the cards differ, each says it.
  - A waiting card keeps its one yes when the whole question fits on it. Otherwise it only leads to Access. The rest, like reading the code or trusting an agent, is in Access.
  - "Allow all" (`desk/custom/access-all.js`) gives every yes listed above it, and says beside it how many cards, sites and keys that is. What they said "not now" to is listed apart, with its own button, and is never among them. A card with someone else's code only gets to run by it: once it runs, each of its sites and keys, and its storage, has an Allow of its own (Fran's choice, Dec 26, 2026). It covers: to run the code that waits, and to the sites and keys, also what a card that waits to run asks next. Each card, site and key is named,
    with what's plugged in, and each yes is its own request, looked at as if it were pressed alone. "Only let them run" is for code only. It never opens a site to all cards, adds a key, answers what's asked on a card
    (a note's ticks, the microphone, Send webhook) or gets round "Confirm it's you", and what comes later still asks. A yes is for the code, sites and cords on screen: the page sends the stamp and what reached the card (`fed`), and the server
    refuses (409) when something else does by then. "Not now" lowers the count until the card asks something else. A question takes no press until it has stood for 0.6 seconds, counted from when it was first painted to when they pressed (`desk/custom/pressing.js`).
    Drawn again with the same words in the same place, it goes on standing, so its button answers while the rest of the board still loads. "Allow all" then covers what had stood that long, and what came since stays listed.
  - A press made while another is carried out waits its turn, and its button dims and pulses until it's done. "Not now" goes at once and drops a yes to that card that still waits.
  - "Take back" on a card's code holds that code again for every card of the artifact, at any version with that code, and ends their yeses for sites, keys and Key cards. A request that's under way is dropped.
    `desk_made_yes` counts it, and every open page hears that count and closes the card, a hidden one within 15 seconds. One that runs in the background ends there, and asks when its board is opened again. A yes kept in a browser is for one count, so it ends too.
  - A custom card that only gives sound out starts the microphone itself (`desk/custom/made-sound.js`), so it has the Microphone label. Its yes for that is kept in this browser and stands under Allowed: "Take back" there
    turns the microphone off, in every tab, and so does taking back its code.
  - Not here: the browser's own question about the camera, microphone or screen, which only the browser can take back. Send webhook's first send, a note's ticks and the microphone are asked on their cards; the last two count on the shield.
  - No tool of an agent's opens it, scrolls it or answers in it.
- Developer tools: with developer mode on, each card’s bar has a button that opens a panel beside the
  card (`desk/custom/devtools.js`, placed by `desk/custom/codecard.js` like the code editor). The button is in the
  card's colour while the panel is open, as those for its code, chat and how-to are (`aria-expanded`, set by `mark` in `codecard.js`). Off, `made.js` gets no probe and nothing is
  counted. What it shows of a custom card is noted in this page's memory alone (`desk/custom/probe.js`), never saved or sent:
  - Speed: the time its `requestAnimationFrame` calls took, measured in the card (`made-frame.js`) only while the panel is open.
    Memory, the graphics card and work between frames aren't shown, because no browser tells them for one card.
  - Network: requests, sizes and the last answer for each site. Never a path, header, body or key.
  - Storage: names and sizes, never what's kept. First what's on the server, a line for each kind (`desk/boards/stored.js`, the same count as
    "Performance here"): code, older versions, its story, its chat and the files in it. Then what the card has now. "Clear…" asks first, stops the card's code, then empties it and deletes its older saves; a sensitive card
    asks for its unlock too, and a board in play mode refuses.
  - Cords: how often, and the last thing that went through, shortened. Log: starts, problems and refused requests.
  - Hetu's own cards share the page and apps are other sites, so there the panel says what can't be known.

Errors: a card says its own failures. One it didn't foresee shows on it too, with "Report this", which opens the feedback form with
a line on the error, for the person to send or leave out (`desk/custom/trouble.js`). One over the board, not on a card, goes away after 12 seconds. A card's own problem (`card-said bad`) is a notice with a mark, tinted, that stays until the card runs again or it's put away. When a run fails on a card that's out of sight, a message over the board says so for 9 seconds, with a button that leads there (`sayFell` in `desk/desk.js`). The right-click menus of cards and the board have Feedback and Report, which open the same form
and say which kind of card it's about; Report brings the last error there from the past ten minutes. A report has the kind of card and error and the place in Hetu's code, never the error's words.

## Looks: Hetu in someone's own colours, sizes and parts

A custom card that calls `hetu.look` offers a look (for card makers, the Looks page of the docs), and the desk draws a row under it, **Use in all of Hetu**
(`desk/custom/look-row.js`). The tables of what may change, the cleaning, the contrast and the CSS are all in `desk/custom/looks.js`, for the server, the desk and the tests.

A chart someone wrote themselves (the docs' page Charts of your own) is code in a custom card, `<script type="hetu/chart" data-name="petals">`. The row under that
card (`desk/custom/chart-row.js`) puts it to use for every `hetu.chart`, or for those that ask by its name. `src/custom/components.js` keeps the code as it was at that press, and
looks at each read whether it may still run: not after "Let it run" was taken back, nor while its agent is paused. When a card draws, its page asks the desk, and
`desk/custom/draws.js` hands the numbers to a sealed page out of sight, one for each card and chart, all of it Hetu's own (`src/custom/draw-page.js`). The person's code is only in
the worker that page starts (`src/custom/draw-part.js`), with no way to other frames or addresses, and is ended after 200 ms. It answers with shapes, which are checked
number by number (`desk/custom/shapes.js`), and the card's page draws them over Hetu's own chart, which shows again when anything fails. Failures in other cards are told to nobody.
Hetu's own pages call `drawChart` themselves, so they never get another chart.

- Nothing a card sends gets into a style but a number in its range, a `#rrggbb` or a checked name. It's cleaned on the desk, on the server at the press, and again when it's read.
- It's kept with the person (`look` in `desk_settings`), as a copy from the press. No MCP tool reads or sets it, and it isn't in board files.
- **A window or place where Hetu asks for a yes keeps Hetu's own look** (`KEEPS`): windows, everything with `data-asks`, and `data-own-look` for the rest. A new one needs one of the two.
- `readable()` makes colours stronger until words have at least 5 to 1 on every background. `--bad` can't be changed.
- Every card written for Hetu is told the look, so a card whose data agents can't see can't set one: it could write that data into it. Of the names people give parts,
  a card is told only those that stand in its own code.
- A press counts only from a person, and not within 0.6 seconds after the row came, moved or changed.
- Safe mode, open boards, a card's test and pages brought from elsewhere show Hetu's own. "Look" in Settings takes it back.

## Mods: cards that change Hetu itself

A custom card that calls `hetu.mod` can change the cursor and leave marks behind the pointer (`desk/custom/mods.js`, `desk/custom/marks.js`; for card makers,
the Mods page of the docs, which has the Pixel trail card). It's tried on its card, and the desk puts a switch under it: **Use everywhere in Hetu**.

- In use, the code runs once more in a sealed frame of its own, out of sight. It's told where the pointer is, how it's pressed and light or dark. It
  answers with numbers and colours, which `marks.js` checks and draws. No code, markup or words of a mod get onto the page, since those could pass for Hetu.
- Marks are at most 12 px, near the pointer, and gone in 1.5 s, on a canvas that takes no press. A cursor is at most 32 px, points with
  a painted dot at or beside its main shape, and changes at most 10 times a second.
- A mod can't cover what Hetu asks. The canvas lies right over the board, so under every bar, menu, panel and window, also a new one. A question inside a
  card has the attribute `data-asks` (or its card the class `asking`), and a mark that would touch it isn't drawn, looked up at each drawing. **A new place
  on a card where Hetu asks for a yes needs `data-asks`.** On a custom card it's also a child of the card's root, so that a card lying over it makes room (`asks` in `desk/boards/sheets.js`). There, and while a window is open, a mod is told nothing and the browser's own cursor is back.
- One answer is taken for each move, within 0.3 s, so a mod can't draw while the pointer rests. A card's word on where the pointer is doesn't count while the desk
  itself last saw it on a question. Elsewhere a card could lie, which gets it marks in its own place at most: Chrome doesn't tell the desk that the pointer went into a sealed frame.
- A mod's frame gets no answer to requests, and what it saves or gives out goes nowhere. In a browser that can't seal custom cards, it could send out where the pointer goes,
  which the switch's row says there.
- Custom cards' pages say where the pointer is in them while a mod is in use, so the trail doesn't stop at their edge. Apps and web pages don't.
- What's in use, and which version of the code, is kept in the browser (`hetu-mods`), never on the server, and no MCP tool reaches it. Code by an agent
  waits for a press on **Use its new code**, also with the person's own change on top. If all since is their own (`onlyHers`), it goes on by itself.
- Mods run only while developer mode is on, which each person turns on for themselves, and only from the desk page: no MCP tool reaches it. The board without a sign-in has none. Off, those in use stay in the list and rest,
  the switch on their cards says why, and whoever had some in use is told once. Turning it off stops them in this browser's other tabs at once, and on another device once its page loads again.
- Safe mode runs none. A mod that doesn't answer for 5 seconds is put out of use, and the custom cards it held up start again. Where it shares the page's process and
  takes the page along, a note in the browser (`hetu-mods-busy`) is still there next time (Firefox too, where closing the tab ends the code first: a mod that
  hadn't answered for 2 seconds keeps the note), and all mods stay off until Settings turns them on. Their switch works in
  safe mode too, so `/?safe` is a way out when that note is missing.
- With the pointer still, nothing is drawn, sent or asked for. People who ask for less motion get the cursor and no marks.

## How much a custom card saves

`desk/custom/room.js` has both numbers. A card saves 200,000 characters of JSON and gives out texts as long, as much as a cord carries. An AI gets the first 16,000
of either (`cardFor` and `outsOf` in `src/custom/made.js`), and a card shown in a chat saves 16,000, since that goes through the MCP whole.

- What doesn't fit in one request (nginx lets 64 KB through) goes packed and in parts, `PUT …/cards/<card>/parts/<key>?n=&of=`. They wait in memory (`src/custom/made-parts.js`):
  a minute at most, three saves a person, 16 MB for everyone. The last part saves it, by the rules of any other save.
- A save over 16,000 characters that is larger than the one before asks for room first (`src/people/allowance.js`). Without it the card says that it isn't saved. Less always saves.

## Room a card asks for

`hetu.room(megabytes)` asks for up to 20 MB for one card, and `hetu.store` keeps pieces of up to 200,000 characters there, each under a name. The server's side is
`src/custom/made-room.js`, the desk's `desk/custom/made-room.js`.

- The question is one more of what a card needs a yes for (`v.needs`), so it's on the card, in Access and in the count there. "Allow all" covers it for the owner's own cards; a card with someone else's code has a yes of its own there, as for a site. It says the card's name and how much, and
  nothing the card's code wrote. "Not now" answers `false`, and it stays in Access.
- The yes is for one card with one artifact. New versions of the code keep it. It ends when code from a file or link comes into the artifact, when they take back that the code runs, and by
  "Take back" in Access. Then nothing new goes in, and nothing is deleted.
- Pieces come in as saves do, in parts, and go out one at a time as JSON. They're packed, and count in the person's 5 GB at every write (`card-room` in `src/people/allowance.js`).
- No tool of an agent's reads, lists or gives any of it. It's in no older save, board file, copy, pack, website or board kept on a computer.
- They go with the card's own row, when the card or its artifact is deleted for good, and with "Delete what it saved…", all of it.
- Performance, Storage on a card shows how much is used, and says when it's nearly full (90%).

## Older saves of custom cards

`desk_made_cards` has only the last thing a custom card saved. `desk_made_data` (`src/custom/card-saves.js`) keeps what it had before. "Content version history…" in the card's
menu (`desk/custom/card-versions.js`) shows them under the version of the code that saved them, and goes back to one. "Compare versions" there shows what changed between two (`desk/cards/README.md`).

- A save counts as `you` when someone pressed or typed in the card just before (the page's word, used only for sorting, since the card's code can save right
  after a press too), else as `itself`. Saves with `you` within two minutes are one version, and what was there before them is kept as well. `itself` gets one an hour.
- `before`: what each card with that artifact has when its code changes, in the same transaction as the new version, whichever way it comes (`addVersion`).
- `back`: what the card had when someone went back to an older one, so that can be undone.
- Kept for each card: the newest 45 of `you` and 5 each of `itself`, `before` and `back`, so 60 in all, as the privacy notice says. The same data twice in a row is kept once, and an empty save never.
- One card's take 2 MB packed at most (`MOST`): with large saves the oldest go sooner, but never the newest, nor the newest `before` and `back`.
- They go with the card's own row (`tidy`, also once a day for everyone), so a closed card keeps them while it waits on its board. "Delete it for good" deletes them at once, and so does deleting the artifact. "Delete what it saved…" in the card's menu deletes only them, or all of it. Both are
  calls of their own, ask for the unlock on a sensitive card, and can't be done by a card's code: its `null` is a save like any other.
- Going back (`goBack` in `src/custom/made-saves.js`) is a call of the desk's own page, never of a card's code or an agent. The page stops the card and saves what it has first. Without room to keep that, nothing goes back.
  With the code too, the older code becomes a new version for every card with it, under the rules of saving in the editor: not code that's held, not over unsaved changes, and
  a copy of the rows it can change is kept first.
- `turn` on `desk_made_cards` counts how often what a card saved was replaced from outside its code (going back, emptying). A page sends the turn it began from with each save, and an
  older one is refused (409, `turned`), so a second open page can't save over what came back. It opens the card again, also when `/desk/api/changes` tells of a newer turn.
- The window shows the card itself with the older data (`desk/custom/card-look.js`), sealed as on the board and only while the card runs there, so whatever asks before its code runs was answered. That
  frame is told the data, the colours, and what comes into the card on the board, as that card gets it and only while it may (`alongside` in `desk/custom/made-port.js`). It ends when
  that card stops or starts again. What it asks for is refused, except to see a picture the card on the board may see. What it says goes nowhere, and it can't be pressed or have the keyboard.
- "Drawn by code" has the older code that saved the data draw it, in the same sealed page. It's there only in a browser that can seal a card and not in safe mode, since elsewhere each
  version needs a yes of its own before it runs. Code that's held is never run.
- A shape (`desk/custom/fits.js`) is the names in some data and what kind each is, never what's in them. With an older save the server says how its shape differs from what the code of now saves
  (`fitOf`), learned from the newest 20 saves of that code on any card, so nothing more is kept. New code that hasn't saved anything yet has nothing to compare with, and then nothing is said. A group with ids, spaces or more than 24 names
  in it is a list by name, and its names, which can be someone's own, are left out.
- When a card's code breaks, its notice says what differs from what it had before its code changed (`changedOf`), if anything, with a button to that data. It doesn't claim that this is the cause.
- Code can state what it saves, in a script of the type `hetu/saves` with `{ kind, schema }` (`desk/custom/schema.js`: a small part of JSON Schema, compared as a shape). It's in the code, so it goes with each version by itself.
  Then that's what an older save is compared with, instead of what the code saved so far. `kind` on `desk_made_cards` is what the code that saved it called it, since the same shape can mean something else.
- The page of such a card gets `schema.js` and `made-convert.js` (`src/custom/saved-part.js`) and calls the card's own `hetu.convert` when the data doesn't fit. That's in the sealed page, so a preview, the editor, a test and a chat do the same.
  What it gives is a save like any other, and `before` has what was there.
- `src/custom/saved-check.js`: an agent's new code is refused when a card's data doesn't fit what it states and it has no `hetu.convert`. The refusal has only names that code states itself, and leaves out cards that are closed to agents. So is a new version that makes a cord on a board stop fitting (`mayStop`), until the agent says `anyway`. It goes by what both sockets state. A Work chat hears of the cords on its own board, and only how many there are on others. When a card at the other end came from someone else, the chat counts as having read a stranger's words (`src/agents/fit-told.js`).
  Before "Use its code too", the window says how many other cards have data that doesn't fit the older code, which sockets would lose a cord, and which cords stay in
  but stop fitting, by the kinds, forms and schemas both sockets state (`whyNot` in `desk/cords/matching.js`). A cord whose outlet states nothing isn't judged there, and one that doesn't fit now either isn't named.
- What comes in through a cord has a shape when it's JSON (`desk/custom/made-fits.js`). The open page learns it, and `desk_made_shapes` keeps it, at most 24 cords and 8,000 characters a card. The card says so when a name that
  was always there is gone, or of another kind, for 3 seconds: once the card before it has new code, or after 8 texts. "It's fine" takes the new shape too. All of them are also in the board's list of things to fix (`desk/boards/wrong.js`), to settle together. It goes with the card's older saves. No agent's tool reads shapes, and "Ask in chat" takes no names out of them.
- An agent reads them only with the owner's yes: for one card, one agent, and up to the time the question named (`src/agents/histories.js`). For newer ones Hetu asks again, and only when the agent wants them.
  The line at the foot of the window (`desk/custom/card-readers.js`) says who may, and lets one or takes it back. No tool of an agent's goes back to one or deletes one. How a yes ends, and what it never covers, is in `desk/agents/boards.md`.
- They aren't in board files, packs, copies, duplicates or offline copies. A card shown in a chat has none.
- Their packed size counts in Storage. When someone's room is used up, the card still saves and only the older one is left out.
- The nightly backups hold deleted ones for as long as those backups are kept.

A custom card that comes back with an older board, and for which nothing is kept, is named under "What doesn't come back as it was".
