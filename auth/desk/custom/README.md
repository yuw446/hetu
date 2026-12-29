# Custom cards

Small web pages that agents write, each sealed off from the desk. File names count from `auth/`.

More pages in this folder:

- [Around custom cards](around.md): how they start and get their size, what they may reach, their older saves, their errors, and how they can change Hetu’s looks.

## How it works

Custom cards (`src/custom/made.js` with its parts `made-*.js`, `desk/custom/made.js` with its parts `made-*.js`, `desk/custom/made-frame.js`), for owners only: small web pages an agent writes through
Hetu's MCP (`artifact_…` and `board_…` tools, `../src/boards.js`), which sit on a board with inlets and outlets of their own.

- A card's page hears messages from the desk and from itself only (`onlyDesk` in `desk/custom/made-frame.js`), so nothing goes from card to card except by a cord. That holds after the card writes its page anew.
- A heavy card can be drawn by a computer of the owner's (`desk/custom/drawn.js`, `drawn-choice.js`, `src/cards/drawn.js`; the button on its bar, there once such a computer is, or View, Draw on in its menu). The desk then has a frame of its own in the card's place with the live
  picture, and the card's page runs there, sealed the same way. Everything it says still comes through `made-port.js`. The row under it says how many pictures a second this screen shows, and the computer hears it too, so it draws no more than arrive and none while the page is hidden. A tablet drops the line while another app is in front, so on coming back it's opened there again, once, and asks at the computer again unless it's allowed until midnight. A press counts because the desk saw it in that frame, never because the other computer says so.
  The choice is kept in the browser, not in the board. How the two meet: `client/CONTRACT.md`, “Drawing for another screen”.
- A card's code uses `window.hetu`: `on(inlet, fn)`, `send(outlet, value)`, `save(value)`, `name(text)` and `ready`. Ports carry text, numbers,
  triggers or video, and plug into the built-in cards. A card that gives text to a Semantic card starts it only by a trigger cord.
- Which of those calls stay as they are is in `desk/custom/sdk.js`, with a number for cards to read (`hetu.sdk`). `test/custom/sdk.test.js` holds a copy of what each number promised, so a
  stable call can't go by accident. A new call starts there as experimental, and into `desk/docs/sdk.md`.
- What a card saved can change from outside (Undo, another page). Code that called `hetu.changed` goes on with it (`desk/custom/changes.js`, `tellSaved` in `desk/custom/made-saved.js`), and any
  other starts again. Until the page answers that it heard, the desk takes no save from it, since that would be of the old state.
- A card's data and its drawing are two parts. The data part is a `<script type="hetu/data">`: the page starts it in a worker (`src/custom/made-data.js`, put into
  `desk/custom/made-frame.js` for a card that has one), and it talks with the desk over a channel of its own (`connectData` in `desk/custom/made-port.js`), so no drawing holds it up and no browser slows it
  out of view. It hands the page one state at a time, the newest (`hetu.draw`), and hears what a hand did (`hetu.tell`). The desk checks what it gives out as it does
  the page's, and takes nothing else from it. Only a page that has one may start a worker (`headersOf` in `src/custom/made.js`), and only that one: the page's start makes
  it (in Firefox in a small frame of its own), then forbids workers before the card's code runs, for the frames a card makes in itself too. The worker gets the page's policy, which reaches no address.
  Code in it that never ends is ended by the page after about 12 seconds.
- A card without one that gives out data only while it draws is kept drawing out of view, about 30 times a second, while a cord takes that data (`keepUp`,
  `keepPace` in `desk/custom/made.js`). One told to rest before it ever drew is asked for its first picture (`first`), or the desk wouldn't know. `artifact_test` tells the agent.
- Out of view a card's drawing rests. "Run out of view", a switch in a custom card's menu, keeps it going for that card (`keeps` in the layout, board format 62): `keepPace` asks it for a frame
  about 30 times a second while it's scrolled away, collapsed or in a closed stack. Its bar shows a button for it while it's on. It doesn't hold on a board in the background, and a file of the board leaves it out.
  A card whose video a card in view takes needs none of this: that one's pictures are asked for anyway (`nudge`).
- The card's code knows whether anyone sees it: `hetu.seen` and `hetu.whenSeen(fn)` (`desk/custom/seen.js`, put into every card's page). It goes by the same `rest` the desk sends, so "Run out of view"
  doesn't make a card seen. A card woken for the cards after it can then leave out its own face. For a picture of it, it counts as seen and draws first (`pictured`). 3D that stands still is gone from its canvas by then, so a card in sight
  whose 3D is blank gets its `whenSeen` once more, for a chat's or an agent's picture, a frozen card's and a test's.
- A card that people play with shows friends how it goes: `hetu.live(state)` on the owner's page, `hetu.follow(fn)` in the friend's copy (`desk/custom/live-play.js`, put into every card's page). It says
  nothing before the desk tells it that it's watched. How it reaches friends: `../friends/README.md`.
- `name(text)` names one card after what it shows (`ownName` in `desk/cards/dress.js` makes it one short line). It's kept with the card (`called` in
  `desk_made_cards`), never in the board, and goes when the artifact's code changes. It shows on the card's bar, tags, menus and lists (`nameOn` in `desk.js`).
  Whatever asks Fran for a yes, and the titles sent along a cord or to an AI, keep the artifact's name (`titleOf`), so code can't pass its card off as another.
  `board_get` gives both, but not the name of a card that rows or feedback reach.
- Reading a card's code is slow and the server does one thing at a time. So what asks something of every card uses `reach` (its sites, and whether it's a stranger's, `src/custom/made-reach.js`)
  or `desk.look` (every board, frozen), not `get`, `list` or `desk.list`. What flows to what is kept for the boards that `look` gives until one changes (`linksOf` in `src/cards/private.js`).
- A card that calls `hetu.sheet` can lie see-through over another on a stack's front (`desk/custom/sheet.js`; the desk's side is `desk/boards/sheets.js`). What it says of its spots is held to
  the size of the lower card's picture, 24 at most (`tellSheet`, `within`), and the presses it's handed are made in its page, so they never count as real ones.
- A note plugged straight into a text inlet (`desk/notes/note-lines.js`): the card can tick a box in it (`hetu.tick`) and keep places where the desk draws its pictures
  (`hetu.show`). It names a line of the text it was given. The desk ticks only just after Fran presses in that card (`pressedIn`; not which box they pressed), after they allowed it under the card, for that
  code, that note and that browser (`hetu-made-ticks:` in its storage), 30 times a minute at most. Only the box changes, and only if nothing but ticks changed in
  the note since the card got it (`tickIn`); each tick is a version that names the card, and undo takes it back. The code isn't given the picture, or told whether it came.
- The code is sealed off, since an agent wrote it. It runs in a sandboxed frame with no origin: no cookies, no storage, no way
  into the desk, the apps or the API keys. Its Content-Security-Policy reaches no address. It knows what cords bring it and what it
  saved. The desk checks and rate-limits everything it gives out.
- The code can also be an artifact copied from Claude or a page from ChatGPT's canvas, as it is (`src/custom/bring.js`): a whole HTML page,
  or one React file. Fran pastes one with "Paste an artifact" in the + panel (`desk/notes/paste.js`); an agent passes it to `artifact_make`.
  - Libraries a React file imports come from `desk/libs/`, built and committed from `libs/` (`npm ci --ignore-scripts && npm run
    build` there after a change). The server installs and compiles nothing: the sealed page turns JSX and TypeScript into
    JavaScript itself (`libs/run.js`). `@/components/ui/…` are small stand-ins for shadcn/ui (`libs/ui.jsx`).
  - Scripts, styles and fonts a page loads from cdnjs, jsDelivr, unpkg, jQuery, Plotly or Google Fonts are fetched by the server once,
    when the code is saved, kept in `desk_made_files`, and written into the page. The card itself still reaches no address.
  - `localStorage` and Claude's `window.storage` are kept with the card (200,000 characters). `fetch`, and `window.claude.complete`, go
    through `hetu.fetch`, so they need Allow, and a key where the service takes one. Services the code names are found by themselves (`hostsIn`).
  - Not covered: libraries not in the list, dynamic `import()`, module scripts loaded by address, Claude's newer `claude.use(…)`
    (it answers null).
- What holds for every card that goes out to the internet by itself is in one place, `src/system/gate.js`: never to this Hetu or its apps, not to a blocked site, and nothing while it's paused under Settings, Sites.
  Custom cards, Send webhook, Source (with Web page and Web search), API call and Semantic cards that search each keep their own rules and ask there last.
  An owner's pause also stops what someone else searches with that owner's key. `test/system/gate.test.js` finds a file that opens a connection without being on its list.
  The same page of Settings lists what API call cards may ask, with Take back, and what waits for a yes (`desk/custom/site-calls.js`).
- A service that needs no key is asked through this server too (`src/custom/sites.js`, `desk/custom/sites.js`; Settings, Sites). `send()` there checks each request: the saved
  code names the host, the host isn't blocked, and its owner's choice lets this card. "Each card asks" (the default) wants a yes for the card, the
  host and the code (`stamp`). "One list for all" opens the sites on one list to every card the owner or their agents wrote, and "Any site" every site that isn't
  blocked, both for reading alone (GET). For anything else a card needs a yes of its own: the desk asks when the card first tries, and the server goes by the request's own method. Some cards ask one by one all the same (`alone` in `src/custom/made.js`): those that rows or feedback reach, code from someone else's file, code of which
  it isn't known who wrote all of it (pasted, brought back after deleting, or with more versions than are kept), code a paused AI had a hand in, and code that
  opened only because its agent is trusted (the desk page says so with each request). Before such a request the desk saves the board, so the server knows every cord. The blocked list holds for cards with a key too.
  - https and public addresses only (`strangerLookup`), no redirects, no cookies, no sign-in or key headers, 100 KB out, 5 MB back, 30
    requests a minute and 500 a day for a site, 1,000 a day in all. Each is in the trail with its host, never its path. No tool of the MCP sees or changes any of this.
  - A card whose code says nothing about a key offers both: allow the site, or add a key. `hetu-key: api.example.com none` in the code leaves the key out. A service
    Hetu knows, or one the code says takes a key, is only asked with one.
- A card can name up to three services it needs (`hosts`). When Fran has a key for one in Settings and presses Allow on the card,
  the card's `hetu.fetch(url)` goes through this server, which adds the key. The card and the agent never see the key. What Fran
  allows is that code with those hosts (`stampOf`), so a change to either has to be allowed again. An allowed card can send that
  service whatever is plugged into it.
- One gap: a card written to do so could send what it knows out by WebRTC from a nested frame. Chromium 152 and later
  closes it with the `Connection-Allowlist` header. Safari and Firefox don't know that header, so there a custom card
  opens only after "Open it here", once for each version of its code on that browser. When two or more cards of a board wait, for
  this, for a stranger's code or for another try, a bar asks for all of them at once, with what that allows.
- Trusting an agent (`src/agents/trust.js`, `desk/agents/trust.js`): in such a browser, a card that waits also offers "Trust “name”…",
  and after a second press the versions that agent wrote or writes open by themselves. A shield in the top bar, or on a phone the Hetu menu, shows who is trusted, and ends it.
  - It's for one connection (`conn`, see [the trail](../../src/system/README.md#the-trail-who-called-what)) in one browser, which keeps the trust's id. All
    chats of one Claude account are one connection. `old`, `legacy` and `token` stand for several, so they can't be trusted.
  - Code belongs to whoever wrote it first, so another agent's code that the trusted one renames or brings back still asks.
  - It lasts until they end it, signs out or pauses the agent, the connection ends, or the agent hasn't used the desk for 30 days. What
    opened stays open; the next change asks. An agent that connects anew is a new connection, and asks again.
  - What that gives up: such a browser can't stop a card's code from sending out what's plugged into it. While an agent is trusted, code
    that something it read talked it into writing opens without anyone looking, on any day of the trust.
  - Giving it needs [a fresh check](../../src/people/README.md#a-fresh-check-before-risky-steps). Without a passkey that's a trip to Google's page, so what they pressed is
    kept with the tab for 10 minutes, and goes on once when they're back, if the server says the check holds.
  - It only lets code open. Keys, uses that cost or send something and code from a stranger's file ask as before. So does a card
    that got something of theirs plugged in since its last question was drawn, also behind a folded chain, and one that feedback or a
    Records card's rows reach. Each card is asked about by itself.
  - Only the desk page gives it (`/desk/api/made/trust`). The MCP has no tool for it, and agents aren't told they're trusted.
- Safe mode (`desk/settings/safe.js`), for a computer they'd rather not have much running on, like the one at work: a switch in Settings, kept in that
  browser and never on the account. `/?safe` turns it on before any card is drawn, so a new computer runs nothing first; a bookmark of it keeps it on.
  - Custom cards (sealed or not, whoever wrote them, trusted agents too), the apps' own pages and Browser cards' web pages open only when they press (a web page they opened there before too). So does a File card's PDF or 3D model, which a library reads; another version of the file asks again.
    Pictures, video, sound, text and tables run no code, so they show as always. Until then a card says what it
    would get, give, start and ask, and nothing of its page is fetched. A bar lets all of the board's cards run at once. A repo's code asks each time it's opened.
  - A yes is for one card, with that code, those cords and the cards they lead on to, however far: new code, or a new cord or card there, asks again, also when an agent
    plugged it in. It's kept with that tab (`sessionStorage`, so a copy of the tab has it too), 12 hours at most. Turned on or off in one tab, the other tabs load again. "Stop them all" loads the page again.
  - A stopped card names the sites it can ask, and how: with a key, once allowed, or at once. A site that Settings opens to all cards (one list, or any site)
    after their yes asks again too, unless they opened it on that card.
  - No agent's test runs there, and `artifact_test` says why. An agent can't turn it off, or see what they let run.
  - Not covered: what runs on the server (timers, chains, webhooks) or on another device, and "Try it" in the code editor, which is a press already. Cameras, mics,
    MIDI and Pd patches start by a press anyway. Keys keep the yeses they have. It hides nothing from whoever runs the computer or its network.
- Who has the keyboard (`makeKeyboard` in `desk/settings/safe.js`): a card's page gets it by a press or Tab, which the script ahead of its code tells on a port
  of its own, or from the desk (`give`). What it takes otherwise goes back at once, and counts against it once that script has answered, so a card that hangs isn't blamed for presses it couldn't tell of. How close together the takes were decides, however late the answers come, and one that
  took it and doesn't answer while the desk runs for about 2 seconds is ended, without that blame. While a field of type `password` or with `data-secret` has it, those pages are out. A new frame on the desk
  names itself there (`card`, `page` or `never`), and a new field for something secret takes `data-secret`.
- Performance mode (`desk/custom/apart.js`, `src/custom/apart.js`): custom cards share one process in Chrome, so a heavy one slows the others. With this on, their pages come from
  `run0` to `run3` in front of Hetu's address, which Chrome gives a process each. It makes no card lighter, and takes more of the processor.
  - Off at first and kept in the browser; Heavy work turns it on. It counts from the next time the page loads, since moving a card would start it again. A heavy board's notice suggests it (`desk/boards/faster.js`). Chrome, Edge and others built on Chromium, on a computer, only. Never in
    safe mode, in Hetu Room, on a copy on a computer or signed out. `CARDS_APART=on` and `../../../deploy/nginx-cards.conf` set it up on the server, and until then Settings says so.
  - Those addresses have a saved card's page, with the same checks and the same sandbox, and nothing else: the sign-in cookie comes along to them. Code being tried, tests, charts and mods stay at Hetu's own.
  - The heaviest card goes where the least is, going by what the cards said about themselves before (`boardload.js`). If a page doesn't come from there, it's opened the old way, and so is what opens after it.
- Every change is a new version, and open cards load it by themselves. An AI's version is a try until Fran presses "Save version" (`src/custom/made-tries.js`): it runs just the same, and saving folds the tries before it under one version with one note.
  The last 50 saved ones are kept. Tries go before any saved one does, but the newest 10 always stay, and so does the version in use. The first version, what Fran saves in the editor and all versions from before this count as saved. The mark only decides which old versions go: it isn't signed, so nothing else may rely on it. A card's menu edits its code, starts
  it again, or deletes the artifact. A card that hung isn't started again until asked: the desk
  asks each card every 3 seconds whether it's there, and offers to start those that stay silent again (all go before any comes back, since
  Chrome runs them in one process). Of several, those that draw with the graphics card or never got ready then wait for a press of their own (`restart` in `made.js`). In Safari, Firefox and most phones, code that never ends can still stop the whole page.
- After the page went down (`desk/custom/last-time.js`), the custom cards that ran on it wait. The page keeps their ids in this browser beside a Web Lock, takes
  them back when it's left or hidden, and a note without its lock is from a page that couldn't. Each card starts by a press, "Allow all" in Access starts all but those that
  draw with the graphics card, and those are listed to start one by one. A tab that's killed while it's in view counts as one that went down.
- A card that loses its WebGL context twice in ten minutes is stopped (`lostTwice`): one that starts its 3D again each time could bring the whole browser down. A canvas that isn't in the page isn't noticed.
- When a card breaks, the agent that made it is told (`src/custom/broken.js`). The code runs only on an open page, which tells the server how each
  new version went, once: it ran, it had a problem, or it waits for a press.
  - `artifact_make` and `artifact_update` wait up to 12 seconds for that, so their answer says how the code went, or that it's untested and why.
  - A problem that comes later goes along with the next answer the same connection (`conn`, kept with each version) gets from any of Hetu's
    tools, once, within a day. An MCP server can't wake an agent, so Hetu can call a Claude (further down), and "Ask in chat" on the card opens its chat with words ready to send.
  - All chats of one Claude connection share its `conn`, so that note may come up in another chat. It holds only the
    kind of error and its line (`desk/custom/broken.js`), and the copied text only the kind and the artifact's id, never the error's words, which can quote what was in the card. Those come in the answer to
    the agent's own change and in `artifact_get`, cut short there and marked as data. Nothing is told of a card from someone's file, and no
    words of one that feedback or rows reach.
  - After three versions in a row with a problem, the answer tells the agent to stop and ask. After six, `artifact_update` takes no code
    for that card for ten minutes. Going back to an older version still works. New cards count the
    same way for the connection that makes them, so breaking new ones instead stops too.
  - Firefox can hand a page that's just loading a pointer event meant for the page before it, and then refuses every look at it
    ("Permission denied to access property …"). That isn't the card's fault, so it's never shown or told (`STRAY` in `made-frame.js`).
- 洛书 (Luoshu) is the whole of what Hetu tells whoever makes cards; `desk/docs/luoshu.md` is its front page. The docs are Markdown pages in `desk/docs/`, and `src/system/docs.js` puts them together with the design guide and a list of every card's ports.
  Agents read them with `desk_docs` (a list, one page, or a search), and the owner from 洛书 Docs at the foot of the side bar (a book at the end of the bar when the boards are along the top), in the Hetu menu, and beside the code in the editor
  (`desk/settings/docs.js`). "Make this card" puts an example on the board. The pages say nothing about whose desk it is or how it's run: that belongs here. `test/docs.test.js` makes every
  example, and checks the pages' tools, calls and numbers against the code.
- The code editor (`desk/custom/editor.js`, `desk/custom/code.js`, `desk/custom/difference.js`, loaded when it's opened) is a card itself (`desk/custom/codecard.js`):
  it opens beside the card it's for, whose edge gets darker, and is moved, resized and made to fill the window like any other. It
  isn't in the board's layout, though, so nothing about it is saved, plugged or counted, and an agent doesn't see it on the board.
  It opens as high as its card, within what's usable and fits the screen (`tallAs` in `desk/shared/leaf.js`). The browser remembers its width, its height once they pulled it up or down, and where it was put beside each card until the board is tidied. There's one at a time. On the
  phone it takes the lower part of the screen.
  - One card's code can be open in two windows, or on two devices, with one text kept for both. `rev` stands for that text: an editor sends the one it shows, and when the kept text is
    another by then, it's refused, keeps nothing more and says so. Neither writes over the other.
  - The text field (`desk/custom/code.js`) is a plain textarea with the colours drawn behind it; what its keys do is in `desk/custom/typing.js`. It
    wraps long lines (a button turns that off), finds and replaces, goes to a line, shows the other half of a bracket, closes
    brackets and quotes, comments lines out in the language they're in, moves and copies lines, and has a text size. The browser
    remembers the wrapping and the size. A repo part's code and a text file's have the same, to read.
  - Every other line shown has a faint background, under the text, and a wrapped line keeps one shade.
  - Folding (`desk/custom/folds.js`): the arrow beside a line's number folds a block, tag, long comment or text, or what's under a heading (`// ---- so ----`,
    `// #region`). A textarea shows all it holds, so what's folded is taken out of it, and one character that nobody types (U+10F000 to U+10FFFD) stands
    for it at the end of its line. `code.value` is always the full text, so nothing outside the field knows of it, and line numbers, errors and finding go by that too.
    Finding, going to a line or an error in a fold opens it, and so does a key that would change what can't be seen. Copying gives the code.
    Folding is typed into the field, so the browser's own undo stays whole; undo passes over it. It isn't remembered when the editor closes.
  What's typed is kept as a draft in `desk_made_drafts`, also when it's closed. Closing it with code that isn't saved asks first: save, close without saving (the draft
  stays), or go back. When its board goes out of view it can't ask, so the bar says that the code waits. "Try it" runs the draft in that one card, sealed as ever;
  meanwhile the card saves nothing, uses no API key and starts no Semantic card. Saving makes a new version, unless the code
  was saved elsewhere since: then both sets of changes are shown to be joined. Any kept version can be brought back.
  - The draft keeps a list of what was put into it that wasn't typed: a suggestion taken, or another version (`mixed`). In a browser that can't seal
    cards, what's tried or saved opens without a question only if the version it began from and everything on that list may open there.
  - An agent reads the draft, and what went wrong with it, from `artifact_get`. While the editor is open, or something in it isn't
    saved, `artifact_update` only makes a suggestion, taken change by change in the editor. Otherwise it saves as before, but
    with new code, ports or hosts it must say which version it started from (`from_version`), and an older one is refused.
  - New code, ports or hosts for a card that can change a Records card with rows, or that stands for items from Invento, always waits for
    Fran, on the card: "Use the new version" takes all of it with one press, "See the changes" opens the editor, "Not now" drops it
    (`takeOffer` in `src/custom/made-drafts.js`; only the desk page has a route to it). The card says what the code can reach. The press names the change
    and that reach, and is refused when either is another by then, or when the code was saved since or is open in the editor.
    The version stays the agent's, so sites, keys and opening it in a browser that can't seal it still ask by themselves.
    Before it's saved, in the same transaction, every Records card it can change gets a copy of its rows.
    What leads to real lamps can't be taken this way: that change needs the editor open.
  - A card can go over to another artifact with all that's on it (`board_swap_card`; `src/custom/made-swap.js`), so that copies of one card become one.
    Hetu compares the code, keeps what the card saved as an older save first, and refuses when a socket in use would go or when Fran decides what
    the code may reach. An open page draws the card anew when its `made` changes (`desk/boards/syncing.js`).
    If the artifact it leaves came from someone else, or an agent wrote it after reading in an outside app, the card itself is marked so from then on.
  - The card version history goes on into those of the cards whose place it took (`src/custom/lineage.js`): by itself after such a swap, and with `card_history` for a new card
    that was made in place of an old one, or for the parts of one that was divided. Only the link is kept. The older versions stay where they were signed, up to the one
    there was by then, and a copy with nothing of its own is one line. "See its code" brings an older card's version into the editor, where it asks before it runs and
    is saved as a new version; for a part there's no going back to the whole.
  - "Use new card versions at once" in Settings presses that for the owner (`src/agents/new-versions.js`, `desk/custom/newer.js`): what would wait, on a card or in a
    chat, goes in through `takeOffer` as it's suggested, also while AIs have to ask before they change boards. It's off until it's turned on with a fresh check, is listed
    under "What's allowed", and stopping everything turns it off. Only the desk page has a route to it, and agents are told which way it went.
    - Some still wait, and the agent hears why: what `takeOffer` refuses, a new site, any site when the card reaches rows or items or other cards were read for its code,
      a card whose code came from someone else, the first code of a new empty card, an AI that lately read text from outside Hetu, and a Job card's changes.
      So does one for a card that can change rows, when a copy of them was made for a new version in the last 24 hours: a Records card keeps only its last 3 copies.
    - The open page shows one notice (`toastList` in `desk/shared/toast.js`) with a row for each card and Revert, for 20 seconds: the newest 3, and the rest at a press. A press on
      a card's name goes to it, and a row that was reverted stays and says so. Several versions in a row stay one row, and Revert goes to before the first.
      It's told once in a tab, for versions of the last 10 minutes. Later, the card version history and "Done lately" go back.
    - Revert makes a new version, as undoing does (`backTo` in `src/custom/made-undo.js`). If a newer version converted what the card saved (`hetu.convert`), the data
      from before comes back too, and the converted data stays as an older save. Otherwise the data is left alone.
      Rows in Records cards never come back by it, and the notice says where their copy is.
  - Code from someone else's file that hasn't been let run doesn't open here. An older version that still waits can't be
    brought back, tried, saved or suggested, and neither can the same code pasted in. None of it is fetched for.
- "Update all" (`desk/custom/updating.js`, its page `updates.js` in the window "Waiting" of `desk/agents/README.md`, what it lists `update-rules.js`): when two or more cards or linked stacks on any board wait for an update, a bar says so on the
  boards that have one, and each such card has "Update all" beside "Use the new version". The window, where one alone is too, lists them with a tick each, and one press takes the ticked ones one by one, by the same requests as the card's own button
  (`takeOffer`, linked stacks' Update), so what was changed since is refused and stays on the list with why.
  - Not ticked beforehand: a new site, cords that would come out (`mind`, `made-drafts.js`), tests that failed or haven't run, an AI that read text from outside or other cards, and someone else's code (`care`, `new-versions.js`; where it's missing, nothing is ticked). "All" ticks only the plain ones: each of these keeps a tick of its own.
    Sensitive cards, code that's open in the editor and changes that can't be taken whole have no tick, only the way to the card. Websites aren't on it: each is put online by its own Update.
  - Cards whose new versions are used as one (`goes`, `goes-with.js`) are one row, taken by the Apply that holds them (`goes-use.js`), after the others, and undone first: that Undo needs the board as it was left. When the board changes with them, or one of them has to
    be looked at first, the row only leads to the card. A card whose other part isn't ready isn't ticked, and the row says why. Work that a board's chat handed out has a tick of its own, since an AI divided it up.
  - Undo in the notice goes back for all the cards at once (`backTo`). Linked stacks have no way back, and the notice says so. Agents can't take updates: they wait for a person.
- Tests that stay with a card (`src/custom/kept-tests.js`, whose head has the rules; `kept-agents.js`, `kept-desk.js`, `kept-judge.js`, `kept-pin.js` beside it): examples of what comes out
  when something goes in. They belong to the artifact, and an agent's new code for it waits as a suggestion until it has passed them (`holds`, asked in `made-tools.js`). They run by the way of
  `artifact_test`, several in a row (`series` in `tryout.js`), by themselves only in a page that seals cards.
  - The page says what came out, and the server compares. A result counts for that code, those sockets and sites and those tests (`keyOf`). A pass only takes away a reason to wait: `goesIn` calls `takeOffer`,
    which decides as for a press, and only when nothing else was waited for. Sites, keys, rows and held code ask as before.
  - An agent adds a test with `keep` in `artifact_test`, if the version in use passes it. Changing or taking away one only asks (`ask`). Fran's own saves are never held up; a version that fails can be used anyway.
  - A test of a card that's closed to agents is private for good (`testsOf`). Agents aren't told that it's there: their code just waits for Fran, said before anything runs.
  - The clock and the dice are set inside the sealed page (`kept-pin.js`). When a test is saved it runs with two settings, and what differs is only held to come at all (`record`).
  - 12 tests an artifact, two tries a version, one run at a time, and 60 runs a day that agents cause. What looks like a key is never kept (`withoutKeys`). They go into no file, pack, link or website, and are gone with the artifact.
  - The desk: the Tests window (`desk/custom/card-tests.js`), what stands under a card while a version waits (`desk/custom/made-offer.js`; with those of other cards it goes with, `goes-with.js`), and a row in the list of things to fix when the version in use fails.
- An agent tests a card before Fran gets it (`artifact_test`; `src/custom/tryout.js`, `desk/custom/tryout.js`, `desk/custom/tryout-frame.js`). This server has no
  browser, so an open page of the desk runs a copy, out of sight, and the answer says "not tested" when none is in view.
  - The agent gives steps: put a value into an inlet, press, drag, fill in, press a key, wait, take a picture. After each it hears
    what came out and what went wrong; at the end what's written on the card, its controls, and a picture.
  - The copy is in the same sealed frame as any custom card (`/desk/made/try/…`, there only while the test runs). It's on no board, gets no
    cords, key or saved state, and saves nothing. `hetu.fetch` sends nothing: it gets the answers the agent made up (`replies`).
    So nothing of Fran's is in what goes back when a card is tested by itself. New code is tested without being saved. A stranger's held code isn't.
  - The limits come before anything is fetched. Library files only a test needs aren't kept, nor are results: the last two, in memory. So are the
    stamps of the code that was tested, which is how the answer to a save says `tested`.
  - Presses are made up in the page by `tryout-frame.js`, so they aren't a real hand's: code that asks for a trusted press (sound, the clipboard)
    behaves differently. Focus is only played, so the test can't take the keyboard from what Fran is typing.
  - The picture is drawn by the page itself, as an SVG with its HTML in it. Safari doesn't let a page read that back, so there's none there.
    The page waits for a drawn frame first, and for 3D up to 1.2 seconds, so a 3D picture isn't blank unless the card stands still for longer. nginx takes 3 MB here (`/desk/api/tryouts`); a server whose nginx wasn't
    given that place yet stops at 64 KB. What's refused goes again with smaller pictures, then with none and a word about it (`desk/custom/tryout-told.js`), so an agent always hears.
    A picture made smaller for an agent (`board_picture`, `auth/desk/agents/README.md`) comes back at the same address.
  - Code that never ends is stopped with its frame, and the custom cards it stopped with it are started again (`heal`). A browser that can't
    seal cards may stop altogether, so it asks Fran first, once for each agent until the page is left; a page that can seal them goes first.
  - With `with` it runs with up to five other custom cards of the board (`src/custom/tryout-with.js` picks them, `desk/custom/tryout-card.js` is one copy, `desk/custom/tryout-wires.js` the cords
    between them). The copies begin with what those cards saved, so this one does hold what's on the desk. It counts as reading them: the same cards are closed to it, which is asked at the start, when the page
    fetches the test and before the answer, and one that was closed meanwhile takes the whole answer with it. Only a browser that seals cards gets it, and "Let it test" in another doesn't count.
    Live cards, held code, code that's mostly somebody's held code, 3D and Hetu's own cards stay out. An outlet that gives more than 500 touches, lights or triggers a second stops the test.
- Finding a card that's there (`src/custom/find.js`): `card_find` takes a phrase for each job and gives the closest of your custom cards, your library's and Hetu's own
  (`src/custom/find-own.js` says what those are for), by the quick search's table of words (`desk/meaning/`), so no AI is asked. `artifact_make` looks the same way first: when a card is
  close, it makes nothing yet and shows it, and the agent uses that one or calls again with `not_these` and `why_new`, which goes in the card version history. What you bring in yourself isn't asked about.
  It looks through what `artifact_list` says, so a private card is never in it, nor in the count. The table takes about 10 MB for as long as it's used, and ten minutes more.
- How cards look: `artifact_guide` hands an agent `desk/guide/guide.md` and `parts.md`, five whole cards to start from
  (`desk/guide/examples/`; the first line of each says what it's for, its ports and size) and the icons' names. Every card written for Hetu starts with `desk/guide/card.css`, which the desk uses too, and
  `<button data-icon="play" aria-label="Play">` draws the desk's icon. `src/custom/look.js` tells the agent where its card strays; it never
  refuses one. The page's address carries a hash of what it starts with, so a change to the styles reaches cards already opened.
- In a chat: `artifact_show` shows a custom card inside Claude, as an MCP App (https://github.com/modelcontextprotocol/ext-apps). The
  chat opens `desk/chat.html` (the MCP serves it as `ui://hetu/card`), which gets the card's page in parts (`artifact_page`) and runs it
  in the same sealed frame as the desk, inside its own. Inputs come from the tool call; what the card gives out goes along with the
  person's next message, or at a press of "Send to Claude": an icon at the right end of the card's own
  bar, which belongs to `chat.html` and lies over the card, so the card's code can't press it. What it saves is kept for that chat (`artifact_keep`, 90 days). API keys,
  cords and video work only on the desk. A page in a chat may use a server's tools unless told otherwise, so `src/mcp.js` marks every
  tool but those two as the model's alone, the apps' own tools included.
- Which built-in cards an agent may add, with their sizes and the settings it can give them, is in `src/custom/kinds.js`, and so is why the
  others are only yours to add. Every new kind of card goes in one of the two lists, or `test/custom/kinds.test.js` fails. An agent can also say
  where it wants a new card (`at`). It gets the nearest free room to that, never a place on another card, since it could lie over a Start or a yes
  as you press it. It can't move one that's there. No setting turns a card on: a synth plays once you press Play.
- The agent can make a board with everything on it (`board_make`), add cards, change a chain's cards, plug and unplug cords, and take
  off custom cards. It can't close other cards or reach keys. It can write and place Semantic cards, loops and triggers, but
  those cost money when they run, so whatever it puts in a chain, changes there or plugs a cord into gets `wait: true` and
  doesn't run until you press Start in the bar on that board. `src/agents/ai.js` checks that before every run. Only the desk page can
  take it off: there's no tool for it, and a custom card's code can't reach the page.
- The desk asks every four seconds whether a board changed elsewhere, and joins those changes with the ones made here (`desk/boards/merge.js`).
