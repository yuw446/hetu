# X-ray

Seeing how the open board works. File names count from `auth/`.

X-ray (`desk/agents/xray.js`, `src/agents/xray.js`), the button beside Play mode: a mode of the open board for understanding it. A press on a card or a cord
points at it, a question goes to an AI, and its answer lights up the cards and cords it names, numbered. It's for an owner, signed in.

Where a board has a chat of its own, that chat takes the place of X-ray's talk and its button, in one panel that keeps the tour, the map and This card (`chats.md`, "The chat of a board"). What's below about the talk is for a desk without one, and for another AI that's chosen in that panel.

- The talk is thrown away. It's in the open page only, it never goes into a card's chat (`src/agents/talks.js`), and it ends with the mode, another
  board or a reload. The server keeps and logs none of it: `aside()` in `src/agents/ai.js` counts the run and its tokens under the card `xray`, and the trail says a question was asked.
- An answer is drawn as it comes, and only what changed is drawn again (`settle` in `desk/shared/settle.js`), so nothing fades in twice, and the scroll, selected text and the keyboard's place stay.
- The AI has no tools and answers in words. The server names each card, cord and part (`k3`, `c1`, `f0`), the answer uses those names, and the page
  shows only the ones that are there, by the desk's own names. A link in an answer is only its words.
- Asked about the board, the AI hears of its cards' kinds, names, settings, places and cords, so “the lower one” means something to it. Of a closed card's place it hears nothing. A note's text, a prompt with its last answer, or a custom
  card's code goes along only for a card that's pointed at. A press on the words of a question on a card points at the card, and its buttons still answer it. A card that's closed to agents, private, or in `SHUT` is known by its kind only.
  With it goes how that card is set, the simple values only (`src/agents/settings-told.js`). If a website was made from the board, how it works goes along with every question, three at most (`src/agents/websites.js`): these AIs have no tool to ask for it. What's online is public, so of the board as it is now only the names of what differs are told.
  A new setting of a card is sent only once it's in `SETTINGS`.
- Who answers is the AI the board was set to by hand. Without one, it's a subscription before a key (`src/agents/first.js`): Claude Code on the owner's own computer, then another model
  there that's on the plan, then the usual AI. When that computer can't answer, the panel says why, and that what it starts with is paid by use. Another can be chosen behind the settings icon in its field (`talk-set.js`).
  It's settled when X-ray is turned on. Nobody is moved from the plan to an AI that's paid by use after that (`chosen` in `desk/agents/xray-parts.js`): they choose. One question at a time, no
  second try, and a computer that's off is said to be so: nobody else is asked in its place.
- Claude Code on the owner's own computer can answer too, once the `agent` ability is on there (`src/agents/xray-agent.js`, and `looksOf` in `src/agents/xray.js`). So
  switching it on for card chats also makes it the one that reads boards here, and it can read any card that isn't closed. It looks cards up by itself with four tools that only
  read, at an address and with a pass made for one question: 15 looks, 3 minutes, and 60,000 characters of cards. Every call looks the board and its closed cards up
  anew. It's called "Claude Code (Opus) on" its computer (`codeName` in
  `src/agents/first.js`), since the app offers it by its model's name, as it does that model without tools. The panel shows the card it looks at, and "Read:" from the calls Hetu answered. No conversation is saved there. What it found that way doesn't go on to
  another AI, and what it said about a card from someone else doesn't go on into its own next question.
- “Give this to a card”, under an answer, gives work to that card's chat (`desk/agents/xray-give.js`, `src/agents/xray-hand.js`, and `handOver` in `src/agents/talks.js`). A box shows first what
  goes along: the owner's own words, which they can change, and what X-ray found, whole, which they can take out. It says who reads it. The press sends at once and X-ray stays on.
  Only the owner's press gets there: X-ray's AI has no tool for it.
  - What was found is kept as an AI's account and gives no rights. The server refuses it when a card it draws on, or one of the talk before it, is closed to AIs or came from someone else, and when
    what's linked to a card was in the talk.
  - A press has an id, so one that's sent twice gives one message. “Given to cards” is read from the chats (`givenOf`), so it's there again when X-ray is.
- A number stands on what it names: in a card's bar, on its corner under 70%, and on the cord itself (`xrayNumbers` in `desk/desk.js`, `numberSpots` in
  `desk/agents/xray-parts.js`), as large at any zoom. On a phone a cord's is on the line that says what feeds the card.
- Its edge resizes it, the left one, and on a phone the top one, over the panel and not over the buttons in its bar (`edgeGrip` in `desk/agents/xray-parts.js`, with `sizeGrip` from `desk/shared/leaf.js`). The board's room
  follows, and each size is kept on the device.
- The kinds of things there are, with their names and signs, are `THINGS` in `desk/shared/icons.js`. X-ray shows the sign of what it names, and
  `desk/docs/kinds.md` tells them to whoever builds. A custom card says which of its parts are controls (`hetu.control`) and displays (`hetu.display`).
- The AI hears of the controls and displays of the cards that are pointed at, as `t1` and `d1`. Only the open page knows them, so it sends the list
  along (`inside`), and `src/agents/xray.js` cleans it, cuts it short and drops it for a closed card. The answer rings them in the card, or numbers the
  whole card on a phone, under 70%, in a stack, and when they're scrolled out of sight.
- “Open it up” takes a card apart into its functions and their steps (`desk/repos/inside.js`), and a part can be pointed at too. Its code is read by
  `src/repos/repo-inside-child.js` and never run. A custom card opens with its own code, one of Hetu's own with the desk's file that draws it (`OWN`).
- Code can be highlighted, in the code of an opened card or on a part's card, and “Add to chat” puts it in the question (`add` in `desk/custom/code.js` and
  `desk/repos/inside.js`, `codes` in `src/agents/xray.js`). The page sends where it is and what it says. The server looks there in its own copy, refuses when that's
  otherwise by now or the card is closed, hides keys by whole lines, and sends its own copy with 30 lines round it.
- The map (`desk/agents/xray-map.js`), the button in the panel's bar: the board drawn left to right by what feeds what (`placed`, which cuts a circle where it
  costs least, with `inOrder` from `desk/boards/arrange.js`), and the cards without a cord below. It uses the cards' own words and no AI: an artifact's `about`, the + panel's line for one of
  Hetu's own kinds (`kinds` in `desk/desk.js`), and the sockets' `about`. A press points at that one card, and lights what feeds it and what it feeds. Escape lets go, then closes the map, then X-ray.
  A card shows all it says, and a row is as high as the card in it that says most. When every card came in someone else's file, that's said once, over all of them. One moves round it as on a board (`desk/boards/roam.js`, in `../boards/moving.md`). Where cards and cords go is
  worked out in `desk/agents/xray-places.js`. During a tour the map glides to the stop, with those it's joined to round it (`focus`), until a hand moves it, and the stop's card grows to show how it
  looks (`desk/agents/xray-picture.js`): as frozen, or drawn once by the card that's running, so nothing starts for it. A sensitive card, a stack and one that isn't running show only their words.
- It points at one thing at a time (`desk/agents/xray-now.js`): while an answer is written, at what it named last; after that at the name under the mouse or the keyboard, or the one that was
  pressed last. That has a thick ring, which fades out on one card as it fades in on the next (`desk/agents/xray-rings.js`: a thing of its own in the card, since an animation on the card itself makes the card come onto the board again), and the answer's other numbers are quieter. Only names that Hetu finds on the board can be pointed at. The tour's stop lists the controls and displays of
  its card, none for a closed one or while it isn't known which are, and they point the same way. A control that's too small to see, or on a phone, is pointed at by its card. The view stays where it is until a name is pressed, and for a control that goes close enough to see it. When the thing is out of view, a button at the edge of the board (`desk/agents/xray-way.js`) shows
  the way, and goes there when it's pressed. There's no such button on a phone, where a press on the name goes there.
- The tour (`desk/agents/xray-tour.js`), “Show me round”: one card at a time in the order things flow (`routeOf`, on the map's `placed`), 12 at most, the most connected ones. Its words are
  the cards' own, as on the map, and of a closed card only its kind, so no AI is asked. The stop is what's pointed at, so a question is about it, and “Tell me more” only fills the field. The view
  moves on Next and Back and by nothing else. For a moment after it moves (`moving` in `desk/agents/xraying.js`), a question on a card takes no press, since it may have come under the pointer.
  Escape goes back to the stop, then ends the tour, then X-ray. Nothing of it is kept.
  It stands in a strip under the board and its map (`desk/agents/xray-below.js`), as tall as its words, and the stop is brought into the room above it. On a phone it stays in the panel.
- “This card”, the panel's other tab, has one card in full, also without the map: what it takes in and gives out, its how-to, and what's around it. That last part is
  `src/boards/around.js`: the other boards with the same card, and what the graph links to the card or to the notes on its board (`/api/around` in `../src/server.js`), 60 things at most,
  each with the reason. The graph holds one person's apps (`auth.admin.owner`), so any other owner gets only what's on their own boards. Where a thing opens is worked out from its kind and id, never taken
  from the graph. A card from someone else's file says so beside its words, and one on a board that their own AI sent says “Sent by” and that AI's name, which Hetu knows from the connection
  the file came through (`src/boards/strangers.js`). Both are treated as a stranger's. An AI hears none of it by itself.
- On a website's page (`desk/agents/xray-page.js`) the label, a link and the picture are pressed by themselves: they're the things with `data-part` in a Website card (`desk/cards/website.js`).
  “This card” then says where that one comes from, lights and numbers the cards behind it on the board and on the map, and names the one where it's changed. The same list is there to press in the panel.
  Escape takes back the part first. `src/boards/page-source.js` follows it along the cords, through custom cards that join several texts: at each card it goes on to the one text that has that very part, and says that
  it can't tell when more than one has it, none has it as it is, or one can't be read. It never guesses, runs no code and asks no AI. What cards give out is saved first (`texts` in `desk/agents/xraying.js`), so it's what the card
  shows now, which may be newer than the page online. A picture goes through every card that draws on it, so that's the whole chain. An AI that reads the Website card gets the same (`forAgent`): `page` in `board_get`, and
  in X-ray's and the chats' own words for the card. It never looks into a card that's closed to that AI, and leaves out the words when they come, or may come, from someone else's card.
- “Add what’s linked”, beside what's pointed at, adds it to one question (`forAi` in `src/boards/around.js`): off until it's pressed, off again after the question or when another card is
  pointed at. The panel shows the very lines that go, and to whom. The server wrote them, and writes them again when the question comes: the page sends only their stamp, and if they're
  otherwise by then nothing is sent. It's only what's linked to the card itself, never to the board's notes, 30 things at most, by name and reason. Left out is what's on any card that's closed to
  agents, on whatever board, and what a stranger named. An answer that had it goes on to the same AI in later questions, and to no other, and so does
  every answer written after reading it: the server says so with each (`around`).
- The board is held still as in play mode (`isFixed`), and a press on a card never reaches what's in it (`wireXray`), except where something waits for a yes.
- No agent, card or mod can turn it on, ask in it or read it. Keep it that way.
