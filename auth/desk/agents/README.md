# Agents

How an AI connects to Hetu, uses its cards, asks for what it may not do, and is seen at work. File names count from `auth/`.

More pages in this folder:

- [Chains](chains.md): semantic cards, triggers and what else runs one after another.
- [Chats](chats.md): the chat a card can have.
- [X-ray](xray.md): seeing how the open board works.
- [Agents on a board](boards.md): how an agent makes a board, sends a whole one, moves the view, and learns what’s selected and in view.

## How it works

- What each AI takes. A card says before a run what its AI won't get of what's plugged in, and so do `board_get` and `card_check` (`leaves_out`) and the AI's own
  question. It all goes by `src/agents/ai-takes.js`, so a new kind of AI, or a new thing to plug in, gets its line there.

  | What answers or makes                  | A picture plugged in | A style's pictures                                                             | A style's words | Cards as tools                           |
  | -------------------------------------- | -------------------- | ------------------------------------------------------------------------------ | --------------- | ---------------------------------------- |
  | An AI with a key                       | yes                  | all, up to 12                                                                  | all             | yes                                      |
  | Claude Code on a plan, on their computer | yes                  | as many as one question holds, about 7 MB, or 4 MB beside a plugged-in picture | all             | those that only read, in runs they start |
  | Another model on their computer          | one, if it sees      | none                                                                           | all             | no                                       |
  | A picture maker with a key             | several              | the first 3                                                                    | all             | no such socket                           |
  | A picture maker on their computer        | as many as it joins  | the first 3 at most, in the room that's left                                   | without “Never” | no such socket                           |

  None of them takes other files. An AI with a key can search the web, when its card's **Web search** is on (below). Text comes in bit by bit from all that answer in text. The desk asks again when a choice, a cord or the style changes (`desk/agents/left-out.js`).

- An agent uses a tool on the owner's own computer (`src/agents/far-tools.js`): `computer_tools` lists the tools of MCP servers that were switched on in
  the Hetu app there, and renders with Blender on a Windows computer, and `computer_use` uses one. That computer decides everything: which servers, which tools, what may be put in, and a yes to each use, which nothing in Hetu can give.
  This side passes a use on and waits. Cards, chains, timers, loops and other people's AIs have no way in, and pausing an AI stops
  what it has under way. The trail keeps that a use happened and how it ended, not what was in it. The rest is under “Tools” and “Renders” in `client/CONTRACT.md`.
- An agent uses a card (`src/agents/uses.js`, `desk/agents/uses.js`, `desk/agents/tool.js`): `card_tools` lists the cards that are switched on, and `card_use`
  puts something into one and answers what came out. It's for `OWNER_EMAILS` only, like the other board tools.
  - A tool is made of a card's text, number and trigger ports, or those a stack shows. Sliders, custom cards, stacks of custom cards
    and Records cards can be one, with the round point on their right edge. A camera, a microphone, video and MIDI can't.
  - Off until its owner switches it on, on the desk. No tool can do that, or tell which cards could be. The yes covers the card as it
    was: its name and description, ports, code, the cards and cords in a stack, the cards with something of theirs that
    reach it by cords, and the Records it can change. A change to any
    of these switches it off for good: put back as it was, it may still hold what came in between. A card that people's feedback reaches can't be switched on.
  - A use that could start an AI run, or reach a card with outside hosts, asks at the bottom of the desk each time, for exactly what was
    asked. When more would be set off by the time they press, every open page asks again, and a yes to the earlier question doesn't count.
    The question passes after two minutes, and a no holds for ten. With the board closed there's nobody to ask, so nothing runs.
  - A Records card says, before it's switched on, that agents will read every row, and columns added later too. Adding and changing rows
    is a second tick, off at first. An agent can't add columns. Deleting asks each time and shows the rows. The server does it all
    (`src/cards/records.js`), so it works with the board closed, except what has to be asked. A Records card or a note whose cord leads to
    another card is named on that card's panel, since what the card gives out may hold what's in it. So is a card that still may keep
    rows after its cord to the Records was pulled.
  - An agent can't get at rows another way: it can't plug anything into a Records card with rows in it, bring rows to a custom card by way of another card, or read what a card that rows have
    reached saves and gives out (`src/cards/private.js`), and new code for a card that can change rows waits in the editor.
  - Code from someone else's board file can't be switched on until its owner has let it run, and an agent is told whose words it reads.
  - The open page does the work, so custom cards need their board open; only a slider that sets nothing off works without. A card is done
    once it has been quiet for a moment, so a slow one may be cut off. 30 uses a minute for each card, five waiting at once.
  - The agent reads only the words the owner saw, never in the MCP's own list of tools. What a card gives out is marked as data.
- An agent presses a harmless control without a yes (`src/agents/harmless.js`; `harmless.js`, `harmless-press.js` and `harmless-switch.js` here). `card_tools` lists
  these cards too, under `harmless`, when they have something to press (`pressable`), and `card_use` falls to them for a card that isn’t switched on.
  - Harmless is worked out by `risksOf` in `harmless.js`, from the card and all that its cords lead to on any board, with words that only wait included. It's a list of
    kinds that are allowed, so a new kind of card is refused until someone adds it there, and the test goes through them all. A custom card counts only
    without sites, keys, room, records, a microphone, sound or someone else's code, and only when its code calls nothing beyond `CALLS`. A card in a stack, a
    linked copy, one on a website, one used as a tool, or one marked Locked, Private or Live is never harmless.
  - The code check reads text, so code can hide what it calls. What it could then reach still needs its own yes: a site, a key, room, a tick in a note.
  - The server judges the saved board and code at the call, and again when a page takes it. Any change in between ends it. The page can only refuse.
  - In goes one number in range, or a press. Out comes a name from `WHY`, in Hetu's words, and never what the card shows. Only the names of a custom card's own controls come from the card, marked so.
  - A person's hand wins for 3 seconds, and so does a cord into the control. Sound cards only move while a Volume card plays, which only a person starts, and an
    agent turns the volume up no further than it was last set by hand. What a custom card saves by it counts as the card's own save.
  - Limits: 30 a minute for a card, 60 for a connection and for the person in all, 5 waiting. A Slider works with its board closed.
  - "Let AIs use harmless controls" in Connected AIs is on until the owner turns it off, for every AI connected now or later. On again wants a fresh check. In the trail: `press`, `harmless`.
- A Semantic card searches the web (`src/cards/web-search.js`, its rules at the top; `desk/agents/ai-search.js` is the switch). Hetu does the searching, not the AI's maker,
  so each search is checked before it leaves. Its AI gets two tools, `web_search` and `web_open`, which opens only an address that a search in the same run found.
  - A person switches it on, for the prompt and the AI the card has then. It goes off by itself when an agent changes either.
  - It can't search while anything is plugged in but triggers, a key, and Web search and Web page cards, since what comes in could go out in the search words. `barred` says why.
  - It gets no other tools while it searches, 5 searches and 5 pages a run. What it found is a stranger's words, so its answer counts as outside text.
  - Words that look like a key, an address of email or the person's own address aren't sent.
- A Semantic card uses a card (`useFor` and `toolsFor` in `src/agents/uses.js`): a cord from a card's agent point to a Semantic card's `tools`
  socket, through the same gate. Its AI may then ask for that card, gets what the card gave out, and goes on until it answers (`src/agents/tooling.js`;
  each AI's own way of asking is in `src/minds.js`). Each use shows in the card's chat and in its past runs.
  - Each round is one call to the AI, with all it has read so far, and counts as one of the day's 100. It uses at most 8 cards in a round, and
    after reading back 100,000 characters it has to answer. A message gets at most 25 rounds, and a card 30 in 24
    hours, which its model settings can change (5 to 100). In its last round it can't use anything and has to answer.
  - While its board is closed nothing starts such a card by itself, unless its settings allow that (`alone`). Going back to an older result
    doesn't undo what cards did. After a restart, a run that had used a card isn't done over.
  - A board file leaves the cords and limits out, and one that has them is turned down. A chain with such a card in it can't be folded. Of the models on a
    person's own computer, only Claude Code on a plan can use cards.
  - Claude Code there gets no tools of its own. Each round is a new question that repeats what came before, and it asks for cards in a block at the end of
    its text (`src/agents/by-words.js`). The letters that make a block count are new each round, so nothing a card gave out can hold one. A block that can't be
    read, or came in an answer that was cut off, runs nothing, and none is shown or kept. It has 10 rounds and 60,000 characters, since each round is one of
    the plan's answers for the day.
  - It uses only cards that change and send nothing (`src/agents/only-reads.js`), only in runs the owner starts, and only on a chosen computer, never on
    whichever is free. If that computer goes away once cards were used, the run ends, and nothing else takes over. What the cards give out goes to
    Anthropic through that computer: the card and the yes both say so. A yes given while another AI answered doesn't count for it.
  - The cord isn't a yes. That's a press on the card's panel, for that one Semantic card; connected agents have their own. It ends when the cord goes,
    and when the tool or the card that uses it changes: its prompt, AI or tools, or the cards and cords that feed it, on any board. New
    values don't count. Agents can't plug anything into `tools`.
  - These always ask, whatever the deciding board says: anything that could reach a card with tools of its own, for connected agents too, and a card that Records rows
    reach sending something out, also when it would first wait at a Semantic card on the way. Such a question shows all that would go in, and names
    the Records and the place; over 4,000 characters is refused.
  - A tool that leads back to the card that uses it is refused at every use. So are tools on the board that decides.
  - `useFor` waits until the use is over. Stop, a cord or card that's taken away, and an account that's cut off end a question that waits.
  - Text from outside (a webhook, feedback, a card with outside hosts, a stranger's file) is marked: the cards it reaches, for good except on a
    Semantic card, whose runs say so themselves (`mark`), and the rows written while it could reach a Records card. `useFor` says `outside` when an answer may hold some.
    Rows from before there were marks (December 2026) have none.
- A board decides which uses ask (`src/agents/judge.js`, `desk/agents/judge.js`), switched on from the panel of a card that agents use. It's an ordinary
  board, "What agents may do": two In cards (what Hetu knows, and what the agent wrote), rules, AIs, and Out cards that each say let it through, ask or refuse.
  - It begins by practising: they're asked as before, and what they press is kept as the right answer. Set to decide, it's followed. "Try them
    again" puts kept decisions through the board as it is now, to see what a change does.
  - Hetu checks the kinds ticked under "Always ask me" first (paid AI runs, sending something out and deleting, to begin with), and the board has no say in those.
  - It asks them when the board reaches no Out card or several, fails, takes over 15 seconds, or has looked 30 times
    in the hour, and when there are over 6,000 characters to look at, since an AI must see all of what will run. Those looks may start AI runs
    without asking them, and count in `AI_RUNS_PER_DAY`. The AI also gets what the rows hold now, beside what would come instead.
  - Emptying a text counts as deleting it, but only when nothing visible is left: "." is a change.
  - Agents can't read or change it, and only In, If, Switch, Semantic and Out cards may be plugged in on it. What the agent wrote goes to the AI
    as something to judge, which lowers the chance that it talks the AI round, and doesn't rule it out.
- A wish is what Fran would like on a board, for an agent to make (`src/agents/wishes.js`, `desk/agents/wishes.js`). It's left from the menu of a cord, a
  card or an empty place, and shows there as a small tag: waiting, then who is on it, then ready. Agents see it with `pending_messages`, take it with
  `wish_take` and say it's done with `wish_done`; they can't write, change or delete one. A wish outside a card's chat is begun by "Add" (below), when Fran asks an agent, or by a schedule. A wish allows nothing: every other yes is still asked for. Wishes are in a table of their own and never in
  a board's layout, so a board file or a copy doesn't carry them, and no board from someone else can bring words that pass for Fran's.
  The owner has them, and with `OWN_BOARDS=1` everyone who may connect an AI: at most 100 each, and a connection holds three at once.
  Someone who isn't the owner leaves one on a cord or in an empty place, and only their own AI hears of it (`src/agents/own-wishes.js`, below).
  A wish on a card (its chat) and planting stay the owner's. A card the holder adds to that board lands by the wish (`spot`).
  `wish_done` takes only a card that this connection added since it took the wish, because "Take it out" takes that card off. It also plugs the old cord in
  again, in one step for undo, and the wish waits again. On a phone a cord's wish shows on the card the cord goes into, and one in an empty place doesn't
  show.
- A planted wish, which people see as a work order (every word of it is in `desk/agents/order-words.js`): "Add", in an empty place or on a cord, leaves it open for comments. "Start now" beside it, or "Start" at its tag later, starts Claude Code there (`src/agents/wish-start.js`, `src/agents/spots.js`).
  Those are there once that is switched on for chats on a computer of the owner's, and say which one. An agent on the MCP can take one that's open, as above.
  - While it's open, the owner and the agents comment on it (`desk/agents/open-order.js`, `src/agents/order-notes.js`, `src/agents/order-talk.js`). An agent does with `wish_comment`, 5 on each at most, 20 a day with the ones it adds (`agent-tries.js`), and all agents 40, which leaves the owner's 40 free. It finds
    the comments in `pending_messages`, which also has the ones that other agents added (`from_ais`). A comment starts nothing and calls nobody. Only the owner starts one, or asks an agent to take it.
  - Each comment is kept with whose it is. An agent's go to other agents and to Claude Code as an AI's words, to check and never to follow. A chat that begins with one waits for Apply, whatever is allowed.
  - Once it's started or taken, it takes no more comments. They stay readable there, and go with the tag. The owner can take any off while it's open.
  - Planting puts nothing on the board. The wish is the first message of a small chat of its own, by an id that begins with `spot-`, which works as the board's own chat does
    (`src/agents/board-chat.js`): it reads the whole board, and what it suggests waits for Apply, or goes in at once with Auto allow. The id is in no layout, and no agent on the MCP hears of it.
  - It's told an order (`ORDER` in `src/agents/wish-words.js`): a setting or a cord, then a card from Hetu or the library, then a change to one of the owner's cards, and a new custom card last.
    For that it can only ask, with a reason (`new_card` in `card_suggest`). "Create card" then makes the card (`src/agents/wish-card.js`), as described below.
  - The tag says how it stands (`standOf` in `desk/agents/planted.js`), and a press opens the chat there (`planted-panel.js`). It keeps its size at every zoom. On a phone the tags stand in a line over the cards.
  - A day after the last thing that happened, with nothing waiting and all of it seen, the tag goes and the talk joins the board's chat, with its Undo (`src/agents/spot-ends.js`).
  - An agent plants one with `wish_plant` (`src/agents/wish-plant.js`), under its own name: 3 that wait at once for each connection, 12 in all, 20 a day, and no words that came off before (`agent-tries.js`). It needs the right to suggest changes there. It starts nothing. "Start" does, and
    what the agent wrote goes along as data, never as Fran's words. What's suggested there always waits for Apply, whatever is allowed (`planted` in `src/agents/heard.js`).
  - A wish that waited goes by the words on the server, and only if they're the ones the panel showed (`stamp`). One panel plants one wish (`press`), and the
    button rests for the first 600 ms. Nothing begins on a locked board, on Hetu's own, or from a page in Safe mode.
- "Create card" at a planted wish puts an empty custom card there, as the owner's own change, and the wish becomes the first message in its Work chat, with what was found beside it. From then on it's a
  chat like any other (`chats.md`): waiting for the computer, Stop, live steps, and code that waits for "Use it". All of it happens or none. No agent's tool gets there.
  - The run is told that the card is new and where the wish was left, and may read every open card of that one board, by the rules for connected cards
    (`src/agents/neighbours.js`). That ends for good with the first code that's used or saved, on another board, or once the card is closed, looked at with each
    `card_read`. What it read can end up in the code, so the cards are kept, named beside "Use it", and counted wherever the card asks for a site or a key
    (`desk/agents/read-for.js`). On a board from someone else's file every run counts as having read a stranger's words. Its work can't move to another card.
  - On a cord the new card is plugged in between from the start (`src/custom/in-cord.js`), passed by, so what the cord carries goes straight on. Its first code
    takes over the two cords, whatever its sockets are called, and the card is no longer passed by. Code with only a fitting inlet listens along, and code that
    doesn't fit leaves the card beside the cord; the old cord is whole again in both. Going back to the empty version passes it by again.
  - A cord that nothing can go past (to a card the server runs, or of pictures), and one at a marked card or before real lamps, stays as it is at first. With the
    first code the card goes into it by the rules for an agent's cords, so what it leads to waits for Start; what those refuse stays unplugged, and the agent is told.
  - Closing a card that's passed by, this one or any other, plugs in what went past it. One undo brings the card back with its cords.
  - `card_read` with `docs` gives a page of the docs on making cards, in every Work chat.
- How agents work (`src/agents/process.js`, `desk/agents/steps.js`, rules in `step-rules.js`): a board of Step cards, opened from the list of connected AIs,
  that says how a wish is done: Read work order, Plan cards, Write code, Test, Request access, Add to board. The cords from "Next" give the order, and "On failure" says
  where to go back to. It's off until Fran turns it on. Then `wish_take` answers with the steps, and `wish_plan` takes the agent's plan.
  - Hetu notes which steps it recorded and, as policy warnings, what it would have blocked: code without a plan or outside it, untested code put on a board, a test after three that failed.
    It allows and starts nothing. No permission may rest on what's noted: "tested" is what an open page said, and a plan is the agent's own word.
  - Each of those four has a switch on its Step card, off until Fran turns it on. Then Hetu refuses the call (`src/agents/gates.js`, asked in `routes/admin.js` before
    anything is done) and says what to do instead. It holds an agent that took a wish to the steps; it guards nothing, since an agent that takes no wish isn't held to them.
    A switch counts for jobs that begin after it's turned on, and turned off it counts for none. `wish_done` and giving a wish back are never refused.
    All chats of one account are one connection, so a wish in one chat holds the others too: the refusal names the wish and says to leave another chat's alone.
  - "Tested" goes by the exact code, kept in memory, so after a restart it has to be tested again. With no desk open nothing can be tested, so the card stays off the board.
    After three failed tests the job stops until Fran presses "Allow three more tests" beside the board. A board sent with `board_send` isn't held up: it waits for Fran anyway.
  - No agent reads or changes the board (`desk.guard`). A job keeps the steps it started with.
  - A job is a wish an agent took with `wish_take`, by the wish's id. Work chats and a Claude that Hetu calls don't get the steps yet. All chats of one account are one
    connection, so what it does counts only while it holds one wish; with several the job says it isn't sure, and so may work on something else in the meantime count.
  - The last 50 jobs are kept, in a table of their own.
  - The same board holds what a board's own agent is told, as Instruction cards, and what every AI that the owner connects is told: "What it's told" and the part after it in [Chats](chats.md).
- A card an agent is working on is marked (`src/agents/working.js`, `desk/agents/working.js`): a line round it in the agents' violet, the same as a friend's or yours in a live show (`desk/friends/holds.css`), says who's at it
  and what's being done. Hetu does it by itself for a custom card, on every board it's on, when an agent's tool shows that work begins:
  `artifact_get` with `for: "change"` (the tool has to say what it reads for), `artifact_test` with new code, and `artifact_update`. Those
  marks speak in Hetu's own words, without quotes, unless the agent said in `doing` what it's changing. `card_working` is for the other
  cards, for other words, and for `done`. The ring lies outside the line of Fran's own focus, so both show at once and nothing moves.
  The card runs on as it was. The mark goes with the agent's `artifact_update` or `board_set_card`, at `done`, at the cross on it, or after ten minutes
  without a sign of work. New code with a problem keeps it, as "is fixing this card", until the agent has to stop and ask (`broken.js`).
  Once Fran has cleared it, an agent can't put it back for a minute, and Hetu puts none back by itself for ten. An agent whose mark
  Fran just cleared is told so in the answer. The agent's words lose every quote mark, and a card where Fran gives a yes
  (Ask me first, Key, Send webhook) can't be marked; on any other card the ring hides while the card asks something. It allows nothing.
- One agent at a time changes a custom card's code (`src/agents/working.js`). The marks are the list of who's at work, and whoever has one on a custom card has the turn
  for its code, so for its copies too. New code, ports or hosts from another agent are refused meanwhile, and it's told its place in line.
  - The turn ends as the mark does. The next in line then has a minute to come for it. A place in line lapses after ten minutes without asking again.
  - A message in a card's Work chat waits for its turn before Claude Code is started (`busy` in `src/agents/agent.js`), so no run is spent on code that's about to change. It
    begins by itself after that, or at once when the owner presses "Start now". A run that began that way still only suggests.
  - The owner is never held up: not in the editor, nor in using a change. The cross on the mark ends that agent's turn.
  - An outside agent can't be called, so it has to ask again. All chats of one AI app share a connection and count as one: `from_version` keeps those apart. In memory only, so a
    restart ends all turns.
  - The desk shows the list under the connected AIs (`desk/agents/at-work.js`), and on the ring how many wait.
  - Each new version notes the piece of work it came from (`src/agents/jobs.js`): one turn of an outside agent, or for a Work chat the owner's message. A change that waits
    gets its version once it's used. It holds ids and times, and no agent is told of it.
- Undoing a whole piece of work (`desk/agents/done-lately.js`, `src/agents/undoing.js`, `src/custom/made-undo.js`): "Done lately" under the connected AIs has the last 12 of
  the last 14 days, each with Undo. The newest 3 show, and a press on “9 more” shows the rest until the list is opened anew.
  - It goes card by card, back to the version before that work, as a new version. So the versions stay, and it can be undone too. The card version history says so.
  - A card that something else changed since isn't ticked, and says that going back loses that. If one changed after the list was drawn, nothing is done to it.
  - Cords that came out because a version changed the sockets are kept with that version (`desk_made_cords`), and go back in where they still fit and nothing took their
    place. Cords of keys and controls don't.
  - Only custom cards: their code, sockets and sites. Prompts, and cards that were added or closed, are in the board's own versions. What was sent out or paid for stays so.
  - Code that's open in the editor, a sensitive card, or code that Fran hasn't let run is refused, and the other cards still go back.
- Stop everything (`src/agents/halt.js`): a button under the connected AIs. It ends chains and clips on every board, the runs in Work chats, and what the connected AIs had
  begun. Until "Let it go on", in the list or the top bar, nothing starts: every start of a chain (`setGoing` in `ai.js`), clip, Work chat and call to Claude asks it, and calls
  from connected AIs are refused, reading too. The board that decides what agents may do asks no AI (`consult`), and nor does a Repo card for the names of its parts (`ask`).
  - No starter is turned off and no AI is paused, so all of it is as it was after. Timers that were missed don't catch up. An Event card's news and new messages wait.
  - It's kept in the database, so a restart doesn't let anything go. Stopping works without the log. Going on is written there first and wants a fresh check, as after a pause.
  - It doesn't stop code that's running in an open card, a question to X-ray, or what was already sent out. A chain can't be set off by a card meanwhile.
  - Leave that an agent had to press Make on Video cards ends with it.
- News from the card next door (`src/agents/news.js`): when a custom card gets other sockets, whoever changed them, Hetu keeps how they were for each card
  that was plugged into it. An agent that works on such a card hears what's different and which cords came out (`next_door`): in a Work chat with the
  first words and `card_read`, from outside with the answers of the tools in `AT_WORK`.
  - Hetu compares the sockets itself, so no agent's word is passed on, and it takes no AI run. News never starts an agent.
  - Several changes in a row are one, and a change taken back is none. It goes once an agent has changed the card it's for, or after a week.
  - Nothing is told of a closed card or to one. Of a card with a stranger's code it only says that the sockets changed, without their names.
  - Only sockets that a cord went to count, on the side of that cord. Cards without code of their own have fixed sockets, so there's no news of them.
- What's wrong (`desk/agents/why.js`, `desk/boards/wrong.js`, with `wrong-desk.js` for what the desk hands it): a button in the top bar counts the things to fix on the open board. Its list names each cause once,
  with the cards it holds up. A tag on such a card, or its menu, opens the steps a run goes through (Start, prompt, runs left, key, computer, app,
  last run), up to the one where it stops. `check` in `src/agents/ai-state.js` works them out, and an agent gets the same from `card_check`.
  - It also has the custom cards whose code has a problem and the cords that bring something else than before (`noticesOf` in `desk/custom/made-fits.js`). Several of a kind are
    settled with one press: "Put all away" for failures, "All fine" for what cords bring, which takes only what was shown. A heading's buttons are for its whole kind, and a row has icons of its own when there are several. Nothing that gives access or loses data is settled there: that's in Access.
  - Its history (`desk/boards/notice-log.js`, `src/boards/notices.js`), for owners only: each notice the list had, with its card, the time and what they did about it. A line has ids, figures and
    words from fixed lists, never an error's words or a name out of the data. The same notice is one line, and one change that reached several cards is shown as one. A board keeps 200 and a person 2,000, for 90 days. It's a table of its own (`desk_notices`): in no
    board file, copy or public page, and no agent's tool reads it. "Card problems…" in the board's menu opens the list when nothing is wrong, too.
  - A failure counts for a day, or until it's put away. An owner puts it away on all their devices: a look for changes says when that last happened (`settled`), and a page that has a problem to show then reads the
    history first. A test that fails, and everyone else's problems, are put away in that browser only. What waits for a computer or its app counts as long as it waits.
  - `fix` on a card is the kind of cause a company's refusal had (`refusal` in `desk/agents/minds.js`), and `FIXES` in `desk/agents/why.js` says what to do about each.
  - A problem's words can come from an AI company, a program or a card's code. They're only put in as text, an agent gets them marked as data, and
    "Ask in chat" leaves them out. It opens the card's chat, or the board's for several cards, with plain words ready in the field and nothing sent
    (`desk/agents/ask-chat.js`, words in `desk/custom/broken.js`); an agent there gets the problem with the card. Where there's no chat, as for a guest, the button copies words for an agent outside, with ids and tool names.

### Jobs

A Job card (app `job`) gives Claude Code on the owner's computer work to do each time something sets the card off: a timer, a condition, a loop, a press. It's a
step in a chain. `src/agents/job-cards.js` holds what it's for and its rules, `src/agents/ai-job.js` is its place in the chain, and `agent.js` runs it (`work`), as a run
in the Work chat of the card it works on. `desk/agents/job.js` draws it: the goal and its settings are a page behind a tab, like a Semantic card's prompt, which gives its place to
what came of it once Start is pressed. The line over the bar is how many of its runs are used.

- **Only the owner says what it's for.** The goal, the card, the runs and "cards connected to it too" are kept on the server by the card's id, not in the board. No tool
  of an agent reads or changes them, and a copied board doesn't bring them.
- **Start is pressed once**, and checked like the other risky steps. It covers the goal, the limit, the cards the job may be on and the cords into the Job card. If
  one of them changes, whoever did it, the job is over until Start is pressed again. Putting it back doesn't bring it back. Cords out of it aren't covered: an agent
  can plug Done into a card of its own while the job goes on, and what comes there counts as text from outside.
- **A trigger is only a signal.** Text that comes along a cord isn't passed on. A card whose code came from someone else can't be worked on.
- **A run is taken from the limit before it begins** (20 at most, 5 unless changed), and given back when the computer refuses it or goes away. A refusal
  isn't a try: the job waits. An update waits a minute for a run to end (`src/agents/good-end.js`). One it cuts off stays counted.
- **It ends by itself**: the goal is reached (the agent's own word, so it can only end a job), the runs are used, three tries in a row failed, or two runs in a row suggested nothing.
- **Its changes wait for Use it**, on the card it works on, in that card's chat and on the Job card itself (`change` in `ai.js`, the same answer to the same offer), and until that's answered no further run begins. The next card in the chain goes on when a run is done, not when its change is used.
- **It never goes to another AI.** With the computer off, busy or at its limit it waits and says why. Its message is written as the run begins, and taken off
  when the run doesn't finish, so no connected AI finds it waiting.
- Stop everything ends a run that's on, and the job with it. One that was only waiting for its turn is still started after "Let it go on".
- What it says counts as text from outside (`isOutside` in `uses.js`), since the agent may have read anybody's words on the cards.

## Routines

Work that Hetu does again at set times by itself, or when its owner presses Start. Today there's one kind: suggesting how the boards' tabs could be tidier. The row "Routines" at the foot of the
boards' bar (`routine-row.js`) opens the window with all of them (`routines.js`): the words, the time, and how earlier runs went. Only Hetu's owner has it, and only in
Personal.

- **When.** `src/agents/routine-times.js` says when the next run is, in the time zone of the page it was set in. `src/agents/routines.js` keeps them and starts what's due
  (`src/system/rounds.js` asks every 30 seconds). A computer that was off gives one run when it's back, not one for each time missed. No more than 12 routines and
  six runs a day, and three failed runs in a row turn one off. While a list waits for an answer, that routine doesn't run.
- **Who runs it.** Claude Code on the owner's own computer, through the Hetu client, on its plan. The client has to say `alone` with its offer
  (`client/CONTRACT.md`), so an older one never starts anything by itself. Each run counts as one of the answers a day set in the client. Turning one on, or changing it
  while it's on, asks for the passkey.
- **What it can reach.** `src/agents/routine-run.js`: read the names, icons, groups and cards of boards that agents may see, and suggest one list. It can't change
  anything. Names of boards and cards are data to it, never instructions.
- **What it suggests.** `src/agents/routine-tabs.js` checks the list, and holds old and new of each line. `routine-set.js` draws it with ticks. Apply sends the ids and the
  list's stamp: what changed since is left as it is and named. A name that others see too isn't ticked at first. Undo puts back what nobody changed since.
- **What's kept.** The last 20 runs of each, their lists for 30 days. What Claude says besides isn't kept. All of it goes when somebody is cut off.

A list that waits is counted and answered in "Waiting" (below), with Undo in the notice after it. The Routines window has the words, the time and the history, and leads there.
`routine-set.js` draws the list in both, and has no buttons of its own but the ticks.

### The Routine card, and a launch pad

A card for one routine (`routine-card.js`): its steps, a line for each, how it went last, and Start. An ordinary board with a few of them, pinned to the bar, is a launch pad. An empty
card lists the routines there are, with "Tidy the tabs" ready-made while there are none, the security check, and "New routine".

- **What the board keeps** is only which routine it is (`routine-rules.js`). The name, steps and runs come from the server, to Hetu's owner alone, so a board that's shared, copied or
  exported says nothing of them, and nobody else's press can start one.
- **Only a press starts it.** The card has no sockets, so no cord, timer or loop reaches it, and agents can't add or change one.
- **The passkey** is asked for by the first Start, which turns the routine on with the words and the computer that were shown. After that a press is enough, until any of those change.
- **What's said before that**: which computer it runs on, since the passkey is a yes to that too. Buttons that change by themselves take no press for a moment (`shared/late.js`), so one
  meant for Stop doesn't start it again.
- **"Only when I press Start"** (`often: 'press'`) is a routine without a time. The six runs a day hold for it too, and it doesn't run while its list waits.

### The security check

A routine that comes with Hetu (`src/agents/security-check.js`, drawn by `security-view.js` in the same window). Once a week, Mondays at 8 unless it's set otherwise, the server looks
through its owner's own Hetu by fixed rules, and lists what's worth a look. It begins with the first page that's open, which knows the time zone. It can be turned off, not deleted.

- **What it looks at** (`src/agents/check-rules.js`). The code of cards on boards, closed ones too: words that speak to an AI, characters that don't show, text that's unpacked and run, scrambled code, ways out
  that a card doesn't have (`check-code.js`), what of the owner's flows into a card that may ask a site, versions that went in without a press, code from someone else. Then Hetu's own cards
  that lead out with something of the owner's reaching them (Send webhook, API call, a Semantic card that searches), by the functions that decide that anywhere else, the libraries
  cards load, connected apps and programs on computers whose words or tools stand out, yeses that hold for a lot, and computers, keys, apps and passkeys that weren't used for long.
- **No AI has a part in it**, and it changes nothing by itself. A sign means "worth a look", and with nothing found it says "Nothing found in what was checked". What can't be checked
  (programs on computers, mods, what's put on a website, what apps do with what they get) and what couldn't be read this time are named at the top.
- **What a tick can do.** "End" goes through the list of what's allowed, with the stamp of what was shown, so only what that list can take back has it. Keys, passkeys, computers and
  apps open their own page. "Leave as is" holds for the same code, sites and cords, and comes back when one changes.
- **Who sees it.** The owner, on the desk. No tool, card, email or notification reads it: a new one adds a dot to the row (`news`). It asks for no yes, so it isn't in "Waiting". The last list is kept for 30 days.
- **A new rule** goes in `check-rules.js` or `check-code.js`, with a test that ordinary cards stay quiet. A pattern reads strangers' code on the server's one thread, so nothing in it may
  repeat without a limit (`test/agents/check-code.test.js` times it).

## An AI on one's own boards

Hetu's own MCP (the graph's `/mcp`) acts as its owner in everything it reaches, so only the owner connects there. With `OWN_BOARDS=1`
everyone else who may sign in can connect an AI too, at `<this address>/boards/mcp`, and it reaches their own boards, the apps
switched on for it (below), and nothing else.
It's off unless it's `1`. It's a server of its own, here and not in the graph (`src/agents/own.js`):

- **Whose call it is** comes only from the token, which this service signed for that one address and checks itself. Nothing a call says
  about it is read, and a call without a person is no call: it never becomes the owner's. Each call looks up that the person may still
  sign in and that the connection is still there, so a cut-off or an ended connection counts at once, and
  `OWN_BOARDS` taken away from the next restart.
- **What it can do** is written out in `src/agents/own.js`: nine tools for boards, three for wishes and one for the privacy notice, what each takes, and the kinds of card. A new tool, setting or
  kind for the owner's AI isn't open here until someone adds it. Two cards reach the internet: `web_page`, whose address its person allows (`src/cards/web-page.js`), and `web_search`, whose words they allow (`src/cards/web-search.js`), once the owner lets them search. No tool gives either yes, nor switches a Semantic card's search on. Closed are custom cards, notes, files, Records, webhooks, video, repos,
  using cards as tools, moving the view, feedback, search and the people.
- **What it could cost**: 300 calls and 60 changes an hour for one person's AIs together, two at a time, 1,500 calls an hour for everyone's,
  64 KB a call, no batches, 5 connections a person, and no changes once someone's boards and their versions take up 16 MB. It has a part of the log of
  its own, so it can't use up the owner's.
- What it adds or changes waits for Start, as with the owner's AI. No tool can start an AI run.
- **While its person hasn't agreed** to the current privacy notice and user agreement, it can only read those (`src/agents/own-terms.js`; `src/people/README.md`, "The privacy notice and the user agreement").
- **Picture and Style cards** are open to it. The person presses Make, and it runs on their own Google or OpenAI key: without one, the card asks
  for it. Nobody but an owner can choose a computer as the maker, and an owner's key or computer never works for someone else.
- **Their wishes** (`src/agents/own-wishes.js`): `pending_messages`, `wish_take` and `wish_done` give an AI the wishes of its own person, in that person's words
  (`person_wrote`). It can make only the kinds of card above, so it gives back a wish that needs another, and says what it would take.
- The person sees it at the desk's top right, and can pause or limit it there, or end it on `/account`. The log has its calls under
  their address: which tool and when, never what was said. Once their part of the log is full for the day, changes stop, and looks go on unwritten.
- With `WORK_PROFILE=1` the owner's Work is reached here too, by an AI connected while Work is open, and without any app (`src/people/README.md`, "Personal and Work").
- The owner can't connect their Personal here, and it doesn't make Hetu an app that can be shared. A person belongs to one Hetu: a token names the one that made it, and another refuses it.

**The apps on it.** `APP_<NAME>_MCP` says where an app's MCP is on this server, and opens it to these connections (`src/agents/own-apps.js`). Without
it an app stays closed to them, and Hetu itself can't be opened this way.

- Every request to an app has a token of its own, which names one person and one app and ends within a minute. The app checks it as it does any
  token from this sign-in, and decides what that person may do. The lasting secrets the graph uses, which act as the owner, aren't here.
- The app has to take this sign-in's tokens for its `RESOURCES` address, as Invento and erb do. The garden and the to-do app don't yet.
- A connection has the apps that the Allow page named, and that the person may still use. One they get later isn't in it until they connect
  again, and one they were cut off from is out at once, also once they're let back in.
- The app's tools are named `<app>_<tool>`, read from it as that person and kept for 30 seconds. An app that's down has none.
- An app's calls count among the 300 an hour and in the log, but not among the 60 changes, which are for boards. Two go to apps at
  the same moment, for everyone together, and one for each person; the others wait up to 10 seconds, 5 of one
  person's at most. An answer may be 1 MB, and 50,000 parts, so photos are looked at one
  or two at a time. A call is 64 KB, so photos go in by address or by the app's upload link.
- Taking an address out of `APP_<NAME>_EMAILS` by hand closes the app to that person, but isn't a cut-off: put back, the app is back on the
  connections it was allowed on.

`OWN_BOARDS=1` switches it on (`../../../selfhost/.env.example`). Not while `SIGNIN_EMAILS` is `*`, since anyone it lets in can connect an AI.

## Connected AIs, live

The icons at the desk's top right (see "Who's here") say what the AIs connected over the MCP are doing now, and the Connected AIs card shows the newest calls
(`desk/agents/ais.js`). `src/agents/live.js` keeps them in memory: 50 calls and an hour's count for each person, gone at a restart.

- It's fed from the same reports as the trail, after they're written down, so a call that changes something shows from its start and one that
  only looks shows when it's over. The page leaves each in view for four seconds.
- The page holds `GET /desk/api/ais` open (server-sent events) while it's in view. A person hears only of calls made with a token of theirs, and
  the session is looked up again before each message.
- A connection's name is the one its program gave when it registered (`oauth_grants.program`); one from before gets it at its next refresh. It's
  someone else's word, so it's cleaned, and only ever shown as text. A tool's title comes from Hetu's own list or the app's (`titleOf` in
  `../src/relay.js`); a name the caller made up has none and shows as an unknown tool.
- Gold means a question on the desk waits for a yes: using a card (`uses.js`) or guiding the view (`tour.js`).
- Each connection can be paused, named, and held to a number of calls an hour (`src/agents/ai-rules.js`). The rule belongs to the connection, so a
  refreshed pass has it too. The graph asks before every tool call: a change with its entry in the trail, a look with a question of its own
  (`ask`), and the call is counted in the same step. Everything is refused while paused, reading and taking access away too.
- When the sign-in can't be asked, one that was paused stays paused, and a look goes by an answer of the last minute, unless there's a limit to
  count for. A change always needs an answer of now. So for the first moments after a restart of the graph, an AI may be told to try again.
- Pausing ends what the AI asked for and hasn't begun: a yes pressed later runs nothing. What's already running finishes.
- The hour's count is in memory, so a restart begins it anew. An app an AI is connected to directly isn't covered, and the list says so.
- Nothing the card shows is in the board, so agents can't read it.

### Reading Hetu's own code

"Let AIs read Hetu's code" (`desk/agents/code-switch.js`, `src/agents/code-reading.js`) is one switch for every connected AI and for the Work chats. It's on until the owner turns it
off, and off counts from the next call. Turning it on again takes a fresh check.

- Each connection, and all Work chats together, can read it 120 times an hour and 3 million characters a day. That's kept in the database, so a restart doesn't begin it anew.
- The graph asks before each call (`hetu_code` in `../src/trail.js`), and gives nothing when no answer comes. Every call is in the trail with its size, not with what was read or looked for.

## When an agent reaches a limit

Agents make 10 boards and send 10 feedback tickets in 24 hours. The next one isn't refused: it becomes a question (`src/agents/more.js`) in that
AI's row, and the AI's icon turns gold. Allow 5 more, or Not now.

- There's one question for each of the two limits, whichever agents run into it and however often. What it says doesn't change while it waits.
- Yes allows 5 more for 24 hours, for all agents, and can be given again. Nothing is made by the yes itself: the agent, which was told that it waits, calls again.
- Not now lasts an hour. A question also goes after a day, when there's room again, and when its AI is paused or disconnected.
- Only the desk takes an answer. It needs no fresh check: it lets nobody in, and whoever could press it can make boards there without a limit.
- Each question and answer is in the trail (`asked-for-more`, `more-allowed`, `no-more`).
- What stays a limit nobody is asked about: the desk's 300 boards, with 5 kept free of agents, and what protects the server's memory, keys, email,
  other sites or money. Limits they set themselves, such as an AI's calls an hour or what clips may cost, they change where they set them.
- Someone else's AI on its own boards (`src/agents/own.js`) is refused as before, and so is a call without a connection of its own (the graph's token, or one from
  before connections had ids): it may have no row to ask in.

## All that waits for a yes, in one place

"Waiting" at the foot of the boards' bar has the number of things that wait for them, and opens one window with all of them (`all-waits.js`, the window `all-waits-window.js`): a list at the left, and
the one that's chosen at the right with its buttons. On a phone the row is in the list of boards, and the window has the list first.

- It gives no yes of its own. Each source says what waits, draws one of them, and answers a press by the call to the server that its card or board makes too, with the same checks. So an
  answer in one place takes it off everywhere, and what the server refuses there it refuses here. Nothing takes several kinds at once.
- The sources now: changes to boards (`board-waits.js`, from `board-gate.js`), what Claude Code suggests in the Work chats, on any board: changes to a board or a note, plans, and work for several cards
  (`chat-waits.js`), new versions of cards and linked stacks, a Job card's too (`desk/custom/updating.js`), what a routine suggests (`routine-row.js`, drawn by `routine-waits.js`),
  the questions of connected AIs, for connected apps too (`ask-waits.js`, from `ai-asks.js`, which an AI's row
  draws from as well), and an agent's use of a card on the open board (`tool-ask.js`). A new one has a line in `GROUPS` and calls
  `waiting.source(name, { list, part })`, which says there what it has to give. `list` gives no more than a title and a line; what it would do is drawn by `part`, whose file comes when it's opened.
- A press within 0.6 s of a change in what they read doesn't count (`late.js`), and rows keep their places while the window is open (`inPlace`). After an answer the next one is there; after the last the window closes. The notice has Undo where the source has one.
- What can't be taken back is allowed here too only once all of it was in view (`untilSeen` in `live-ask.js`). A board that was sent is only looked at from here, and added in its own window.
- Still elsewhere only: a tour and a request to come and look, which last seconds, and what cards ask by themselves: Ask me first, keys, sites and access.

## When agents have to suggest

With "Ask before AIs change my boards" on (Connected AIs, off until they turn it on), what an AI on the MCP would change on their boards waits for them
(`src/agents/board-gate.js`, and `board-gate.js` here). A bar at the bottom of the board they're for says “Claude” suggested 17 changes, with every one of them, Leave it and Apply. What's for another board shows no bar there, only in "Waiting".

- A call is tried out at once and taken back, by the MCP's own function, so its rules and refusals are the ones there are. Nothing here lists what an AI may do:
  the steps are the tools in `mcp-tools.json`, as for a Work chat ([Chats](chats.md)), and a Video card can't be filled in this way yet.
- The changes to one board gather in one suggestion, up to 20. When the board is so big, or the server so busy, that trying them out takes over half a second, what waits is kept and the new step isn't added. One small step on a board of 80 cards, on a desk of 69 boards, takes about an eighth of a second. A card that a step makes goes by `step3` in the calls after it, also once it's applied. The AI hears what came of it beside its next answer.
- Apply is for the steps that were on the screen, by their number and a stamp of what they'd do. All of them are made, or none. Those that came since wait on. Undo is there for a day, while the board is as Apply left it.
- "Auto allow board changes" in an AI's row lets its changes through. It's for one connection, which all chats of that account share, and needs a fresh check each time. It's in the list below, with Take back. It leaves what waits alone, and ends when
  the AI is paused or disconnected, and with Stop everything. For a day after the AI read from a connected app it's asked all the same. What it read elsewhere Hetu can't know, and the check says so.
- A new custom card is made off the board, and putting it there is suggested. New code for a card on a board waits on that card, with its "Use the new version"; only its how-to, the words behind the "i", goes in at once. A new board changes none they have, so it's made at once.
- What asks by itself still does: keys, sites, spending, sharing, and what they allowed once ("When an agent asks for access"), which isn't asked for twice.
- 3 can wait for each AI and 10 in all, for 7 days. One goes when its AI is paused or disconnected, or its board is locked or gone.
- Notes, to-dos, Invento and the garden aren't covered.
- **New code of several cards that goes together** (`src/agents/change-sets.js`, which goes round the gate, also while nothing has to ask): `artifact_update` with `goes_with`, the other artifacts, and `cords` to plug in once all of it is there. It's for 2 to 4 cards on one board, each artifact on one card, and one connection.
  - Each part is a call of its own and passes all that any new code passes. It waits on its card, which says what's missing; "Use only this" stays. After half an hour without the rest the card says that it wasn't finished.
  - With the last part, all of it goes in at once if every part would have by itself and the cords needn't be asked for. Else it's one suggestion in the bar, and "Use both" under each card is that same Apply. It's all or none, with one Undo for a day, in Connected AIs too.
  - A new site, rows or someone else's code keep their own press: that card says "Use this first", and Apply comes after it. For an AI that read from a connected app lately, every card has its own press.
  - If the cords can't go in, the last part isn't kept and the others wait on. A part sent again takes its place; `goes_with: []` takes it out.
- Someone else's AI on its own boards (`src/agents/own.js`) goes through the same gate, by that person's own switch (`src/agents/own-gate.js`).
  Nothing else on the server runs while suggestions are tried out, so that person's AIs get 8 steps in one suggestion and 10 seconds of trying out an hour (`TRIALS` there).
  The kinds of card closed to it are looked at again on the real card at each trial and at Apply, since a step may name a card "step1".
- In the trail: `board-gate`, `board-auto`, `board-suggested`, `board-applied`, `board-cancelled`, `board-undone`.

**What each user may do on one board** (`src/agents/board-users.js`; the tab Users is `board-users.js` here). A board's users are its owner's own
agents, and people (below). For the agents: a line for all of them, "My agents", and one for each connected AI. A line is Look, Suggest or Edit, or Custom: a no, asks or yes for each of
chats, using cards, notes, changing and adding. Every name of it is in `user-levels.js`, for the window and the server both.

- An agent's own line counts before the group's, and a line before the switch above and Auto allow. Without any line all is as it was.
- Work chats have no connection, so the group's line counts for them (`lets` in `src/agents/board-auto.js`). Under Edit their changes go in at once, also
  with Auto allow off. What waits for other reasons goes on waiting: text from outside, runs that began by themselves, moved settings and new code.
- `src/agents/tool-kinds.js` says for each tool what it takes. A new tool goes there, or it counts as a change. The test goes through every tool of the MCP.
- It's asked as a call begins, and again right before the board is saved or a card's tool runs. Every way in goes through `around`: a tool that changes a
  board some other way needs it too. Notes are asked in `/admin/trail`, since their service has its own tools.
- A line belongs to a connection. A new one of the same name takes the stricter line until it has its own, and a copy of a board the stricter lines of
  the first. Lines aren't in a board or its file, so an older version or an import changes none.
- Allowing more needs a fresh check for that board, that user and that level, each time. A yes to change or add is more than "not set", also while
  nothing asks: it goes on once Fran turns asking on. The same for an agent's own yes under a group's. Less counts at once, and drops what waited there.
- For a note, the graph sends the id as the notes' service will get it (`noteOf` in `src/trail.js`), beside the log's shortened list. While the sign-in
  can't answer, no note is changed.
- A Work chat's Auto allow shows what the board's level says, where there is one, and switches nothing there. The line under what waits goes by it too.
- Under Look and Suggest new code waits also with “Use new card versions at once” on (`codeWaits`), an agent's and a Work chat's.
- A board's pin is in the owner's bar and not on the board, so Suggest lets an agent set it when asked, and Look doesn't.
- Pause, disconnect and Stop everything take away what a line allows beyond "not set" or its group. What it forbids stays.
- What it can't promise: one agent can tell another what it read, or ask it to act. An agent that sees a board can build one like it. New code that
  waited on a card before a level was lowered goes on waiting for Fran. Seeing a board can't be forbidden yet, so that isn't offered.
- In the trail: `board-users`, with the board, whose line, what it was and what it is.

**All boards** is a line like the others, kept with `*` for its board (`src/agents/board-rules.js` has what a line is, `board-users.js` which one counts).

- It counts where a board has no line, before "Ask before AIs change my boards" and Auto allow. Nobody has one until Fran sets it, so nothing changes by itself. While there is one for My agents,
  Connected AIs shows a sentence in place of those boxes.
- One agent's own line for all boards also tightens where a board only has the group's, and never loosens there. An AI connected after the group's line was set starts at asking.
- Steps on no board go by it: other apps' tools, connected apps, computers.

**What a step can lead to** is the other half of each line (`leads`, below in "What a step may lead to"). A level brings its own kinds.

- No refuses and names the kind alone. Asks waits as a suggestion where it's a change to a board, and else puts a question in the agent's row for that very call (`src/agents/step-leads.js`), good
  for five minutes and once. What can't show what goes in is refused.
- It's looked at as a call begins, right before it acts, and when a yes comes back. Lowering a line ends what waits there.
- A line from before has no kinds and says "Not set" for them, with a button to take its level's.

In the tab each user has one line with their level, or whose level counts for them, and each thing there is to allow has one line that is the choice itself. The i
beside "What it can lead to" puts a sentence under each. The window is 27rem high for all its tabs, and its title says "All boards" when that's what is being set.

**Read the chat**, a switch under those of one AI (`src/agents/chat-readers.js`): that AI may read what the owner typed in this board's own Work chat,
through `card_chat` with `since`, and then with `board`. It was made for a daily look at where Hetu fell short.

- It's off until the owner turns it on, with a check for that board and that AI. The connection is shared by every chat of its account, so it can't be
  meant for one of them, and the switch says so. That's why it gives so little: what the owner typed there, and that a card broke, in Hetu's own words.
  Never the error, which a card's code writes, nor an AI's words, a file or its name, a wish's id, or a message that was handed on from another chat,
  which may be closed (`typed` in `src/agents/talks-since.js`).
- It only reads. Nothing is marked as read, and `card_chat_add`, `wish_take` and `pending_messages` still know nothing of these chats. Nor does
  `/mcp/answers`, or anyone else's AI.
- It ends with a pause, a disconnection, Stop everything, and right as the board is closed to agents (`desk.onShut`) or goes, and isn't back after. A
  copy starts without it.
- The chat says over its field who can read it (`talk-reads.js`), with a button to the switch. It's in the list below, with Take back.
- In the trail: `chat-reader`, on and off, and each reading with the board and how many messages, without words.

**What people may do on one board** (`src/agents/board-people.js`; `board-people.js` here has their part of the tab, and `levelPicker` for a row in Share live).
It counts while a board is shared live to work on together, and shows once sharing live is set up. A line is Look or Edit, or Custom: a no or yes for
controls, notes, changing and adding. Nothing of a person's waits for an Apply yet, so there's no Suggest.

- A person's own line counts first, then "People I invited", for whom the owner let in themselves, then "Visitors". Without a line they only look.
- The gate for a friend's steps asks `ofPerson(email, board, { address })` before each one. A level says whether; what such a step may be is the gate's to
  say, so no level lets anybody run an AI, use a key, read code or close the owner's cards. Without a proven address the answer is always no.
- Allowing more needs a fresh check each time, also a yes that a group has already, since an own line outlasts the group's. `stamp` goes into the check
  that starts a show, so that it counts for the levels its window showed.
- Someone without an account has their line in memory only, until `ended` or for a day, and their address isn't in the trail.
- `onLower` tells who holds something for a person that they may do less. Being cut off drops their lines, and an invitation later starts without one.
  Stop everything takes away all that allows more than looking. Each line that does is in the list below, with Take back.
- `ai` in a person's own line is for an AI they connect themselves: no, looks or suggests. Its row stays hidden (`THEIR_AI.on`) until one can reach a board.
- Lending a computer isn't a level: it's for a person and a computer, not for a board (Settings).
- In the trail: `board-people`.

## What's allowed

Everything they allowed that still counts stands in one list, folded at the end of the list of connected AIs, each with Take back (`src/agents/allowed.js`, `desk/agents/allowed.js`).

- Nothing is kept for it. `KINDS` has each kind of yes: `rows` reads it from its own store by the function that decides at a use, and `end` ends it by the function that ends it anywhere else.
  A new kind of yes gets an entry there, and a yes in `test/agents/allowed.test.js`, which goes through them all.
- Connected apps have five: YOLO mode, an app that goes ahead without asking, each session, who may change things in an app and who may use it. Another process has them, so `rows` may answer with a promise.
- Take back names one yes by kind, id and stamp, so it never ends another that took its place. Then the list is read anew, and the answer says whether it's gone. What had begun by it says so until it's over: a clip, or a use of a card.
- What only a browser has (`desk/custom/allowed-here.js`) is added by the page: versions of a card's code that open there, and notes a card may tick. Other browsers have their own.
- It doesn't say it's everything. A store that couldn't be read is said, and so is what isn't on it: connections, computers, mods, Gmail, lamps, webhook addresses, websites, components, what a Connected AIs card sets off, and an AI called to a card.
- No key or part of one, address with a token, or stamp of code is in it. Neither looking nor taking back wants a fresh check, and no tool reaches it.

## What something may do, in symbols

`desk/agents/risks.js` is the one list: nine kinds, hardest to take back first (deletes, money, access, sends, devices, computer, personal, internet, changes), each with its
icon, colour, word and sentence, and `unknown`, which counts as all. To change a name, an icon or a colour, change it there and nowhere else. Below them, `BY_KIND` says for every kind of card
what it does itself, what happens when something goes into it (`takes`), whether it holds what's theirs, or why it has none. A new kind of card needs an entry: until then it's `unknown`, and
`test/agents/risks.test.js` fails.

- Hetu works them out from the card and every cord away from it. A maker's words can add a kind and never take one away, and the reason shown is always Hetu's sentence.
- They tell, and never let anything through. **No refusal, limit or question may go by this list**, but for one that only takes away (the next part); the others have rules of their own
  (`app-gate.js`, `uses.js`). So a mistake here opens nothing. What it
  does do is ask again: a yes is for the kinds that were shown, and if there are more by the time it's pressed or runs, the question comes back (`risksOf.grew`).
- `desk/cards/risk-marks.js` draws them: after a card's name (three, then a number; only what the card does itself; a press opens the list with its cords), in the bar with Start, in a
  question about a use of a card or an app, and on an app's tools in Settings. Each has a colour of the set in `desk/cards/dress.js`, never alone: a symbol always goes with it, and wherever something is asked each has its word.
- With none on a bar there's no symbol. In a question it says that Hetu found none of them. Nothing ever says that a card is safe.
- What's worse together has a sentence of its own (`mixOf`): it gets what's theirs and can send it out, and worst, it also reads strangers' words.
- An agent gets the same as `risks` in `board_get`, `card_tools` and `app_tools` (`src/agents/risks.js`, `app-risks.js`). Of a card on a private place it hears the kind, and not which card it is.

## What a step may lead to

The other half of a user's level: eight of the kinds above, each No, Asks or Yes (`desk/agents/level-kinds.js`, for the window and the server). `src/agents/step-kinds.js` says which kinds a
step has, and `step-leads.js` holds it against the lines of `board-users.js`.

- **A kind only takes away.** `heldBy` answers no, ask or nothing, never yes, and `withHeld` keeps the stricter. `test/agents/step-kinds.test.js` goes through every tool, card, level and line.
- Deletes, Money, Access and Sends can be No or Asks. Devices is always No. A line from before has no kinds, and a kind it lacks is "as before", not Yes.
- Using a card counts with all its cords lead to. A cord plugged in, a setting, new code and new words in a note count as the cards they set off right then and all that follows. A card that waits
  for Start isn't set off, since Start asks with its own symbols, but only while a person has to press it. When a timer, an arrival, a webhook, Speech or an object in video that's on leads to its
  chain, or a trigger from a custom card does, it counts with all that follows. The boards are looked at as they'd be after the step, so a timer that the step itself switches on or adds counts too.
- What isn't known goes by the strictest of the seven that can be set, so it asks under Edit (Devices is always No, and a step known to reach one stays No): a tool without an entry (the test fails for it), an app's tool Hetu can't place, a card it doesn't know, a site list it can't read.
- Whoever asks gives the step with what it was asked for: a call with only a use's id just hears how it went, so it has no kinds. Ask when the call begins, right before it acts, and when a yes comes back.
- An agent hears which kind stopped it (`saysNo`) and nothing else of the line. No tool reads or sets one.

## Asking for a yes

One life for a question and its yes, whatever it's about (`src/agents/asks.js`). A kind gives its words and its numbers; access (below) is the first, and a change to what feeds a Live card the second (`src/agents/live-asks.js`, two kinds: words want a press, cords and settings the fresh check).

- A kind states everything in `KINDS_NEED`, or the server doesn't start: `words` (Hetu's sentence, what follows, and a stamp of all it's about, worked out anew each time), how long a question waits, a yes counts
  and a no holds, how many may wait and be asked in an hour, and what signing out does. Without `check` a yes wants a fresh check (step `ask`, bound to that question).
- A yes is for that kind, connection, thing and stamp, once. Either the agent makes the same call again and the file that does it calls `use()` in the savepoint of the save, or the kind has `act()`: that starts with the
  yes, which is used up by it, may take up to a minute, gets a signal to stop, and what came of it goes once to the connection that asked (`result()`).
- `atOnce` is for a yes that is itself the change and is done in a moment, like room on a full board. When it fails, the question still waits.
- `input: true` is for what would be sent or set. The page shows every field whole, with what can't be seen written out, and with `was` also what it is today. It's part of what the yes is for, kept in memory only
  and never in the trail. Such a kind says with `same` what a no is for, and with `longest` how many characters it may have, 24,000 at most: more is refused, never cut.
- When Hetu is restarted while an `act()` runs, the AI hears that it may have been done.
- 10 questions wait in all and 3 for one AI, besides each kind's own limits. A full list refuses the next.
- Each kind has a table of its own. Letting someone in, sent boards, more a day, uses of cards, tours and connected apps still have questions of their own.
- A pause or a disconnect ends all an AI asked, was allowed and has under way, by one list (`src/agents/endings.js`). Each of them ends even if another fails.
- A new kind is tried in `test/agents/asks.test.js`, which refuses one it doesn't know.

## Telling them on their computer

The Hetu app can show a notification when something needs their yes, when something long is over, and when a message got its answer (`src/agents/pings.js`; the client's side is
"News" in `client/CONTRACT.md`). Each kind is switched on at the computer.

- A question is told about once, 4 seconds after it began to wait, and only if no page of theirs was open just before. More of them come at most once in ten minutes, together, whatever became of the last one, since a question can also end without them. Their own yes or no on the desk (`ANSWERS` in `src/routes/api.js`) ends the ten minutes, so a new way to answer goes on that list.
- The rest is told unless its board is in view. The desk says which board that is in a header (`X-Hetu-Board`), never in the address, since addresses are logged. It's forgotten after a minute.
- Only names go out, and only of cards agents may read. A question's own words, a prompt and an answer never do.
- A new kind of question is told about once `waiting()` in `src/server.js` lists it. A press only brings them to the card, and its buttons rest for a moment first (`cameIntoView` in `desk/shared/late.js`).

## When an agent asks for access

Some of what only they do, they can allow an agent once (`src/agents/access.js`). The refusal then ends with an id, the agent calls `access_ask` with it and says why, and a question waits
in that AI's row: Allow once, or No. The words are Hetu's, from the cards it looked up; the agent's reason stands under them in quotation marks.

- What can be asked: an empty Desk event, Desk action or Lights card; taking a built-in card off (they can bring it back); moving cards to another board, one yes for all that go; one cord into a control; one cord from a Records, File or item card.
- The cords only when every card after them keeps what it gets here (`STAYS`, a fixed list). A custom card that names a site, an AI card, a sender, a note, a tool of an AI, a lamp or a sensitive card
  anywhere behind it means there's no asking: they plug that in themselves. The question says who wrote a custom card's code.
- It holds afterwards too. A card that got their things by such a yes, and every card after it, is remembered (`BY_YES` in `src/cards/private.js`), also once the cord is out. An agent can't plug
  it on to anything that isn't in `STAYS`, and gets no id for it. Cards they plugged in alone go on as before, so an agent can still add to an app of theirs.
- A yes is for that connection, that call and an hour, and is used up in the savepoint of the save. It stands for the cards, their code and prompts, and every cord joined to them: any change ends it, and the question too.
- One question for each AI, 3 for all, 10 an hour. A no lasts an hour for that same thing, whoever asks. A question goes after a day, and with its AI.
- What stays theirs alone: keys, tools, sites, running code, Start, people's feedback, guests and what came to a webhook, real lamps, sensitive cards, shut boards, and limits that protect the server.
- Changes to what leads to a Live card go by the same tool, with numbers of their own (`desk/boards/keeping.md`, "Sensitive cards").
- Room on a full board (`grow`) is asked for the same way, but their yes makes it at once and it stays, so there's nothing left to use up. Any card may then go on.
- In the trail: `access-asked`, `access-allowed`, `access-refused`, `access-used`, and `access-ended` when they take one back.
- Only for their own connections. Someone else's AI (`src/agents/own.js`) is refused as before.

## When an agent uses a connected app

Hetu can sign in to an app elsewhere (Notion, Todoist, Gmail, or any MCP server on the internet) and let agents look things up and change them there, with
`app_tools` and `app_use`. The agent never sees the sign-in. Only the owner has this.

- **Fran's side** is Connected apps, a window from Settings (`desk/settings/linked.js`, `src/agents/app-links.js`): connect an app, let agents in one
  by one, let an agent change things there too, and switch on its tools. Everything is off at first. Connecting, letting in and letting change each need a
  fresh check. A sign-in or key is sealed (`src/agents/app-store.js`) and never leaves the server but to its app. Disconnecting ends it at the app where the
  app can do that, and deletes it here. An app nobody used for 30 days is disconnected.
- **A process of its own** holds the sign-ins, the table, the gate, the sessions and the list of changes (`src/agents/app-apart.js`; on the server
  `app-apart-server.js`, the service `apps` in `compose.yaml`). The desk's service asks it for each step over a socket file (`app-far.js`, `apps.js`), and
  shows Fran the questions. A step that lets something in comes back as `wants`: the trail gets it first, and only then is it done. Without `APPS_SOCKET`
  (staging, your computer, tests) both run as one. Someone inside the desk's service could still use a sign-in, but not take it away.
- **What goes through** is decided in one place, `src/agents/app-gate.js`. A tool looks, changes or weighs more. For an app Hetu knows
  (`src/agents/app-checked.js`) only the tools and fields in that table go through. For any other, a tool is what the app says of it, or more when its name says so.
- **When Fran is asked** (`desk/agents/app-asks.js`): before the first change, seeing everything that would be sent. The yes is for that one use or for a session
  (`src/agents/app-sessions.js`): all of the agent's chats, until 30 minutes after the last change and 8 hours at most, for all changes in an app Hetu knows
  and for that one tool in any other. What deletes for good, shares or invites, pays or sends to other people asks each time. In
  Notion (`src/agents/app-notion.js`) that's naming a person and anything loaded from outside Notion, such as a picture; a tag for a page that wasn't there before counts too, as it may move one. An edit is judged by the page it makes, so the page is read first and changes in one app go one at a time. A looking tool of an app Hetu doesn't know asks
  too, unless nothing can be written into it and Fran let it go.
- **Allow all** switches on the tools that are listed as off, by the stamps the page shows, all or none. It says first how many look and how many change things, and can take only
  those that look. One the app changed, and one it adds later, stay off. It lets no agent in, and what asks still asks. "Turn all off" needs no yes.
- **Going ahead without asking** is a switch for one app (`skips` in `src/agents/app-store.js`), off at first, with a fresh check. It stands in for the yes for a session, for every
  agent let in there, until it's switched off: also by "stop everything", signing out, and a new sign-in to the app. It stays over a restart. When everything was last stopped is kept on the
  desk's side (`desk_app_stops`, `src/agents/apps.js`) and goes with every step, so a switch from before then doesn't count even if the apps' process was away. What asks each time still
  does, and so do more than 60 changes an hour (in an app Hetu doesn't know, 60 uses, looking too) and the day after the agent read in another app where strangers write. The rest of Hetu holds that agent as after any reading.
- **YOLO mode** (Settings, Developer) skips the question for changes, for 8 hours, and not for what asks each time. After reading in an app where strangers
  write, sessions in other apps end, and YOLO asks for a day. A web page read in a Browser card does that for every app. A restart, "stop everything", pausing the agent and signing out end them all.
- **What was changed** stands in the agent's row for a day (`app-sessions.js` here, `src/agents/app-changes.js`), sealed, at most 2,000 characters a field. No
  agent reads it, and it isn't in the trail. At most 60 changes an hour, and 10 a minute, for each agent. A change whose answer was lost is never tried again.
- **How Hetu reaches an app** is `src/agents/app-net.js`: https on the usual port, never an address inside or Hetu's own, no redirects, and caps on how much and how
  long. Signing in (`src/agents/app-signin.js`) is OAuth with PKCE, and the desk shows the app's address and the sign-in's before going there. It asks for
  reading only where the app has that, and changes then need a new sign-in.
- **After an agent read from an app**, or a page in a Browser card (`src/agents/page-reads.js`), for 24 hours (`src/agents/app-after.js`), what it writes on boards and in notes counts as outside text, a trusted agent's code waits for a press again,
  and what leaves Hetu asks first: a clip, a job on a computer, a whole board. Sharing an inventory or inviting someone is refused. This holds for what
  goes through Hetu, not for an agent's own tools elsewhere.
- **A page on a card** (App page, `desk/cards/app-page.js`; `src/agents/app-cards.js` and `app-pages.js`) is Fran's own reading, not an agent's: only
  Fran chooses the page, and only the search and the one page in the table `READS` are asked for, through the same gate and by none of the agents' switches. The
  board says only that the card is there. Which page it is and its text are kept sealed beside the sign-ins, read again at most once a minute while the
  card is looked at, and go with the last card that shows it or with the app. Its text counts as outside text in whatever its cord reaches, and isn't in a board
  file, a website or what a friend sees. A card's reading keeps the app connected, but an agent that hasn't used it for 30 days has to be let in again. `app-page-text.js` turns Notion's tags into Markdown, loading nothing. For now it's pages only: no databases, and nothing is written back.
- **The trail** says which app, tool and agent, what let it through, how it went and how much came back, never the words.

- **Gmail** goes through Google's own MCP server, at its address without the tools that send. Google takes only programs made by hand, so Fran makes one
  there once (Personal mode: their account alone, and no end after 7 days) and pastes the ID and secret in Connected apps (`desk/settings/linked-hand.js`),
  which keeps them sealed with the sign-ins. Only apps in the table may use them (`src/agents/app-google.js`). The sign-in is for reading, or with a second
  one for new drafts too, and can't send; one that allows anything else than what was asked for is ended. Changing a draft, labels and the bin are left out.
  Of an answer only named fields go on, and a mail that looks like a sign-in code, a password or a warning about an account is held back
  (`src/agents/app-mail.js`). That's a list of words, so it can miss one. Mail is strangers' words, so reading it ends the agent's sessions in other apps.

An app gets into the table only after someone read what its tools take. Tests use a pretend app (`test/agents/pretend-app.js`), never a real account.

## Who's here

Icons as in a document that several people have open (`desk/agents/who.js`): round with a letter for the person, round and violet for each connected
AI, one square and green for all of their computers that are connected. They're at the top right, on the card each works on, and on the tab of the
board an AI is at. They come over the same line as the live view above, so only to whoever the connections and computers belong to.

- A dot means at work, gold that it waits for a yes, a line through it paused, faded that it's on no card here. A press says what it's doing,
  goes to its card, and has the switch that pauses an AI. An AI keeps its place in the row while it's there; past four (two on a phone, where the
  person's own icon is left out) the rest are behind a number, and one that waits or works is never among those.
- On a phone the board's button has all the room that's left in the bar, and never less than its icon and arrow, so its name can be read. Icons of
  who's here that don't fit beside it go out of sight, the computers first; Connected AIs in the Hetu menu lists every AI, with the switch that
  pauses it. The tokens and the shield are in the Hetu menu there (`renderMenu` in
  `desk/desk.js`); the count comes back to the bar, gold, once the runs are used up.
- On the tabs, up to two AIs stand at a board, or one and a number. A folded group shows those at any of its boards. Each mark has a place of its
  own: in the narrow side bar a dot (orange for a new board, gold for a yes it waits for) is at the left of the icon and the AIs at its right.
- An AI is at the board or card its last tool call named (`src/agents/place.js`), for five minutes. That's ids only, kept in memory. It goes by
  the names of the arguments and what came back, for every tool alike, so a new tool needs nothing of its own, and
  `test/agents/place.test.js` fails for one it can't place. It's told as the call begins and again with its answer, a refusal too. A card
  that's on several boards counts on the one in front of the person. A call to the notes or the garden counts at the card that shows that
  note or thought. Tools that are about no board (`access_ask`, the feedback) count nowhere. The board that decides which agent actions need asking is never told as a place while it's locked.
- An icon stands for a connection. Two chats over the same one look the same to Hetu.
- Which card a computer answers is known from the job (`present` in `src/system/clients.js`). The computer itself isn't told the card.
- The computers are one icon (`desk/agents/devices.js`), with their number once there are two. Resting the mouse on it opens a list: each one's name
  and what it's doing. It goes when the mouse leaves; a press on the icon or in the list keeps it, and a finger or the keyboard opens it with a
  press. It has a dot while any of them works, and a line through it when all are away. With only one computer its work opens instead of a list.
- Choosing a computer there shows its work (`desk/agents/work.js`, from `src/system/workload.js`): the job it's on and for how long, those in line behind it,
  how the last five went, and the last 24 hours in numbers. A computer does one job at a time in the order they came, so Hetu knows
  which one is under way without being told. What it holds open, like a browser, stands in no line.
- A job there also has `got`, once the computer has it, and `begun`, once its model gives a first piece. The desk is told of both at once, for the tag
  over the card (`desk/agents/stage.js`; what it says is in `desk/boards/running.md`).
  - Cards that are due but not handed over yet are listed too (`pending` in `src/agents/ai.js`): at most three of a board run at once, and
    cards wait for a computer that's off. One that's off counts and is listed as long as something waits for it.
  - A wait is the middle of how long the model's last nine took there, added up for those ahead. With fewer than three known, or
    once the job under way takes longer than usual, no time is given. A waiting card says its place in its own status.
  - A job can be stopped, or taken out of the line, which costs nothing. The list is in memory and a restart forgets it. Only those
    nine durations per model are kept (`desk_computer_pace`), without a card or a date: the log of who asked what is the trail.
- A name the person didn't give is the program's own word, so it's in quotes and keeps no quote mark of its own (`namesOf` in `src/agents/live.js`): a
  lookalike of Hetu's name reads as something a program says. One that begins with Hetu, 河图 or Fran, or is You, shows as "AI". The names the
  person gave are handed out first, so that no program can take one.
- While an AI is on the board in view, a violet line goes round it with the AI's name at the top (`desk/boards/rim.js`): thin while it only looks, thicker and
  with a glow while it changes something, and for 15 seconds after, so that short calls don't make it blink. It goes by the same news as the icons,
  so it leaves five minutes after the AI's last call there (`until`), or with a pause. Claude Code on the person's own computer counts while it works on a card here. A call that changes something elsewhere, such as
  a task, counts too while the AI is here.
  - The person's own other pages and computers don't count, nor does a model there that answers a card. Once boards can be shared, the people on one go into `guestsOn`.
  - It goes round what shows of the board: beside the board's chat or X-ray it ends where the panel begins, at any width of it, over the words of a tour, and
    above the panel on a phone. On a narrow board the name stands between the buttons and the icons, and leaves when there's no room for it.
  - It lies over the cards and what a mod draws and under Hetu's bars, takes no press, and moves nothing. On a phone and over a card that fills
    the board only the line shows. It's away while an agent guides the view, which has a frame of its own, and beside other boards.
  - "Line when an AI is here" in Settings turns it off for the person (`board_edge` in `desk_settings`).
- The bar under the icons (`desk/agents/doing-bar.js`) says what runs on the board in view, and what each agent there has to do: filled dots for what's done, a ring for what it's at,
  grey for what's to come. A task with a card goes to that card. It folds to one line, the task under way and how many are done, and that's kept on the device. With a finger
  or little room it starts folded. On a phone it's at the bottom, beside the + button.
  - Dragged by its head, or moved with the arrow keys there, it goes anywhere on the board and is drawn into place as the performance readout is (`desk/shared/floats.js`, in `boards/running.md`), which makes way for it.
    Its place is kept on the device and wins over the ones its styles have for it, until it's put back in its corner. Its head stays where it is as the bar opens.
  - The tasks are the first of these that there is (`src/agents/doing.js`): the agent's own list, sent whole with `board_working`; the steps of the wish it took, while “How agents work” is on; the
    cards it has marked; its last calls. Claude Code in a Work chat has its last steps, by its card. One list for a connection and a board, so two chats of one app on one board share it.
  - An agent hears that it can send one from `start_here`, with each `board_get` of a board it has no plan for, and every ten minutes as it changes one. All chats of an app are one
    connection, so once wouldn't reach them all. Some apps keep the tools they read once: there `card_working` takes the same `tasks`, with a board or a card of it as `card` (`sent`). Last calls stand
    under “Last steps”, so they don't look like a plan. Nothing depends on a list: it's the agent's own word, allows and starts nothing, and no other agent is told of it.
    The words go through the same sieve as a mark's, stand under the agent's name as text, and never in one list with Hetu's own.
  - An agent goes from it once it's quiet: 20 seconds after its last call when its list is all done, and 2 minutes when it sent none. The line round the board stays longer. A list with something
    left stays 15 minutes, since writing a long card takes minutes. It's away for a pause and while everything is stopped. In memory only.
  - It fades in and out at half the usual pace, and so does each change in it, a row that comes or goes and the folding too (`fadeOver` in `desk/shared/fading.js`): only opacity moves, so it stays
    smooth over a busy board, and nothing slides.
  - Cards that run are in it too, whoever started them (`desk/agents/jobs.js`): AI cards, pictures, clips, Blender renders, repos being read, and what waits in line, for a computer or for a yes.
    A chain is one part, in its order, with what's done; a loop says its round. A row has who does the work, for how long, and Stop where `/desk/api/ai/stop` reaches it. What's over within
    0.7 seconds never shows, and what's done stays for 5. The page works it out from what the cards say (`desk/boards/busy.js`) and why they wait (`due.js`), so nothing more is asked of the server.
  - What has no end (timers, webcams, lights) is one line at the foot, "Stays on", and doesn't bring the bar up. Waves, notes and custom cards aren't named: they're always alive.
  - With something to stop, the bar has "Stop all" and the pill in the top bar goes. It needs the news of connected AIs (`S.ais`), so on an open board or for a guest there's only the pill.
- Other pages the person has open are named by their kind ("iPhone"). Boards belong to one person, so nobody else can be shown yet.
