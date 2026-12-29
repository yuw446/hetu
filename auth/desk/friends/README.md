# Showing cards to friends live

**Share live…** in the menu of a card, a stack or a board lets friends watch cards while you use them, and try a copy of their own. Owners only, and off until `FRIENDS_HOST` is
set, once that name leads to the server (`../../../deploy/nginx-friends.conf`). It takes the rules of the websites (`src/cards/site-board.js`), so `SITES_HOST` must be set too, and email.

In this folder, for both ways: `friends.js` (the menu's item, the pill in the bar, which of your pages is shown), `friends-window.js` (the window), `card-list.js` (the cards in it, and which are ticked), `presets.js` (See all and Edit all), `along.js` and `along-result.js` (what a ticked card takes along), `came.js`, `shown.js` and `look-menu.js` (an answer, a picture, a clip or a file on a friend’s page, and its menu), `staying.js` and `with-me.js` (a board that stays shared, on both sides), `watch-picks.js` (the ticks for Present), `visitor-wishes.js` (the wishes friends leave), `ways.js` (Present or Work together, and each friend's level), `friend-link.js` (a friend's link and QR code in it), `leading.js` (what the shown page sends), `pointing.js` and `pointers.js` (everybody's pointers),
`my-hold.js` (which card is in your hands), `holds.js` (the line round a card in somebody's hands, here and on a friend's page), `my-caret.js` and `carets.js` (where a friend's caret is in your note: what their page says, and how yours draws it) and
`wrote.js` (the line on a note that a friend writes or wrote in, what changed, and the line on a card that waits).
On the server, `src/friends/`: `open.js` (puts it together), `shows.js` (what's shown and by whom), `door.js` (links, codes, the key, cookies), `offering.js` (what the window offers and what was asked), `kinds.js` (which kinds of card can be shown), `results.js` (what a card came to), `files.js` (the cleaned files, on disk), `checking.js` (what's held back), `setting.js` (what friends may set, made safe), `stacks.js`, `last-time.js` (the names filled in from the last time), `words.js`, `filter.js` (what may go out), `stays.js` (boards that stay shared), `ending.js` (what ends by itself), `streams.js` and `watching.js` (the open pages, and how many), `hands.js` (where friends point), `holding.js` (whose hands are on which card), `carets.js` (where friends' carets are in notes), `writing.js` (who has the pen, and each save),
`lines.js` (the lines a friend gets of a note, and back), `notes.js` (those rules for all that a note's words reach), `visitors.js` (what's kept about who wrote, and which cards wait), and the friend's page:
`page.html`, `enter.js` (the door), `reading.js` (how a note is drawn), `came.js` (how an answer, a picture, a clip or a file is), `write.js` (notes), `follow.js`, `moves.js` (moving around, with the desk's own camera, wheel and pinch), `meet.js` (everybody's pointers) and `point.js` (asking and wishing, with `point.css`), on top of the websites' player `src/site/board.js`.

## Two ways to share

The window asks first which one it is. **Present** is what the rest of this page is about: friends watch, on a page of its own. **Work together** gives them Hetu's own desk with this one board,
and what they do there happens on yours.

What the window explains is one short sentence in the open, and the rest is behind an info icon beside it (`info` of `../settings/window.js`). What a friend gets to know of its owner, that only ticked cards go, and that what they see can't be taken back stay in the open.

**See all** and **Edit all**, above the cards, set every tick in one press, and each friend's Edit or Look (`presets.js`). Edit all turns to Work together and ticks every note to write in. Any tick can still be changed after, and then
neither is chosen. While it's shared, See all counts at once and Edit all waits for **Update**, with its one check. Cards that are added to the board later aren't in it until they're ticked. What can't be shown is counted right below, with why (`outOf` in `src/friends/words.js`).

**The names are filled in**: the board's own name, or what it was called for friends the last time, and the owner's own name (`src/friends/last-time.js`). They're kept once something was really shared. Friends and the email get only what stands in the field.

### Work together

- **What they may do, and what goes to their page, is all in one file: `src/friends/may.js`.** What isn't named there doesn't go out and can't be done. Now: move, resize and fold the ticked cards and stacks, set
  sliders and signal cards (Range, Wave, Scope and those that make sound), plug in and pull out cords, write in the ticked notes, and add notes, sliders and buttons. Only what they added themselves can be closed by them. They give no names: agents read those on the board, and a stranger's words would look like yours there.
- **A slider they added takes a label and a unit from them**, and those two are marked as theirs (`theirs` in its `dial`, `desk/cards/dial-rules.js`). The card says so to you, and no agent gets them: not on the board, not in a picture, and not in a board file or in
  a card made yours. The server sets the mark (`keepTheirs`), so a save without it doesn't take it off. A word you type anew is yours. How a ticked slider stands and looks they may change too, but not what it says.
- A value or a cord counts only where all it leads to, on every board, is harmless: a kind named in `HARMLESS` in `may.js`, and none of the eight kinds of risk that the board's window says people can't start (`desk/agents/risks.js`). So nothing they do can start an AI, send, reach a device or get to a card with a microphone. `test/friends/sets-off.test.js` tries every step on every kind of card.
- **Edit or Look** for each friend, beside their name. It's the level of `src/agents/board-people.js`, asked anew with every step, so a lower one counts at once.
- **Whoever came by the link with a key only watches**, in Work together too: nobody knows who they are. They can't write in a note or ask you to look either.
- **What they did** is under their name, each thing with its own way back. What was changed again since stays. The board's History says "A friend". It's forgotten when the show ends; the board stays as it is.
- At most 60 steps in one go, 240 goes a minute, and 20 new cards for each friend in a show. A new note of theirs is one of your notes, and stays in Notes when its card is closed. It's made only once its card can come onto the board, each one counts, and one that no card took goes to the bin.
- A ticked note is called there as in the window beside its tick, without what's private in it (`titleOf` in `src/friends/notes.js`).
- What a custom card does on their page stays there: values and cords reach yours, a press on a card's own buttons doesn't, and neither does what it saves.
- There's no AI, no other board, no search and no settings on their page, and nothing is kept in their browser.

How it goes: `src/friends/room.js` sends the desk's page and only the files it names. There `visiting.js` answers what the desk asks of `/desk/api`, from what `src/friends/together.js` made of the
board. A save is turned into small steps (`steps.js`), which go to `src/friends/doing.js`, the one way in. Notes go by `their-notes.js` and the rules below. `with-them.js` is the bar (with a link to Hetu's privacy notice, where it has one),
`no-keeping.js` keeps their browser empty, and `did.js` is the list under a friend's name.
What one does shows on the others' screens as soon as it's saved, a fraction of a second later: their page hears of it on its own line (`together.send`), and yours as `../boards/README.md` says (`hearing.js`).

### Until you end it

**When I end it**, under Ends in Work together, keeps a board shared, also while you're away and over a restart (`src/friends/stays.js`). It isn't today's show: several boards can be shared this way at once, each with its own people, beside one show.

- **Only for people with an account here**, never by a key or an emailed link. They find it in their own Hetu's menu under **Shared with me** (`with-me.js`). Opening it asks their Hetu for a ticket that counts once, for a minute,
  and gives the friends' page a cookie for 12 hours at most, which ends with their sign-in, their invitation or the share.
- **One browser has one such page.** The page names its share with all it sends (`show`), so after another board was opened it says so and does nothing there.
- What's kept is what you approved: the cards and their versions of code, who may come, what each did (30 days), and never an address beside it or a note's words. After a restart no more comes back than was approved.
  A card that was closed, made private or got new code stays out until **Update**, and the window says so.
- **What an agent, an app or another board writes in a shared note waits** until you write on in it, or press **Let them see it** at its foot. Only your own page's words and friends' go out by themselves.
- The bar says **Shared**, with how many changes are new since you last opened the window. There each has **Take back**, and **Keep it** takes it off the list.
- **Taking somebody off** ends their page, ticket, cookie, level and any change on its way, in one step. Cutting somebody off in People does the same, and inviting them anew doesn't bring them back.
- It pauses when you haven't opened Hetu for 30 days. At most 20 boards, 60 open pages for all of them, and 40 new cards a day for each person.
- For whatever has to leave a board alone while friends may see it, `friends.seenBy(email, board, card)` says `now` for today's show and `stays` for a board that stays shared, also while that's paused. By that, agents press no harmless control on such a board (`src/agents/harmless.js`), whether anyone is on it or not. Friends leave no wishes there either, since their limits count for one show.
- You don't see friends' carets, pointers or held cards here yet, only in a show (`lookers` in `hands.js` belongs to that one).
- The window lists every other board that's shared this way, with who can come in and one press to end it.

## What a friend can do while you present

- **Follow** (at first): their cards hear what yours hear and take over what yours save, so they show the same. Their view glides to the cards you have in sight once you stay there, never larger than on the desk. They can move and zoom the board
  themselves, also over the cards; then it stays where they went until they press **Back to** you. Nobody is told of that. Your pointer shows as a
  place on a card. They can press nothing on a card. Pictures aren't sent: their own cards draw them again. A card that you play with by keys or presses shows them how it goes by `hetu.live` and
  `hetu.follow` (`../custom/live-play.js`, for card makers `../docs/live.md`). Keys themselves are never sent.
- When a card has saved something new, the friend's starts anew out of sight. The one before it stays, and goes on, until the new one has drawn.
- **Try it yourself**: a copy in their browser, from how your cards are now. Nothing of it is sent anywhere. Pressing Follow drops it. The window can leave this out.
- **Notes** show what you write as soon as it's saved. The cards a note leads to get its words, as on your board. In a copy of their own friends can change the words, which reaches nobody.
- **Ask … to look**: they press a card and may add a few words, and you're asked to come and look at it (`src/friends/point.js`, `pointing.js`; the question is in `src/boards/looks.js`).
  They hear whether you went there, or not now. In a preview the server says no.
- **Leave a request**: they press a card and write up to 300 characters. See below. The window can leave requests out, which counts at once.
- **Write in a note** that has the second tick. That, asking to look and requests are the only things they can send. See below.
- Whoever came by the key alone can't ask or leave a request: they have no address, so the limits for each friend wouldn't hold them. There are no requests in Work together yet.
- **Privacy**, in the corner across from the zoom buttons and at the door too, opens Hetu's privacy notice in a tab of its own, since whoever has a key has no account to find it in. It's there only while Hetu has a notice
  (`src/people/terms.js`). On a phone it stands over those buttons. Request and Look here stand beside them, as an icon over a word.
- They see how many are watching, but not who, except by a name that friend typed. You see each address, in the window.
- **Pointers**: while they follow, you and the other friends see where each one points, as an arrow in a colour of their own with that name, or “Friend 2” without one. You see the start of
  their address until they type a name. Who came by the key is “Guest 2” for everybody, and “Guest” stays before a name they type. A finger is a ring for a second. Nobody's shows while they try a copy. **Friends’ pointers** in the window switches it off for everybody at once, and
  the arrow at the top of a friend's page for them. Yours always shows, also inside a custom card, whose page says where it is while it's watched (`../custom/live-play.js`).
- A place is on a shown card or just beside one. Over a card that isn't shown, a menu or a window, yours is nowhere. An AI has no pointer; its icon on the card is only yours to see.
- **Whose hands are on a card**: a line round it in that person's pointer colour, with their name. Yours is there while you press in it, and while it has the keyboard. An AI's is the same line in the agents' violet and says
  “AI”, while it's marked as working on that card: friends never hear which one, or what it says it does. Which control it is, and what's typed, isn't sent. A friend's is there while they
  have the pen in a note (`src/friends/writing.js`): their page can't claim a card by itself. You see friends' alone, as an AI has its ring on your desk already.

## Requests

In the code, the addresses and the saved data they're called wishes.

- A request waits in a table of its own (`src/friends/visitor-wishes.js`), and on the desk as a tag on its card (`visitor-wishes.js`). It makes no sound. **No agent hears of it**: no tool reads that
  table. One a minute, 5 an hour and 10 a show for each friend, also when they come back, with 5 waiting for each and 30 in all.
- **Comments** come before you accept or decline (`src/friends/request-talk.js`), and look as those on a work order (`../agents/order-said.js`). Only that friend sees yours, while what you showed is still
  on, and can reply on their page. They can't begin, and a reply reaches nobody else. Nothing starts, and no agent hears of any of it. The tag says **Reply** when the last word is theirs. At most 300
  characters each and 20 on a request. Once the show is over the field is for instructions to the agent instead.
- **Accept** makes it a message in that card's chat. It's for what was on your screen: a reply that came since is a 409, and the buttons rest a moment after each new comment. What you add for the agent is yours (`fran_wrote`): after the show from the
  field, and during it from a comment that you didn't send, once you press Accept again. What you two said goes along as an account (`what_was_said`), so your "Yes" to a friend is no order to the agent. Theirs go beside them, unchanged and without their address, as `visitor_wrote`
  (part `visitor` in `src/agents/handed.js`), and are never said to be your instruction.
- **Only Claude Code on your own computer gets them**, so it has to be on in the chats. An agent on the MCP and a Claude that Hetu calls hear at most that a visitor's request waits there, and can't take it
  (`wish_take` in `src/agents/wishes.js`, `place` in `src/agents/talks.js`): nothing would hold them to the next line.
- Theirs count as text from outside. The message and its chat are marked at your press (`src/agents/heard.js`), before a run begins and until the chat is emptied, so with Auto allow on, too, what's
  suggested there waits for your press.
- **Decline** deletes it with its comments, and the friend is told only when you had commented on it. One that nobody answers goes after 30 days, and at once when you take that friend off or cut them off. Cutting them off also takes them off what's shown (`forget` in `door.js`). One that was accepted stays as long as its message in the chat. Whose it was is
  shown until it's done.
- The friend hears that you accepted it. When an agent is done, the chat has **Tell the visitor it's done**, while what you showed is still on.

## What goes out

- Custom cards, sliders, buttons, notes and what's below, where they're ticked, and the cords between them. `src/friends/kinds.js` is the list, with why another kind can't: not the webcam, screen or microphone, private data, keys or anything that sends.
- **Of a Semantic, API call, Picture, Video or File card only what it came to**, to look at (`src/friends/results.js`): the last answer, picture, clip or file. Never what was asked, of which AI, at which address, with which key, what it cost or what the file is called.
  Words go by the rules of a note's. An address of the API that its answer names is left out. A picture, video or sound is written anew without where, when and with what it was made (`src/cards/bare.js`, `bare-media.js`); one that can't be read that way doesn't go. At most 32 MB each (a picture 16), 64 MB in one show. The cleaned files are on disk (`src/friends/files.js`), 1 GB for all boards together, and go within an hour once nobody shows them.
  They're never ticked for you, but by See all and Edit all. In a show a new one goes out as soon as it's there; on a board that stays shared it waits for **Update**. A hidden card that leads to it holds it back as below.
- **Sound and signal cards, and stacks, only in Work together**, since the page of Present has no such parts. They run in each browser by themselves: what's set is shared, how loud it's played is each one's own. A stack goes along when a card in it does, by its name and place; whether it's open is each one's own.
- **Of a note only its words**, each line by the rules of `lines.js`: without addresses inside Hetu, files, pictures, comments, codes of boxes and your own email address. Not its title, tags or versions. **What they
  read** in the window shows the very words. A note is never ticked for you. What an AI or another card writes in it later shows too, so a note that a hidden card writes in isn't held back.
  A note that goes to the bin leaves the show. At most 60,000 characters of it are shown.
- What a card that's fed by a shown note heard, saved or shows live goes by the same rules, since the note's words may be in it. Several notes in one inlet stay apart, without their titles.
- Each card's code, pinned at the version it had when you pressed. A newer one waits until **Update**. Where cards sit waits for it too.
- For each card only what `filter.js` names: values for the inlets it had then and for controls in it, triggers and touches, what it saved, and what it shows live. Numbers are held to the range of their inlet or slider. Cards get new ids. No trace of a card that
  isn't shown goes out, only what the ticked ones say.
- **A hidden card that leads to a shown one, over any number of cords and boards, holds it back**: the shown one starts as new and hears nothing, until you press **Update**, also when the
  cord is pulled meanwhile, since what came is still in the card. A tick for that card includes what comes from there. It counts for the cards that led there then, so one that's plugged in
  later holds it back again. Each save of a board is looked at.
- What a card shows live (`hetu.live`) may hold anything its code knows, as what it saves may, and the same rules count: ticked, not sensitive, not held back. The card's page says nothing of it
  to the desk until someone watches. Up to 1,000 characters each, checked again on the server.
- An inlet counts only while a cord leads into it. What it got from an earlier one stays here.
- A card that's marked as sensitive, or that private data reaches, can't be ticked, and leaves within 2 seconds if that happens during it.
- Values go only while the board is saved as the page has it, or one could come along a cord that Hetu doesn't know yet.

## Notes, and writing in them

- A note is shown as its words alone. Left out: comments, files and pictures, every address inside Hetu, and what `[[…]]` links to (its words stay). The window shows the raw text that goes
  ("What they read"). A card's title goes only if it was given by hand, since a note's own title comes from its text; else it says "Note".
- A note that becomes private, locked or Live, or is moved to the bin, leaves at once. The server looks at each read and at each save.
- **Friends may write in it** is a tick of its own, off for every note, and part of the fresh check. Adding it to a running show asks again.
- One writes at a time (`writing.js`): a friend presses Write, and has the pen until Done or 30 seconds without a word. You can always take over; what they typed last still arrives, and they
  can take it again a minute after you let go. A note you have open to write in is yours.
- You see their caret in the note, in their pointer's colour (`carets.js`): their page says a line and a column, `{ do: 'at' }` to `/write`, once the words before it are saved. Only a named friend, only in
  a note they may write in, and only your own pages hear it. It goes when they leave the note, or after 30 seconds without a word. Your card finds the same letter in the note as it's drawn there; it doesn't
  scroll there by itself, and while you have the note open to write in there's none.
- The server numbers the lines it sends, and gets them back with their numbers (`lines.js`). A line that had something left out can't be changed, moved, taken away or sent twice, so a private
  link stays where it was. A friend's own lines go through the same rules, so they can't make links in your graph.
- **Nothing written is lost.** A save names the version it was made on, and the pieces service compares and writes in one step. If the note changed meanwhile, the friend's words stay beside it on
  their page, with "Add them at the end" and "Drop them". Each turn is a version of the note.
- Versions carry an id for the friend (`visitor:…`), never the address. The address is kept once, in `desk_friends`. You see it in the note's content version history; agents and AIs see "a visitor".
- The note says who wrote there, with **Go back**, **Changes** and a cross that keeps it. Go back asks first when someone wrote after them, and keeps what was there as a version.
- **No card starts because of a friend's words.** Any run that they reach along the cords stops, whatever would have started it: a chain, a loop, a timer, a tool, a webhook, a key, lights (`one()` in
  `src/agents/ai-one.js`, `keys.js`, `outlets.js`). The card says so, and only a press on that card counts, for the words as they are then.
- At most 40 saves a minute, 60 turns an hour, 20,000 characters a note and 10 MB of versions a show. The log has who, which note and when, never the words.
- A website that updates itself would show a friend's words to more people. It doesn't exist yet. Whoever builds one has to refuse notes with this tick. A show and a board that stays shared refuse each other's notes where the people differ (`elsewhere` in `stays.js`).

## Who gets in, and when it ends

- Starting it, adding a card or a person and making it longer ask for a fresh check bound to what the window showed. Taking away and stopping never ask. No agent's tool starts or changes it,
  though an AI that may change the board changes what's on it, which the window says.
- Each friend gets a link of their own by email, and a 6-digit code to the same address when they open it: 10 minutes, 5 tries, 5 codes an hour and 20 a day. Then a cookie for that address
  alone.
- While it's on, the window has each friend's link too, with Copy, Share and a QR code to scan or save. It's the one from the email, so whoever has it still needs the code sent to that
  friend. The server keeps it in memory, tells it to a signed-in owner's page alone when the window asks (`/desk/api/friends/link`), and neither logs it nor puts it in how things stand.
- It has an address of its own, where a sign-in to Hetu counts for nothing (`../../../deploy/nginx-friends.conf`), and Hetu's own address answers 404 for it.
- It ends after 1 to 24 hours, when you stop it, sign out or are cut off, and **when Hetu starts anew, also for an update**: nothing of it is in the database. (A board that stays shared is another matter, see above.) Open pages close at once. An hour
  after your page was last there, what it last said is dropped.
- The log has when it began and ended, with how many cards and people, and who came in. The addresses of those who came are kept there for a
  year, and those of all who were invited for 30 days with the emails. Never a link, a code or what a card said.

## Anyone with the link

- **Anyone with the link** in the window makes one link with a key in it, `…/#key=ABCD-EFGH-JKMN`. Whoever opens it, or types the key at that address, is in at once, without an email or a code. It's off at first, and a
  show may start with it alone, without a friend named.
- Ticking it is part of what the fresh check is for. Taking the tick off never asks: the key ends, and everyone who came by it is out at once, while friends named by email stay. The next tick makes another key.
  **Update** keeps the one there is.
- The key is 12 letters of the invite codes' alphabet (`src/people/codes.js`), chosen at random. It's in the server's memory alone, ends with the show, and is told to the window as a friend's link is. It stands after the `#`,
  so no server is sent it with the address, and the page takes it out of the address bar.
- They see what friends see. The window says how many are watching by the link, but not who. In the log each is "someone with the link".
- Together they have 8 of the 10 pages at most, and 40 may be in at once. One more takes the place of the oldest who isn't watching, never that of a friend.

## Which board is live

- One board at a time for each owner. Showing another one ends the first: its friends are out and its links stop working. The window says so before you press, names the board that's live, and its button reads **Show this instead**.
- The window has the name of the board it's about beside its title. When you're on another board, a line says which one friends see, with a button that goes there, and the pill in the bar has the name too (`Live: Lamplight`).

## Which page is shown

One of your open pages at a time. The others have **Show mine** in the bar, which takes over. **Preview** in the window opens the friend's page for you alone, for 15 minutes, with a link that
counts once; it's also how your own iPad can follow your computer.

## How much it costs the server

At most 10 updates a second, each made once and sent to all as the same bytes, 2 pages a person, 10 for what's shown and 20 in all. A page that reads slowly skips to the newest state, and is
let go after 30 seconds of reading nothing. Of what a card shows live, an update has up to 8 states, and past 32,000 characters for all cards together only the last ones; the server keeps the last alone. What's known of the cards stays under 1 MB. Where friends point goes up to 9 times a second each while they move, at most 14, and out 10 times a second for all together. It's kept in memory
alone, in no log, and goes 10 seconds after they last moved. Your page hears it on a line that's open only while somebody watches. It needs `/hand` in `../../../deploy/nginx-friends.conf`: until
`friends-on.sh` has run again there, friends see your pointer and no others.
