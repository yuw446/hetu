# What every part of the desk may use

Menus, windows, links, sliders, what loads first, and how cards look. File names count from `auth/`.

- The board comes before what's in its cards (`desk/shared/parts.js`): `desk.js` imports only what draws the board, its cards' frames
  and cords. Each kind of card has its own files, asked for when a board has one, for the cards in view first; until then the
  card is blocked out in its place. The rest, popups too, come once the board is quiet. A new kind of card is a
  `parts.part(…)` in `desk.js`, drawn with `later(…)` in `frameFor`; never import its file at the top. Files it brings along go in
  `WITH`, which `test/desk.test.js` checks. A file that's refused is asked for again, then its card says so, alone.
- Rows of a list, a menu or a window have one size everywhere (`desk/shared/rows.css`): `--row-one` for one line (28px, 40 for a finger), `--row-two` for a name over a quiet line
  (40 and 48), `--t-row` for the text and `--row-icon` for the icon. A new list uses these, so that all of Hetu stays equally dense.
  A window is a `<dialog class="connect …">`: from that class its fields, buttons and ticks have the size of a row too (`--target`, `--tick`), so don't write heights of your own.
  A popup that isn't a `<dialog>` has its class named in the same rule in `rows.css`; one opened with `openBeside` (`desk/cards/dress.js`) has it already.
  `test/system/windows.test.js` finds a window or a popup without it.
- A menu to choose from (`<select>`) in a window or a popup is drawn by `desk/shared/picks.css`: height, line, corners, arrow and what the mouse does. Give it none of these. At the end of a
  row it's `--pick` wide (`rows.css`), so a list's menus stand under each other; name a new kind of row in that rule. In a card `desk/guide/card.css` draws it.
- Words in a button, tab, menu row or field sit in its middle, in any size, because `rows.css` gives them all `line-height: normal`. Any other line height, such as
  the 1.45 of the text around them, is rounded so that they stand up to a pixel too high. So set none on something to press; where its words may take two lines, say how
  close those are with `--lines` (`--lines: 1.4`). `test-browser/middle.test.js` measures it. Take sharp pictures with `openDesk`'s `scale: 2`: Chrome with only
  `deviceScaleFactor` puts words on whole pixels, up to 1.6 too high, which no real screen does.
- Everything that can be pressed answers the mouse (`desk/guide/hover.css`, in custom cards too, and `desk/shared/hover.css` for the desk's own parts). What has a ground or an edge gets a
  tint over it (`--on`, 7%; `--on-filled`, 15%, when it's filled), so its words stay easy to read; words alone get their full colour or a line under them; a field a darker edge; a slider a ring round
  its knob. What's chosen of several has the accent colour at 14%, never the grey of a hovered one. A finger gets none of it. All of it is weak (`:where`), so a part's own look wins:
  a new button needs nothing if its class is in a list there or it has a `:hover` of its own. `test-browser/hover.test.js` finds what doesn't change.
- A pressed button stays held until what it started is done, with a line running at its foot (`desk/guide/pressed.css`, also in custom cards). On the desk that comes by itself
  when the handler given to `el` or `iconButton` returns its promise (`guard` in `desk/custom/trouble.js`), so don't drop it: `onclick: () => save()`, not `() => { save(); }`. `late` passes it on.
  Elsewhere set `aria-busy="true"` at the press. Its size and words stay. `disabled` may go with it; alone it only dims.
- Right-click menus (`desk/shared/menu.js` draws them, `desk/boards/menus.js` says what's in those of cards and stacks): a card's has Chat about it and Explain it, Duplicate,
  what only its kind has every day (Edit its code, Reload), then the groups Move, Connect, View, Look and More, and Close. A new entry goes in a group (`group()` in `desk/boards/fixed.js`), not on the first level.
  A board's (`desk/boards/board-menu.js`) works the same on its tab and on its empty space: what's done there, X-ray and Play mode, then the groups View, Settings, Share and More, and
  Delete. The gear's menu, in the same file, has the settings on its first level and the same Share and More. Only a tab has Rename and Group on the first level; on the empty space they're under Settings. What has a button that's always in view, as Undo has, isn't in it again.
  One of several chosen cards has the menu for them all, with its own under "Just this card".
  - The buttons on its bar are for all of them too (`withChosen` in `desk/desk.js`): collapse and open, close, pass by, reload an app, open a stack. They all go the
    way the pressed card goes, and it's one step to undo. Collapsing makes none larger: one that's only its bar stays that. A stack closes with what's in it
    (`closedWith` in `desk/boards/folder.js`), and a bar at the bottom says how many were closed, with "Bring back". With a sensitive card among them the check comes first.
    Delete or Backspace closes the chosen cards too, or the one whose bar was pressed last (`toClose`), and the same bar at the bottom brings them back.
    It never closes one that's only under the mouse, nothing while something is typed or a card's own page has the keyboard, and nothing in play mode.
    A press on a card's bar takes the keyboard back from such a page (`boardKeys`); a drag doesn't.
    The strip at a card's foot (`.card-bar`) chooses it too, where it's empty or has only words (`desk/cards/foot.js`, `pressFoot`). In a custom card only a real press
    counts: `desk/custom/made-frame.js` says so on the port that the card's code can't reach, and the desk takes the keyboard back. When such a press ended typing, the first Delete only asks.
    Filling the window, the how-to, the code and a card's size stay for one card. A new button for a card's bar goes through `withChosen` when it makes sense for several.
  - With a mouse a submenu opens beside the menu, by pointing or a press; with the keys, → and ←. By finger, or when there's no room beside it, a press opens it in the
    menu's place, with its name and a way back on top.
- Right click in a text field (`desk/shared/textmenu.js`): Cut, Copy, Paste and Select all, and the card's menu under "This card". Shift and right click gives the browser's own,
  with its spelling, and a long press by finger goes on choosing text. Firefox and Safari ask for a press on a Paste button of their own when the text came from outside Hetu;
  the keys never ask. The field keeps the focus while the menu is open, so a note or a name being typed doesn't close. In play mode a setting's field offers no Cut or Paste.
  - A custom card's page is sealed and has no clipboard. `desk/custom/made-frame.js` tells the desk where the press was and what's chosen, never a password, and the desk draws the menu and copies or
    pastes for it. A card can only have it drawn while they're in that card, over itself, and gets the clipboard's text only when they press Paste.
    Since the card says when and where, `desk/custom/asked.js` counts only a press that was plainly meant, under "This card" too: with the mouse, on an item the pointer moved onto from elsewhere
    at least 350 ms before; never a finger or a key, since a game is played with arrows and Enter. Any key only closes it; Ctrl or ⌘ with C, X and V work in the card itself. After one they closed without a choice, the card waits 2 seconds. A card that has a menu of its own (`preventDefault` on `contextmenu`) keeps it.
- A leaf of a card (`desk/shared/leaf.js`, `openLeaf` in `desk.js`) is what lies beside it: how it's used, or its chat. It's drawn inside the card's own element,
  so it's dragged, glides and zooms with the card, and it stays open while the card is used: its button, the cross or Escape closes it, one is open at
  a time, and another board or the card's end puts it away. It goes to the side where no card is (`sideOf`), and the board moves only as far as it
  takes to read it (`viewOf`). In a card that fills the window it's at the right, and on the phone under the card's bar. When its card is drawn again or goes into
  a stack, it moves along and keeps the keys, the caret and what was typed (`holdLeaf`). Its free corner resizes it (`sizeGrip`, shared with the windows),
  in the board's units. It opens as high as its card (`fitLeaf`), so their tops and bottoms are level, but beside a small card high enough to use, and never
  higher than the screen; the code editor and the developer tools do the same (`tallAs`). Later it keeps that height, whatever its card does. Once its corner was
  pulled up or down it has that height instead, beside every card, and a double press on the corner brings back the card's; the chat and the how-to each keep a size on the device, and nothing else about it is saved. The small popups that a press
  elsewhere closes (icon and colour, the border, "For agents") and what a stack shows keep the page's own size and stay beside their card (`goWith` in `dress.js`).
- What closes with something typed and not saved asks first (`askUnsaved`, `mayClose`, `guardDialog` in `desk/shared/leaf.js`): the code editor, a card's how-to while it's written, a pasted
  artifact, a new API key, and an item's facts. The browser asks too (`holdPage`) when leaving the page would lose it. What keeps itself, such as notes, chats and feedback, doesn't ask.
- Whose boards the page has (`desk/shared/whose.js`): sent with every request to `/desk/api/`, by `fetch`, `EventSource`, `sendBeacon` or `XMLHttpRequest`, so a new one needs nothing.
  See `src/people/README.md`, "Personal and Work".
- The caret in a text field (`desk/shared/typing.js`): what opens with a mouse or keys starts in its field, but after a finger or a pencil it doesn't, since that brings up a
  tablet's keyboard. `showWindow(dialog, first)` opens every window, in place of `showModal()`, and `startIn(field, instead)` is for a popup, a panel or a card's page, and for
  going back to a field after something else was pressed. Plain `focus()` stays for a press that means writing there: a new note, a rename, a pencil, a field that has to be put right.
- The keys, a screen reader, and more contrast. Everything that's done with the mouse has a way by the keys.
  - Where the keys are always shows: a ring in the accent colour from `desk/guide/card.css`. Never `outline: none` on `:focus-visible` without something as strong. What's for these
    users alone is in `desk/shared/access.css`, the last of the desk's styles, and in `desk/guide/contrast.css`, which custom cards have too: more contrast and contrast themes, as set on the device.
  - What someone can't see come is said with `say(text)` (`desk/shared/speak.js`): notices and `flash` do already. Text that comes with its own new `role="status"` is often not read, so don't count on that.
  - A menu that isn't one of `menu.js` takes `menuKeys` (`desk/shared/by-keys.js`) for its arrows. The page's first stop, "Skip to cards", is there too. `test-browser/access-keys.test.js` tries all this.
  - What shows on a button is in its `aria-label` too, or who presses by voice can't say its name.
- Links into Hetu (`desk/shared/links.js`): `/?board=<id>` opens a board and `/?card=<id>` a card on it, with `&code` also a custom card's code in
  the editor. `/?settings=<page>` opens a page of Settings (`PAGES`), `/?fill#find=<words>` the quick search with those words,
  `/?fill#title=<title>&note=<text>` a window with a new note, and `/?fill#name=<name>&code=<code>` one with a custom card's code. Copy its link is
  in a card's menu under More, and in a board's. Agents get the addresses in the answers of the board tools (`src/agents/links.js`), and
  `desk/docs/links.md` tells them how to write one.
  - Anyone can write such an address, so it only shows and fills in: a note or a card is saved by its Add button. There's none for a prompt, a
    key, a site or a person. Texts stand after the #, which browsers don't send, and characters that don't show are taken out.
  - Another page can bring a window with a link forward under their finger, so what a link opened takes no press until the page has been in
    front for 600 ms (`steady`).
  - The address is read once, when the page loads, and emptied at once. A # that changes later does nothing; `?fill` is there so that a link
    opened over an open Hetu loads the page. Signed out it waits in the tab for 15 minutes for the sign-in.
  - Code is compared with their own cards' (`POST /desk/api/made/linked`). Code Hetu doesn't know gets a warning, and is held like code from a
    file until they press Let it run; the card and the agents' tools say it came from a link.
- Sliders (`makeSlider` in `desk/shared/kit.js`, `hetu.slider` in a custom card): marks, points that hold them, fine steps, a double press back to the start and a value to type.
  The page moves the thumb itself, since a browser's own range knows neither points nor fine steps, but it stays an `<input type="range">` that sends `input` and `change`, so cords,
  screen readers and a card's own code work as before. A slider nobody calls it on is unchanged. The synth cards' marks are in `desk/sound/synth-sliders.js`.
- Colours for code in a field (`desk/shared/tint.js`, `hetu.code` in a custom card): a textarea can't colour parts of its text, so its own letters are clear and a copy lies over it.
  The copy is one piece of text, coloured with the CSS Custom Highlight API. With an element for each colour, letters stood a hair elsewhere and lines broke at other words than
  in the field. A browser without that API shows the text plain. `src/custom/extras.js` puts the file only into the cards that name it.
- How cards look (`desk/guide/`), the design part of 洛书: `guide.md` is the rules, `parts.md` the parts, `card.css` and `../kit.js` what they're made of, `examples/` whole cards to start
  from. One set for everything: the desk loads `card.css` before `desk.css` (all the `.css` files in the desk's folders, joined in the order of `src/system/styles.js`), every custom card's page has it built in, and an agent
  gets them from Hetu's MCP. `src/custom/look.js` tells an agent where its card strays from the guide; it never refuses one.
- 3D in cards (`desk/guide/view3d.js`, `hetu.space` and `hetu.gumball`): our own small kit, on a plain canvas. three.js has a gumball that does one of moving, turning
  and sizing at a time, has no typed values, and is 630 KB in each card's page; a browser also keeps only some sixteen WebGL drawings going. The gumball only
  asks where a place is drawn (`to`), so it also lies over a three.js view or a card's own drawing. `src/custom/made.js` puts the file only into
  the cards that name it. `desk/boards/space.js` is something else: the room on a board.
