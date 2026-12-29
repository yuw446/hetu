# Moving round a board

Zooming, going from place to place, finding a card, and what shows from far away. File names count from `auth/`.

- Pinching (`desk/boards/pinch.js`): two fingers zoom the board and move it with them, also on a card. What the first finger had begun is
  put back, unless it had carried something along already. A slider under a finger, or a button under each, is being played, so
  that's no pinch. A custom card's frame tells the desk where its fingers are (`made-frame.js`),
  except on a part of it with `touch-action: none`, like a map or a drawing, which has its own use for them. The apps' own frames (Invento and
  the others) keep their touches to themselves, so a pinch on one isn't the board's.
- The page stays its size (`desk/boards/still.js`): a trackpad's pinch, or Ctrl or ⌘ and the wheel, zooms the board or does nothing, wherever
  on the desk it is: the bars, a window, a card. On a custom card it's the card's if its code takes it (`preventDefault`), as a map
  does, and else the board's; a PDF or a 3D model zooms itself. Safari tells of a pinch by `gesturestart` and `gesturechange`: outside
  the empty board these are handed on as the wheel with Ctrl that other browsers make of a pinch, so each part has one thing to hear.
  The browser's own zoom (⌘ or Ctrl with +, - and 0) is left alone, and so is a finger pinch on a phone, whose column has no zoom.
  A double tap doesn't magnify it either: `touch-action: pan-x pan-y` is said of every element, here and in a custom card's frame,
  because in Safari anything that scrolls forgets what the page around it said. The page also asks
  the browser not to grow (`desk/shared/page-size.js`). An iPad's Home Screen app takes that, over an app's own frame too. Safari
  doesn't, so there a page that got magnified is put back as the fingers lift. A picture of a note, opened large, may be magnified,
  and closing it puts the page back. Where none of it helps, as with a Mac's trackpad, a pinch anywhere takes it back before it is the board's again.
- The wheel (`desk/boards/wheel.js`) zooms the board about the pointer, eased between a mouse's steps; sideways, or with Shift, it moves. On a Mac
  two fingers on the trackpad move the board every way and a pinch zooms; elsewhere, an iPad too, they zoom like a wheel (`usual`). Settings, Board, has both
  ways and a third, that it only moves the board, kept on the device. No browser says which it was, so `byMouse` tells by the numbers, and mice that
  glide by their own software pass for a trackpad: for those there's "Zooms" in Settings. A run stays what it began as, and while the board takes it the
  cards' frames are covered (`.turning`), so a card that comes under the pointer doesn't take the rest of a swipe. Over something that scrolls, in a
  card, it scrolls that, a long text field too, whose overflow Firefox calls visible (`slides`). The middle button, held, moves the board, over cards too, and two clicks of it in one place go back to 100%
  about the pointer (`makeTwice`); it does nothing else there. A custom card's frame hands on both, unless it scrolls there or takes
  them (`preventDefault`); the apps' own frames, PDFs and 3D models keep theirs.
- What's drawn over the board, X-ray's map and the inside of a repo's part, moves the same way (`makeRoam` in `desk/boards/roam.js`): the wheel, a pinch, the middle button, a drag that may begin on a
  card, the arrows, +, - and 0, and a zoom bar. It uses the board's own `pinch.js`, `wheel.js` and `camera.js`, so change how the board moves there and these follow.
- Far away (`desk/boards/far.js`): under 40% nothing on a card can be read, so what's drawn changes, as on a map. Zooming out, the cards stay down to 34%, and zooming in they're back at 40%, so a pinch that wavers doesn't flip between the two; the shapes fade over the cards, which are never see-through at the same time. The board's dots don't change at once either: every second one fades from 58% on, and is gone at 37.5%, where they'd be too close (`dotsAt` in `desk/boards/camera.js`). First each card is a shape
  with its icon and name, and an open stack is a frame round its shapes; under about 17%, an open stack, or cards joined by cords, are one
  shape with one name and how many cards it has. A group without a stack is named after its first and last card. Cords between
  the same two shapes are one line, thicker for more; wireless ones aren't drawn. They run as on the board, from socket to socket and round the cards
  (`cordPaths` in `desk/boards/map.js`, which every small map of a board uses, on top of `desk/cords/route.js`), and are worked out again only when a card or a cord is elsewhere. The names keep their size on the screen, and one with no room isn't shown.
  A shape says when its card is asking, waits for Start, records, is at work (when it would glow), waits (`running.md`), has a problem or has an AI at work. The cards stay in the page at no opacity, so all
  that runs goes on, and their cords aren't worked out meanwhile. A press on a shape flies to it, a drag moves the view, and a double-click on the empty board comes near. With Shift a drag draws the box that chooses cards, also when it begins
  on a shape, and Shift or ⌘ and a press chooses a shape's card, or all of a group's (`desk/boards/selecting.js`). Among groups the box
  takes the cards it touches, not the whole group, and each chosen card shows as a small box. The bar and the menu for chosen cards work as near by.
  A drag that begins on a chosen shape moves all the chosen cards (`heldFar`, then `moveCards` in `desk/cords/tracing.js`, as by a title bar near by), also into a stack
  or out of it; among groups it may begin anywhere on a group within its chosen cards' bounds. A shape that isn't chosen is never moved.
  Until they're let go, only the cords with one end on the way are worked out again (`makePaths`).
  While one card or cord is looked at alone (a press on its bar, or F), that goes on from far away: its shape, those it's joined to and their cords, wireless ones too, keep the
  colours and arrows they have near by, and the rest fades back. Among groups, those cards show as small boxes on the group's shape, whose name moves beside it. "Show everything" goes as far as it takes, down to 5%; a tour, Tidy up and going
  into a board card stop at 40%, where the cards themselves show.
- The zoom bar (`foldsAway` in `desk/desk.js`) shows only the percentage until it's pointed at, tabbed into or tapped. The tap that
  opens it presses nothing, and it folds after four quiet seconds or at a touch elsewhere. It goes by what pressed, not by the
  device, so an iPad with a trackpad has both.
- All the boards (`desk/boards/beside.js`): zooming out past one whole board brings the others in beside it, each as a small map of its cards.
  Cords that share an end are one line that branches there, since side by side they'd run into one.
  They stand in rows in the order of the tabs, with a frame round each group, so there's nothing to arrange or save. Going out
  and in is one movement: the open board keeps its place on the screen, and zooming in at a board leads into that one. A press
  flies into a board: to where it was left, or to all of it when it was left far away. The boards that aren't open are only drawn, from
  their layouts, so nothing in them loads or runs; the open one runs on out of sight. A board's name says when a chain in it waits for a yes, or that an agent
  made it and it's new. Opening the + panel or the quick search, or a tab, leads back to a board. It isn't there on a phone, without a sign-in, inside a board card, or with only one board.
- The quick menu (`desk/boards/ring.js`): `A` on the board opens a ring of cards round the mouse, and so does a double-click on an empty spot once that's turned on. Moving the mouse
  toward one fills its slice, the more the closer it gets, and the card is made when the mouse reaches the circle's edge. Turning
  back makes nothing, and neither does Escape or a press in the middle. A click on a card makes it too. On a touch screen with that on, tap twice,
  slide to the edge and lift, or lift and tap a card. "Undo" (or Ctrl or ⌘ and Z) takes a card off again. More opens the + panel, and what's chosen there goes to the same spot. Which cards it has, up to seven,
  is chosen in Settings and saved per person (`quick` in `desk_settings`); the board without a sign-in has the usual ones. The switch
  beside them (`double_menu`, off at first) lets a double-click or two taps open it; `A` does either way, and from far away those come near. Every
  card there is to make is in `kinds()` in `desk/desk.js`, which the + panel shows too. The phone's column has no quick menu.
- The quick search (`desk/boards/search.js`): Enter on the board opens a box that finds a card by its name, what it's for or another word
  for it (`ALSO`), and Enter makes it: under the mouse when that's over an empty spot, or else in a free place, with the same
  Undo. "Find a card" on the + panel, which the quick menu's More opens, opens it too. The panel has its cards two to a row; what one does stands at its foot under the mouse and by key, and under its name with a finger. Before anything is typed the search lists the cards
  made last on this device, then the quick menu's, then the rest. Enter keeps its own meaning on a button, in a field or an app,
  with cards chosen, and while a word is being chosen in Chinese or Japanese.
  When nothing fits, a typo or two is looked past ("wbcam" finds Webcam), but not in Chinese. A few words that are no card's can be
  used as a prompt: the last row makes a Semantic card with them in it, ready to run and not run yet, since a run costs money.
  Below all of those come up to four cards that are close in meaning (`desk/boards/meaning.js`), in English or Chinese: "split the check"
  finds Bill. They're looked for when fewer than five cards fit by their words, and never change what Enter does with those. It's
  worked out in the browser from a table of words (`desk/meaning/`, about 4.5 MB, fetched when the search is first opened and then
  kept), so nothing typed leaves it and it costs nothing. `libs/meaning/build.mjs` makes the table.
- One card's connections: press a card's bar without dragging, or F while pointing at it. The card, its cords and the cards at
  their other ends stay; the rest fades back, and nothing moves. What feeds it (upstream) and what it feeds (downstream) each have an arrow in
  the bar and a colour, on the cords too. "Whole chain" at the bottom follows everything that feeds it
  and that it feeds. "Upstream" and "downstream" there are buttons that go to the card on that side, and a menu asks which when there are several
  (`goAlong` in `desk/desk.js`). That card is looked at next, so a chain can be walked card by card, and Back leads back. The zoom stays unless the card
  doesn't fit or the cards are shapes. For a pressed cord the two names go to its two ends, and the cord stays lit. A card in a folded stack leads to the
  stack, which isn't opened. The bar again, the empty board or Escape ends it. `joinedTo` in `desk/boards/folder.js` says what stays.
  A card with no cords has no connections to show, so the press chooses it, as Shift does (`pressBar` in `desk/desk.js`).
  With one card pressed, Shift, ⌘ or Ctrl and a press on others chooses them along with it.
- Back and forward (`desk/boards/going.js`; `desk/boards/places.js` has the rules): the two arrows at the board's top left, Ctrl or ⌘ and [ or ], Alt and an arrow outside text
  fields, or a mouse's side buttons; on the phone, the board's settings. They go through the places they have been: a board, the board
  card they went into, the card they were at (chosen, pressed or typed in) or one that filled the window, each with its view and whether
  it was singled out. Holding or right-clicking an arrow lists the nearest ten by name.
  - It's no undo: it changes nothing on a board, and opens or folds no stack. A card in a stack that's folded by now leads to the stack.
  - A card counts after 0.9 seconds, or at once when something in it is changed, so quick presses on the way don't. Moving the view and
    letting go of a card aren't places. A place's view is the last one that had the middle of its card in it; if the card has moved
    out of that since, it's flown to.
  - What was closed or deleted is passed over, and is there again after undo. Making a card small again leads back to where it was made large.
  - What an agent shows on a tour isn't recorded. The last 60 places are kept in the tab (`sessionStorage`, only ids and views), so they outlast a reload.
  - The browser's own Back button still leaves Hetu: apps' pages in cards write into the same browser history, so it can't be ours
    reliably. Keys pressed inside an app's or a custom card's own page don't reach the desk.
- The bars at the bottom (chosen cards, a cord, a tidied board, what was undone) stand on one row with the zoom buttons and the +, as near the
  middle as those leave room (`standBars` in `desk/desk.js`). The zoom buttons count as open, so no bar moves when they open; a bar that
  doesn't fit then, as on an upright tablet, stands above the row.
- Shift and ⌘ for fingers (`desk/boards/holdkeys.js`): on a tablet a small pad at the board's edge has the two keys. Held, the other hand taps or
  drags; tapped, a key stays on until the next tap. With Shift a tap on title bars, or on shapes far away, chooses cards, a drag on the empty board draws the
  box, a corner resizes in proportion, and two fingers still move the board; with ⌘ cards and boards are chosen one by one. What's pressed meanwhile is given
  `shiftKey` or `metaKey` before anything else hears it, so a new use of either works from the pad by itself. The pad's keyboard button
  folds it, and dragged, moves it to another height or the other side, kept on the device. The keys let go when the board changes, a card fills the
  window or Hetu goes out of sight. The pad isn't there on a phone, in play mode, or once a real keyboard's key is pressed. The keys
  don't reach into a custom card's own page or an app's.

## Many cards on a phone

A phone shows a board's cards in one column (`desk/boards/column.js`). With more than 8 standing on it (`MOST_OPEN` in
`desk/boards/phone-list.js`) the board opens as a list: every card and stack is a row with its icon and name, and with what a folded
card's bar always says (at work, "Needs you", messages).

- Pressing a row opens that card there, and its bar or arrow folds it, all the way to the row. The bar that was pressed stays under the finger, and an
  open card's bar stays in sight while its card is scrolled through. A stack opens to its front, and from its bar to the rows of its cards, set in.
- Above the list, "Find in … cards" looks through all names, in stacks too, and one button opens or collapses all. A link, a
  search or a new card opens the card it brings into view.
- It's only how that phone shows the board: nothing is saved in it. What was opened or folded by hand is kept on the device (`foldsHere` in `desk/cards/framing.js`)
  and goes before the list. Anything new that asks how a card starts out on a phone asks `phoneList.startOf` and `phoneList.isLaidOut`, not `collapsed` and `open`.
- A card added from a phone lands beside the card nearest the board's own view (`byNearest` in `desk/boards/space.js`), since that view can't be seen there. The board has no size
  while the column shows, so what works out a view there takes `PHONE_VIEW` instead.
- Whether a board is a list is settled as it opens, so a card more or less doesn't fold the rest meanwhile.
