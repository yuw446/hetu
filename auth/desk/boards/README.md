# Boards

How a board is saved, found, set up and kept in step between devices. File names count from `auth/`.

More pages in this folder:

- [Moving round a board](moving.md): zooming, going from place to place, finding a card, and what shows from far away.
- [Arranging cards on a board](arranging.md): collapsing, stacking, tidying, copying and moving cards, boards inside boards, and undo.
- [What runs on a board](running.md): the order cards run in, how a card at work looks, boards in the background, and what a board asks of the device.
- [Keeping and sharing boards](keeping.md): closed cards, versions and their signatures, sensitive cards, board files, a stack as code, and boards kept on a computer.

## How it works

- `src/boards/desk.js`: saving boards. Each layout carries a version (`v`), and a change of shape adds a step to `migrate()`.
- `grow-rules.js`, `growing.js`: how many cards a board holds. It starts at 40. When it's full, the board asks and they can let it hold 80, 120 or 160 (`most` on the layout), with
  more cords and text to match. 160 is as many as one page runs (`nest.js`).
  - Whatever adds cards on the desk asks `grows()` first, or `fits()` where it can't wait. Without a yes nothing is added. `migrate()` cuts nothing below 160.
  - Agents can't: `put()` turns down a save by `claude` that has more room than the board. They ask with `access_ask` (`src/agents/access.js`, the rule `grow`).
  - Room is never taken back, also on going back to an older version. A page from before layout v68 sees 40 cards, and `keepGrown()` puts back those it never saw.
  - The desk without sign-in stays at 40, and so do board files and `board_make`.
- **Boards to look at.** `desk.look()` (`src/boards/desk.js`) gives every board as `desk.list()` does, but frozen and kept until one changes. Whatever
  only reads the boards uses it: reading them all from their text took the server 10 ms or more for each question about one card, and a
  board that opens asks dozens. Use `desk.list()` for boards you're going to change.
  `desk.all()`, which has the closed ones too, is only for looking as well. What's asked for every card of a board (`src/agents/uses.js`) works out what all
  of them share once, first.
- What changed elsewhere (`lookForChanges` in `desk/desk.js`): a page in view asks every 4 seconds which boards, artifacts and rows have a
  newer version, and takes in those, beside what's unsaved. It asks for just those boards (`stateWith` in `desk/shared/api.js`, `/desk/api/state?boards=…`),
  since all of them weigh hundreds of kilobytes. An answer that hasn't come in 15 seconds is given up, and one that hung while
  the computer slept is given up as they come back. A page that opened from this device's copy, since the server was away, goes on asking.
  A save that didn't get through is sent again after the next look that does. While a card fills the window, changes made elsewhere wait, but changes made here are saved, with that card in its own place and size
  (`desk/boards/rest.js`). A run goes by the saved board, so it starts only once the board and its prompts are saved; if they can't be, the card says so and nothing runs.
- **At once, and not only every 4 seconds** (`hearing.js`): on each save Hetu tells that person's open pages which version each board has now (`saved()` in `src/agents/live.js`, an event of its own on
  the line that `desk/agents/ais.js` holds open, `/desk/api/ais`). A page that lacks one looks right away. It never asks for its own save, and waits while a card is dragged. A change is saved
  0.6 s after the last one, or 0.15 s while somebody works on a board of theirs or they have Hetu open on another screen, and then at least every half second while a slider moves. Saves go one at a
  time. Without that line, as for someone who can't connect an AI, the look every 4 seconds brings it.
- What changed is shown (`desk/boards/changed.js`, and for cords on the cords themselves, `desk/cords/lately.js`): whoever changes a card for the person calls `aboutToChange(ids)` first (`showChanges` for what came from elsewhere and
  for undo, `ai.js` for prompts, `serving.js` for an agent using a card, `made.js` for new code). It keeps what the card's controls say and looks again a few times: the card
  gets a ring for 2.6 s with what changed, each control that moved a mark, and a slider glides (`glide` in `desk/shared/driven.js`). The new value counts at once: the glide
  only draws the thumb elsewhere, so no chain, save or cord hears of the way there. An agent's change, or another device's, is violet, and the person's own Undo has the board's colour.
- The first board (`src/boards/welcome.js`): someone who opens their desk for the first time finds a board called Welcome, with a Guide card
  (`desk/boards/welcome.js`, short pages; the ones on the Hetu client and on connecting an AI show only to an owner, who can have those) and a few cards that are joined up already, and an empty board of their own beside it, then the boards that come with Hetu for a look (below). Its cards
  are ones everyone who signs in can use, and nothing on it starts by itself. Two Semantic cards show a chain: they run once this
  person has added a key of their own, which the guide's page about them leads to, and pressed Run. It comes once (`desk_welcomed` remembers), also to someone
  whose only board is the empty first one, never changed. "Show the guide" in the Hetu menu opens it, or makes a new one. A Guide stays out of board files and the library.
- The boards' tabs (`desk/boards/tabs.js`) are down the side, or along the top for someone who turns off "Boards down the side" in
  Settings. The side bar goes narrow, to only the icons: the bar slides and the
  cards stay where they are, since the board changes its size only once (`slideSide` in `desk/desk.js`). Its rows slide to their places when a
  group opens or a board moves. Neither happens for someone who asks for less motion. A phone has the boards in a list under one button, and the open board
  (no sign-in) has them along the top. Boards can be put in groups from a board's menu, with "New group", or by dragging.
  Several can be chosen: Shift-press for all from the last to this one, ⌘ or Ctrl for one more or less, and by presses alone after
  "New group" or "Choose several"; then they're grouped, taken out or dragged together. Each group lies on a colour of its own, one of the
  cards' set: it gets one by itself, and its menu has the others. A group
  goes in another the same ways, up to three deep and never in itself (`desk/boards/tab-tree.js` has the rules): what it holds goes along, its number counts
  every board in it, a folded one stands for all of them, and "Take out of" brings it one level out. Along the top a group in a group is a menu in its menu. A group
  folds at the side and on a phone, and along the top it's one tab with a list. Where the tabs are and the groups are saved per
  person (`tabs` in `desk_settings`: `{ top, groups: [{ id, name, boards, colour }], order }`; a group's `boards` may hold ids of other
  groups too, and `src/boards/tabs-kept.js` refuses loops, a fourth level and anything in two places), not in the boards, so a board that's shared
  or exported takes no group along. What's folded, and a narrow bar, are saved per person too
  (`folded` in `desk_settings`: `{ groups: [id], narrow, foot, peek }`, `src/boards/folded.js`), so every device shows the same (`desk/boards/tab-folds.js`). A device
  sends only what it changed. A window under 1000 pixels wide keeps a bar of its own, narrow at first, and
  the open board keeps everything in the browser. The arrow at the side bar's bottom right folds the rows at its foot into one row of icons (`foot`, `desk/boards/bar-few.js`),
  and New board and New group are one + there. "Waiting" (`desk/agents/README.md`) is among them, with a dot while something waits, and stays in a narrow bar then. What has to be read (safe mode, unlocked cards, stopped runs, runs used up), and pinned cards stay rows, and
  the tokens used and the trusted agents are in the Hetu menu then. Trust never goes without a sign: while its shield is folded away, the arrow has a small dot and says who is trusted. The bar's right edge (`desk/boards/bar-edge.js`) makes it 208 to 480 pixels wide, half the window at most: this device's own, like the size
  of a window (`shared/leaf.js`). Pulled in further it's the narrow bar, and twice pressed it has its usual width. Meanwhile the board lies under the bar and changes its size only
  at the start and the end, like when the bar slides.
  In the narrow bar two letters of its name stand for a group, and for a board with no icon of its own (`desk/boards/letters.js`, `narrow.css`). The first group is as far from Hetu's mark as groups are from each other.
  A board an agent made has a spark on its tab until it's opened, on any device (`opened` in `desk_makers`, `src/boards/unopened.js`, `desk/boards/unopened.js`). An open desk hears of that with its next look for changes, and one opened without internet is told later. No agent is told which boards were opened.
  In the narrow bar the spark is an orange dot, a green one is
  a board that runs in the background, and a gold one a yes that's waited for.
  "Side bar opens on hover" in Settings (`peek` in `folded`, off at first, `desk/boards/bar-peek.js`) opens a narrow bar while it's wanted: a mouse that rests on it for a
  quarter of a second, a finger that holds it, or the keyboard in it. It lies over the board, which keeps its size and place, and it folds when the mouse leaves, at a touch elsewhere or after a finger opened a board, and when the keyboard
  leaves or with Escape. A menu, a name being typed, a drag or a window keeps it open. While it's open its button says "Keep open", which makes it the wide bar. A finger's hold on the
  narrow bar opens it, so there a board is picked up, or its menu opened, in the open bar. The copy of Hetu on a computer shows no
  groups yet. A board that's a card on another still has no tab.
- Before the boards stand two sections (`desk/boards/shelf.js`), each only while something is in it: Running, the boards that run in the background
  ([What runs on a board](running.md)), each with a button that stops it, and Pinned, the ones pinned with "Pin to the top" in a board's menu. A board in them
  also keeps its place among the others. Down the side they stay while the rest scrolls, and on a phone they begin the list. Along the top there are only the
  pinned ones, by name after a pin. The open board stands in Running from when it's opened, if it will go on, so nothing moves as they leave it. Pinned boards are put in order by dragging, or with Alt and the
  arrows (`desk/boards/shelf-carry.js`). At most 12 (`MOST_PINS`) are kept per person (`pinned_boards` in `desk_settings`: ids in order, `src/boards/pins-kept.js`), so they're
  the same on every device, which sends only what it changed, and an open one hears of the others' with its next look for changes. An agent pins with `board_pin`, `board_get` marks the pinned ones, and `board_view` says which run.
  The copy on a computer and the open board have no pins.
- A person has room for 300 boards (`MAX_BOARDS` in `desk/boards/layout.js`). With more than 12 there's "Find a board" by the tabs, and ⌘K or Ctrl K
  anywhere but in a text: the quick search (`desk/boards/search.js`) over all of them, also those with no tab.
  The server keeps the boards of whoever looked last read and ready (`look` in `src/boards/desk.js`), since reading 300 from their text for each
  question takes most of the time. A browser keeps them for when there's no connection (`desk/boards/kept-boards.js`): when they don't all fit,
  only the ones with unsent changes and the open one. All of a person's boards together may hold 3 MB (`MAX_DESK_BYTES`), since the server
  reads them into its 256 MB at once: `put` and `openAgain` refuse what would go over it, and never a save that makes a board smaller.
  An agent hears the names of all, and more of the 40 changed last.
- "Open in a new browser tab" (`desk/boards/newtab.js`) is in a board's menu (under Share on its empty space) and under the gear, and the middle button on a board's tab does the same
  (⌘ or Ctrl and a press chooses the tab instead). It opens the board's own address. Each tab of the browser remembers its board (`sessionStorage`), so
  loading one again doesn't bring the board of the other; a new one starts where they were last. A board that ran in the background stops in the tab it's
  opened from, or it would run twice. The same board open in two tabs works like on two devices: each takes in what the other saved. It isn't offered
  from the Home Screen or the Dock, where there are no tabs, nor without sign-in or in the copy on a computer, whose boards are kept for one tab.
- Boards and groups are carried to another place with a mouse, or with a finger that holds first (`desk/boards/carry.js`). What's in hand goes
  with the pointer, above a finger, and a gap opens where it will be. Over a folded group it goes into the group, which opens after a moment
  (along the top as a list under it) and folds again if it's left. Near an end the tabs scroll. Escape, or letting go away from the bar, puts
  it back. A finger that holds and lets go without moving gets the menu. Alt and the arrows move the focused one. Ctrl or ⌘ and Z takes
  back the last change to the tabs or the board, whichever is newer; the steps of the tabs are kept until the page is loaded again.
  `order` has the ids of boards and groups as they stand, and is there once something was moved or grouped; without it boards stand by
  their position. Each place is measured once, when something is picked up, without a gap: a list that opens meanwhile mustn't scale. The
  class while something is held is on the bar alone, since one on the page restyles every card in Safari's engine.
- The board's own room (`desk/boards/room.css`): what's free between the side bar and the open chat or X-ray's panel, and above what lies under the board. The board
  and everything that floats over it go by it, so all of it moves when the chat opens, closes or is resized. Something new that's put straight on the page has it by itself:
  `var(--board-mid)` is the board's middle, `var(--board-wide)` its width, `--beside`, `--at-right` and `--at-foot` what's taken. `styles.test.js` refuses `50%` and `100vw` there, which go by
  the window. A script asks the stage for its box and watches its size, as `standBars` (`bars.js`) does for the bars at the bottom and `makeFloat` for windows that can be moved.
- The bar of a pressed card or cord, and the one of chosen cards (`desk/boards/movable.js`), can be put anywhere on the board: dragged by the grip or by anything else on them, or with the
  arrow keys while the grip has the keyboard. They have one place, kept on the device, and are drawn to the board's sides, its middle and what floats there (`shared/floats.js`). In the
  middle they stay there at any width. Let go of near where they started, they're back there, where `standBars` has them. Fill them with `fillBar`, which keeps the grip. A phone doesn't show them.
- Board settings (`boardSettings` in `desk/boards/board-menu.js`): the gear at the board's top left has everything there is to set on the open
  board: its name, icon and colour, who runs its AI and its group on the first level, its export under Share, and its versions, its performance and the settings for all boards under More.
  Inside a board that's a card, it's about that board. On a phone it stands in the bar, beside the board's name. It's away while a card
  fills the board or all boards show. The Hetu menu
  (the logo with “…”, `renderMenu`) is only for what isn't about one board: put a new board setting under the gear, not there.
- A board has an icon and a colour too: "Icon and colour…" under Settings in its menu, or `board_look` for agents. Saved in the
  layout (`icon`, `colour`). The colour is `--theme`, which the main buttons (`--go`, with `--go-fg` on it) are filled with,
  in custom cards too. Orange without one, as in `COLOURS`: grey looked like a button that's off. `test/dress.test.js` checks that what's on the button can be read in every colour.
- Play mode, a locked board (`desk/boards/fixed.js` has the rules, `guardFixed` and `held` in `desk/desk.js` keep them): the padlock beside the
  gear. In play mode everything can be used and nothing changed by mistake: sliders, knobs, Start and Stop, chats, rows, tasks and
  stacks work, and notes are read and ticked but not written in (a tap on one would bring up a tablet's keyboard; the pencil on a note's bar opens that one, see `desk/notes/README.md`); moving, sizing, closing or adding cards, cords, stacks, looks, prompts and settings don't. Trying says so, with an Edit button.
  - Sockets with nothing plugged in are hidden, with their names: on top and below, the tabs of a card's controls, a stack's, and the round
    one for agents. They're only out of sight (`IDLE` in `desk/desk.js`, and the same list in `desk/desk.css`), and no card moves or changes size.
    With "Stable layout" off, the ones in use close up to the left, and up a card's side, with their cords (`closeUp`), and go back when
    play mode ends; nothing of that is saved.
  - "Stable layout" in Settings (`stable()` in `desk/desk.js`, `stable_layout` in `desk_settings`) is one setting for the whole desk, on
    until a person turns it off: on, things keep their places, even with gaps. Whatever would move things by itself, only to look tidier,
    asks it first.
    A card's border closes where one was. The ones in use show no name or mark when pointed at or tapped (`nameSockets`, `hushSocket`);
    a press opens their menu, and Shift still shows the marks to someone who hid them.
    They're dimmed too (a paler colour in `desk/desk.css`), until pointed at or reached by keyboard. Cords keep their colour.
  - A card's bar has only the button that fills the window, and the one that comes back; a stack's also starts and stops what's in it.
    While a card fills the window, the board's own buttons at the bottom (add, undo, zoom, held keys) are away (`controls.css`).
    How to use it, collapsing, opening a stack and the rest are in the card's menu (right-click, or hold a finger on it). A collapsed card
    has the button too, so what's in it can be seen.
  - In a right-click menu what would change the board is grey (`fix: true` on an item, `asFixed`). With "Stable layout" off it isn't there at all
    (`usable` in `desk/boards/fixed.js`), nor is anything else that can't be used, nor a submenu with nothing left in it.
  - Shift and a drag, or Shift, ⌘ or Ctrl and a press on a card's bar, would select cards: the first time on each visit to the board a note says that
    can't be done in play mode, with the Edit button (`noChoice`).
  - No card or cord is singled out: a press doesn't choose a card or show its connections, and F does nothing. What's
    in a card works by mouse, finger and keyboard as ever. A press does bring a card that lies under another to the top, or its buttons
    couldn't be reached, but only on the page: the board keeps its order.
  - On a phone there's no lock beside the gear, since the board's name needs the room: the gear's menu has Play mode, and while it's on
    the gear wears the padlock.
  - It guards against slips and nothing else, so one press ends it and the server refuses nothing: agents, and other people's pages, go
    on as before. What needs protecting has sensitive cards and safe mode. In the code it's "fixed", since "locked" is a sensitive card,
    and "play" is what a synth card does.
  - It's for one person and one board (`locked` in `desk_settings`, a list of board ids), and follows to their other devices with the next
    look for changes. It isn't in the board, so it's no change to undo and isn't in its versions or files. Without an account, and in the
    offline copy on a computer, it's kept in the browser.
  - Locked controls (`desk/boards/clamping.js`, "Lock the controls" in the board's menus): everything play mode holds, and what's on the cards too, so a
    finger that scrolls past a slider moves nothing. Sliders, knobs, pads, buttons, fields, ticks and notes take no press or key. Looking goes on: scrolling, zooming, filling the
    window, links, menus, a card's chat, and questions that wait for a yes (`data-asks`). So do cords, timers, and agents, which hear of it in `board_get` (`controls_locked`).
    - It's a switch beside play mode, kept the same way (`clamped` in `desk_settings`). The padlock is a whole one then, and pressing it, or Unlock in the note, leaves the board as it was before:
      open, or in play mode. A mode doesn't change it.
    - Hetu's own cards: `PRESSED` and `FREE_STILL` in `fixed.js`, and the same lists in `clamped.css`, which takes the presses away. A new control that isn't a button or a field goes in both.
    - Custom cards: `desk/custom/clamp.js` in the card's page keeps a person's presses and keys from its code. Links and what has `data-look` still work. Files dropped on it do nothing.
      A web page in a card is only looked at and works as ever.
  - A new setting a card saves in the board goes in `SETS`, a new kind of card with fields that are settings in `SET_UP`, and a button that
    changes a setting gets `data-set`. A field that's for use has `data-free` (or `data-use`, which sensitive cards read too). A new way to
    change a board begins with `if (held()) return;`, and its menu item says `fix: true`.
- This board (`desk/boards/board-cards.js`), behind the shield: one window with a tab for each thing that goes for a whole board, now Users (who may do
  what there, `desk/agents/README.md`), Access and Closed.
- The graph (`src/boards/graph.js`): the graph service on this server reads the owner's boards at `/admin/graph`, with `ADMIN_TOKEN`: cards and
  their titles, Semantic cards' prompts, what each trigger waits for, and the cords. Not where cards sit, answers, runs, webhook addresses, keys or
  what custom cards keep. A card that feedback reaches goes as its kind and cords alone.
- Maps: a board that shows something made of parts, with a card for each part and a cord for each link (`src/boards/map.js`, `src/boards/place.js`; the
  cards are drawn by `desk/repos/repo.js`). A map is plain JSON and may be of anything; its shape is at the top of `src/boards/map.js`. The board is
  a picture: nothing runs through its cords, so they may go in a circle. A card says whether its words come from the source, from
  elsewhere or from an AI, and lists all of its links. The strongest links get cords, about 1.6 for each part. The cards' places come
  from the links alone, and are the same every time. A map is kept as long as a board shows it, and the last 60 besides.

## Values from cards in the bar

An owner can pin up to three values from custom cards to Hetu's own bar, such as an overall balance: right-click a card's text outlet, **Pin to
Hetu's bar…** (`src/boards/pinned.js`, `desk/boards/readouts.js`; what counts as a value is in `desk/boards/readout-rules.js` and, for card makers, in the Ports page).

- They're at the bottom of the side bar, at the right of the top bar, and under the boards in a phone's list. Pressing one opens its card.
- Hetu draws the value. A card gives a number, a state and how many amounts are missing; the name, unit and icon are fixed at the pin, and the
  person words the name. No code, markup or other words of a card get into a bar, a menu or Settings. That's on purpose: it could pass for Hetu.
- Only the desk page pins, renames, moves, keeps and unpins. No MCP tool does. Pins, keeps and unpins are in the trail, values never.
- Pinning keeps what's in the card from agents for good, with the cards it feeds (`hold` in `src/cards/private.js`), or `board_get` would say the value.
- A card runs only on an open board, so the last value stays in the table `desk_pinned`. It isn't in the desk's state, which browsers keep for
  offline, nor in a board's file, a copy on a computer or the graph. Offline, the bar has the names and no values. The value goes when the
  card or the pin does; the pin itself waits a day, for undo.
- A value is of the code that was pinned. When an agent changes the code, the last value stays, dimmed with a "!", until the person has the card in
  front of them and presses **Keep it in the bar**. A change that's all their own
  goes on by itself; one saved on top of an agent's change, or with an agent's suggestion in it, doesn't. Nothing is taken from code that's held or on trial, or from
  a card that people's feedback or the Connected AIs card reaches; such a card can't be pinned either.
- The eye hides all of it in that browser. The page then doesn't ask for the values at all.
- "?" means amounts are missing, and "3d" that the value is three days old.

## Cards in the bar

An owner can pin any card or stack to Hetu's bar as a way to it: right-click it, **Pin to Hetu's bar…** (`src/boards/bar.js`, `desk/boards/pins.js`, `desk/boards/bar-rules.js`).
A press goes to the card on its board.

- The person sees the name before it's pinned and can change it. In the bar it's plain text of up to 24 letters, and a card can't have an icon there that Hetu's own signs use.
  There's room for eight. With many, the pinned part scrolls, so Hetu's own signs always show.
- A press runs, opens and answers nothing. For 600 ms after it the board takes no press, so a second one can't land on what just came under the finger (`goPinned`).
- Two signs of Hetu's own can be taken out too, by right-click or with the pin in the window they open: **Tokens used** and **Trusted agents**. They're the Usage and the
  Trusted agents card of the System board, whose menus put them back. While they're out, Hetu's menu has both.
- In the side bar they're icon buttons at the right end of the System row, with their names for screen readers. Resting the mouse on one, or going to it with the keyboard, opens a quick look at it (`desk/cards/glance.js`): words and figures
  only, nothing to press. A press opens the whole list, and so does a finger. In the narrow bar and along the top they're icons of their own, and on a
  phone they're in Hetu's menu.
- Tokens used is about the open board's last 24 hours. While that's 0 the row isn't in the bar, and it stays pinned: it's back with the first token.
- The shield is taken out for the trusts there are then, by their ids. Trusting any agent again brings it back.
- What can't be taken out: safe mode, sensitive cards unlocked, stopped runs, cards that broke, and AI runs used up.
- Only the desk page changes it (`/desk/api/bar`: GET, POST, PUT, DELETE), and only for a card on a board of one's own. No MCP tool does. A pin goes with its card, and waits a day
  for undo. Showing what's in a card there, or opening it from there, would need a new security review.
