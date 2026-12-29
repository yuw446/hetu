# Cords and sockets

What goes from card to card, and how the cords and the sockets they’re plugged into are drawn. File names count from `auth/`.

- Inlets and outlets, like Pure Data (`desk/cords/patch.js`): a note card has an inlet on its top edge and an outlet on its
  bottom edge. Drag from one to another card to plug a cord in, or press a port (or "Connect" in a card's right-click menu) to pick
  from a list. Press a cord to see only it and its two cards; right-click it
  (or rest a finger on it) to unplug it, or press Delete once it's chosen.
  "Add a card in between…" there lists the cards that take in what the cord carries and give the same on (`between` in `desk/cords/patch.js`), and puts
  the chosen one in the cord's middle, or in the nearest free place, with a cord on each side. On a card with several sockets that fit, one named
  like the cord's own sockets comes first, then the first in its list. Undo brings the old cord back. Nothing runs by it.
  The same menu makes it wireless, like Pd's send and receive: its line is hidden, a tag at each end names the other card,
  and it carries what it did. Looking at a tag or at either card shows the line (`wireless` on the cord). A card shows the text that comes in under its own, left to right as the cards
  sit on the board, and gives out both. Incoming text is only shown, until its save button is pressed: then the text
  there at that moment goes under the note's own, as a new version (`keep` in `desk/notes/notes.js`). A cord that would make a
  loop is refused. Cords run straight along the grid with round corners, around the cards, and side by side as close as the lines of a flat cable: 2px of board between any two
  (`desk/cords/route.js`), and side by side they turn around the same middle, so the distance between them holds through a bend, also right at a socket (`bends`). A bundle turns only a grid step away from the card it plugs into, where there's room, so its inner corners are as round there as further on (the last number in `SQUEEZE`). A cord is as thick as what it carries is much (`wideOf` in `desk/cords/patch.js`: video the most, then sound, what else streams, text and pictures, and a trigger the least), and the same all the way: not by what goes through just then, nor by how crowded it is. Where a gap is too narrow for all of them only the board between them gives way, down to half a pixel, and they stay as close all the way, so a bundle doesn’t come apart after it (`closeUp`); where two cross only the one
  underneath is cut: the one that runs up and down lies on top (`desk/cords/strands.js`). The gap follows the upper cord's curve, 2px from it all along: each cord is clipped to what's left of it between its gaps. The one under the mouse is whole and runs from the colour of the card it leaves to that of the card it goes to (`blendOf` in `desk/desk.js`). When cords were plugged in makes no difference to how they're drawn (`byPlace`). While a card moves, a cord keeps its way and changes it only for one that stays clearly better, fading over (`desk/boards/steady.js`). When cards glide by themselves, as when a stack folds or opens, the ways are found once, for where the cards will arrive (`goalOf` in `desk/cords/boxes.js`), and are stretched back to where they are in each frame. Where finding them takes over 8 ms, as on a big board, the ways they have go along instead, and new ones are found once the cards stand still. Such a card stands at its new place at once, and only its picture slides there, on the graphics card (`desk/boards/slides.js`): `boxOf` says where it's seen, `offsetLeft` where it will be. Don't animate `left` or `top` of a card: that lays out and paints the whole board in each frame. What's drawn is kept from frame to frame, and only what's different is changed (`desk/cords/keep.js`; the cord being pulled is made from the same description, by its `build`): a node put into the page makes the browser look again at every style rule with `:has()`, all over the desk. For the same reason no such rule may end in “anything”, like `.a:has(.b) > *`, or in what a board is full of, like `.icon`, `.port` or `button:not(.icon)`: name it with a class of its own, or set a class or a `data-` mark in the script instead (`test/system/has.test.js`). Cords are saved with the board (`cables`). On the phone they aren't drawn, but the text still
  arrives. A cord joins only ports of the same type. What streams (video, sound, numbers) runs in a double
  line, and what comes one at a time (text, a picture, a trigger) in a single one (`isLive`). To give another kind of pane ports, add it to `PORTS`.
- Controls (`desk/cords/sides.js`): a cord can go into one slider, button or list inside a card, not only into its inlets. While a cord is pulled, the
  controls it fits light up, and it can be let go on one; beside them, or on a minimized card, a list asks which.
  - Such a cord ends on the card's left side, at one slim tab with a count. A press on the tab shows a socket for each control (`sockets`
    on the pane). Over six, those with a cord stay and the rest go behind one more tab, which opens a list.
    The open ones share one column (`.side-sockets`), all as wide as the longest name, and reach 7px into the card. That part takes no presses.
  - Built-in cards name theirs in `CONTROLS` (`desk/cords/patch.js`) and mark the element with `data-control`. A custom card names its own with
    `hetu.control`. A control is an inlet called `at-…`, and the board keeps only those with a cord (`controls` on the pane).
  - A list, a `<select>` a custom card names with `hetu.control`, takes steps down a text cord from another custom card (`stepOf` and `stepsIn` in
    `desk/cords/patch.js`). The desk reads the text and gives the card only how many places to go. A list doesn't belong to its cord: the hand can still
    choose, and nothing goes back when it's unplugged. Hetu's own lists take none, since some of them say which AI answers or who may do what.
  - A minimized card has only the slim tab, and a press on it opens the list. While a number comes into a control the hand can't move it. Unplugged, or when the number stops, it goes back to where the hand had it, and is free. Controls of a card on another board, or
    from an agent over the MCP, can't be plugged in.
  - A control that a cord moves shows it (`desk/shared/driven.js`, `[data-driven]` in `guide/card.css`): a slider is drawn as the cord, two lines into a socket, in
    the colour of the card it comes from, and anything else has a ring of two lines. One line round a pad, a button or a list means that a cord plays it or steps it on and the hand
    may too. A press on a held one opens a menu that names the card, goes to it, or unplugs it (`desk/cords/drives.js`); a finger can do that as well, which
    is why there's nothing on hover. Hetu's own cards call `h.driven().show(element, card, inlet)` whenever they look at their values. A custom card's page is told which of its
    controls and inlets get something, and the colour, but not the card's name: the desk opens the menu. The card's code can ask for that menu without a press, so there
    (`makeStood` in `desk/custom/asked.js`) nothing in it is lit, any key only closes it, a press counts once it has stood 600 ms, and after one closed without a choice the card waits 2 seconds. Its `data-inlet` marks a control that an inlet on top sets.
- Blocks (`desk/cords/block-ports.js`, `desk/cords/side-ends.js`): a Semantic card has the same on its right side, where cords leave: a socket for each table, list, code block
  and section of its last answer (`desk/agents/answer-blocks.js`; how they run is in `desk/agents/chains.md`, "The blocks of an answer").
  - Such an outlet is called `block_` and eight characters made of the block's name, so the same block of the next answer has the same one. The pane keeps those that were
    plugged in, up to 12, as `blocks` (layout v86). They stay when unplugged, so undo finds them, and make room only when there are 12.
  - An output is one the card always gives (`desk/agents/chains.md`, "Outputs a card always gives"). It's in `blocks` too, with `kind: 'output'` and `is` (layout v87), up to 8. Outputs
    come first, tinted like the tab, and are there before the first answer. One that is a number has a number socket, with its ends. The plus after the last socket makes one.
  - One that's plugged in and that the last answer lacks has a dashed socket. The cord stays.
  - Their cords leave sideways: `route.js` finds the way as for any other, turned a quarter (`steady.js`).
- Parts of an answer (`desk/cords/out-sides.js`): what's taken out of an API call card's answer has its outlet on the card's right side, level with its row.
  - Such an outlet has `side: true` (`desk/cords/api-ports.js`). The card marks the box of its rows with `data-outlets`, right in the box that scrolls, and each row with `data-outlet`.
  - When its row is scrolled out of sight, the socket stands at that end of the list, with an arrow in place of its mark. While a question covers the list, sockets stay where they were.
  - It shows no name, since the row has it: pointing at it, or a tap, says the rest. A minimized card has one tab for all of them, which opens a list.
  - A cord leaves it to the right (`side` on its `a` end in `desk/cords/route.js` and `desk/boards/steady.js`).
- Touch and light (`desk/cords/signals.js`) go between custom cards, for a light bar that's played like a keyboard. Touch is events, and
  every finger that goes down comes up, also when its cord is pulled out or its card closes. Light is a state, where only the
  newest matters. The desk checks the shape of each message, gives every touch a number of its own and the time, and passes on
  one message every 33 ms on a cord.
  - These two may go round in a circle (`circles` in `desk/cords/patch.js`), so that a hand on a bar can light that bar. A touch
    cord may also close a circle of any other cords, so that a card can say what a hand did in what it drew. Without a touch cord,
    a circle of anything but light is refused.
  - What goes round never reaches a card that costs money, keeps things or acts outside Hetu (`CALM`, a list of those it may
    reach). Such a cord is refused, and the desk passes nothing along a circle that came to lead there another way (`wild`).
  - No real light is behind them. That needs its own review.
- Power (`desk/cords/power.js`) also goes between custom cards, and it's the one cord that carries both ways, like a real cable: a supply
  hears the volts and watts of what it feeds, and what it feeds hears the supply's. Only those two numbers go along it, checked and once a
  second at most. Nothing real is switched.
  - Whatever asks what can get from one card to another uses `carried` (`desk/cords/patch.js`), which counts a power cord both ways: what agents
    may plug in, what an item can reach, what runs and what costs money. A new walk along the cords has to use it too.
  - A power cord may be beside touch and light in a circle. Any other circle with it is refused.
- What a port carries shows on it, plugged in or not: a mark for each kind (`KINDS` in `desk/shared/icons.js`), and a double edge on
  what streams. While a cord is pulled, the ports it fits grow and the others fade. The phone shows the marks beside "From".
  Anyone can hide the marks in Settings (saved per person, `marks` in `desk_settings`): sockets are slimmer then, and the marks
  come back where names show, while a cord is pulled, and on every card while Shift is held or after a finger taps a socket
  (`peek` in `desk.js`). Then every card shows its names too, where they have room (`withRoom` in `desk/cords/route.js`).
  A new port type needs a mark there; `test/icons.test.js` checks.
- Each socket has a word in it (`wordOf` in `desk/cords/patch.js`). How wide that makes it is worked out from its letters (`wordWidth` in `desk/cords/route.js`), so a page and
  the server put sockets in the same places. A card never grows for its words: those with a cord get theirs first, then from the left, and the rest show
  their mark alone (`wordSlots`), with the name under them when you point at the card. Pointing at a socket says what it's for (`useOf`, a custom card's `about`), which kind of text it is (`kind`) and
  what's plugged in, always at one size (`notePort` in `desk.js`). A tap has the same at the top of the socket's menu.
- An inlet that takes several cords, each adding to the others, has a second outline close behind it, like a small pile (`takesOf` in `desk/cords/takes.js`), and its menu offers another card like one that's
  plugged in, and any new card that fits, plugged in already (`desk/cords/another.js`). One without it takes a single cord (`single`), or is a text inlet of a custom card whose maker
  didn't say (`takes`). Loading a board never takes a cord out for this.
- Port names: pointing near a card's inlets slides out a row of names over them, and near its outlets one under those
  (`socketsAt` in `route.js`). Anywhere else on the card shows none. The keyboard's focus on a port, or a finger's tap on one,
  shows its side too, and pulling a cord shows them on each card that takes it. A name is the start of the port's label, or its `short` (`shortOf`).
  They stand on a second, quieter card, 4px narrower on each side, that slides out from behind this one, the same for every kind of card. The card in front keeps its size, its edge and its round corners: what would lie behind it is
  cut off along its outer line (`.port-row` in `sockets.css`; `test-browser/names-behind.test.js`). On a stack, sockets of one card side by side that would say the same share one name, with a line from the first to the last (`faceEls`).
- A port widens for its cords, so their bumps never touch. They're as close there as in their bundle (`plugged` in `desk/cords/route.js`), and get narrower where that's very close (`bumpWidth`). The room for a port goes by how many cords it has, so
  sockets keep their places while a bundle closes up, and the ports after it move along on the grid (`portSlots` in
  `desk/cords/route.js`). A card too narrow for its ports grows.
- When a card's ports change, those that stay are kept on the page and only get their new words (`renewPorts` in `desk/cords/same-ports.js`): one made anew starts empty and fades to
  its colour, which showed as a flash at each key typed in a Switch's options. New code that changes ports goes through `newPorts` in `desk/cords/sockets.js`.
- Ports lie across the card's edge, half in and half out: 7px each, 9 with the double edge of one that streams. So what stands at the very bottom of a
  card keeps 9px free, and in the strip there (`card-bar`) a select or a number is flat, without a filled box behind it. A press reaches as far as it did when they stood further out.
- A custom card's text port may say what its text is (`kind`, `desk/cords/text-kinds.js`), like `screen`. It refuses nothing. After a cord is plugged in, `otherKind` in
  `wiring.js` says when it brings another kind; an outlet that doesn't say is known by the `kind` in its text. The inlet's `schema` (`desk/custom/schema.js`) is compared too,
  with the outlet's or with the text itself (`desk/cords/matching.js`). Schemas stay with the artifact and never go into a board; the desk has them in `S.made` (`apart`). `mappingsOf` works out from the same words what turns into
  what, for the Mappings card (`desk/cards/system.js`), which gives it out as a table.
- A custom card's port may also name the forms it knows of something Hetu knows, best first (`forms`, `desk/cords/forms.js`): a moving picture as a `drawing`, `letters`, a `loop` or `video`. Ports of one side that do the same are drawn as one socket (`gathered`;
  `data-also` has the names of the others), and `picked` in `desk/cords/picking.js` chooses which two ports a cord joins when somebody plugs it in: the first form in the outlet's list that the inlet takes. The cord is kept between two ports by name, as every cord, so
  what flows, what a website carries and what an agent may do go by the port's type as before. Another form is chosen in the cord's menu (`desk/cords/goes-as.js`). It's never changed by a card's running code, and no card is told: a choice that code could change would be a way for one card to signal another.
- Cords rest at about half strength, so that the cards come first; the lines between shapes far away too (`--cord` in `desk.css`). A cord
  shows in full when the card or the cord that's looked at uses it, under the mouse, and while it's pulled.
- A cord that was just changed shows it (`desk/cords/lately.js`): one plugged in is lit, and one that was pulled stays as a dashed line where it ran. Your own change, and Undo, takes 1.2 s in the board's
  colour. One made elsewhere, by an agent or on another device, is violet for 4 s, counted only while it's in view and the page is seen, so it waits on a board that isn't open too (until the page is loaded again). With more than one, or
  one out of view, a bar says how many, and "Show" goes to those not seen yet. From far away a new cord is a line in the same colour (`cameLately` in `boards/far.js`), and an agent's stays so until
  somebody comes near or closes the bar. Cords between cards that came together aren't marked. Each drawing compares the cords with the last one's, so whoever changes
  cords needs to call nothing. Where no line is drawn (a phone, a wireless cord, inside a closed stack) the card's own mark says "Cords" (`unshown`). Agents read the same in `cords_changed` of `board_get`, from the board's versions (`src/boards/cords-lately.js`).
- Pressing a card or a cord is one fade of 200 ms: the cards that step back and the lines round the others (`cards/card-bar.css`), the cords' colours (`cords.css`)
  and how strong they are (`fadeCords`). So the line round a card is always there, see-through, and gets only a colour. The cord under the mouse keeps its place on top from drawing to drawing, and nothing about it changes while
  a button is down: taken out and put back, it blinks. `test-browser/calm-focus.test.js` checks both.
