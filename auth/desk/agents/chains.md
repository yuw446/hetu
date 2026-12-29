# Chains

Semantic cards, triggers and what else runs one after another. File names count from `auth/`.

Chains (`src/agents/ai.js` with its parts `ai-*.js`, `desk/agents/ai.js` with its parts `ai-*.js`), for everyone who signs in, each with an AI key of their own from Settings (`src/people/README.md`). The key in
`.env`, computers of one's own, Event triggers, Webhooks and Picture cards are an owner's alone (`isOwner`), and so are notes that
a chain reads. Someone who may no longer sign in has no key here any more, and nothing of theirs starts. A Semantic card
takes the text plugged into it and an instruction, and gives out an AI's answer. When it finishes, the next Semantic card
on its text cord runs by itself, also through a note in between; a card with several cards before it waits for all of them.

- Who answers is chosen on the card, on its prompt page: Claude (the usual), OpenAI, Gemini, a router (OpenRouter, or any https
  address that speaks OpenAI's chat format, like LiteLLM) or a model on a computer of your own. Each needs its own key or address
  in Settings; the model can be picked from the AI's own list or typed. All of them go through one small contract,
  `desk/agents/minds.js`: what to send (a prompt, maybe a picture), and how to read the answer, the tokens and what went wrong. A new
  AI is one more entry there. The daily limit, Stop and past runs are the same for all, and past runs say who answered.
  - What each one receives: the prompt, the text that came in and the picture, for the cards set to it and no others. A router
    passes that on to whoever runs the model. Google may use what's sent with a free Gemini key to improve its products.
  - A router's address must be public: this server never calls its own networks, and follows no redirects.
  - A model on your own computer comes through the Hetu client: `makeAi` takes it as `clients: { list, ask }`. Until that is
    passed in, the choice isn't shown.
  - The choice is up to date while it's open. The server tells open pages when a computer connects, leaves, falls silent or offers something else
    (`src/system/able.js`, the live line of `ais.js`), the page passes it on as the event `hetu:computers`, and lists of who can answer look again. Opening
    the choice asks too. The rows change in place (`choicesIn` in `desk/shared/choices-in.js`): never fill a `<select>` anew while it can be in use, or it falls
    back to its first row after a pick. A computer that's off can be chosen; its runs wait for it, or say so and stop.
  - An AI that can't take pictures makes the card fail and say so.
- The blocks of an answer (`desk/agents/answer-blocks.js`): its tables, lists, code and sections can go out one by one. The answer stays Markdown, and the blocks are read out of
  it each time, named by the heading over them and what they are: "What each one needs, table". A second one of the same name is "table 2".
  - A cord from one follows each new answer. The AI is told which headings to keep (`askKeeping`). Those names came from an answer, so they're one line, short, without quotes or
    brackets, given as names and not as instructions, and the run counts as holding outside text when the answer before it did.
  - When an answer lacks a block that's plugged in, the card after it doesn't run and keeps what it had, and this card says which is missing (`goesBy`).
  - On the page, the block under the pointer, or touched, has a handle (`block-spots.js`). Dragged onto the board it's a copy: a table becomes a Records card, the rest a note
    (`take-out.js`). A press on the handle, and the menu of the block's socket, do it too.
  - An agent sees them with `board_get` for that card (`blocks`) and plugs one in with `board_cords` (`src/custom/made-blocks.js`), except of a card whose words it may not read.
- Outputs a card always gives (`desk/agents/given-outputs.js`): each has a name and a kind: text, number (from and to, if set), yes or no, one of a few, list or table. They're made from a
  block's menu, the plus at the end of the sockets or the card's menu (`output-editor.js`, `output-change.js`), or by an agent with `outputs` in `board_set_card`.
  - The answer stays one Markdown text: what the AI wrote, then each output under a level 2 heading of its name. `valueOf` reads it back, and `outOf` (`going-out.js`) gives it out without its heading.
  - Claude, OpenAI, Gemini and routers are asked in their own strict format (`strict.js`). A model that turns that down with a 400, 404 or 422 is asked in words, from then on until the
    server starts again. Asked in words from the start: models on someone's own computer, Claude Code, cards with tools or web search, and cards that evolve.
  - Every answer is checked, also a strict one: the ends of a number can't be in the format, since some makers refuse those. If it doesn't fit, it's asked for once more with what was wrong
    (`src/agents/ai-outputs.js`). That counts as a second run, for the day and for a loop's budget. If it still doesn't, the run fails with the reason, nothing goes on, the card keeps its last
    good answer, and what the AI wrote is in its past runs. A card that evolves isn't asked again: an output that doesn't fit just isn't given out.
  - This holds the shape only. A score is always a number, and can still be a bad one.
- What starts a chain is anything with a trigger outlet, plugged into a Semantic card: a Button, a Timer (every so many
  minutes, or daily), or an Event trigger. Plug an app's pane (Invento, the garden, to-do or Notes) into an Event trigger and pick
  what to wait for, like a new item or a new box. It gives out what arrived as text, too; several things that arrive together
  make one run. What each app offers is `EVENTS` in `desk/cords/patch.js`.
- A Look for card (`desk/video/spot.js`) takes video in and starts a chain when a chosen object appears in it: one of 80 everyday
  kinds, like a cup, a cat or a person. Finding them happens in the browser (`desk/video/spot-worker.js`, with the model in
  `desk/seeing/`), so the pictures never leave it; what goes to the server and to the AI is words ("Seen on video: cup").
  It starts one chain each time the object appears, and again only once it has been gone for five seconds. It looks only
  while the page is open and in view.
- A Listen card (`desk/sound/listen.js`) takes a Mic's sound in and gives out what was said, as text, with nothing after it too. The words
  show as they're said, and a chain starts about two seconds after you stop. The browser turns speech into text on this device, after fetching its files for the language once.
  That needs a recent Chrome on a computer (checked by feature, so another browser that can do it works too). One that would
  send the sound to its maker's servers isn't used: the card says so there and doesn't listen. The AI gets the words, never the sound.
- Each trigger makes a run of its own, which works from what set it off. "If it's still running" on a card that starts chains
  says what happens when it goes off before its last run is over: queue each one (the usual, up to 20), skip, replace
  the run (it's stopped), or side by side. A card that's pressed itself (Make, Run) goes again as soon as its own part is done, also while the
  cards after it are still at work on what it gave before: each card does one run at a time, in order. A run, and the queue, go on after a restart (`desk_chains`). An update lets the cards at work end first, for up to a minute.
- Ask me first: a chain that reaches this card waits there, for days if need be, showing what it brings. Yes sends that on, as it
  came or changed with the pencil, and no ends the chain. The board's tab and the page's title show how many are waiting.
- If and Switch cards send what comes in on by one way: the first line that has one of its words (whole words, "book" finds
  "books", free), or the first that fits when set to "AI decides" (one AI run). What fits nothing goes out by the last
  outlet. The cards on the other ways don't run.
- A Switch set to "Decision model" asks an AI made only for deciding (`DECIDERS` in `desk/agents/minds.js`). It writes nothing, and gives
  each line a chance. Under the chosen level (90%, or another in the card's settings) what came in goes out by Not sure when a cord is plugged
  in there, or else by the last outlet too. OpenAI has
  one, and so do OpenRouter and any router that answers at `/systemone`. Claude and Gemini have none. It's one AI run, and it must answer within 20 seconds.
- What a Switch is, and what each of its outlets gives, is in `desk/cords/switch-rules.js`, for the desk and the server. It has up to 24 lines (`ways`),
  the first five with an outlet each. When an AI decides, `question` is what it is asked, and Choice gives the line it went for, beside the outlet
  what came in goes by, or "Otherwise". With a decision model there's Sure too, a number: how sure it was of its choice, and on an If the chance
  of yes. An If with a question and an empty line is a yes or no.
  The card marks the line it picked and says how sure it was, by whom and when (`desk/agents/decided.js`), and agents read the same as `decided` in
  board_get. A way of deciding with other sockets takes the cords of those that go, and going back puts them back (`desk/cords/switch-cords.js`).
  When the options changed after it decided, it keeps the words it chose from and says so. A decision model is given the options by their own words, since
  it reads their names too, and is asked of each in the same request whether it's right at all: such a model leans to one of them even when none is, so
  the one it picked goes out only when it's right by itself (`fits` in `desk/agents/minds.js`). An If is that one question alone.
- When a card fails: the AI is asked again after 3 and then 20 seconds if it's busy or can't be reached. If it still fails, or
  fails for any other reason, what went wrong goes out by the card's Failed outlet, so another chain can tell you.
- A Webhook card starts a chain from outside Hetu: turned on, it has an address of its own (`/hook/<secret>`), and whatever is
  sent there with POST (text, JSON or a form, up to 16,000 characters) comes out of it. For example
  `curl -d 'A parcel came' https://hetu.home.test/hook/…`. The address is the secret, so "New address" replaces it, and turning
  the card off closes it. It can start a chain, or only feed custom cards: the answer says just that it was taken. What was sent is the owner's own data, so agents
  can't read it, nor what the cards it reaches make of it (`src/cards/private.js`), and once something came only the owner plugs it into a custom card. That
  goes for a chain it starts too: its answers and problems stay on the desk. At most 30 times a minute,
  and its AI runs count towards the daily limit.
- A Send webhook card goes the other way: the text that comes in is sent to an address outside Hetu with POST, and goes on by Sent once
  the other side took it (`src/cards/sends.js`). The address is typed on the card and kept like an API key, sealed with the same secret and
  by the card's id. Only its host and its last four characters come back, and it's in no board, version, board file, graph or MCP answer.
  - It asks before the first time, showing the exact text, as plain letters. A yes covers the address, how the text is sent, and all that leads to the
    card: cords, cards, their code, prompts, notes and settings, also which AI answers. Any change to those, by the owner too, ends it, and the card asks again.
  - Where a stranger's words can reach it (a Webhook, feedback, a card with outside hosts), or a camera, a video or a microphone, Records rows, an Event trigger, a card with
    tools or one agents may use, there's no standing yes: each text is asked about.
  - Text goes as `{"text": …}`, or `content` for Discord, so whoever writes it can't set other fields, call a channel or everyone. "JSON,
    as it comes in" and "Plain text" are choices on the card.
  - Only https to public addresses, and never to this server: the connection's own lookup compares each address with this server's network
    cards and with where `BASE_URL` leads. Names under `COOKIE_DOMAIN` are refused as well. Redirects aren't followed, and of the answer only the
    status is read.
  - At most 10 times a minute from one card, 500 a day for a person, and 20 KB at once. A text with one of the owner's keys or addresses
    in it isn't sent. Nothing is sent twice by itself: after a restart or a broken connection the card says it may have arrived.
  - Owners only. An agent may lead cords to one, but no tool sets an address or says yes.
- An API call card asks any web service, without code (`src/cards/api-calls.js`, `src/agents/ai-api.js`, `desk/cards/api-call.js`; what both sides agree on is in `desk/cards/api-rules.js`).
  It has a method (Read, Send, Change, Change a part, Delete), an address, and JSON to send. A placeholder like `{{city}}` makes an inlet, and a pressed part of the answer gets an outlet, up to five.
  - What fills a placeholder is encoded for its place, so it can't change the site, the path or another field.
  - It asks before the first time, with the whole request (`desk/cards/api-ask.js`). The yes covers the request, its key and all that leads to the card (`src/cards/leads.js`), as Send webhook's does, and is held to a
    stamp that the server makes and compares again just before sending. A yes that lets it change things ends after 30 days, or when three in a row fail.
  - Deleting is asked about each time. So is any request that words which change unseen can reach, but for one case: Read, a placeholder that takes only a number or one of a list, and nothing of the owner's leading there.
  - A saved key goes in on the server, in a header, only to its own host (`src/people/key-lent.js`). A service that repeats it gets it blanked out, also when encoded.
  - Of the headers only those in `HEADS` can be set. Redirects aren't followed. An answer has at most 1 MB, and a part is found by its path.
  - At most 10 a minute and 100 a day from one card (up to 500, under More settings), and 1,000 a day for a person. Nothing is sent twice by itself.
  - What comes back is a stranger's text, and can be the owner's own data: agents see which parts have an outlet and how many more there are, never an answer.
  - Owners only. An agent can set one up (`src/custom/call-set.js`), and then it waits under Settings, Sites. Only the owner allows it.
- Chains as cards: "Fold this chain into one card", under "Connect" in a step's right-click menu, moves the chain's cards to a board of their
  own, between an In and an Out card, and leaves one Chain card in their place, with the same cords. Any board with an In
  card can be run by Chain cards, on as many boards as you like, and they can be nested, but never inside themselves. What
  reaches Out goes on; if nothing does because a card inside failed, the Chain card fails. Uses take turns. In can be tried
  with some text on its own board.
- A Semantic card's prompt can come from another card: text plugged into its Prompt inlet (a note, another Semantic card) is used
  in place of the typed prompt, which is kept for when it's unplugged or nothing has come in. A new prompt never starts a
  run. Whoever writes that text decides what the card does, so with a Webhook there, anyone with its address does. The AI has
  no tools, so that reaches only the card's answer, the cards after it, and the daily limit.
- The line between a Semantic card's prompt and its answer can be pulled (`desk/agents/ask-width.js`). What the prompt has of the two is kept with the card, as `column` in
  percent (`desk/boards/column-rules.js`). It's only how the card looks, so it ends no yes and a locked card allows it.
- A typed prompt saves itself, and until the server has it, what it says of the card is older: `desk/agents/ask-saves.js` keeps the
  typed one on the card meanwhile, for Picture cards too, so that a slow save or answer never puts the old words back.
- A prompt can also take text in one spot: `{{topic}}` in it is a placeholder, shown as a block to drag, with an inlet of its
  own (up to 6). What arrives there fills that spot, as plain text: a placeholder written in it stays as it is. It sets the
  card off, as its Text inlet does. `{{topic: cats}}` says what to use when nothing comes in; without that, the card says
  what's missing and doesn't ask. The prompt is kept as that text (`desk/agents/blanks.js`), and the card's pane keeps which inlet is
  whose (`blanks`), so a renamed placeholder keeps its cord. A plugged-in Prompt still replaces the whole prompt. Text from
  outside, a Webhook's say, becomes part of what the AI is told to do, as with the Prompt inlet.
  Picture cards have placeholders too.
- A placeholder on a Semantic or Picture card can have a field, a control on the card that fills it: choices, a slider, a switch or a line of text.
  "Fields and layout…", under "Look" in the card's menu, sets them up (`desk/agents/field-setup.js`), and so does "Give it a field" where a placeholder has nothing.
  - What fills a placeholder, in this order: the cord into it, its field, what's after the colon. `desk/agents/field-rules.js` has the rules for the desk and the server, and
    `src/agents/fill-in.js` fills it in on the server, so a chain works with the board closed. Setting a field never starts a run.
  - They're kept with the card on its board (`fields`, up to 12), by the placeholder's name. A renamed placeholder takes its field along.
  - A field's value is part of the prompt, so changing it ends a yes to the card's tools, and to where its answer goes, as another prompt does. Agents set them with
    board_set_card (`src/custom/field-set.js`).
  - On the front of a stack only sliders and lines of text can be shown.
- The same popup arranges the card (`arrange`): the prompt beside or over what comes of it, the size of the text, and which buttons show. It's only how the card looks, as `column` is, so
  it ends no yes. Run, Stop, who answers, the cost and what a run would send can't be hidden, and a hidden button shows while it's in use, such as Pin on a pinned answer.
- An answer shows on its card as it's written, whichever AI writes it. It comes in blocks, about every 400 ms from a model on someone's own
  computer, so `desk/agents/flow.js` lays each out over the time until the next, a few words at a time, and what's left at the end within 400 ms.
  That's only how it's drawn: the server isn't asked more often, and the next cards get the whole answer as soon as it's done. A model that thinks
  first shows no words until it has thought.
- Pin, on a Semantic card, keeps its answer: chains pass it on without asking the AI, so the cards after it can be tried for
  free. In its content version history, "Run again on this" does a run over with what came in then and the prompt as it is now, and "Use this
  answer" puts an old answer back.
- Evolve, on a Semantic card, keeps one result and changes it, where a card otherwise writes its answer anew. A chat beside the
  result takes what should change (`desk/agents/chat.js`; words for the AI in `src/agents/evolve.js`). A message changes the result and sets
  nothing off; "Pass it on" sends the result to the next cards as it is. Run, or a trigger, brings the result up to date with
  what's plugged in and then goes on to the next cards. Only the result ever goes out, never the chat. "Go back to this" puts
  an earlier version back, for as long as it's among the past runs. Each run sends the prompt, what comes in, the result and
  the last 6 messages, so a long chat costs no more per run, but a long result does: the AI writes it out whole each time. A
  version that was cut off, failed or was stopped leaves the last one in place. While pinned, triggers leave it alone.
- Stills: a Semantic card looks at one still per run, from a File card, a Capture card, an Image or video card or a Picture card. Live video doesn't go in
  directly; dropping such a cord on a Semantic card puts a Capture in between. A trigger into Capture freezes a new picture and
  sets off the cards it goes to. The page makes the still smaller (1568 px at most) and sends it in pieces, since nginx takes
  64 KB at a time. The server holds it in memory until its run, sends it to the card's AI and forgets it: it's in no table and no
  past run. A chain started on the server (a timer, an event, a webhook) asks an open page for the picture and waits 90
  seconds; with no board open or no video on, the card fails with "There was no picture".
- Who runs its AI, under Settings in a board's menu or behind a card's tune button (`desk/cards/compute.js`, `desk/agents/board-ai.js`, `src/agents/ai-boards.js`): one choice for all the board's
  words (Semantic cards, and Switches an AI decides) and one for its pictures. A card with neither `who` nor `model` follows it; without
  one it asks Claude, or Gemini for a picture, as before.
  - The window shows each card's AI now and after. The ticked cards follow the board from then on; the others get what they run with now as
    their own, so nothing changes unseen. New cards follow, an agent's too. "Up to each card" takes the choice away and changes no card.
  - It's kept beside the layout (`desk_boards.ai`), not in it, so the board format stays the same, and an older page can't lose it. Whatever
    leaves the board (a file, the library, a copy kept on a computer) gets each card as it runs; a file never names a computer.
  - Only the desk page can set it: no tool does. A sensitive card that would run with something else asks for the fresh check first. It
    can't change while an allowed loop runs these cards, and each change is in the trail (`board-ai`).
  - A board on their computer waits when that's off, and never goes to a paid AI. Whether timers may use their Claude plan stays each card's own.
  - A card in a folder goes by the board it's on. A board run by a Chain card, or shown as a card, goes by its own choice.
  - Going back to an older version brings back the choice it had.
  - "Who runs the AI" in Settings opens the same window for all of Hetu: one choice for words and one for pictures, with boards to tick instead of cards. It's kept in
    `desk_settings.ai` (`src/boards/who-runs.js`), and `src/agents/ai-boards.js` gives each ticked board a copy marked `all`, so whatever reads a board's choice needs
    nothing new. All cards on a ticked board follow it, those that had their own too; every other board keeps what it has. It's done for all of them or for none.
  - A new board takes that choice up, and so does a board when it gets its first card of that kind, an agent's too. A board that already has such cards and was left out doesn't.
  - Changing it changes the boards that follow. One that's unticked then keeps the old choice as its own, and so does an older version or a closed board that
    comes back with a choice from before. In a board's own window, "Same as all of Hetu" makes it follow again.
  - A yes covers the AI that answers: when the board's choice changes, a waiting question from a Connected AIs card, a card's yes to use
    tools and a Send webhook card's yes to send by itself end, and it asks again. The Start bar names the AI that an agent's cards would use.
- Picture cards (app `paint`, `desk/cards/paint.js`) have a picture made, by OpenAI, by Gemini, or by a program on their own computer that the
  Hetu client shares (`client/CONTRACT.md`, engine `picture`; Draw Things on a Mac). Claude makes none. What to show is the text that
  comes in, then the card's own words. With a picture plugged in, it changes that one. The button says about what one costs, with the pictures that go in; who, model,
  shape and detail are behind the tune button. Whoever it's set to gets the words and the picture that comes in.
  - Its maker, like a Semantic card's AI, can be its board's (further down).
  - Up to six pictures plugged into it are joined into one (`MAX_JOIN`). Each cord says its picture's place (`nth`), what it is (`as`, else its
    card's title), and with `style: true` that only its style counts. The makers get the parts in their order, then those, then the first three of a
    Style card, and are told in words which is which (`whichIsWhich` and `inStyle` in `src/cards/painters.js`). With one picture plugged in, all is as it was.
  - A Picture boxes card (app `places`, `desk/cards/places.js`, rules in `places-rules.js`, where the names go in `places-tags.js`) says what goes where in it, by boxes drawn on one of the pictures plugged
    into that card, or on an empty frame. One cord takes its pictures and its boxes on (`picturesThrough`, `boxesInto` in `desk/cords/joined.js`), only into a Picture
    card, and one boxes card for each. The new picture has the shape the boxes were drawn in.
    - A maker with `boxes` in its offer gets them as a list of numbers beside the prompt, with which picture each thing is in (`forMaker`). Any other
      gets them in words after the prompt (`inWords`), and the Picture card says "in words" (`src/agents/ai-places.js`).
    - The boxes are in the board's layout (version 75), so undo and versions have them. A run done over keeps the boxes it had.
  - A Style card's `image` cord brings all its pictures at once (`desk/cords/passed.js`), one picture each to the maker, called "Red 1", "Red 2" and so on. Each cord
    gets one in first, and the room left goes to the first cords (`sharesOf`), so with too many the last ones stay behind, which the card shows. The run notes
    which ones it had (`refs`), and one done over takes those again, as long as the style still has them.
  - Every run keeps exactly what its maker was sent (`went` in `desk_ai_runs`): the final words, the pictures and which of the style's went along.
    The card's past pictures show it. A prompt that leans on a picture with none plugged in is said on the card (`unplugged` in `desk/cards/style-rules.js`).
  - A maker on their own computer says in its offer how many it joins (`joins`, see `client/CONTRACT.md`). Without that it's one: the card says
    so and stops before anything is made, since Draw Things' HTTP server ignores several pictures without a word. A Style card's pictures go to one that joins
    several as far as there's room; otherwise it gets the style's words.
  - One that can be told where in the picture things go says so too (`boxes`, on the maker from `makerOf`). It gets them as data, apart from the words, and `clients.js` never
    sends them to one that didn't say so.
  - Its Picture outlet goes into a Semantic card, which then looks at it, or into another Picture card, and sets either off. So a chain
    can be: a Semantic card writes the prompt, a Picture card makes it, a Semantic card says what to change, and a second Picture card
    starts from the first picture with those words. The server passes the picture on itself, so no page has to be open.
  - Pictures cost money, so unlike a webcam's still they're kept (`src/cards/pictures.js`): a card's last 20, up to 4 MB and 4096 px a side
    each. They count toward the room each person has ("Room for each person"), looked at before one is paid for. They're files in `DATA_DIR/pictures`, so they're
    in the nightly backup, and only their owner can open one. What kind each is comes from its own bytes, never from who sent it.
    A card that's gone for a day loses its pictures. A board's file, and a board folded into a chain card, take none along.
  - A custom card with an `image` inlet gets the last 20 of each Picture card plugged into it, with the words they were made from, and
    each picture when it asks for it. It can hold on to some past those 20 (`desk_pictures_held`): 200 a card, and 100 MB
    for all cards together. When that's full it's told so, and nothing it holds is let go for it.
  - Each one counts as one of the day's AI runs, at home too. A request that broke off after it was sent isn't tried again and does count,
    since it may have been paid for. The server has little memory, so one kept picture goes out at a time,
    for all boards together and bit by bit from its file (`src/agents/lending.js`), and one that was made comes in at a time.
  - Who can make pictures is a list, `src/cards/painters.js`: how each is asked, how its answer is read, its models and prices. A new one is an
    entry there.
- Websites (`desk/settings/site.js`, `src/cards/site.js`, `src/site/`, owners only): **Put on a website…** in the menu of a custom card puts that card online as a page
  of its own, at a name its owner types: `<name>.hetu.home.test`. Up to 50. It's off until `SITES_HOST` is set, once the names lead to the server.
  - A card that gives out a moving picture goes online as that picture, with the cards before it. Any other goes as the card itself, with the texts plugged
    in. `src/site/card.js` answers it there in the board's place: nothing it saves is kept.
  - A picture goes online from a **Website card** (`site`, `desk/cards/website.js`), which **Put on a website…** puts beside the card whose picture it is (`desk/cards/site-start.js`).
    Into it go the picture and a Page card's label and links. Out of it come what visitors do, as cords: **Click** (a trigger) and **Mouse** (touch).
    - The card shows the picture, and a press on it goes along the same cords, only when a person did it (`isTrusted`). It never loads the page that's online, and nothing a visitor does comes back to the board.
    - What it shows has to be what goes online. On the page every card of the chain lies over the whole page, so one with an arrow or a label there gets the press itself and may keep it from being a click. The card asks
      the chain's cards what they'd have at that place (`desk/cards/site-press.js`, `desk/custom/visit.js`), presses the top one, and only what that one lets go on is a click. A link isn't followed: the board says where it leads.
      `test-browser/same-press.test.js` does the same presses on both and compares. A change to how the page takes a press goes into both.
    - What still differs: a label that a card lays over the page shows on that card and not in the Website card's picture; the page fades for 0.6 seconds at a click; its music, Pause and Change colors buttons aren't on the card; a card that draws
      by its own size, such as a camera's blur, has the window's size there; and a card beside the chain gets no presses of its own here. **Page**, below, has none of these, since it runs the page itself.
    - **Board** and **Page** in its bar say what the card shows: the board's picture, or the very page a press on Update would send, run in the card (`desk/cards/site-page.js`). Only one of them runs; the cards of the chain
      go on by themselves on the board. A press in the page stays in it. It's the board as it was then: every 10 seconds Hetu is asked whether it would make another page now, and if so the card says so and offers to load it again.
      The page runs at a computer's or a phone's size, by the shape that's picked, and stops once nobody can see the card. One that leaves by itself three times in half a minute isn't loaded again until somebody presses Try again. Only whoever may publish has the switch, and a board always opens with its own picture.
    - Its cords may lead back to its own picture, since it gives nothing in answer to what comes in (`fromSite` in `desk/cords/patch.js`). An outlet that goes off by itself, such as one for the page opening, may not.
    - They go into custom cards only, and nothing they lead to may cost money, keep things or ask another site, also without a key (`wild`, `refusal`). It's checked as a cord is plugged in and again at each press, since a card's code can change.
    - `src/cards/site-events.js` says which cards run beside the chain and gives the page its cords (`WIRES`), and `src/site/page.js` follows them: a click with no cord does nothing. The pointer goes on once a frame at most, nothing goes round twice in one
      turn, and a hidden page passes nothing on.
    - A music card (a custom card with a trigger inlet `play`) plugged into the picture's cards runs there without a cord from the Website card: the page's music button starts it. A click reaches its `change` only by a Click cord,
      which a new Website card starts with.
    - Mouse gives where a finger or the mouse is on the picture itself, not on the black beside it. On the page the picture's own card also gets the pointer by itself. On the board it needs the Mouse cord, which a new Website card
      starts with when that card has a touch inlet.
    - The window says what a click sets off now that it didn't before.
    - The name is the owner's site, never saved in the card (`GET /desk/api/site/names` answers which card has which), so a copy, a board file or an older version brings none. Closing the card leaves the page online, and says so.
    - A page put online before there were Website cards stays as it is until its next **Update**.
  - **Shapes of screen.** The buttons under a Website card show its picture Wide, Upright or in a ratio of the owner's own (`shapes` on the card, 6 at most), and every custom card in its chain shows itself so
    (`desk/cards/shaping.js`). A setting changed meanwhile counts for that shape alone. What Wide has is shared: a shape without a value of its own has that.
    - The rules are in `desk/cards/shape-rules.js`. The values are kept in what the card saved, under the one name `hetu:shapes`: `{ focus: 0.83, "hetu:shapes": { upright: { focus: 0.42 } } }`. So undo, older saves, copies and board files have them.
      The card's code never gets that name: it starts with the values of the shape on show, and what it saves is compared with those (`desk/custom/made-shape.js`). So no card needs new code, but one that doesn't save by name has one value for all.
    - Which shape is on show isn't saved, and the board opens in Wide. A card that saves by itself, without a press, changes what's shared.
    - The first card shows in the ratio itself when it has a list with the id `format`, and gets its `words` one to a row when it's upright, as the page does.
    - A setting with its own value has an upright thumb, and a dot where Wide has it (`desk/guide/shape.css`). A press on its name shows both, and makes it the same as Wide again. A cord wins over either.
    - On the page a screen gets the closest shape of those that stand the same way, upright or not, and it changes when the screen is turned (`src/site/page.js`). The page has the values, never the name they're kept under, nor shapes that were taken away.
    - An agent sets a value for one shape with `board_set_card` (`src/custom/shape-tools.js`), only on a card whose settings it may read, and never for Wide.
    - Cards beside the chain, and a whole board as a website, have Wide's values in every shape.
  - **Links** open in a new tab, whichever card, label or part of the page they're in (`src/site/leave.js`, which runs before any card's code). The new tab gets no hold on the page
    and isn't told where it came from. The link button on the Website card chooses when the page asks first and names the address (`leaving` on the card, `desk/cards/leaving-rules.js`):
    before other sites, which is the start, before every link, or never. The owner's own domain, like home.test, is no other site (`homeOf` in `src/cards/site-leaving.js`).
    - An email link (`mailto:`) is left alone: no question and no new tab. The `Connection-Allowlist` header names it. In Chrome any other kind, such as `tel:`, puts an error page in the page's place.
    - It's a courtesy to visitors, not a guard: a card's code runs in the same page and could open an address without it.
    - Open in the question is a real link, since Safari opens a tab only straight from a press. A press in the first 0.6 seconds doesn't count, so a double click answers nothing.
    - A card that is the page itself never asks. The preview's frame opens nothing, and says so. On a whole board's page, links in cards do nothing.
    - An agent sets it with `board_set_card` (`src/custom/site-tools.js`), and it's online at the owner's next **Update**.
  - A whole board can go online too, from **Put on a website…** under Share in the board's menu, or **The board with its cards** at the top of a card's window, which starts with the cards that lead to it
    (`src/cards/site-board.js`, `src/site/board.js`). Visitors move around in it and play with it in their own browser. Nothing of that is kept or sent.
    - Its owner ticks the cards and types the page's name; the board's own name is never on it. Custom cards, notes, Buttons and Sliders can go. A kind that isn't in `KINDS`
      there never does, nor does a sensitive card or one that private data reached. A note starts without a tick and goes as plain words, without its files, pictures and links to the apps.
    - The page is put together from named fields (`EVERY`, `KINDS`), with new ids. A finished page with one of Hetu's ids or its owner's address in it is refused.
    - What a custom card saved has a tick of its own. It starts off when a card that stays leads to that one, straight or through others, since it may have saved what came from there.
    - Each custom card runs in a frame with `sandbox="allow-scripts"` and never anything more. The page takes only what a card sends from its own outlets, and passes it on only along
      the cords. A cord that would close a circle stays home. Frames take on the page's own policy, so a hash for the page's script there would stop every card.
    - The page takes `desk/cords/route.js` in as it is, so that file can import nothing. Cards out of sight rest; one that feeds a card in sight is asked for its pictures, since browsers stop drawing out of sight.
  - The visitor's browser runs a copy: the code, what the cards saved and those texts. What changes on the board later
    stays there until **Update**.
  - The window shows all of it first: a line for each card that says in a few words what goes, which unfolds to its texts, what it saved and its code (`desk/settings/site-rows.js`).
    Nothing goes out that can't be read there. What's only counted in a line, like numbers a card keeps for itself, is in the comparison under it.
  - On the left are pictures of the page, online now and after the update (`desk/settings/site-look.js`). The first is the one the owner's browser sent along with the press before
    (`picture` in `desk_site`, a JPEG of at most 300,000 characters, checked by `src/cards/site-picture.js`). No visitor gets it, and it goes when the page goes offline. A board shows a small map instead.
  - **Preview the page** runs the page itself in the window, clickable, at the size of a computer or a phone, before anything goes online (`desk/settings/site-preview.js`, `src/cards/site-preview.js`).
    It's the very page the press would send. Hetu keeps it in memory for half an hour and shows it only to the owner who made it, in a frame with the websites' sandbox.
    **Open elsewhere** makes a link for a tab, and a QR code for a phone: `preview.hetu.home.test/<key>`. No sign-in reaches that address, so whoever has the link can open it until it ends.
    It's another key than the window's, since that one stands in nginx's log of Hetu's own address. At each opening Hetu makes sure that the cards may be on a website still.
    The link needs `SITES_PREVIEW=on`, once nginx passes previews on. No name of a website starts with `preview-`.
  - When a font that came with a computer goes along, a warning names it and the button says **Update anyway** (`desk/settings/site-care.js`). It's known by its name in what a card saved or is given,
    so one that was renamed, or that sits in a card's code, isn't found.
  - A look at what would go out ends after 45 seconds (`LIMITS` in `desk/settings/site-ask.js`). When there's no answer, or the window can't show it, it says why and offers to try again.
  - For an address that has a page, the window starts with what the next **Update** changes, in the cards' own words (`desk/settings/site-diff.js`): links and texts, cards that came
    or went, settings, and new code with its lines one press deeper. For that `desk_site` keeps the cards the page was made of (`parts`, their names on the board
    included), which no visitor gets. `src/cards/site-changes.js` tells the two apart. A page from before that is read back from its own text, except a
    card that is the page itself: there the window says that it can't be told until one more **Update**.
  - A custom card with a trigger inlet called `next` that's plugged into a picture's chain (a Palette card) runs there too, and a visitor's click sets it off.
    Of any other card that gives a text, only the text it gave last goes along.
  - A label and links can stand under a moving picture. They come from a text plugged into the inlet `page` of the last card, as the custom card Page gives it:
    `{"kind":"page","label":"by fran","links":[{"text":"projects","url":"https://…"}],"buttons":false}`. `footOf` in `src/cards/site.js` lets only words and https
    addresses through, and leaves out a link without an address. Without `buttons`, “Change colors” and “Pause” show only while the
    keyboard is on them.
  - Publishing takes a fresh check bound to exactly that page and name. If the board changed since, it asks again. No agent, chain or card can press it.
  - **Website version history…** in a Website card's menu, or **Version history** in the window for websites, lists every page that was online at that address (`desk/settings/site-story.js`): when,
    its picture (for a board, where its cards stood), and what it changed, in the words of the **Update** window. Something new that a page is made of goes in `parts` and
    in `site-changes.js` and `site-diff.js`, and then both windows tell of it. `src/cards/site-story.js` keeps the newest 30 of each website in `desk_site_story`, until
    their owner deletes them or 30 days after the website was taken offline, as the privacy notice says. Of a page from before that, only the one online then is kept.
    **Go back to this page** puts the very same page online again (`src/cards/site-earlier.js`), by its owner's press with the same fresh check as publishing. The board
    doesn't change, so the next **Update** puts the board's page there. Before the press it names the page's cards that a publish would refuse by now: marked as sensitive since, or reached by private data. An AI that asks about a website is told when it changed, and which cards by their ids.
  - A notice at the top of the screen (`desk/shared/toast.js`) says that it's under way, that it worked, with the address to open, or why it didn't. It stays when the
    window closes. Use it for another step whose result can't be seen on the board.
  - It refuses cards that private data reached, that use a key or another site, that load something, or that never ran here with the code they have.
  - The page is always sent in a sandbox, by Hetu and by nginx (`deploy/nginx-sites.conf`), since Hetu's session cookie goes to that address too.
    Without it, a card's code there could ask Hetu things as its owner.
    The sandbox lets a press open a new tab, which is outside of it (`allow-popups allow-popups-to-escape-sandbox`): a site that stayed inside would have no storage and break. Loosen nothing else in
    that header: what hostile code opens keeps the rest of it, and so can send nothing (`test-browser/site-hostile.test.js` tries that). The frame of the preview has the tighter sandbox (`inWindow`). nginx sends its own copy, so when it changes, put that on the server too before any page is updated: under the old one a new page's links open nothing.
  - An address with no page shows a parking page (`src/site/parking.js`), still as a 404: the address, that nothing is here yet, how its owner puts a page there, and
    a link to Hetu. It has no script, and doesn't tell a page taken offline from one that never was.
  - nginx keeps an answer for 10 seconds, so a page taken offline can be seen that much longer. It keeps no log of visitors: only its gravest errors, such as a full disk, are
    still written down, and those can name an address.
  - How often a page is opened: nginx answers pages from its own copy, so it tells Hetu of each opening with a second request that has the website's name and one word, `visit`, `signed` (there's a session cookie, which isn't sent on) or `other` (bots, and what isn't a person opening a page). Nothing else of the visitor's goes along.
    - `src/cards/site-seen.js` adds them up: only for names that are online, with nginx's secret, and never for a request that came through a proxy. Hours are kept two days, days two years, and all of it goes when the page goes offline.
    - The card shows them (`desk/cards/visits.js`). Its Stats outlet and what agents read stop at the last full hour, and leave out today's visits of people signed in to Hetu.
    - Stats changes when strangers open the page, so it may close no circle and never set off a chain, however far on (`desk/cords/site-stats.js`), and it never goes on a page.
  - A website can have a second address right under home.test, such as neotype.home.test (`src/cards/site-alias.js`), which shows the same page in the same sandbox (`deploy/nginx-alias.conf`).
    Only the server can open one (`SITES_ALIASES`), and never at a name that apps have or had. Its owner then picks it in the window under **Also at**
    (`desk/settings/site-also.js`), as a part of what **Put online** or **Update** sends, so the fresh check covers it too. An address shows one website at most. **Take offline** ends both.
  - The window's foot (`desk/settings/site-foot.js`) keeps what's known of the address behind an info icon, beside a link to the page. In the open stands only what's in the way: why it can't go
    out, or that **Update** would take another card's place.
- Invite page cards (app `flyer`, `desk/cards/flyer.js`, `src/cards/flyers.js`, owners only) put a small page online for guests who have no account
  here. Every guest has an address of their own, `/i/<32 hex digits>`, and their page says their name.
  - What goes online is a copy of what the card showed when its owner pressed **Put online** or **Update**. Nothing that changes on the
    board reaches it by itself, and no agent, chain or custom card can press.
  - Hetu's session cookie goes to that address too, so the page has no scripts: a fixed layout (`desk/cards/flyer-look.js`), every text escaped,
    and a policy that loads only its picture and fonts. It keeps no record of who opened it.
  - The guests are names typed on the card, or the rows of a Records card, of which it reads the Name column. A row keeps its guest's
    address when the name changes. A guest taken off the list loses theirs at the next press; **Take offline** ends them all for good.
  - When its card is deleted a page is offline at once. A week later it is forgotten, picture included, so an old board brings nothing back.
  - The poster is a copy with only the picture in it (`src/cards/bare.js`): whatever its maker wrote into the file stays here.
  - Whoever has an address can open that page, and see that guest's name and the email address for answers, if there is one.
  - **Links** gives out the names with their addresses. Like rows, what they reach stays out of the MCP (`src/cards/private.js`).
- Gmail cards (app `gmail`, `desk/cards/gmail.js`, `desk/cards/gmail-rules.js`, `src/cards/gmail.js`, owners only) put one email for each guest into the
  owner's own Gmail, as drafts, which the owner sends from Gmail.
  - Google has no permission for drafts alone: `gmail.compose` also allows sending. Hetu holds that back itself. `ask()` in
    `src/cards/gmail.js` is the only way to Gmail, and knows two requests: make a draft, and change a draft the card made.
  - Drafts are made only by the owner's press on the card, of the emails as it showed them. No chain, agent or custom card can.
  - The refresh token is sealed with the secret of the API keys and never comes out. Connecting asks for a fresh check.
    **Disconnect** forgets it here and ends it at Google, and so do 14 days without a draft (`tidy`, once a day).
  - An update replaces the whole draft, also what its owner changed in Gmail. The card says so before the press.
  - A draft that was sent or deleted in Gmail isn't made again by itself, nor is one that Google may have made without answering.
  - Know this before connecting: someone who broke into Hetu's server could send email as you and read your drafts with what Google
    gave. They couldn't read your inbox. So connect it when there are invitations to write, and disconnect it after.
  - To set it up, once: in Google Cloud console make a project only for this, switch on the Gmail API, and fill in the consent screen as
    External with the scope `https://www.googleapis.com/auth/gmail.compose`. Set its publishing status to **In production**: while it's
    Testing, Google ends the connection after seven days. Make an OAuth client of type Web application with the redirect URI
    `https://hetu.home.test/auth/gmail/callback`, and put its ID and secret in `.env` as `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`.
    Google warns that the app is unverified when its owner connects, since nobody reviewed it.
- Style cards (app `style`, `desk/cards/style.js`, `src/cards/styles.js`) hold how pictures should look, in one place: up to twelve pictures to go by, words
  for the look, and what's always and never so (`desk/cards/style-rules.js`). Its `style` cord goes into Picture and Semantic cards; `image` gives its pictures to work from
  to Picture, Semantic and Video cards (a Semantic card looks at all of them, on their computer at the first; a Video card offers each), not to custom cards or Invite pages; `text` gives the same words to any
  other card. For an owner only.
  - The words go in front of what a picture shows. OpenAI and Google get the first three pictures too, after the one to change, and the words say which are
    for the style only (`inStyle` in `src/cards/painters.js`). A computer's own model takes one picture, the one to change, so it gets the look and what's
    always so, and not what's never so: a small model draws what is named. The Picture card then says so (`unseen` in `desk/cards/style-rules.js`), and offers another maker, or a Semantic card that puts the
    pictures in words for a second Style card, which it then follows. A Semantic card gets all the words and all the
    pictures, one request at a time and bit by bit from their files. Claude Code on their computer gets them too, as many as one question holds; another model there gets
    only the words. What an AI doesn't get is said on the card before a run, to the AI itself, and to agents (“What each AI takes” in `README.md`).
  - So a set of pictures can be read for one thing: a Style card with only pictures, plugged into a Semantic card that asks for just the light, say.
    Words that come in by a Style card's `text` inlet are offered on the card, part by part (`Look:`, `Always:`, `Never:`). Nothing changes until its
    owner takes them, and an offer that was used or turned down isn't made again.
  - Changing a style runs nothing. A run notes the style's words it had, and one done over takes the style as it is then.
  - Words and pictures are kept by the server, the pictures in `DATA_DIR/styles`, and count toward the room each person has, so they're in the nightly backup. They go
    a week after their card is first found missing. A board file has only the card's name, which is the start of the
    look and is shown before the export. A copy in the library has both: its pictures are files of its own there, count too
    and go when it's taken out of the library.
  - The words are like a prompt: a connected agent can read them, by the name on the board or a cord from `text` to a card of its own, since it
    needs them to work in the style. It can plug the `image` cord into a card, but can't get the pictures itself, add a Style card or change one. A Picture card it plugs a style into waits for Start.
- Video cards (app `shot`, `desk/cards/shot.js`, `src/cards/shots.js`) make a clip of 3 to 15 seconds from a prompt and up to six pictures, with
  Google's Gemini Omni 1.2 Flash on the person's own Gemini key. For an owner only, and not on a computer's copy.
  - A clip costs as much as several pictures (720p is $0.07 a second), so only the card's own button makes one: no chain or trigger
    can, and an agent only with leave (below). The price is on the button, and the real one is worked out from what Google says it used. A limit of $2 in 24 hours, for all
    of a person's Video cards together, is kept on the server. Its owner can change it on the card.
  - Its pictures are who and what is in the clip (`reference_to_video`), or, chosen on the card or by an agent's `frames`, its own first and last
    frame (`image_to_video`): one or two, without tags, and 10 seconds at most between two.
  - Text and pictures come in by cords, but only as an offer on the page: a press there takes them in, as if they were typed and added by hand.
    So the server makes a clip from nothing but what's kept on the card, a cord starts nothing, and a picture taken in counts as its owner's.
    Words taken in don't become the card's title, which agents read, and an agent isn't told the prompt of a card that private data reaches.
    On such a card (`isClosed` in `src/custom/made.js`, which stays so when the cord is pulled) an agent can't press Make or fetch a clip either, older ones too.
  - Google is asked once for each press, to work in the background, and the number it gives is written down at once. After a restart
    the server goes on waiting for the same clip. When it isn't clear whether Google got the prompt, the card says so, counts the price
    as spent, and doesn't ask again. Look again fetches a clip that got lost, which is free.
  - The key goes only to `generativelanguage.googleapis.com`. A clip's address from Google is used for its number and nothing else, and a
    redirect is followed without the key, to Google's own hosts only.
  - Clips and pictures are files in `DATA_DIR/shots`, so they're in the nightly backup: 64 MB for a clip, and all count toward the room each person has. None is
    deleted to make room: a full card says so before anything is paid. They go a week after their card is
    first found missing. An answer with a clip inside it is written to a file as it comes (`src/cards/spill.js`), since this server has
    little memory.
  - Prompt, pictures and settings are kept by the server and not in the board, so a board file has none of them. The card's
    title is the exception: it's the start of the prompt, so an agent that reads the board sees that much.
  - An agent may add one and fill it in (`board_add_card`, `board_make`, `board_set_card`): prompt, length, shape, sharpness and how many
    pictures it will send. It can change only a card that an agent added, and never pictures its owner put there, the limit, a key or
    a clip. Make sends what the page shows, and the server refuses it when the card has changed since, so the price and prompt that
    were pressed are the ones that count.
  - Its pictures come to `/shot-pictures/<48 hex digits>/<0 to 5>`, in pieces of up to 64 KB. The address is the secret: it works for
    half an hour, for one card, and only takes the pictures it was made for. It's kept in memory, so a restart ends it.
  - An agent makes clips itself (`video_make`) only while the card's owner lets it (`src/agents/leave.js`). That's off until they turn it on, on a
    Video card, after a fresh check each time: for one connection, up to an amount, for 1, 4 or 24 hours. Raising the limit for 24 hours asks for
    the check too. The amount and that limit both hold, and what a clip may cost counts from the moment it's asked for. It ends when
    they end it, sign out or pause the AI, and when the AI is disconnected, and so do the addresses that AI has. It covers only cards that an agent added, with no picture on them that its owner put there. Giving it, ending
    it and each clip are written in the trail, and a clip that can't be written down isn't made. The same clip twice needs `again`, so an
    answer that got lost costs nothing.
  - `video_get` gives an agent the address of the clip on such a card, `/shot-clips/<48 hex digits>`: a secret, for that clip and half an hour. A clip made with a picture its owner put there gets none, nor does one on a card that private data has reached.
- Chains run on this server, so they keep going with the page closed. Every 30 seconds it looks for a timer that is due,
  and every few minutes it asks the graph service on this server (`GRAPH_URL`, `/api/new`, with `ADMIN_TOKEN`) what's new.
- Content version history on a card shows its last 20: what started each, what came in, what was asked, the answer or what went wrong.
- Loops (`desk/agents/loop.js`, "loops" in `src/agents/ai.js`): a Loop card repeats some cards, up to 200 rounds. Plug its Round outlet into the
  first cards of a round, and the last card's text back into Result. Each round gets which round it is, the text the loop began
  with, and what the last round gave, and nothing else of the rounds before. A prompt can improve as it goes: text into the
  loop's Prompt inlet comes out of its Prompt outlet in the next round. Text into Enough ends the loop early, and the last result
  goes out by Done. While text comes into Wait, the
  next round doesn't start and nothing is paid for; it goes on once that text is gone, which a card says or a look every 30 seconds
  finds. Only a cord into Result, Prompt, Enough or Wait may close a circle (`isBack`), so nothing else ever runs in one.
  - A loop starts only once the most AI runs it could make are allowed: the number is on its Start button. A chain that reaches
    a loop waits there for that press, every time. What's allowed is a hard stop, used in place of the day's limit: those runs
    don't count towards it, and the day's limit doesn't stop them. If the cards change so it could make more, it asks again.
  - Stop ends it at once. When it's stopped or a card fails, it keeps its place, and "Go on" continues from that round for the runs
    that are left. Raising the rounds after the end does the same. A card in a loop waits longer for a busy AI (up to 5
    minutes at a time), and only answers count. Past rounds are kept: all of the last day, and 200 after that.
  - A round holds Semantic, Switch, Ask me first, Chain and note cards, but not a custom card or another loop.
- Limits: `AI_RUNS_PER_DAY` AI runs, whoever answers, in any 24 hours (100) outside loops, and three at a time on a board. If a card fails or is
  stopped, the cards waiting for its answer don't run.
- Once those are used up, the desk asks its owner (`src/agents/ai-more.js`): the count in the top bar turns gold and says "AI runs used up" (on a phone it's only gold), and its
  list begins with "Let AIs run 25 more times?" and what that costs. It's one question for all boards, however many cards stopped, and it goes by itself when there are runs again.
  - The price is for 25 runs by each AI of the cards that stopped or ran in the last day, as if that one did them all: from what those cards' metered runs
    cost over 30 days, else any card's with that model, else a picture's list price. A subscription's say Included, a local model's Free, and
    without a price it says so. What a card is asked next may be longer, so it's an estimate.
  - Yes allows 25 more for 24 hours and runs nothing by itself. Cards that stopped say they can be run again. What waited for runs, such as
    a Usage card or new feedback, goes on. It needs a fresh check every time (`runs`), is in the trail with its price (`more-runs`), and counts once: another is asked for only when those are used up.
  - Nobody else can say yes: not an agent, a custom card, or someone who isn't an owner, for whom the limit stays as it was. With `AI_RUNS_PER_DAY=0` nothing is asked.
- What it costs (`src/agents/usage.js`, `desk/agents/usage.js`), for owners only: every run of a Semantic card, a Switch that asks an AI, and every answer
  a custom card gets from `api.anthropic.com` with a saved key adds its tokens to `desk_usage`, by the hour, card and model, kept
  35 days. Each card's bar shows its last 24 hours, a stack's the sum of its cards, and the top bar the board's; pressing that
  lists the cards over a day, a week or a month. Pressing a card's figure turns all of them to the average per run and back, kept in
  that browser: tokens by runs over the same 24 hours, or 30 days when nothing ran in those. A run counts once an AI was asked, also
  when it then failed or was stopped. A Chain card shows what its board used for it, and "All boards" counts that once.
  "24 hours" goes by whole clock hours, so it's 23 to 24. Costs are estimates from the prices in `src/agents/usage.js`: update those when
  they change. OpenRouter says what each run cost, so that is used. A model without a price there shows tokens only.
  Each run is noted with how it was paid for (`wayOf` in `src/agents/usage.js`): metered (an API key), a subscription (a Claude plan, through Claude Code
  on the person's computer), local (a model on that computer), or not known (a router that doesn't say what it charged, a model that a program on
  the computer passes to some service, and runs from before this was kept that had no cost). Only metered tokens have a cost. A subscription's
  show as included, with about what they would have cost metered beside them, which is in no sum, card or outlet. That is a rough figure: the newest model's
  price, and all tokens in as new ones. If the Claude account has paid extra usage on, one answer may be billed before the client stops, and that isn't seen here. A loop's runs count here like any others, on the cards of its rounds. Not counted: what custom cards use from services other than Anthropic, runs from before this
  was added, and what an AI had written when a run was stopped partway.
- How much of the AI plans themselves is used (`src/system/plan-use.js`, `desk/agents/plan-use.js`) stands above the tokens, once a computer shares it. It counts all use of a
  plan, also outside Hetu, and no Usage card watches it. On a board with no tokens today the bar's button shows the limit nearest its end.
- A Usage card watches one figure against a limit: the estimated cost of metered tokens, all tokens, AI runs or failures of the last 24 hours, or the
  runs waiting now, on its board or on all. Its Level outlet is a number (1 is the limit); at the limit its text and trigger set
  off what's plugged in. The server checks after each run and every 30 seconds. It goes off once when the limit is reached, again
  only after being under it, and at most once an hour; one that's over already when it's turned on waits. When the
  day's AI runs are used up and what it sets off needs one, it goes off once there are some again. What a chain it set off
  uses is on the cards and the board's total but in no Usage card's figure, so none can set itself off. A custom card in between
  that asks Claude itself is counted, and there the hour's rest is the limit. A Usage card warns; it doesn't stop runs by itself.
- Claude has no tools here. It sees only the text and picture plugged in and the instruction, which are sent to Anthropic, and it can't
  change anything in an app. "Keep as a note" saves an answer, when pressed.

- Stopping a whole chain (`stopRuns` in `desk/desk.js`, `stopAll` in `src/agents/ai-stop.js`): "Stop all" in the top bar while anything on the open board runs or
  waits, a Stop on a stack's bar for the chains that go through it, and "Stop the whole chain" in a card's menu. It ends what runs, what waits (for
  its turn, a computer or a yes), loops, which keep their place, chains inside Chain cards, and the runs queued behind; "Stop all" and a stack
  stop Video cards too. A computer is told to stop each job it was sent. What can't be taken back: a text already sent, what a company
  charges for work it had begun, and a picture Draw Things is drawing when it's reached by HTTP. A timer or Webhook that's on isn't
  switched off, and the message names it.
