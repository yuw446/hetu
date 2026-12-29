# People, keys and permissions

Who may sign in and use what, what asks for a fresh check, the email Hetu sends, API keys, and how much room each person has. File names count from `auth/`.

- API keys (`src/people/keys.js`, `desk/settings/keys.js`): added in the Hetu menu, under API keys, which Settings leads to as well. Each person's keys are their own. Someone who isn't
  an owner can add one for an AI at an address Hetu knows (`FOR_ALL`), and only Semantic cards use it.
  - A key goes in and never comes out. Pages, Hetu's MCP and the logs never get one; the API keys window shows its last four characters.
    Semantic cards use the keys here on the server. Other cards ask the server to send a request for them:
    `send()` adds the key and sends it only to the https host the key was saved for, follows no redirects, never reaches
    this server's own networks, and takes the key out of the answer if the service repeats it.
  - When a card asks for a key and the person presses that, the window opens on the one key it needs, with the rest filled in (`startWith` in `desk/settings/keys.js`),
    and closes again on the card once it's saved. A custom card's code names the address, so the window says who asks and where the key goes, knows
    a service by its exact address only, makes the key's name from the address, and keeps the address as the card asks it. How the key is sent comes from a comment
    in the code (`hetu-key: api.example.com query appid`, `waysIn` in `src/custom/bring.js`). Only a press outside the card's frame opens it, and saving isn't an Allow.
  - A card uses a key only after its owner allows it on the desk, and only while its code is the same (`stamp`). Limits per key:
    30 requests a minute and 500 in 24 hours.
  - Google asked from an owner's own computers (`src/cards/google.js`, `desk/settings/google-way.js`): Google goes by where a request comes from, and may refuse this server. On the
    key's page a computer that offers it gets a yes, after its code was compared with the one in the Hetu app there, behind a fresh check (step `google`). The first yes
    turns the setting on. From then on what the owner's Picture, Video and AI cards ask Google goes through a computer that's on, and never from here instead.
    - A computer gets one of seven named things to do (`whatIs`), never an address, and makes Google's request itself. Custom cards, agents and other people's cards don't get this way.
    - The key goes along with each request, locked for that computer, that job and that request (`lock`). It's locked only when the job is handed over. Another
      public half from a computer stops its use until the next yes.
    - Never paid twice: a computer says that it `begins` right before it asks, and asks only if Hetu's answer names the job in `begun`. Until then another computer
      may try. After that nothing is asked again by itself, and a broken line counts as one that may have cost something.
    - A clip comes back in parts of 4 MB at most, straight to a file, and counts only when its size and SHA-256 are right.
    - `auth/client/google-example.json` is a fixed example of the lock and the code, for the tests of both ends.
  - Someone who isn't an owner may save a key only for the AIs in `FOR_ALL`, and the window tells them who could read what they send. An
    owner's cut-off, or an automatic one, deletes that person's keys. Someone only taken off `SIGNIN_EMAILS` keeps their rows, but nothing uses them.
    Ten keys an hour is the most anyone can try.
  - A Key card (`desk/cards/key.js`, `src/cards/keycards.js`) stands for one saved key on a board. A cord from it to a Semantic, Picture, Switch or custom
    card means that card may use the key. The card shows the last four characters, whether the key works, where it's sent when Hetu doesn't
    know the service, and what each card used it for today: dollars where the price is known, else calls. The key is on no board.
    - A cord alone allows nothing, since one can come from a file, a library, an older version, an agent or a merge. What counts is a yes kept on the
      server for that board, Key card, card and key (`desk_key_cords`). Plugging in on the desk sends it with the board; it ends with the cord.
      A custom card whose code they didn't write waits for Allow, for that code only.
    - "Only where plugged in" keeps a key from every card without such a cord, on all boards, the key in `.env` too. It belongs to the person and the
      service, so it stays when a key is replaced or removed; the API keys window lists it without a key too (`left`), to turn off. Off, the default, cards without a cord use the saved key as before.
    - Each request asks `makeKeyCards().refusal` just before it goes out, so a pause or an unplugged cord also stops a run that's under way.
    - Every use goes through `take()` in `src/people/keys.js`: first whether it may, then the trail's entry, and only then the key. A yes, a pause and
      the switch are in the trail too. What lets a key be used more waits until its entry is written; what holds it back never waits.
    - Agents can't add, change or plug in a Key card, or take one off. A board file says only which service it was for. GitHub's token is for the
      Repo card alone. Inside a board card a Key card doesn't show, but its cords there count.
  - Keys are encrypted (AES-256-GCM). The secret for that is `/data/backups/keys-secret`, made on first start. The nightly backup leaves
    `/data/backups` out, so the backups hold the keys but can't open them; after a restore, the window asks for them again.
    Don't take `backups` off the backup's exclude list. Whoever has root on the VPS can still read both.

## Invitations and cut-offs

Fran (`OWNER_EMAILS`) can share an app by invitation when its `APP_<NAME>_SHARE` is `owner` or `tree`. They type a
Google address at auth.home.test, and that person can then sign in and use that app, and nothing else. With `tree`, they
can tick "They may invite others". Those people invite in turn, down to `APP_<NAME>_SHARE_DEPTH` levels (default 2:
Fran, their invitees, theirs). Every invitation records who invited whom. Fran sees the whole tree, and others see the
part below them. Hetu can never be shared, because it acts as Fran in Invento and the garden. The service refuses to start if told to.

Every home.test app is invitation only. Fran invites people through Hetu's `people_invite`, `people_list`,
`people_cut_off` and `people_let_back_in` tools (in Claude, where only they can reach Hetu), or on this site. The tools
call `/admin/` here on 127.0.0.1 with `ADMIN_TOKEN` and act as Fran. nginx answers 404 for `/admin/` from outside,
and a request carrying `X-Forwarded-For` is refused.

`people_invite` and `people_let_back_in` only ask (`src/people/asked.js`). Nobody is let in until Fran says yes themselves, in the AI's row on the
desk (its icon at the top right) or on `/account`, and passes a fresh check made for that one person (below). No tool answers for them.
Asking again for the same person and app changes nothing. The address has to be plain ASCII, so that it can't only look like another. At
most 10 wait, each for 3 days. Pausing or disconnecting the AI takes its own away, and so does cutting the person off.
Their no lasts a day for that person and app, whichever AI asks. After three in a row that AI can't ask at all, until they press Let it ask again.
`people_cut_off` still works at once.

**Vouching.** People can say that they know someone and would let them in here (`src/people/vouches.js`, `src/routes/api/vouches.js`, and Settings,
Vouching: `desk/settings/vouching.js`). It gives nobody access to anything, and there's no score. It's one way: two people can each vouch for the other.

- It's asked by address, and the other person says yes or no in their Settings. A dot on the Hetu menu tells them. No email goes out.
- Whoever asks gets the same answer whether or not the address is here. A no isn't told: the question looks unanswered until it ends, after 14 days.
  For 90 days that person's questions don't arrive, and asking again looks as it did the first time.
- At most five for each person, questions included, and ten questions a day.
- Either of the two ends it at once, and the row is deleted. Being cut off ends all of someone's. The trail has nothing of any of this, since it can't forget.
- An owner sees those that stand, on the Invite tree card, and nothing of questions and noes. An owner doesn't vouch, and isn't told apart from an
  address that isn't here. No agent's tool, search or board file reaches any of it, and Work and the copy on a computer don't have it.

**Codes.** On `/account` Fran can make a code instead of typing an address (`codes.js`, `by-code.js`): a QR code and the same 12 letters, for 1 to 20
people and for an hour to 30 days, into Hetu itself and any shared app they tick. The friend scans it or types it at `/join`, and signs in with
their own Google account.

- Making one and showing it again take a fresh check (below), and no agent's tool can. The letters are only on the page right after that check.
- A code for one person, into Hetu alone and for a day at most, lets the first who uses it straight in. With any other each person waits, no more
  of them than places left, and their yes to each takes a check of its own. They hear of each by email. Whoever comes by a code may invite nobody.
- It's looked at again and used up once Google has said who it is. Someone cut off isn't let in by one, and someone who's here already gets nothing by it.
- Cancelling works at once and forgets who waits. Someone they said no to is forgotten after a day. At most 10 codes work at a time, and at
  most `INVITES_BY_CODE` people (50) are here by code.
- The letters are 60 bits, made from a random id and the server's secret, so the database alone doesn't give them. A new secret ends every code. The QR
  code has them after a `#`, so they aren't in any log, and the browser draws it. One address gets 10 wrong ones in 10 minutes, everyone together 300.
  Past those 300 a right one still works from an address that has tries left.
- An invitation to Hetu itself is kept in `members` under `own-boards`, a name no app can have. It gives sign-in and a desk, and no app.

**Cut off** a person in one app, or in every app (Fran only), and:

- they are blocked from signing in until Fran presses "Let back in", and lose every session and Claude connection;
- everyone they brought in, and everyone those people brought in, loses that app (and its Claude connections), but
  isn't blocked, since they may have done nothing wrong. Fran can invite them again.

Fran can cut off anyone. Anyone else can cut off only people below them. Fran themselves can't be cut off.

**Automatic cut-offs**, for anyone but Fran:

- more than `INVITE_BURST` invitations from one person within 10 minutes (default 5);
- new sign-ins for one person from more than `NEW_PLACES_PER_HOUR` addresses within an hour (default 4);
- a Claude refresh token used again more than a minute after it was replaced, which means someone else has a copy.

Each one goes in the log, shows under "Recent" at auth.home.test, and is sent to `ALERT_WEBHOOK_URL` if set. If the
trigger is Fran themselves, they are only told (and a reused token's connection is dropped), never locked out.

## Email

Hetu sends a little email through [SMTP2GO](https://www.smtp2go.com), from hetu@home.test, with answers going to hello@home.test
(`src/people/mail.js`). Without `SMTP2GO_API_KEY` it's off and everything else works the same.

- **Invites.** Someone invited on this site gets an email 2 minutes later, in fixed words that name who invited them. An
  invitation an agent asked for sends nothing until Fran's yes, and then goes out like theirs. One per person and app in 7 days. People brought over with `/admin/import` get none.
- **Notices.** Fran writes to everyone in one app at `/mail/notice`. They see the text and the people first, and Send works only for
  exactly those, once, within 10 minutes. It needs a fresh check (below, "A fresh check before risky steps"). No agent tool writes or sends one.
- **Links and codes for friends** who are shown cards live (`desk/friends/README.md`): sent at once, 40 a day of their own, and their words aren't kept (`src/people/friend-mail.js`).
- **Automatic cut-offs** are emailed to Fran (the first of `OWNER_EMAILS`), up to 20 a day.

All are plain text. Each email is a row in `auth.db` first and is sent at most once: if Hetu can't tell whether one left, it's
marked "not sent" with the reason, and isn't tried again. Just before sending, Hetu checks that the person still has the app,
isn't cut off and hasn't asked for no more email. A cut-off calls off everything waiting to that person or because of them.
Limits for all of Hetu, alerts aside: 50 a day (40 of them invites) and 500 in 30 days. What's over waits, for up to 3 days.

The link at the end of each email (`/mail/stop/<code>`) opens a page with a button that stops all email to that address. The
code is random and says nothing about who it's for. Rows lose their address and text after 30 days, and who asked for no email
is kept only as a keyed hash. The nightly backup holds the rows too, so there they last as long as the backups do.

**After restoring a backup**, before Hetu starts: empty `SMTP2GO_API_KEY` in `auth/.env`, since the copy may hold emails that
have gone out since. Start it, then call off everything that waits:

```bash
docker compose exec auth node -e 'const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync("/data/auth.db"); console.log(db.prepare("UPDATE mail SET state = ?, why = ? WHERE state IN (?, ?)").run("cancelled", "restored from a backup", "held", "queued").changes, "called off")'
```

Now nothing waits, so put the key back and run `docker compose up -d`. Opt-outs made since the copy are missing from it: nginx's
log has them as `POST /mail/stop/<code>`. Before anyone is invited or a notice is written, open each of those links and press the
button again (without the key those pages answer 404). An email newer than the copy has a link Hetu no longer knows, so send no
notice until you've asked whoever that was. `/data/mail-secret` has to come back with the database: without it every opt-out is lost.

Before the key goes in: SMTP2GO shows home.test as verified, open and click tracking are off, and no home.test name points to
SMTP2GO's click tracking (the `link` row), since the session cookie goes to every home.test address. The key should only be
allowed to send. Then press "Send me a test" on `/account` and look at what arrives.

## The privacy notice and the user agreement

The texts are `src/terms/privacy.md` and `src/terms/agreement.md`, and `src/people/terms.js` shows them at `/privacy` and `/terms`, for
anyone. **Every sentence about data has to be true of the code.** When you change what Hetu stores, sends out, logs or deletes,
change the notice in the same pull request.

- **They're off until every blank is filled.** The `TERMS_…` lines in `.env` hold what only the owner can say: who runs this Hetu,
  how to reach them, where they and the server are, the minimum age and whose law applies. While one is empty, neither page
  answers, nobody is asked and the desk shows nothing of it. They're in `.env` so that nobody's name or place is in the code.
- **The texts are about the Hetu at hetu.home.test**: its host, its backups, its address. Someone who runs a Hetu of their own rewrites them
  for their server before filling in the lines, or leaves the lines empty and shows no texts.
- **Someone who signs in is asked once**, at `/agree`, on the way back from Google. It shows the points under "In short" of both
  texts. Someone who was signed in already is asked when they next open the desk or `/account`. The owner never is.
- **It isn't a lock on the desk.** It asks on Hetu's own pages only. A desk that's open already and other apps go on as they were.
- **AIs can read both texts** with the tool `privacy_notice`: the points in short or all of one, the version and date, what changed, and whether
  their person agreed. The owner's AIs have it on the graph's MCP (`../src/terms.js`), everyone else's at `/boards/mcp` (`src/agents/own-terms.js`).
- **An AI can't agree, and waits until its person has.** While someone still has to agree, their AI at `/boards/mcp` can only read the texts. Any other
  tool answers with the link to `/agree`, and changes nothing. That goes for everyone's AIs at once when `VERSION` goes up. The owner's AIs never wait, in Work neither.
- **What's kept:** the table `agreed` has the address, the version and when, and the trail gets an `agreed` entry.
- **Raise `VERSION` only when something important changes**, and say what in `CHANGED`: everyone is asked again. For a small
  correction, change `DATE` alone.
- **Where else it shows:** links on the front page and `/account`, a Privacy card on the Welcome board (`desk/settings/terms.js`, app
  `terms`), the page friends open for a live show (`routes/friends.js`), and Privacy in Settings, which also says when the texts last changed and when this person agreed. To the owner it says
  that they aren't asked.

## A fresh check before risky steps

A session lasts 30 days, so a browser left signed in, or a copy of its cookie, could do anything here. Steps that let someone or
something in ask first whether it's really them (`src/people/check.js`), with a passkey: Touch ID, Face ID, Windows Hello or a phone.
The server decides, and the page only shows the question.

- **What asks, and how often.** Cutting off, pausing and removing never ask, except for a passkey. Each check is bound to its step and what that's about, and used once, but for two sorts:
  - **May count longer** (`MAY_WAIT` in `check-steps.js`): adding an API key, taking away "only where plugged in", a Send webhook card's address, a new address for a Webhook card, letting
    all cards ask more sites (a wider choice, a site on the list, or one unblocked), letting an AI do more again (unpausing it, or a higher limit or none), connecting Gmail,
    starting a job, and letting a paired computer keep files. Under Settings, Passkeys, someone chooses: every time (until they choose), or 5 or 10 minutes, in which one check counts for all of these.
  - **Opens something to work in** (`STAY`), for 10 minutes, since asking at each save would be no use: the sensitive cards of one board, the board that decides (switching it on,
    and changing its rules while it decides), and writing a notice. Each opens only itself.
  - So these ask every time, whatever was chosen: adding or removing a passkey, connecting an AI, pairing a computer, letting in a program that shows the desk, trusting an agent, inviting
    someone and letting someone back in, letting a computer use the Google key, publishing a page, showing cards to friends live, connecting an app that agents may use and letting one in there, letting an API call card change things or use a key, opening a private card, spending more on clips, more AI runs, and choosing a longer time. A new step does too, until it's put in one of the lists.
- **While the 5 or 10 minutes run** they count only in the browser that passed, using them doesn't lengthen them, and a mark in the top bar shows them (`desk/settings/check-time.js`). A press
  on it ends them in all of that person's browsers, and so does stopping everything that agents do. Choosing more takes a check for just that; choosing less never asks and counts
  at once everywhere. It needs a passkey, and starts over at every time when the first one is added. No tool reads or sets the choice (`check_waits`).
- **Someone without a passkey** signs in with Google again. That sign-in has to be started for the check, and its answer goes only
  to the browser that started it. How lately a session began doesn't count, since a copy of its cookie would say the same. Google doesn't
  let a site make it ask again, so this is little more than a press. Once there's a passkey, only a passkey counts.
- **Back to the same step** (`desk/settings/back.js`). From the desk, Google opens in a window of its own. The desk stays as it was, with what's typed, and the step goes on
  once they've signed in, or have added a passkey there and used it. That window ends on `/signed-in`, which only nudges the desk: the request is sent again, and the server
  looks at the check as ever. On a Home Screen, or where the browser opens no window, Google takes the desk's place: afterwards the window or card they were at opens again
  and a notice names the button to press. The tab keeps only that, for 15 minutes, and what was typed is gone.
- **What passing gives** is a cookie only this address is sent (`__Host-hetu_check`), tied to the session. The server keeps the rest in
  memory, so a restart asks again. Signing out, or removing the passkey it was made with, ends it.
- **On the desk** a step that needs one is answered with 428, `api.js` brings the dialog (`desk/settings/check.js`), and the same request is sent
  once more. On the other pages the form waits on the server, and `/confirm/<id>` says what it does and goes on with it.
- **Passkeys** are listed under Settings, Passkeys, 10 at most. They belong to this exact address, so staging has its own, and no other
  home.test app can ask for them. Every change is in the trail, under Recent on `/account`, and emailed to Fran if it's Fran's.
- **Whoever lost every passkey** still has the desk. On the VPS, `docker compose exec auth node src/passkeys.js clear <email>` takes them
  away and ends open checks. Then Google counts again. `list` shows who has which. No page or tool does this.
- **An agent's invitations** wait for a yes with this check, and so does letting someone back in (`src/people/asked.js`, "Invitations and cut-offs" above).

## A program that shows the desk

Hetu Room (`client-room/`) stands a board's cards in a 3D room. Google doesn't allow its sign-in in a program's own window, so the person's normal
browser signs it in and hands back (`src/people/rooms.js`). For owners only.

- **Getting in.** The program opens `/app/allow` with a port on this computer, a `state` and the hash of a secret. The page asks for a fresh check
  bound to exactly those, then for Allow. The browser goes to `http://127.0.0.1:<port>/back` with a code, good once, for a minute and only with the
  secret, and the program trades it at `/app/pass`. The address it goes back to is always written here, and the page never shows a word from the request.
- **The pass** is no session. It has a cookie of its own (`__Host-hetu_app`), and only `atDesk` in `src/server.js` knows it: the desk's page, its API, its
  cards' pages and its files. `test/rooms.test.js` goes through every address and fails when another one lets it in.
- **What it can't do.** `sure()` always refuses it, also right after a browser of theirs passed the check. So it can't let anyone in, add keys or
  passkeys, or change a sensitive card.
- **How it ends.** After 30 days, or 14 without use; under Settings, Computers; by signing out in the program, or everywhere; when they're cut off or
  may no longer sign in. Lines that are held open end too. There are five at most, and a sixth ends the oldest.
- **In the trail** letting one in is `app-on`, ending it `app-off`, and what's done from there carries `via: 'room'`. Letting one in is also emailed.

A new step that lets something in calls `sure(req, '<step>')` in its file of `src/routes/`, with its name in `STEPS` and its words in `desk/settings/check.js`.

## Personal and Work

Being built, and off without `WORK_PROFILE=1`. The switch is in the Hetu menu (`desk/settings/README.md`). An owner has two profiles, kept apart as in a browser: Personal, which is
everything from before, and Work, which begins empty (`src/people/profiles.js`).

- **The person and the space are two values.** The person is who signed in, an address. The space is whose things these are, which the desk's tables keep in
  their column `email`. Personal's space is the person's address, and Work's is an id, `space:…`, that no address can be. In `routes/`, `atDesk(req)` gives the
  space and `auth.sessionEmail(req)` the person.
- **Each session has one open**, kept on the server. A request can't say which.
- **A page says whose boards it has.** All tabs of a browser share a session, so one may still show the profile that was open before. The desk gets a mark
  with its boards and sends it with everything it asks (`desk/shared/whose.js` does it for the whole page). When the mark isn't that of the space that's open, the server
  answers 409 and does nothing (`another`), and the page keeps what it hadn't sent on the device, under whose it is, and loads again. The mark is only
  compared. It also stops a tab from before someone else signed in. A page that sends none can't change anything in Work.
- **Work answers only what's on a list** (`IN_WORK`): boards, copying and moving cards between them, settings with a Developer mode of its own (it lists no staging copies and has no YOLO mode, which go by `canDev` and connected apps), notes with their files, cards with code and their chats, computers, AI cards, connected AIs, keys, and the sites cards may ask. Everything
  else isn't there, new addresses too. Before adding a line, look at what that address tells, and what it starts.
- **Work isn't an owner**, so what's only for one stays shut. Notes, cards with code, keys and sites ask `auth.profiles.makes(space)` instead of `isOwner`: an owner's Personal and their Work.
  Change an `isOwner` to it one place at a time, once Work may have that. On the desk it's `S.makes` beside `S.owner`.
- **Notes** are kept by the pieces service, which gets the space in `X-Pieces-Email` where Personal's has the address. The graph and the tools an AI has for notes
  ask as the owner and never get a space's. Reading a note for an agent (`readNote`) and copies of files on a computer stay with `isOwner`.
  Which notes are on sensitive cards is told to the pieces service for each Work too (`src/cards/held-notes.js`), and never to the graph.
- **AI cards in Work ask with a key that Work has.** The Claude key in `.env`, the computers and the Claude plan are never for Work. `mayAi` (`server.js`) says whose AI cards run, also when a
  timer starts them: a person who may sign in, and the Work of an owner who may. Webhooks, Send webhook, API call, Job, Picture, Event and Source cards ask `isOwner`, so they aren't in Work.
- **AI runs a day are counted together**, as `ai.js` gets `together`. More are allowed in Personal, for both. “Stop everything” is a person's too: pressed in Personal, it ends and holds
  what runs in Work (`agents/halt.js`).
- **A check** (`check.js`) for one thing counts in the profile it was asked in (`checkFor`). The minutes a person chose, in which risky steps go on without asking, are the person's and count in both.
  Whoever signs in with Google once more for a check keeps the profile they had open (`carried`).
- **An outside AI is connected to one of the two.** Personal's has Hetu's own address, and finds nothing in Work. Work's comes in at `/boards/mcp` (`desk/agents/README.md`, "An AI on
  one's own boards"), for the boards only: no notes, custom cards, keys, apps or graph.
  - It's made in a browser that has Work open, and lasts when that one goes back to Personal. The connection is kept under the person, with the space beside it in `space`, and each
    token says both (`src/people/own-door.js`). A call needs the two to agree, the person still to own this Hetu, and the connection to be there.
  - Work's page lists them, pauses them and answers what they ask. Personal's names none, but says how many there are, in Settings and on `/account`, where one button ends them all.
  - Calls, changes and the room for boards are counted for both profiles together. "Stop everything" can be pressed in either, and let go only in Personal.
  - Before one reaches Work's notes, its tools have to go by the held list of that space (`heldFrom` in `pieces/src/store.js`), as Personal's do. Cards can't be marked as sensitive in Work yet
    (`/desk/api/sensitive` isn't in `IN_WORK`), so that list is empty until they can.
- **"Keep this browser in Work"** (`src/people/keep.js`) is for a computer that others may see or use. Personal is closed to that browser until a passkey opens it.
  - The limit is the session's, kept here. The browser also has a mark, a cookie that only this address gets, so a session that begins there later is limited from its start.
  - `sessionOf` and `sessionEmail` answer such a session as if nobody were signed in, so whatever is for a person is closed: the other apps too, through `/verify` (403), `/account`, letting people in, and
    AIs and programs for Personal. Only what Work needs asks `anySession`: the check, signing out, agreeing to the terms, and connecting an AI to Work. Before using it somewhere new, look at what that tells.
  - Without a Work to open, it's refused, and never gets Personal instead (`keptPage`).
  - It takes a passkey to be there. `visit` opens Personal for an hour, and `unkeep` ends the limit. Each is a check of its own, used once, and Google never counts for it.
  - Beginning ends the session's checks and open answers (`during`), and so does going back early. When the hour runs out by itself the open answers end too.
  - The page clears what the browser keeps (`desk/shared/kept.js`), and the server has it drop its cached pages.
  - **What it doesn't stop:** whoever clears the cookies and can sign in to that Google account.
- **"Copy to Work…"** (`src/boards/work-copy.js`, `desk/boards/work-copy.js`) is the only way from Personal to Work, and only by the person's own press there. It's a new board in Work,
  put together as a board file is (`desk/boards/keeping.md`), with less in it: `desk/boards/keeping.md`, "Copying a board to Work". There's no way back yet, and nothing in Work says it was a copy.
- **The chats of Work's cards** are answered by Claude Code on a computer paired with Work, on the account chosen there (`client/CONTRACT.md`, "Paired with Work").
  - Computers belong to a space as boards do, so neither profile finds the other's. `src/system/work-computers.js` lists what one of Work's may do and ask for: Claude Code, and nothing else.
  - What Claude Code can do there is a list by tool and argument (`src/agents/work-agent.js`): read, test and suggest for the cards of that board. Something new for Personal isn't there until it's put on that list.
    Boards have no chat in Work yet, and chats take no files.
  - Pairing asks for a passkey, a check that counts for pairing alone. Personal's Settings says how many computers Work has, without names, and can remove them all. "Stop everything" ends runs in both.
  - A card copied from Personal brings its newest code and none of its chat, so neither does a run.
- **Room is counted together**, so Work can tell that Personal is full and nothing more.
- `test/people/profiles.test.js` puts a word in every table of the one and looks for it in all that the other can ask, both ways. A new table that
  keeps things under no address stops it, until it's written there why that's fine.

## Room for each person

Each person may keep 5 GB on this server, everything of theirs together (`STORAGE_GB` in `.env`). `src/people/allowance.js` counts it, and Settings, Storage
(`desk/settings/storage.js`) shows each person their own.

- What counts: boards, custom cards and notes with their old versions, chats, stories, tables, patches, answers, pictures, clips, the pictures styles and clips go by, and files in notes.
  What isn't counted: posters of Invite pages (30 at most), and what's nobody's own: indexes, signatures, libraries that cards load, the log, and the nightly copy.
- **Copies on a person's own computers** (`src/cards/homes.js`, `client-go/keep.go`, “Copies of files” in `client/CONTRACT.md`): files in notes of 1 MB and more go to each computer that's
  switched on for it there and let in Settings, Storage. The server keeps its own copy, so this frees no room yet. If the server's copy is missing, the file is shown from
  one of the computers. Three parts of 4 MB are held at once at most, for everyone together.
- Text always saves, also when it's full. What's large asks first: a picture and a clip before they're paid for, a picture for a style or a clip, and a
  file in a note. A refusal says why. Nothing is deleted to make room.
- A file in a note is refused by the pieces service, which is told how many bytes are left (`X-Room`), because it knows what else is on its way.
- Nobody's large things come in once less than 10 GB is left on the disk.
- While the notes can't be asked, what they said last counts. After a restart, before they have answered once, they count as nothing.
