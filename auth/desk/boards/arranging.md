# Arranging cards on a board

Collapsing, stacking, tidying, copying and moving cards, boards inside boards, and undo. File names count from `auth/`.

- Moving by the keys (`desk/boards/nudging.js`): with the keys on a card's bar, after a press on it, or with cards chosen, the arrows move them by one step of the dots,
  and Shift with them changes one card's size. A stack takes along what's in it. One run of keys is one step to undo, and is said to a screen reader. In a card or a field the arrows keep
  their own meaning. They never put a card in a stack or take it out: that's in its menu, under Move.
- Collapsing: the arrow on a card's bar takes it one step smaller, first to its essentials, then to its bar. On the bar alone, the arrow opens it again.
  Pressed and held, by mouse or finger, it goes straight to the bar (`desk/cards/hold.js`). Behind a narrow bar's "…", that has a line of its own.
  Either way it stays plugged in and what flows through it keeps flowing. Its right-click menu goes to any of the three at once, and also
  collapses every card that feeds it. Saved with the board (`collapsed`: `true` for the bar, `'brief'` for the essentials, `'aside'` for a bar it went to by itself, below).
  - Its essentials are the card itself, small and running: what it shows, its values, a slider, a figure and its status. What it takes to change it goes: buttons, menus,
    its prompt, fields over a list or an answer. `.brief` in `guide/card.css` says what goes, for Hetu's cards and custom ones alike (`made-frame.js` puts it on a custom card's page).
  - How high each type is then is in `BRIEF_H` in `desk/boards/space.js`, since the server places cards too. A type that isn't there (an app, a stack, Repo) goes straight to its bar. A new type of card needs a line there.
  - A question isn't answered there: the buttons are gone, and "Needs you" on the bar opens the card.
- Which card is on top (`comeUp` in `desk/desk.js`, `layersOf` and `toFront` in `desk/boards/folder.js`): a press anywhere on a card brings it to the
  top, also on its buttons and in its text, and the button still does what it does. A press in a closed stack brings the stack. A press on an open stack's
  ground or bar brings its frame with all its cards; its frame always lies under them. Dragging the ground still moves the board.
  - A page in a card keeps its presses to itself. A custom card's frame says there was one (`press`, `desk/custom/made-frame.js`); of other pages the desk
    sees that they got the focus, so in one that has it already a second press isn't noticed.
  - The order is that of the board's `panes`. It's saved a moment after a press that brought up something covered; it's no step to undo and no version.
- Stacks (`desk/boards/folder.js`; they were called folders at first, and the code and saved boards still say `folder`): several cards folded into one, like Pure Data's subpatches. Choose cards with Shift (press their
  bars, or drag across them; by finger, hold a card's bar, press "Choose several cards" and tap the bars of the others, until none is
  chosen) and press "Stack", or use a card's right-click menu. Closed, a stack shows its inputs on
  top, one of its cards in the middle and its outputs below. Its ports are those with a cord across its edge, and the loose ones
  where the flow inside begins and ends; its menu changes both the ports and what it shows (its front, the next point; an agent picks one card and the ports with `board_stack`).
  An outlet can be on it even when a card inside uses it too. Open, its cards lie in a frame:
  drag a card in or out. A stack is a pane (app `folder`) and its cards name it in `folder`; they stay on the same board with
  the same cords, so chains, video and the MCP don't notice. The card in the middle isn't moved in the page (an app would load
  again): it's placed right under the stack, which is see-through there. Stacks can hold stacks.
  - What starts and stops inside a folded one (webcam, screen, mic, file, MIDI, Listen, Volume, Pd, Look for, triggers, a Loop) does so from its bar
    (`desk/boards/switches.js`): one such card is a plain switch, several a list with "Stop all". Those cards say how they stand with `helpers.turns(id, { on, busy,
problem, cant, flip })`; `flip` is what the card's own button does. Without one, as a Loop that would first show what it may spend, a press goes to the card.
- Fronts (`desk/boards/front-rules.js`, `desk/boards/front.js`): what a closed stack shows, chosen with "Choose what shows…" in its menu. A board card has one
  in the same way. A front is up to 8 rows of 1 to 3 pieces. A piece is a whole card, a card without its buttons and prompt (`show: 'look'`), or
  one control of a card: a slider (`number`), a button (`trigger`) or a text field (`text`). It's saved with the stack as `front`, and `names` are
  what its ports are called outside. A stack with one whole card needs no front: that's `view`, as before.
  - The cards on a front are the cards themselves, and a control shows and changes what its card has, so nothing is there twice. A cord into a
    control takes it from the hand on the front too. On the phone the pieces go under each other in the same order.
  - A custom card can lie over another one there, see-through (`sheet` on the lower card's piece; `desk/boards/sheets.js`, `desk/custom/sheet.js`, and `desk/docs/sheets.md`
    for who writes one). The upper card's frame feels no hand, so every press, wheel and pinch reaches the lower card by itself; the desk lays small patches over the
    spots the upper one names and hands on what lands there. It covers only what the lower card draws, never that card's bar or a row of Hetu's. While Hetu has a row
    on the upper card it's an ordinary card, and while the lower one doesn't run the upper one is out of sight (`wayOf`). A card marked Locked, Private or Live is no sheet and has none over it. On the phone, and while a card fills the window, there are no sheets.
  - Which controls a card has: `controlsOf` in `front.js`. A Semantic card has its prompt, its button and each placeholder in its prompt; synth cards
    have their knobs; a custom card those it names with `hetu.control` (`desk/docs/api.md`).
  - A front can't hide what matters: the bar always says how many cards there are, and "1 needs you" when a card that doesn't show asks something
    or has an error; a button keeps its card's own words and price, whatever a file says; a Loop's Start only comes with its whole card; and
    installing a board file lists every card and what it asks for. Putting a sensitive card on a front, or naming something of it, needs the check.
  - Agents can't make a front over the MCP yet. Showing one card with `board_stack` takes a front away.
- Boards as cards (`desk/boards/nest.js`): a whole board can be a card on another one, in as many layers as there are. Double-click its
  bar to go in; the path at the top left (Stage › Dream look) or Escape leads out. No new ones can be made, by hand or by an
  agent (a stack does the same and is more polished). What follows is for those already on a board. It's one
  board wherever it's used, so a change shows in every place; what flows through each place is its own. "Make this one a copy" gives a separate one. A board can't be inside itself.
  - A board card is a stack with `board`, the other board's id, and no cards of its own in the saved layout. A cord into it names the
    card inside by the way to it: `card.inner`, `card.inner.inner`. Its `view` and `faces` do too.
  - The page works on one layout that has all of them (`compose`), so ports, cords, video and folding are what they are for stacks.
    `S.boards` keeps the boards as they're saved. `touch()` takes the page's layout apart (`partsOf`), brings each change to the board
    it's on, and lays the page out again, so other cards of that board follow at once. The server only ever sees plain boards.
  - Going in doesn't load anything: what's outside is folded away in a stack that's never drawn (`OUT`), and goes on running. A cord
    to something outside shows as a tag.
  - A page runs 8 layers and 160 cards at most (`LAYERS`, `MOST`). Beyond that a board card says to open its board by itself.
  - Not yet: cards the server runs (Semantic and Picture cards, triggers, chains; `AWAY`) don't run inside a board card and say so, their inlets take
    nothing from inside one, and a board file leaves board cards out and says which.
    The library doesn't take them.
  - What decides which cards agents may use (`src/agents/uses.js`) and what holds feedback (`src/cards/private.js`) follows cords into board cards and out
    of them (`joined`). A computer that keeps a board keeps the boards on it too.
  - A board made to be a card (`inside` in its layout) has no tab while it's one.
- Passing a card by (`desk/boards/layers.js` has the rules, `desk/cards/bypass.js` the switch): a card or a stack that takes something in and gives the same on, like a filter, can be taken
  out of a chain and put back with one press, on its bar or in its menu. `off` on the card says so. The saved cords stay as they are:
  whatever carries things in the browser asks for `flowing(layout)`, in which they go past it, and what's plugged in is asked of the layout itself.
  An outlet passes on the inlet of its own name and type, or the only inlet of its type; with several to choose from it gives nothing, and its cord
  is dashed. In a stack only an inlet that leads to the outlet by the cords inside counts, so a way is only ever made shorter, never new (`src/cards/private.js`
  goes by the saved cords). The card after a passed-by one gets what came in unchanged. A yes for a card as a tool ends when one before or after it is
  passed by or put back. The button is there only while something is plugged in on both sides. A card can't be passed by when it makes something of its own (a Wave,
  an Oscillator), keeps it, or is an AI's, nor when what it gives reaches a card that the server runs, since the server goes by the saved cords.
  Agents see `passed_by` in `board_get` and can't change it.
- Duplicate (`desk/boards/copy.js` has the rules, `src/boards/copies.js` copies what's kept beside the board): in a card's or a stack's menu, on the bar for
  several chosen cards, or Ctrl or ⌘ and D, for the chosen cards or else the one under the pointer. The copies stand beside the first ones,
  or in the same open stack, and are one step to undo. Cords between the copied cards come along, cords to others don't. A stack comes
  with all that's in it; a card that is a board stands for the same board.
  - A copy has the settings, the look, the prompt, a table's rows, a Pd patch, a style with its pictures, a Video card's words and pictures, an Invite
    page's words and what a custom card saved. A note's copy is a new note, "… copy", with the same words and tags. A File or Sample card's copy shows the same file.
  - It starts nothing: timers, triggers and webhooks are off, "run by itself" and any extra runs are left out, and what waits for Start goes on waiting.
  - It was allowed nothing: a yes is kept by a card's id, and a copy has a new one. A Key card's copy asks which key, a webhook's and a Send card's address are
    set again, and answers, past runs and made pictures or clips stay with the first card.
  - The marks that keep a card's content from agents (feedback, rows, text from outside, someone else's card) go along, so a copy is no way around them.
  - A new setting on a card goes in `KEEPS` or in `LEFT` in `desk/boards/copy.js`; `test/copy.test.js` fails for one from a board file that's in neither.
- Copy and paste cards (`desk/boards/copying.js`, which makes the duplicates too): Ctrl or ⌘ and C, for the chosen cards or else the one under the pointer, then V on any board. By
  menu: "Copy, to paste anywhere" under "Move", and "Paste" in the menu of a board's empty space, which is the way by finger. They land where the mouse or the finger is, or in the nearest free
  place, are chosen, and are one step to undo. They're copies as Duplicate makes them, by the same rules: off, allowed nothing, and a sensitive card's is sensitive.
  - Only which cards is remembered, in the page until it loads again. They're read at the paste, so a change since comes along, and a card that was closed since can't be pasted.
  - Their names go on the computer's clipboard. When something else is on it at the paste, the cards aren't pasted. Where the browser doesn't say what's on it (an iPad), they are.
  - Chosen words, and a text field, keep the keys. There's no cutting: "Move" takes cards to another board with their versions and answers.
  - On another board (`to`, `away` and `noPlace` in `copy.js`): a card that followed its board's choice of AI gets that as its own, a Desk action forgets a card that isn't
    copied with it, a board card can't go on the board it stands for, and the Trusted agents card stays on the System board.
- Linked copies of a stack (`desk/boards/linking.js` for the mark and its menu, `linked-rules.js` for the rules, `src/boards/linked.js` carries changes over): **Copy as linked**
  in a stack's menu, then paste. The copy is an ordinary stack that holds all it shows, so websites, board files and a deleted original need nothing special.
  - What someone sets in the original goes to its copies: values, by the name they're saved under, names, looks, code, cards that come and go, and the cords inside. Not where a card
    stands or its size, whether it's open, off or frozen, what it may reach, or the cords to cards outside. What a card saves by itself, without a press in it, doesn't go.
  - What someone changes in a copy is its own, and later changes to the original leave it alone. The mark's menu lists each and gives it back, or gives them all to the original.
  - A copy with a locked, private, Live or frozen card waits for **Update from the original** (a dot on the mark), and so does every copy when an agent made the change, also one
    it suggested: what it may do was asked for the original's board alone. The menu says that an AI did it and what comes, and the press counts for what was shown.
  - Where something of a card goes, its marks go too, as for a duplicate, and only ever stricter: what's private in the original is private in the copy. A person has 50 copies at most.
    A website changes only when it's updated, as ever.
  - Only cards that hold all their content themselves can follow (`FOLLOWS`): no prompts, notes, lists or files yet. A stack with one is refused; one added later stays out of the copies.
  - The page asks for the list (`GET /desk/api/linked-stacks`) when `/changes` says it's another. Agents read of links in `board_get`, and can't make them.
- Copy and paste settings (`desk/boards/pasting.js`): under "Settings" in a card's menu, onto cards that are there already, one or all that are chosen, also on another board.
  With several chosen, "Give this card's settings to the others" does both at once. It's one step to undo.
  - One of Hetu's own cards gives them to its own kind only: what `TAKES` in `desk/boards/paste-rules.js` lists. Never what a card holds or stands for (a note, a prompt, a key),
    what it was allowed, or whether it's on. When that makes a card paid by use that was free or on a plan, the message with Undo says so. A kind with something in `KEEPS` goes in `TAKES` or in `NOT_PASTED`; `test/boards/paste.test.js` fails for one that's in neither.
  - A custom card's are what it saved, so they go by name (`desk/custom/paste-names.js`). A window shows each value, and what's there now, with a tick: an id of the card's own, a
    long text and anything over 4,000 characters aren't ticked at first. A card with other code gets only the names it has saved itself, and nothing goes where it's of another kind.
  - The server does that (`src/custom/made-paste.js`), for every card or none, after keeping what each had as an older save. The page stops their code first. Undo puts back
    only what was pasted, and nothing when one of those values changed since.
  - The marks that keep a card's content from agents go along, and stay after an undo. A sensitive card gives and gets nothing, a frozen one neither, and no agent's tool does any of this.
- Move to a board (`desk/boards/move.js` has the rules, `src/boards/moves.js` does it): under "Move" in the menu of a card, a stack or several chosen cards, to a new board, named
  on the spot, or one that's there. The cords between the moved cards come along; how many others are unplugged is said first. They stand as they were
  arranged, under what's there. "Go there" follows them.
  - The server saves both boards at once or neither, so a card is never lost or on two. Undo takes it back on both, from either board, and saves the one that
    gets the cards first. It isn't done when a card was changed on its new board since. A new board stays, empty.
  - A card keeps its id, so its words, rows, versions and answers come along, and so does the mark of a sensitive one, which asks for the check first. A yes for a Key card's cord
    belongs to its board, so it's asked again. What a card itself was allowed (a site, a key) stays with it.
  - The same AI goes on answering: a card that followed its old board's choice gets that as its own when the new board's is another.
  - An agent moves cards by the same rules (`board_move_cards`; `src/custom/made-carry.js`), between boards there are. Custom cards go at once. With any other card among them, or while they
    want to see changes first, they allow the move once (`move` in `src/agents/access.js`). Sensitive cards, keys, what leads to a real lamp when that would change, and In and Out cards of
    a board that's a card elsewhere are only theirs to move.
  - It isn't offered in Hetu on a computer, where new boards aren't made, or done while a loop runs on the board.
- Undo and redo (`desk/boards/undo.js` has the rules): Ctrl or ⌘ and Z, with Shift to do it again, or the two buttons beside the zoom;
  on the phone, the board's menu and its settings. A step is what one press did: a drag, a slide, a card made, closed or set, a
  cord, a stack, a board's name, Tidy up. Looking elsewhere isn't one. Inside a text field, a note or an app, the keys stay that
  field's own while something typed there can go back.
  - What they write in a card is a step too (`desk/boards/written.js`): a note's words, name, tags and ticks, the prompt of a Semantic,
    Picture or Video card, a clip's settings, rows and columns in Records, and tasks. Typing is one step until they stop for three
    seconds, presses elsewhere or has gone on for fifteen. The board holds none of it, so the card tells of the change (`wrote` in
    `desk.js`) and puts it back itself (its `rewrite`, listed in `REWRITES`), and only while it's still as they left it: a note is
    read again first and goes back as a new version. A card that saves something new of theirs needs both. What a custom card saves by
    their press is one too (below), its code has its versions instead, and what an app's own page saves is the app's.
  - A card has its own Undo and Redo (`desk/boards/card-steps.js`; `card-undo.js` has the rules): on its bar once it has something to take back, and in its
    menu. It's the same list of steps, so the board's Undo and a card's never take back the same thing twice: a card's takes the newest that's about
    that card alone, what's in it or its settings, not where it stands or how it looks. A Switch that changes its sockets takes cords along, and its Undo brings them back.
  - Holding either of them opens the card's history (`desk/boards/card-history.js`): what was taken back, what it has now, what was before and how it began, newest first. A press goes there
    in one go, and the others stay in the list. The arrow down opens it from the keyboard, and the card's menu has it as "Undo history". It's a view of the same steps. What a custom card saved in several steps goes back
    as one save. It stops where something was changed since. For it, a step of one setting also keeps the short value it was and became (`shows`), as private as the rest of the step.
  - Of what a custom card saves, a step holds only the values that differ, and up to 60,000 characters of them. Each goes back only while it's as they left it, by an ordinary save, so the older saves stay behind it;
    the card's code starts again with it. A press in its page starts a step, and until it ends it's one, however long they pull (`did` in `settings/safe.js`).
    ⌘Z with the keys in such a card is that card's Undo, unless its code calls `preventDefault` or they're in a text field, whose own undo it stays.
    What a card saves by itself is no step. "Delete what it saved…" takes its steps along. Where a card fills the window, only what's in a custom card or was written in one can be taken back; the rest once it's back in its place.
  - A step holds only what changed, field by field, so it takes back what they did here and nothing an agent or another device did
    since. Where the two meet, theirs stays and they're told.
  - It starts nothing: a card comes back off, without what lets it run by itself, and Start, an on switch and a yes aren't steps. A
    custom card's yes for a site or a key ends when the card leaves the boards (`swept` in `src/custom/sites.js` and `src/people/keys.js`), so
    undo doesn't bring it back. On a sensitive card it needs the same check as the change did.
  - A closed card's prompt, rows, patch or address stay on the server for a day at least (`near` in `src/boards/desk.js`), so they come back
    with it. Anything new that's kept beside a card and tidied away has to go by `near` too.
  - Once a day (`tidyAll` in `src/agents/ai.js`, `src/cards/patches.js` and `src/cards/records.js`) what's past its time goes, for everyone: also for someone who never comes back.
  - The last 60 steps are kept for 12 hours in the tab (`sessionStorage`), so they outlast a reload but not closing the tab.
    Signing out drops them (`desk/settings/signed-out.js`), and those of a sensitive card stay on the page and are never kept there.
  - A new field a card saves by itself belongs in `COPIED` in `undo.js`, or it's taken for something they did.
- Tidy up (`desk/boards/arrange.js`, `desk/boards/tidy.js`): the last button by the zoom, or the empty board's right-click menu. It shows a small
  map of the board as it is and one of it tidied, and moves nothing until "Tidy up" is pressed. Cards joined by cords go under what
  feeds them, a chain too long for a window goes on in a next column, and cards without cords go beside the rest. Sizes stay, and so
  does who's left of whom where cords allow it. With several cards chosen, "Tidy up…" in their bar or in
  the menu of one of them tidies only those, near where they lay and clear of the rest. Both maps are then
  zoomed in on the same part of the board, round the chosen cards, and what doesn't move is dimmed (`closeUp` in `desk/boards/map.js`). "Put it
  back" shows for eight seconds (`desk/boards/fleeting.js`), and undo takes it back like any other step. Once the steps are gone, the
  board's menu can still put it back, until it's used or the board is tidied again; that's kept in this browser
  (`localStorage`), since moves make no version.
  - It tidies inside stacks too, closed ones as well. "Tidy up inside…" in a stack's menu tidies only that one, and the maps then show its inside.
    A new stack (theirs or an agent's) is tidied as it's made if its cards overlapped or lay far apart, and left as it was if they lay close together
    (`gatherIn` in `desk/boards/insides.js`). A closed stack's cards begin where the stack is. Taken apart, they go clear of the cards round it (`clearOut`).
  - `arrange(boxes, links)` places anything made of boxes and links; `tidied(layout)` does a
    board, stacks and all.
- Making room (`desk/boards/room.js`), with "Stable layout" off: when they resize, collapses, opens, adds or closes a card, those round it give way
  or close the gap (`makeWay` in `desk/desk.js`). Only what's in the way moves, straight down or to the right and back, in the order it
  had, and only once they let go. A card put into a cord goes right under the one that feeds it. An open stack's frame counts as a card.
  It's one step for undo together with what they did. Nothing moves in play mode, on the phone, for what an agent or another device
  does, or when the card they're writing in would have to. Opening or closing a stack, and dragging a card, move nothing else.
