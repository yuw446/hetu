# What runs on a board

The order cards run in, how a card at work looks, boards in the background, and what a board asks of the device. File names count from `auth/`.

- The order cards run in (`desk/boards/order.js`): each card of a chain has its number on its left edge, before anything runs, and it's filled in while the
  card is at work. The rules are the ones chains run by: after what feeds it, three of a board side by side (`AT_ONCE`), and one at a time on a
  computer. The same number means side by side. With more than one chain on a board each has a letter, also on the card that starts it.
  Cards that one button sets off go in the order their cords were plugged in. After a Switch both ways are numbered, and where the time a card
  takes decides, it's the usual order. A closed stack says "2 of 4" and the card at work.
- A card at work gives off a light that comes and goes (`glow` in `desk/desk.js`). One that waits has a calmer light. Both have a tag over
  the top edge (`desk/boards/due-tag.js`), so nothing on the card moves: the computer that has it, what goes on, and for how long.
  - An AI card at work (filled, its icon moves) says its stage: Sending, Starting, Thinking or Making it, Writing, or the tool it uses.
    `desk/agents/stage.js` works it out and never goes back within a run (`stage-keeper.js` keeps the last one). Sending lasts until the computer has the job (`got`), Starting until
    its model gives a first piece, thought or text (`begun`, from `begins` in `client/CONTRACT.md`). An app from before that stays at Starting
    until the first words. One that needs no computer of theirs goes from Sending to Thinking. On a phone the tag has the icon and the word only.
  - `desk/boards/due.js` works out how one waits, from the cords and what the server says of each step:
  - In line (steady, a clock): it's due, and waits for room, for its turn on a computer, or for an earlier run of its chain (`behind` in the answer of
    `/desk/api/ai`). It says its place where Hetu knows it.
  - Waits for your yes (no light, a hand): an earlier run of its chain waits at an Ask me first, a Send webhook or a loop (`held` in the same answer). A press
    goes to that card, whose Yes and No take no press for the first 0.6 seconds (`shared/late.js`), so a double press answers nothing. The card that set it
    off says it too.
  - Stuck (no light, a laptop): its computer isn't connected, or is but the app that does the work there isn't ready (`lacks` in
    `src/system/clients.js`). The card says which, and what to do (`lackOf`). Hetu can't tell a computer that's off from one that sleeps or whose
    client is closed. Of Draw Things the client says what it needs (`needs`, one word from a fixed list), and the card says what to do about it.
  - It will change (slow and faint, "After …"): a card before it is at work or waits, and will set this one off or give it something new. Only
    where that's sure: nothing is said past an Ask me first, a Send webhook, a Switch, a Source card or a loop that hasn't begun, nor of
    a card that waits for Start or has its answer pinned.
  - A folded stack shows the first that holds of the cards in it: at work, stuck, in line, will change. When a run fails or is stopped the marks go.
- Performance of a board (`desk/boards/boardload.js`): how much the open board asks of this device. "Performance on the board" in Settings (`board_load` in
  `desk_settings`, off at first) puts frames a second, load and memory on the board. A press, or Performance in the board's settings,
  opens the last minute and each custom card's load. Only the slow times below are saved.
  - The readout (`desk/boards/load-chip.js`) starts at the bottom left. They drag it anywhere, or moves it with the arrow keys, and its button puts the figures under
    each other or in a row. It's faint until a mouse is over it, a finger touches it (then 4 seconds more), it has the keyboard or its panel is open. Place and way are kept on the device.
    Dragging is in `desk/shared/floats.js`, for any small window over the board: it keeps the distance from the nearest corner, so a resized or turned screen has it in the same corner,
    and it steps aside for the agents' tasks, the board's buttons and the bars at its bottom, such as a pressed card's. Near a side of the board, or near one of those, it's drawn into place (`magnet`): 16px from the
    sides (at the top as high as the board's buttons), 8px from the rest, its middle level with a row of buttons or its edge with a window's. An arrow key's step stops there too. What's moved by hand but isn't such a
    window, as the held keys, says so with a `hetu:moved` event.
  - Storage (`desk/boards/boardstore.js`): what the board keeps on the server, and the five cards that keep the most. `src/boards/storage.js` counts it when the
    panel opens: what cards saved and older saves, the storage they were given, code, stories, chats with their files, tables, pictures, clips and notes, each with its
    older versions, then the board itself and its closed cards. Sizes are as they're kept, so packed things count packed. Two cards of one artifact or
    note count it once on a board, but every board that has it counts it, so boards can add up to more than Settings, Storage says.
  - Load: the time code takes to draw and to run timers, as a part of one processor core. A custom card measures itself (`made-frame.js`, the same figures
    as the developer tools) while someone looks (`watch` in `made.js`), and Hetu's own page is timed through its `requestAnimationFrame`, so its
    cards make one figure. Data parts, sounds, sites in frames and the graphics card aren't in it.
  - Memory: the canvases, by their size, and in Chrome and Edge also what scripts hold, one figure for all cards (`heapOf`). So it's a least, and says so.
  - Boards in the background run in this page too: they make one figure of their own, and count.
  - A board that takes a lot says so once in each browser (`hetu-desk:heavy-told`), with the setting off too: 12 seconds after it opened it's looked at
    for 6, then again every 2 minutes. `LIMITS` has when: 70% of a core, 30% with under 24 frames, 750 MB, or under 24 frames twice for no reason
    that shows, and then the notice says it doesn't know why.
  - Performance mode is suggested there (`desk/boards/faster.js`) when it's code that makes the board heavy, two or more custom cards run and together take 30% of a core. The button turns
    it on and loads the page again. Where the browser can't have it, the notice says so and where it works. Nothing is said where it's on, isn't set up, or is off by safe mode or in the mode they're in.
    It stays in the panel for that board. A board that had its notice before gets one more, once in each browser (`hetu-desk:faster-told`).
  - When it ran slow (`desk/boards/slow.js`, `src/boards/slow-log.js`), for owners only: each time such a look finds a board heavy, one line is kept on the server, at most one in
    ten minutes, also after the notice came. So on an owner's desk the looks go on, every 10 minutes once the notice came. Cards that stopped answering give a line too. The panel lists them and can empty the list.
    - A board can be fine at rest and choppy only as it's moved, so for an owner each drag, pan and zoom is watched too (`moves.js`): one time read a frame, and nothing at rest.
      Choppy is half the time in frames over 40 ms, in 1.5 seconds of moves of one kind, twice in a row. The second time the cards are measured with it. Its line says which move it was
      and, in Chrome and Edge, how much went to drawing the page (styles, layout, painting) and to Hetu's own code.
    - A line has figures, card ids, the device and browser from fixed lists, whether they were moving something, and what else ran. No names and nothing from a card.
    - The same trouble joins its line, which counts and keeps the worst. A board keeps 30 lines and a person 600, for 30 days. A deleted board's go within a day.
    - It's a table of its own (`desk_slow`): no version or undo of the board, and in no board file, copy or public page.
    - Agents read it with `board_performance` (`tool` in `slow-log.js`, for any agent that may read the board). Cards that are shut to agents are only counted. It wakes no agent and starts nothing.
    - Not seen: a board that's slow for less than a few seconds or before it was open for 12, a press inside a custom card, the phone's column, and the graphics card.

## Boards that go on in the background

Leaving a board ends what runs in its page. (What the server runs goes on whichever board is open: timers, webhooks and chains.) With "Run in background" on, a switch in
the board's menu, the part of it that makes sound, numbers or data goes on while another board is open (`behind` in `desk/desk.js`; what may, and its tests, in `desk/boards/switches.js`).

- It's chosen for each board and person, and kept in that browser only (turned off in one tab, it stops in the others too), so no agent and no file can turn it on. Nothing starts by itself: after a reload, a board runs once it's opened.
- A mark on the board's tab says so, with the `keeps` icon, as on a card that runs out of view (`pulse` is for performance), and so does Running at the top of the side bar and of a phone's list (`desk/boards/shelf.js`), where each has a button that stops it. Along the top and on a phone's bar it's a button, "1 board running", which lists them, and stops one or all. At most three run at once (`MOST_BEHIND`); a fourth ends the oldest.
- In a mode with "One board keeps running" (Heavy work, `desk/settings/modes.js`) only the board it was turned on from goes on, in place of those chosen here.
- What goes on is named in `GO_ON`: custom cards whose code already runs, synth cards, Pd, Wave, Slider and Range. Everything else stops as before: AI cards, webcams, microphones,
  MIDI, real lights, webhooks, notes. A new kind of card, or a custom card with a new kind of port, stops until it's named there. So do sensitive cards, a card that stands for an item,
  boards with boards on them, and the boards agents may not see (`shut` in `/desk/api/state` and `/desk/api/changes`).
- Its cards stay in the page, hidden and `inert`, since a frame that's moved loads again. Values pass only between cards of the same board (`meets`), and the inlets whose
  source stopped keep what they had. What reaches a card, for a yes, is still worked out from the whole saved board (`whole`).
- Of a custom card's messages only what it gives out, what it saves and its problems count there (`aside` in `desk/custom/made-hearing.js`). `hetu.fetch` waits and is judged once the board is open again. New code opens then too, and
  drops what the old code asked. Such a card starts no AI, never has the keyboard, and a press on the open board is none for it. Nothing there changes the board.
- It stops at once when the board or card is deleted, the card becomes another one, sensitive or shut, trust in its agent ends, someone signs out, or a secret is typed on
  the desk. While the tab itself is hidden the desk asks for just that (`/desk/api/changes?quiet`), so it takes no tour, test or question meant for a page someone sees.
- It ends with the page. A browser slows a hidden tab's timers down, and an iPad stops a web app when its screen locks.
