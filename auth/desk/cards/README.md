# Cards

What every card has, whatever its kind: icon, border, name, how-to, the library, freezing, and packages of new kinds. File names count from `auth/`.

More pages in this folder:

- [Hetu’s own kinds of card](kinds.md): files, web pages, rows, items, tasks, the garden, lights, sources, and the cards about Hetu itself. Other kinds are with their subject: notes, sound, video, cords, agents, repos and custom.

## How it works

- Icons and colours (`desk/cards/dress.js`): each type of card has an icon and a colour. "Icon and colour…" in a card's menu gives
  that one card another, saved with the board (`icon`, `colour`), and "Back to default" takes it back. Agents choose from the
  same sets (about 500 icons, in groups, with a field to find one): for one card with `board_card_look`, or for an artifact with `artifact_make` and `artifact_update`, which its
  cards have until they get their own. A new type of card needs a line in `TYPE_ICONS`, and `test/dress.test.js` checks. It needs one in `BY_KIND` of `desk/agents/risks.js` too, for the symbols of what it may do (`desk/agents/README.md`).
  - Hetu's own icons are in `desk/shared/icons.js`. The rest are Lucide's (ISC licence), picked and named in `libs/icons/list.txt`, from which
    `libs/icons/build.mjs` makes `desk/shared/icon-names.js` and `desk/shared/more-icons.js`. The desk starts with only the names. The drawings come when a
    card or a board wears one or the picker opens, and a custom card's page gets just those its code names (`moreIn` in `src/custom/made.js`).
- The corner a card is resized from (`.grip` in `desk/cards/card.css`) takes a press just outside the card too: 12px round the corner, 16px
  zoomed out and 20px for a finger. Inside it stays small, since the card's main button is beside it. Its lines get stronger under the mouse.
  With Shift held, the card keeps its shape (`desk/shared/ratio.js`): let go, its width is on the grid and its height is what the shape makes of that. Pressing or
  letting go of Shift on the way counts at once. The code editor, and the corner of windows, chats and how-tos (`sizeGrip`), do the same.
- Borders (`desk/cards/edge.js`): "Border…" in a card's or a stack's menu, or in the bar for several chosen cards, puts a band just outside
  it, to tell it apart for any meaning Fran gives it: thick, double, or drawn from the card's id. The card's own colour and icon still
  say what kind of card it is, and what marks a card for a moment (chosen, up- and downstream, an agent at work) goes round the border.
  - Zoomed out, a line of 1px would be less than a pixel of the screen and fade, on some sides more than on others. So the lines of
    cards, borders and sockets get wider in four steps (`lineAt` in `desk/boards/camera.js`, `data-line` on the board, `--line` in `desk.css`).
    Nothing in a card moves for it. A new thin line on the board should use `--line` too.
  - The lines inside a card (fields, dividers, buttons, charts) are all `--hair` wide, never `1px`: 1px, and more once that would be
    less than a pixel of the screen (`hairAt` in `desk/boards/camera.js`). A custom card's page is told it too, with its colours, and a
    `1px solid` in the card's own styles is read as `--hair` there (`made-frame.js`). It's at
    most 2px on a sharp screen and 3px on an ordinary one, and a field or button takes that off its inside. `test/hair.test.js` checks.
    While the board is zoomed, a few cards get the new width in each frame (`desk/boards/hairs.js`): all at once, the browser would style the whole board again.
  - Borders are drawn at half strength, so they stay behind what's on the cards, and in full on the card you point at or have
    chosen. "Stronger borders" in Settings shows them in full (saved per
    person, `strong_borders` in `desk_settings`). What marks a card for a moment is never dimmed.
  - It leaves a gap for each socket (`gapsOf`, `fitEdge`), as wide as the socket and the same whether something is plugged in or not. A dot that would be
    cut goes whole, and the others stay where they are. Pieces under 24px between two sockets go too, so a row of them has one gap. The gap for the
    round socket comes and goes with it (`.whole` and `.parted` in `desk.css`). Something new that hangs over a card's edge needs a line in `fitEdgeOf` (`desk.js`).
  - Its colour (`edgeColour`) is grey, one of the colours cards can have, or any other as `#rrggbb`. That one is drawn darker on a light
    board or lighter on a dark one where it would be hard to see (`shades`, at least 3 to 1 at full strength). Since a border can have a state's colour,
    a state is never told by colour alone.
  - "Dots", from its id: seven groups of 1 to 6 joined dots, odd ones open and even ones filled, as in the River Chart, over and over round the card. The
    same id always gives the same dots, at any size and in any browser (`dotsOf`; changing it changes every such border). A copy, or a card
    installed from a file, has a new id and so new dots.
  - Saved with the board (`edge` and `edgeColour`, since version 31), in board files (since version 6) and in the library. It shows on the shapes from far away too,
    but not on whole groups (under about 18%). Agents see it in `board_get` as `border` and `border_colour`, and have no tool to change it.
- Any card can be renamed: "Rename…" under Look in its menu, or a double-click on its name. The name (`name`, up to 60 characters, since version 50) is
  for that one card on that board. The card's own title stays beside it: the start of a prompt, a note's title, an artifact's name. An empty field, or
  "Call it … again" in the menu, shows that one again. The rules are in `desk/cards/dress.js`.
  - It shows wherever the card is named, also from far away, on cords, in undo and in versions, and an AI further on is told whose text it reads by it.
    So changing it on a sensitive card asks for the check.
  - A custom card called something else shows "Name (Artifact)" wherever a yes is asked for, so no name, also one from somebody's file, hides whose code it is.
  - Stacks, Records cards and loops have one name, their `title`, and a board card has its board's; renaming changes those. A double-click on a stack
    or a board card still opens it.
  - Board files carry it (since version 10), but not for an app or a note, where it may say what somebody has. A copy and a card from the library keep it.
    Agents see it in `board_get` as `renamed_to`, and have no tool to change it.
- A card's bar gives its name room first (`desk/cards/bar-room.js`). Buttons that don't fit beside it fold behind one "…", which lists them by name. They fold
  in one order on every card (`ORDER`), the least used first, and a long name takes at most half the bar. Closing it, a lock, a chat with something in it and a
  switch that's on never fold. While something behind "…" is open, "…" is in the card's colour, as the button itself would be. A new button on the bar needs a `data-act`
  and its place in `ORDER`, or it never folds. The phone's bar has its own few (`phone.css`), and so has play mode (`corner.css`).
- The story of Hetu's own cards, which people see as its card version history (`desk/cards/hetu-story.js`, `src/cards/hetu-story.js`): "Card version history…" beside "How to use it" in the menu of a card of Hetu's own
  opens what changed on that kind of card, by day, the newest first. An agent reads the same with `card_howto` (`history`).
  - **A pull request that changes such a card adds one file**, `src/cards/story/<its branch, without claude/>.json`:
    `{"cards": {"slider": "new: Goes below 0."}, "asked": "can it go below 0?"}`. A line begins with a word from `desk/agents/kinds-of-change.js` (people read Added for `new`) and says in one
    plain sentence what the person notices. `asked` is only for the owner's own words, copied, or `{"slider": "…"}` when they were about one of the cards.
    `pr` is the number, once it has one. Nothing private: it's kept in the repository. `test/cards/hetu-story.test.js` checks it.
  - Such a file has no date. The server notes when it first had it (`desk_hetu_story`), which is when it went live there. What went live until
    release 78 was written down afterwards, with its dates, in `until-release-78.json`.
  - "Not live yet" lists the files that open pull requests of this repository have and the running Hetu doesn't, read with the owner's GitHub token when
    the window opens. A pull request without a file isn't in it. Those from copies of the repository are left out, and whatever they say is only shown as text.
  - A card made yours has that in its own card version history ("Hetu's Slider", under its versions): what came to Hetu's version after it was made (`desk/agents/story-hetu.js`).
  - Only the owner gets what was asked for, the pull requests and what's on its way.
- How to use a card (`desk/cards/howto.js`): the book on a card's bar, or "How to use it" in its menu, opens a few lines beside it, with its
  sockets listed under them. It's a leaf of the card. Hetu's own kinds have theirs in `HOWTOS`; a new kind needs one (`test/howto.test.js`). App cards have none.
  - A custom card has one only when somebody wrote it: an agent (`howto` in `artifact_make` and `artifact_update`), or its owner on the
    desk. It's kept with the artifact in `desk_made`, so all its cards share it, and changing it makes no version and opens no card again.
  - An agent reads the same words with `card_howto` (`src/howto.js`), by card, artifact or kind. It can't replace what Fran wrote without having read
    that (`howto_from`). One that came in someone's board file is marked as a stranger's words, for them and for agents.
- The library (`src/cards/library.js`, `desk/cards/library.js`), for owners only: cards kept to use again on any board. "Save to library…" is in a
  card's or a stack's menu and in the bar for several chosen cards. What's kept is in the + panel ("Your library"), the quick search and,
  when chosen in Settings, the quick menu.
  - It's a copy in `desk_library`: later changes to the card don't touch it, and adding it makes new cards. Saving such a card again
    offers to update the one it came from (`desk_library_cards` remembers which).
  - What goes in follows `KINDS` in `src/boards/boardfile.js`, so a new setting is decided once for both. It never holds answers, past runs, stored
    data that wasn't ticked, rows, whether something is on, or what agents and API keys were allowed. A note leaves an empty place. Unlike a file, it keeps
    a router, an app and a Browser card's address, since it stays on this Hetu. A folder's copy keeps the ports that had a cord across its edge.
  - The popup asks which settings to keep as the default (`desk/cards/library-keeps.js`, `src/cards/library-keeps.js`), when there are any: new cards from the
    library begin with the ticked ones. One of Hetu's own cards is one row: what `TAKES` in `desk/boards/paste-rules.js` lists and isn't as on a new card (`STARTS`).
    Unticked, it goes in as new. A custom card has a row for each name it saved, by the rules of "Paste settings": an id, a long text, anything big, and a name
    like a key's or a password's aren't ticked at first, nor is anything of a card that's closed to agents.
  - A sensitive custom card has no rows. When a
    card's code states what it saves, ticks that leave out something it needs are refused.
  - What guards a card is kept with it (`src/cards/library-marks.js`) and is on each card taken out, as with a duplicate: whether it's locked or private, and
    whether something private, feedback or rows reached it. The card it was saved from is looked at again then, and the stricter counts.
  - Agents may hear what each is called and does, and its sockets (`forAgents`), when they look for a card (`src/custom/find.js`). Never its code, prompts or settings, and nothing of one with something private in it.
  - A custom card's code is kept with it. Adding one uses an artifact that has the same code, or makes one (`bringBack` in `src/custom/made-bring.js`).
    Code from someone's file that was never let run still asks, and what came from a file stays known as that.
- The same picture twice (`desk/cards/shown.js`), with "Stable layout" off: a Webcam, Screen, or Image or video card folds to its bar as it's first plugged
  into a Filter, Capture or Look for card that shows its picture (`showOnce` in `desk/desk.js`), and opens again when the last such cord or card goes.
  It's one step for undo together with the cord. Opened by hand, it stays open; collapsed by hand, it stays that. The board says which it is
  (`collapsed`: `'aside'`). A filter or a custom card never folds, since its slider or buttons are on it; a Lights card and a custom card aren't
  taken to show the picture. It runs on while it's folded. On the bar of a Webcam or Screen card, however it was collapsed, a button shows whether
  it's on, with the red dot, and stops or starts it (`turnButton`).

## Compare versions

"Compare versions…" in a card's menu, and a button over its list of versions, open a window with two versions of what the card holds and what's different
(`compare.js`). It starts with what the card has now against the version before, and any two can be chosen. It only reads.

It goes by the type of the content and not by the kind of card. A reader for each kind (`compare-sources.js`) gives the parts of a version, each with a name and
a type, and a view for each type (`compare-views.js`) shows two of them:

| Type | What's shown |
| --- | --- |
| `text` | one text, with the words that went crossed out and the new ones marked. Long unchanged stretches are folded |
| `value` | the old word or number and the new one |
| `picture` | side by side, or one over the other with a slider |
| `clip` | side by side |
| `file` | as text or as pictures when both files are, or else a link to each |
| `data` | what a custom card saved, setting by setting, with the names its own page has for them. Its code is read for those names and never run |

- Kinds that keep versions are in `compare-kinds.js`: notes, files, Semantic, Picture, Video and custom cards. All others keep only what they have now, and their
  settings are in the board's version history. For a new kind, add a line there and a reader.
- A note is saved every few seconds, so saves by one writer less than 10 minutes apart count as one version (`stretches` in `compare-rules.js`). The rest are in the menus under "Other saves".
- A Semantic or Picture card whose prompt was edited since its last run has that prompt as its current version.

## Frozen cards

A card they don't use any more but keeps can be frozen, from its menu, for all the chosen cards, or for the cards in a stack. It stays on the board as a blurred, faded picture of how it
looked, with "Frozen" and the day over it and a button that unfreezes it, and nothing in it runs. The rules are in `desk/cards/frozen-rules.js`, the picture and its notice in `desk/cards/frozen.js`.

- `frozen` on a card in the layout is when it was frozen (board format 60). A page from before that doesn't know it, so what it saves keeps the card frozen (`keepLook` in `desk/boards/layout.js`).
- Its page, drawing, sound and camera are taken out of the desk's page, also on a board that goes on in the background. On the server its timers, webhooks and AI don't run
  (`awake`), and it starts nothing. What it holds, its code, its chat and its cords stay.
- Its cords are drawn as resting and carry nothing: a card after it is as if it weren't plugged in. The menu names those cards first. Which cards a yes is about is still worked out from
  all the cords there are, so freezing never makes a yes reach further.
- Copies of it are frozen too. Undo works for both ways. Unfrozen, it opens by the usual rules, so code that waits for a yes still waits, and a timer counts from then.
- Agents see that a card is frozen (`board_get`, `card_tools`). They can't use it, and no tool freezes or unfreezes one.
- The picture (a card's chat takes one the same way, `desk/agents/marking.js`): the card is drawn once by `stillLook` (`desk/cards/still-look.js`), without passwords or other sites' pages. The desk can't see into a custom card, so that card's own sealed page
  draws it, and what it answers is only taken as a WebP, PNG or JPEG (`safeStill`), never as an SVG: a short one can take for ever to draw, and would stop the desk at each visit. An app's or a Browser card, and one whose code isn't running, has no picture, and shows its icon.
  Where a browser doesn't let a page be drawn onto a canvas (some Safaris), a custom card shows its icon, and of the desk's own cards the drawing itself is kept, as an SVG. That is sent out as plain text only, and shown in an `<img>`, where nothing runs or loads.
- The server keeps one picture a card, up to 1.5 MB (`src/cards/frozen.js`), counted in each person's room, and forgets it a day after the card runs again or is gone. In the open board and offline it lasts as long as the page.
  It shows what was in the card that day: a note or row deleted later stays in the picture until the card is unfrozen or gone.
- The blur is only drawn over it (`desk/cards/frozen.css`): the picture that's kept is sharp, so it hides nothing from who can open the board.
- In safe mode a frozen card shows its icon, and no picture is fetched.
- What feeds a sensitive card can't be changed without the check while it's frozen either (`cordsAt` in `src/boards/locks.js`).

## Packages: new types of card, and the things they stand for

A package (`src/cards/packages.js`) is one JSON file with up to 12 types of card, described for its makers in `desk/docs/packages.md`. Hetu brings one
of its own, Real things (`desk/packages/things/`: `package.json` and one page for each type, with `card.css` and `card.js` put into each). Only an
owner adds, removes or uses them, from the desk page itself. No tool of the MCP reaches any of it.

- **A type is a custom card** (`desk_made`), so all that holds for those holds here. `desk_package_types` says which artifact it became. One from a file
  is held until it's let run, and stays marked as somebody else's. Hetu's own aren't held: they're known by the hash of everything in them.
- **The name, release and maker are what the file says.** A package is known by its hash. So one with a name you already have stands beside
  the first and never replaces it, and nothing updates by itself. What it adds is what was shown: the page sends back the hash it saw.
- **No sites, no keys.** The format has no place for them, and a type whose artifact got a site since can't take an item.
- **One item for one card.** The person chooses it in Hetu's own window (`desk/cards/things.js`), never in the card. The server keeps it by the card's id
  (`desk_things`), apart from the board, so a board file, a copy and an older version of the board don't carry it. The type is checked again each time.
- **What the code gets**: the item's name, count, box, tags, notes and the type's own facts (`desk_thing_facts`, by item, so two cards of one item
  know the same). No price, address or number. The photo is drawn by the desk over the card, since a picture's address would be a way out.
- **Private from then on.** The card is held as one that items reach (`src/cards/private.js`), for good, because its code can keep what it saw. An agent can't read
  it, and its code can't be given a site. A copy of the board on a computer holds what its code saved, as for cards that rows reach, but no item, facts or number.
- **Before it has one too**: an agent changes no code, sockets or sites of a type that takes an item, and plugs no such card in, straight or by a detour.
  Otherwise the cord or the code would be waiting there when the item comes. The window names what a card is already plugged into. Another item, or none, ends a yes to send or to be used by an AI card.
- **Removing a package** leaves its cards on the boards, without their items. Types on no board go. The facts stay.
