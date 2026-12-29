# The server itself

The log of every call, how the server is doing, people’s own computers, and the desk without a sign-in. File names count from `auth/`.

- Travel mode (`src/system/travel.js`, `src/routes/api/travel.js`, and `src/cards/own-browsers.js`, which joins it to the Browser cards as `browsers.travel`), for an owner's own page: it hands numbers and signatures between a device and the computers, and decides nothing. A computer that isn't connected hears “Turn off” when it's back; until then Settings says so. Sign out everywhere and Stop everything turn it off.
- Your computers (`src/system/clients.js`, `src/system/client-files.js` for what Settings offers to download, `src/system/client-news.js` for which news each shows, `src/system/client-agents.js` for its Claude Codes, `desk/settings/computers.js`, `client/`), for owners only: the Hetu client is a small program on a
  person's own computer that lets Semantic cards use a model there. It calls out and holds the line open
  (`GET /desk/client/jobs`, server-sent events), so it opens no port, and it answers in posts of under 64 KB. Settings gives a code that works once, for
  ten minutes; the client swaps it for a token of its own, of which only a hash is kept here, and which opens nothing but
  `/desk/client/…`. What is shared is switched on at that computer. A job names a shared model and carries a chat, never an
  address, a path or code. When the computer is off, the run waits for it, uncounted, for a day at
  most; a newer run from the same trigger takes its place, and a card can be set to say so at once instead. With several computers, a card can also
  leave the choice to Hetu (`any/<model>`): one that's on, then the least busy, then the one that used the model last. It never moves to another AI by itself.
  A computer says what it offers every minute. That's written down only when it changed, or ten minutes after the last time, since anything written makes
  Hetu work out again what it keeps until something is written.
  An offer may say `away` (what it's asked leaves that computer) and `plan` (it's Claude Code there, and counts against the person's own
  Claude plan). A card uses a plan only in a run that somebody pressed, and once in it, unless the card is set to `auto`; the most
  answers a day are held by the client, which can't check Hetu's word on who pressed. A dropped line has 20
  seconds to come back; pieces of an answer are numbered, so none is heard twice. The client is `client-go/`, a program in Go, and
  `client-mac/`, a menu bar app that runs it. `client-front/` is the menu, the Settings window and the questions of both apps, and the one for Windows. `client/` holds the first one, in Node: the tests still use it, and its `CONTRACT.md` is what any client keeps to.
  Settings offers what was built from them; `client-files/README.md` says how that's kept.
- A computer paired with an owner's Work has Claude Code alone, and may ask for little else (`src/system/work-computers.js`; `src/people/README.md`, "Personal and Work").
- Lending a computer to a friend (`src/system/loans.js`, `client-lent.js`, `lendable.js`, `src/agents/ai-lent.js`, `src/routes/api/lending.js`), pictures on Windows so far. It's
  switched on at the computer, which then offers `picture-lent`, an engine of its own that no card's list shows. The owner lends it to one person in Settings after a fresh check
  (`desk/settings/lending.js`), and that person agrees on the Picture card, with a press of their own, to who sees what (`desk/cards/lent.js`).
  - A loan is never changed, only ended: after 30 days, by either switch, when the person or the computer goes, or when lending is switched on anew (each time has its own `term`).
    Ending never asks for a check. It's looked at when a picture is asked for, sent and brought back.
  - Only the friend's press on the card makes one: no chain, timer or agent. With no entry in the trail there's no picture. The trail has the loan's id, never a name.
  - After 20 presses in a day that brought no picture, whatever the reason, that computer isn't asked for this loan any more, so one friend can't use up the day for all.
  - The friend gets one of a few fixed sentences (`SAYS`) and never the computer's name, model or error. The owner sees how each ended by a word the computer sent (`HOW`).
  - The computer refuses for itself too, puts its owner's own work and games first, and keeps the words and pictures for 7 days: `client/CONTRACT.md`, "Pictures for friends".
  - When the words a friend agrees to change, raise `WORDS` in `loans.js` and in `lent.js`, and everybody is asked again. The privacy notice says the same (`src/terms/privacy.md`).

## The trail: who called what

`src/system/trail.js` keeps one log for all of Hetu, in files of their own in `/data/trail` (so in the nightly backup): every tool a connected
AI calls, every use of a card, Fran's yes or no with when it was asked, shown and answered, what a key was used for, what was allowed
or taken back, sign-ins, connections and refusals. So is a press of Start on what an agent set up (which cards), and the runs somebody allowed a loop.

- Entries are only ever added. Each has a fingerprint made from itself and the one before, so a changed or missing one shows. Someone who gets into
  the container could still make a whole new chain, or cut off its end: only a comparison with the backups shows that.
- It holds ids, sizes, times and words from Hetu's own lists. Never what was said, a name, a key or an error text. `says` and `claim` are
  what a program says of itself. Network addresses are apart, in `place-…` files.
- Looking is kept 30 days, and so are addresses. Changes, answers, keys and sign-ins are kept a year, and what was allowed for good, with
  the email addresses of the people it was about. That is on this server: the backups keep every file they copied, `place-…` ones too,
  for as long as the backups themselves are kept.
- Connections, cards and people each have a daily limit of their own, so a card or an AI that never stops can't use up Fran's yes.
  A person's cards and keys share a limit too, a smaller one for someone who isn't an owner, so nobody can use up another's.
- A step that changes, pays or sends doesn't happen when it can't be written down. Reading, signing out, a no, cutting off and taking
  back always do.
- Each connection has an id of its own (`conn`), so two Claudes can be told apart. `old` is a token from before that.
- No page, tool or card reads it. On the server, in `/opt/intranet-graph/auth`:

```bash
docker compose exec auth node src/trail-read.js check        # whether every entry is as it was written
docker compose exec auth node src/trail-read.js last 20
docker compose exec auth node src/trail-read.js trace <id>   # all that one call led to
```

## How the server is doing

Settings, Performance (`desk/settings/performance.js`), for the owner only: first every machine, then one of them. `src/system/performance.js` measures and keeps it.

- It reads the disk its data is on, and the server's memory and processor, every 5 minutes. Those readings are kept for 2 days, one row for each hour for 31
  days, and one for each day for good (`performance_points`). It started when this went live: there's nothing from before. Nothing new is needed on the server for it.
- What takes room is counted when the page asks, at most once a minute: sizes and counts, never what's in anything. The notes' sizes come from the pieces service
  (`GET /desk/sizes`; `?each` gives them note by note, for a board's storage). Other people's boards are one line, without names. Hetu can't see what the server's other apps take, so they are one figure with the system,
  Docker's images and its build cache. Seeing those would take Docker's own door, which gives whoever holds it the whole server, so Hetu doesn't get it.
  The graph service keeps its data by itself too, and isn't counted.
- When the disk is 80% full the owner gets one email, and another only after it was below 75%.
- "Hetu changed" marks a build that ran for the first time (`performance_builds`).
- The computers paired with Hetu are listed by whether they're on, and their jobs. One where someone switched on "Show This Mac's Performance in Hetu" sends
  its processor, memory and disk, and an NVIDIA graphics card's load and memory where the client can read them (Windows), every 5 minutes (`POST /desk/client/figures`, client/CONTRACT.md). They're kept by its id like the server's, with the same
  history. Only figures: never which programs, files or windows. A reading older than 15 minutes isn't shown as if it were from now.
- Connected AIs of the owner read the same figures with `computer_performance` (`src/system/computers-now.js`), only of computers that share them now, or did until they went off. The others
  are a count. It has the last 24 hours, the number of jobs and the names of the models shared there, and it can start nothing.
- How much of the owner's AI plans is used (`plan-use.js`): a computer where someone switched on "Show my AI plans in Hetu" says it every 10 minutes (`POST /desk/client/plans`,
  client/CONTRACT.md, "AI plans"). The last reading is kept for a day, and the same plan from two computers is shown once. The desk has it in Tokens used, connected AIs of the owner
  with `plan_usage`. Nothing in it goes by the maker.
- A computer that is paired again has a new id, so its history begins afresh. The old rows stay, and nothing shows them.
- It's made for one owner. With several in `OWNER_EMAILS`, each of them would see the names of the first one's boards and computers. Before Hetu has a second
  owner, the page has to answer only the first, or show each their own.
- The graph and the apps it reads (Invento's items, tasks, thoughts, names in notes) are the first owner's alone: `holdsApps` in `src/people/core.js`. Whatever comes from them asks that, not `isOwner`.

## Without signing in: the open board

Signed out, `/` is the desk itself with only the cards that need no server: notes, webcam, screen, image or video, filter,
Capture, mic, mouse, slider, wave, Semantic and Button (`src/system/open.js`). In the middle is the River Chart (`desk/boards/chart.js`, `desk/boards/hero.js`);
each of its numbers, one to ten, makes one kind of card. Everything is kept in the visitor's browser (localStorage), and
the page's Content-Security-Policy lets it reach only the AIs a visitor may have a key for, so what's on the board
can go only to those AIs, and never to Hetu. The Hetu menu saves a copy
to a file and opens one again, beside what's there.

**The boards that come with Hetu.** A visitor finds the ones a new person gets (those marked `start` in `src/boards/ours.js`: Neotype Lab and Light bar) as tabs after their own board, once each.

- `src/boards/shown.js` makes them from their files the first time someone comes, on a desk of nobody's in memory, and keeps the result: one script with the boards and what's
  known of their cards, and each card's page, all under `/desk/open/`. Its address is in the page (`data-open`), since the page may import a script but fetch nothing. Nothing there asks who someone is, reads the
  database or makes anything anew, and only these cards have a page there: `/desk/made/` still needs a sign-in.
- `desk/boards/given.js` puts them on the board and answers for their cards, all in this browser: what they save, closing one, and bringing it back from the Hetu menu, as it was or afresh.
  Browsers other than Chromium don't ask before such a card opens, as they do for someone's own: its code is as much Hetu's as the page is.
- Their pages are sealed as every custom card's (`FRAME_HEADERS` in `src/custom/made.js`): an origin of their own, so they can't read the visitor's boards or key, and no address they can reach. The page's
  `frame-src` lets in `/desk/open/` and nothing else. A board marked `start` may have no card that asks a site (it isn't made then).
- A saved copy has what their cards keep, and only the ids of the cards, never code. A copy that names any other card shows that it isn't part of Hetu.
- A card's id goes by its name in the board's file, so a visitor's board runs the newest version of each. After a card is renamed in the file, visitors who had the board see that it's gone, and can start it afresh.

`desk/shared/api.js` chooses where the desk's data comes from: `/desk/api` on the server, or `desk/boards/local.js`, which answers the same
requests from the browser, with `desk/agents/local-ai.js` for Semantic cards and keys. Another place to keep a board goes behind the same function (and into the page's `connect-src`).

A visitor's Semantic cards run in the page, on a key of their own, and stop when it closes. What to send and how to read it is
the server's own code (`desk/agents/minds.js`, `desk/agents/prices.js`, `desk/custom/services.js`). The rules for the key:

- It goes from the browser straight to its AI's address (`FOR_ALL` in `desk/custom/services.js`, which also makes the page's `connect-src`), in
  a header, never in an address, and never to Hetu. If an AI stops answering browsers, its cards say it can't be reached; nothing goes through Hetu instead.
- It's kept in that tab (`sessionStorage`), or in the browser (`localStorage`) for someone who ticks "Remember it in this browser".
  It has an entry of its own, `hetu-open:keys`, apart from the boards and notes, so a saved copy can't have it.
- Any script on this address could read it. So no repo code or other code from outside may run on the open board's page, and no custom card but Hetu's own (below), which
  run in sealed frames. A script that got in could also send the board to an account of its own at one of those AIs.
- An opened file may be someone else's. Nothing in it runs before a press, its prompts show until their card has run, and cords that go
  round in a circle are left out. A card runs once in a chain, and 100 runs in 24 hours is the most in one browser: the visitor pays.
