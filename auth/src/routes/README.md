# The addresses Hetu answers

One file for each subject, asked in the order of the list in `src/server.js`. File names count from `auth/`.

## Endpoints

| Path | What |
|---|---|
| `GET /` | signed out: sign in; signed in: the desk |
| `GET /mac`, `/mac/Hetu-Client.dmg` | the Mac app for people without an account: the page that offers it, and the file, with limits of its own (`src/system/mac-page.js`) |
| `GET /account` | your apps, invitations and cut-offs, Claude connections, sign out |
| `GET` and `POST /app/allow` | a program on this computer asks to show their desk: the question, and Allow or Cancel (owners only) |
| `POST /app/pass` `{ code, secret, system, version }`, `POST /app/out` `{ pass }` | the code for that program's pass, and ending the pass from there |
| `GET` and `POST /confirm/<id>` | a form that waits for a fresh check: what it does, and going on with it, once |
| `GET /desk/api/passkeys`, `POST …/ask` `{ step, of }`, `POST …/check`, `POST …/new`, `POST /desk/api/passkeys`, `DELETE …/<id>` | your passkeys, a check with one, adding one and removing one (changes only from the desk page itself) |
| `GET /desk/api/state`, `PUT` and `DELETE /desk/api/boards/<id>` | the desk's apps and boards (changes only from the desk page itself) |
| `GET /desk/api/pinned`, `POST` to pin, `PUT` to rename, move or keep, `DELETE`, `PUT …/value` | values from cards in the bar, for an owner; `?hidden` leaves the values out |
| `GET /desk/api/boards/<id>/file`, `POST` `{ stamp, leave, hints, name, about, by }` | what a board's file would hold, and the file (for an owner) |
| `GET`, `PUT /desk/api/filed/<note>` `{ file, text }` | the words in a File card's file, as the page read them (gzipped on the way in) |
| `PUT /desk/api/files/<id>?piece=&of=`, `GET /desk/api/files/<id>`, `POST …/install` `{ plug, mind, tz }` | a board file on its way in: its pieces (gzipped), what's in it, and putting it on the desk (for an owner) |
| `GET /desk/api/packages`, `GET …/<hash>`, `POST` and `DELETE …/<hash>` | packages of cards: those here and Hetu's own, one with its code, add one of Hetu's own, remove one (owners only, from the desk page itself, as the next two) |
| `GET` and `POST /desk/api/packages/file/<id>` `{ hash }` | look into a file that was sent up like a board's, and add what was shown |
| `GET /desk/api/things?cards=…`, `GET …/items/<id>`, `PUT …/cards/<card>` `{ item, facts }` | what cards stand for, the facts of an item, and give a card its item or take it back |
| `PUT /desk/api/frozen/<card>?at=&from=&of=`, `GET …?at=` | the picture of a frozen card, in pieces of at most 64 KB, and what is kept (`at`: when it was frozen) |
| `POST /desk/api/copy` `{ board, cards }` | duplicate cards: new ones like some on a board of one's own, with what they hold, for the page to place (from the desk page itself). `linked: true` with one stack makes a copy that follows it |
| `GET /desk/api/linked-stacks`, `POST /desk/api/linked-stacks/update`, `/hand-up`, `/stop` `{ stack }`, `/clear` `{ stack, card, what, name }` | stacks that follow another one (`src/boards/linked.js`): the list, with what each has of its own; bringing one up to date, giving its own to the original, ending it, and giving one value back |
| `POST /desk/api/move` `{ board, version, cards, to, toVersion }`, or `name` for a new board | move cards to another board of one's own; both are saved, or neither (from the desk page itself) |
| `POST /desk/api/library` `{ board, cards, name, item, keep }`, `POST …/look`, `POST …/<id>/add`, `PUT` and `DELETE …/<id>` | the library: keep cards, see what saving them would update, make new ones from one, rename it and take it out (owners only, from the desk page itself) |
| `GET` and `POST /desk/api/made/trust` `{ artifact, stamp }`, `DELETE …/<id>` | the agents they trust: trust the one that wrote this version, and end it (owners only, changes only from the desk page itself) |
| `POST /desk/api/made/<id>/run` `{ stamp, fed }` | let a custom card from a file run. `fed`: what reached its cards when it was asked; 409 when something else does |
| `POST /desk/api/made/<id>/back` `{ stamp }` | take that yes back, for all its cards, with their yeses for sites and keys |
| `GET /desk/api/made/backs` | how often each custom card's yes was taken back |
| `PUT /desk/api/sensitive` `{ cards, kind }`, `POST /desk/api/sensitive/reach` `{ cards }`, `POST /desk/api/sensitive/open` and `…/close` `{ board }` | mark cards as `locked` or `private` or take the mark off (`''`), what making them private closes besides, and open or close a board's (from the desk page itself) |
| `GET /desk/api/boards/<id>/versions`, `…/versions/<n>` | a board's versions, 100 at a time (`?before=<n>` for older), and what one changed, who else holds its text and what going back to it would do |
| `GET /desk/api/boards/<id>/storage`, `?card=<id>` | how much a board keeps on the server, card by card and kind by kind, or one card of it: only sizes and counts |
| `GET /desk/api/boards/<id>/closed`, `POST …/closed/forget` `{ cards }` | the cards closed on a board, and deleting some of them for good (from the desk page itself) |
| `GET /desk/api/boards/<id>/check`, `GET …/proof`, `POST …/proof` `{ also }` | whether the versions are as they were signed, and the proof as a file; `also`: things an older proof had |
| `POST /desk/api/boards/<id>/versions/<n>/blank` `{ "all": true }` | blank one, or also the others that hold that text (from the desk page itself) |
| `POST /desk/api/boards/<id>/versions/<n>/back` | go back to one, as a new version (from the desk page itself) |
| `PUT /desk/api/boards/<id>/ai` `{ kind, who, model, hurry, cards, version }` | who runs a board's words or pictures, and which cards follow it (from the desk page itself) |
| `GET /desk/api/ai?board=<id>` | what a board's Semantic cards and starters are doing, and what its cards used |
| `GET /desk/api/ai/check?board=<id>&card=<id>` | how far a run of that card gets, step by step, and where it stops. It only looks |
| `GET /desk/api/ai/watch?board=<id>` | an event stream while the board's cards are at work: each piece of an answer as it's written, and when to look again. The next cards in line only ever get a whole answer |
| `POST /desk/api/ai/run`, `/desk/api/ai/stop`, `PUT /desk/api/ai/cards/<id>` | start or stop a chain (`{ board, card }` one card, `{ board, all: true, cards? }` whole chains), and set a card's instruction (from the desk page itself) |
| `PUT /desk/api/ai/pictures/<id>?piece=&of=`, `POST /desk/api/ai/give` | a still for a Semantic card, in pieces, and handing it to a card that waits for one |
| `GET /desk/api/ai/drawn/<id>` | a picture that one of your Picture cards made |
| `GET`, `PUT /desk/api/shots/cards/<card>` | what's on a Video card, with its clips; keep its prompt and settings. Under it: `PUT`, `DELETE refs/<id>` a picture, in pieces (`?from=&of=`), `POST make`, `stop` and `again/<clip>`, `DELETE clips/<clip>` |
| `GET /desk/api/shots/file/<id>` | a clip or a picture of a Video card, or a stretch of it (`Range`) |
| `POST /shot-pictures/<secret>/<n>?from=&of=` | a piece of a picture from an agent, for a Video card it filled in |
| `GET`, `POST /desk/api/inventory` | the person's boxes and items, or that nothing changed `?since=` a revision; one change, `{ do, id, … }`, answered with what it did |
| `GET`, `POST /desk/api/inventory/invento`, `GET …/photo?item=&n=` | what would come from the person's own Invento; bring it in, or `{ done: <item> }` once its photos are here; one photo of an item that came |
| `GET`, `PUT /desk/api/inventory/photos/<id>` | a photo; one piece of a new one, `?item=&from=&of=`. `/small` after it is the one for lists |
| `GET`, `PUT /desk/api/styles/cards/<card>` | what's on a Style card; keep its words, `{ look, always, never }`. Under it: `PUT`, `DELETE refs/<id>` a picture, in pieces (`?from=&of=`) |
| `GET /desk/api/styles/file/<id>` | a picture of a Style card |
| `PUT /desk/api/shots/limit` | `{ limit }`: the most that clips may cost you in 24 hours, in dollars |
| `GET /desk/api/made/cards/<card>/saved`, `GET …/saved/<n>` | a custom card's older saves, without what's in them, with the versions of its code; and one of them |
| `GET`, `PUT /desk/api/made/cards/<card>/readers` | which agents may read those, up to when, and the AIs that could; `{ conn, on, up_to }` lets one or takes it back. The owner only |
| `POST …/saved/<n>/back`, `DELETE …/saved/<n>` | go back to one, `{ from, code? }` (the version of the code that was shown, and an older one to go back to as well); delete one |
| `DELETE /desk/api/made/cards/<card>/saved/<older or all>` | deletes a custom card's older saves, or everything it saved |
| `GET`, `PUT /desk/api/made/cards/<card>/pictures` | the pictures a custom card holds on to, with `?from=` the last ones of those Picture cards; `{ keep }` or `{ drop }` changes them |
| `POST /desk/api/ais/boards` `{ do, id, stamp, n }`, `PUT` `{ on }` or `{ conn, auto }` | changes to boards that AIs suggest: `apply`, `cancel` or `undo`, and who has to suggest. Letting more through needs a fresh check |
| `GET /desk/api/ais/users?board=`, `PUT` `{ board, who, level }` or `{ board, who, may }` | what the owner's agents may do on one board: `who` is `agents` or a connection, and `level` null takes a line away. Allowing more needs a fresh check for just that, each time |
| `GET /desk/api/ais`, `PUT /desk/api/ais/<connection>`, `POST /desk/api/ais/answer` `{ card, id, yes }` | connected AIs, live: the event stream, a connection's pause, name and limit, and yes or no to what the card would set off (from the desk page itself) |
| `POST /desk/api/ai/decide` | yes or no to a chain waiting at an Ask me first, Send webhook or API call card |
| `PUT`, `DELETE /desk/api/ai/cards/<id>/address` | give a Send webhook card its address, choose how the text goes out, or forget the address. Only its host and its end come back. Owners only |
| `GET /desk/api/ai/cards/<id>/history`, `PUT /desk/api/ai/cards/<id>/answer` | a card's past runs, and putting one's answer back |
| `GET /desk/api/maps/<id>/<part>/code?file=…` | one file of a repo part's, at the board's commit (owners only) |
| `GET /desk/code-run/<hash>` | the sealed page a repo's code runs in (owners only) |
| `GET /desk/made/<id>/<version>` | a custom card's sealed page (owners only) |
| `GET /desk/open/…` | the boards that come with Hetu for someone who isn't signed in, and their cards' sealed pages: the same for everyone, and no sign-in (`src/boards/shown.js`) |
| `GET /shelf`, `/shelf/<pack>`, `/shelf/list.json`, `/shelf/<pack>/<hash>.hetu.json`, `/shelf/<pack>/code-<n>.txt`, `/shelf/pictures/<name>.webp` | the shelf, for anyone and without a cookie, once `SHELF=1`. Another Hetu’s page may fetch the list and the files (`desk/shelf/README.md`) |
| `GET` and `PUT /desk/api/made/<id>/howto` `{ text, was }` | how to use a custom card |
| `POST /desk/api/welcome` | the board with the guide, made if there is none (from the desk page itself) |
| `GET /desk/api/ours`, `POST …/<key>` `{ fresh }`, `DELETE …/<key>` | the boards that come with Hetu; putting one on the desk, as it was left or a new one in its place; and deleting a closed one for good (changes only from the desk page itself). `DELETE /desk/api/boards/<id>` closes one of them instead of deleting it |
| `GET /desk/api/changes` | the version of each board, artifact and Records card, to notice changes made elsewhere |
| `GET` and `POST /desk/api/records/<card>` | a Records card's rows, all or those that changed after `?since=`, and changes to them (from the desk page itself) |
| `GET /i/<token>`, `/i/<token>/picture` | a page put online by an Invite page card, for one guest: no sign-in, no scripts |
| `GET`, `PUT /desk/api/flyers/<card>` | what's on an Invite page card, with every guest's link; keep its words and guests (owners only). `POST`, `DELETE …/online` put it online or change it, take it off |
| `GET /given/<token>` | a file for an agent that Fran lets fetch files (`src/agents/given-files.js`): the address is the secret, for one whole download within 15 minutes. No sign-in, and in no log |
| `GET /site/<name>` | a website, for nginx to pass on: no sign-in, always in a sandbox. `GET /site/at/<address>`: the one that a second address shows. `GET /site/preview/<key>`: one before it goes online, for whoever has the link |
| `POST /desk/api/site/preview` `{ card, name, hash }`, `POST …/preview/link` `{ key }`, `GET /desk/site/preview/<key>` | keep a website's page to look at first, a link to it for a tab or a phone, and the page for the frame in the window (owners only) |
| `GET /friends/…`, `POST /friends/knock`, `/friends/enter`, `/friends/point`, `/friends/wish` | what a friend opens (`src/friends/`), and asking the owner to look at a card or leaving a request on it (`{ card, words }`) or replying to a comment on one (`{ request, words }`), for nginx to pass on from an address of its own. The sign-in counts for nothing there |
| `POST /desk/api/looks` `{ id, what }` | the answer to someone who asks them to come and look: `go` or `no`. What waits comes with `/desk/api/changes` |
| `POST /desk/api/visitor-wishes` `{ id, do, words }` or `{ wish, do: 'grant' }` | a request that a friend left: `take` accepts it, `leave` declines it and `say` comments on it, which its friend sees, and `grant` tells them that it's done. What waits comes with `/desk/api/changes` |
| `POST /desk/api/friends/look`, `preview`, `start`, `lead`, `live`, `less`, `stop` | showing cards to friends: what they'd see, starting it after a fresh check, and what the shown page says |
| `GET /desk/api/site?card=&name=`, `POST /desk/api/site/online` `{ card, name, hash, picture }`, `DELETE …/online?name=` | what a card would put on that website, and which are online; put exactly that online, after a fresh check for it; take one offline (owners only) |
| `GET /desk/api/site/names` | the owner's websites: which card each was put online from, and the host they're at (owners only) |
| `GET`, `POST /site/letter/<name>`, `/site/letter/at/<address>` | the message box on a website, for nginx to pass on (`src/cards/site-letters.js`): a page in a frame, and what a visitor sends from it. No sign-in, nothing after a `?`, 404 while it's off |
| `GET /desk/api/site/letters?name=`, `POST` `{ name, do, id }` | what visitors wrote, and `on`, `off`, `mail`, `no-mail`, `seen`, `delete` or `empty` (owners only, changes from the desk page itself). No tool has these words |
| `POST /desk/api/gmail/connect`, `GET /auth/gmail/callback`, `DELETE /desk/api/gmail` | connect the owner's Gmail for drafts, after a fresh check, and disconnect it |
| `GET`, `PUT /desk/api/gmail/cards/<card>`, `POST …/drafts` | what's on a Gmail card and which drafts it made; keep its words; make or change drafts (owners only) |
| `GET /desk/api/invites` | who invited whom, as one tree, and who vouches for whom, for the Invite tree card (owners only) |
| `GET`, `POST /desk/api/vouches` `{ do, email }` | whom one vouches for, who asks to vouch for them and who does; `ask`, `yes`, `no`, `end` or `end-for` (not for owners, only in Personal). The person's address goes in the body, so no log of requests has it |
| `GET /desk/api/tasks?since=`, `POST /desk/api/tasks` `{ docs }` | the to-do app's sync, for Tasks cards (owners only; changes only from the desk page itself) |
| `GET /desk/api/words`, `GET /desk/api/words/thing?id=` | the names a word in a note can stand for, and one thing with what mentions it (owners only) |
| `GET /desk/api/items` | Invento's items and boxes, for item cards (owners only) |
| `GET /desk/api/records`, `POST /desk/api/records/<card>/take` | closed cards that still have rows, and bringing them back in a new card |
| `/desk/api/made/…` | custom cards' code, what they saved, and deleting one (changes only from the desk page itself) |
| `POST /admin/desk` | the agent's board, artifact and feedback tools, as Fran (127.0.0.1 and `ADMIN_TOKEN` only) |
| `GET` and `POST /desk/api/keys`, `DELETE /desk/api/keys/<id>` | API keys: list (without the keys), add or replace, remove (each person's own; other services than `FOR_ALL` for owners only) |
| `PUT /desk/api/keys/<id>/only`, `/left`, `/paused/<Key card>`, `/cords/<Key card>` | Key cards: a key only where it's plugged in, a pause, and a yes for one cord (`fed` as below) |
| `PUT` and `DELETE /desk/api/keys/<id>/cards/<card>` | let a card use a key, or stop it (`fed` as above) |
| `POST /desk/api/keys/<id>/send` | send an allowed card's request with that key |
| `GET /desk/api/sites`, `PUT /desk/api/sites/mode` | sites custom cards may ask without a key: the lists and yeses, and how a new site is asked about (owners only, as below) |
| `POST /desk/api/sites/open`, `/blocked`, `DELETE …/<host>` | a site open to all cards, or blocked for them |
| `PUT /desk/api/sites/boards/<board>/way` `{ way, open? }` | what cards on a board may ask: `usual`, `listed` (only its own list) or `none`, and sites that go on its list with that. Anything that lets them ask more needs a fresh check |
| `POST /desk/api/sites/boards/<board>/open`, `/blocked`, `DELETE …/<host>` | a site on a board's own list (a fresh check), or blocked there (a fresh check to unblock). `GET /desk/api/sites` has these as `boards` |
| `PUT /desk/api/sites/paused` `{ on }` | pause all that cards ask on the internet, or go on, which needs a fresh check |
| `DELETE /desk/api/sites/calls/<card>` | take back an API call card's yes. `GET /desk/api/sites` has these as `calls`, and what waits as `waiting` (owners only) |
| `PUT` and `DELETE /desk/api/sites/cards/<card>/<host>` | let one card ask a site, or stop it (`fed` as above) |
| `POST /desk/api/sites/send` | send a card's request without a key |
| `GET /desk/api/storage` | how much of their room this person uses, and for what |
| `PUT`, `DELETE /desk/api/storage/taker/<computer>` | let a computer take files for the AIs that work there (`src/agents/takers.js`), after a fresh check, or no more (owners only) |
| `GET /desk/api/performance`, `/desk/api/performance/server`, `/desk/api/performance/server/history?span=<day, week, month or year>` | how the machines are doing, what takes room, and the past (the owner only) |
| `GET /desk/api/plan-use` | how much of the AI plans is used, as the owner's computers said (the owner only) |
| `GET /desk/api/computers`, `DELETE /desk/api/computers/<id>` | computers paired with the Hetu client, what each shares, and removing one (owners only) |
| `GET /desk/api/linked`, `POST /desk/api/linked/begin`, `/add` | connected apps (owners only): the list without any sign-in, where to sign in for one, and adding one with a key or none. The last two need a fresh check |
| `GET`, `PUT /desk/api/app-pages/<card>` `{ app, what }`, `POST …/look` `{ now }`, `POST …/find` `{ app, words }` | the page of a connected app that a card shows; choosing it, by its id or link; reading it again; finding one by name (owners only) |
| `POST /desk/api/linked/answer` `{ id, yes, session }` | yes or no to what an agent wants to send to one, for that use or for a session |
| `GET /desk/api/linked/changes?conn=<connection>`, `POST /desk/api/linked/end` `{ conn, app, tool }` | what an agent changed in the last day, and ending a session |
| `PUT /desk/api/linked/yolo` `{ on }` | YOLO mode: on needs Developer mode and a fresh check |
| `PUT /desk/api/linked/<id>/tools` `{ on, stamps }`, `/skips` `{ on }` | many of its tools at once, each by the stamp Fran saw, and whether its agents go ahead there without asking (on needs a fresh check) |
| `PUT /desk/api/linked/<id>/tools/<tool>`, `/agents/<connection>`, `POST …/look`, `DELETE …/<id>` | its tools, who may use it and change things there (letting in needs a fresh check, and changes one of their own), looking for new tools, and disconnecting |
| `GET /auth/apps/callback`, `GET /auth/apps/client.json` | the way back from an app's sign-in, and how Hetu introduces itself there |
| `GET /desk/api/apps`, `DELETE /desk/api/apps/<id>` | the programs that are signed in to their desk, and removing one |
| `POST /desk/api/computers/cancel` `{ job }` | stop a job on a computer, or take it out of the line there (owners only) |
| `POST /desk/api/computers/<id>/code` | a code that lets that paired computer do what its client learned since |
| `POST /desk/api/computers/code`, `/desk/api/computers/try` | a code to pair one with, and a short question to one of its models |
| `GET`, `PUT /desk/api/computers/google` `{ from }`, `POST …/google/check` | where Google is asked from, and whether it answers this server (owners only) |
| `PUT /desk/api/computers/<id>/google` `{ code }`, `DELETE` | let a computer ask Google, by the code that was compared and with a fresh check, or stop it |
| `GET /desk/api/computers/files/<name>` | the client itself, a file for each system (owners only) |
| `PUT`, `DELETE /desk/api/computers/<id>/boards/<board>` | keep a board on a computer, or stop (owners only) |
| `GET /desk/client/boards`, `/desk/client/boards/<board>` | the boards that computer keeps, and a copy of one (its own token only) |
| `POST /desk/api/home/again` | only in the copy on a computer: put Hetu's board in place of the changed one |
| `GET /desk/client/update`, `/desk/client/update/file` | the Mac app's signed update: with its own token, or with none for a computer that isn't paired (`src/system/open-update.js`) |
| `POST /desk/client/renew` | the client's half of that: the code and the old token for a new one, the same computer |
| `POST /desk/client/pair` | the client's half of pairing: a code for a token |
| `PUT /desk/client/file/<job>?at=` | a part of Google's answer, or of a file saved in a program there (its own token only) |
| `GET /desk/client/jobs`, `POST /desk/client/offer`, `/desk/client/say` | the client's line, what it shares, and its answers (its own token only) |
| `POST /desk/client/plans` | how much of the AI plans signed in there is used, once that's switched on there (its own token only) |
| `PUT /desk/api/settings` `{ "dev": true }` | developer mode on or off, for oneself (from the desk page itself) |
| `PUT /desk/api/settings` `{ "marks": false }` | hide or show the marks in sockets, for this person |
| `PUT /desk/api/settings` `{ "strongBorders": true }` | show cards' borders at full strength, or dimmed again, for this person |
| `PUT /desk/api/settings` `{ "lessMotion": true }` | cards fade in place of growing and shrinking, or are Dynamic again ("Animations"), for this person |
| `PUT /desk/api/settings` `{ "boardLoad": true }` | show how much a board asks of the device on it, or don't ("Performance on the board"), for this person |
| `PUT /desk/api/settings` `{ "look": { … }, "card": "p-…" }` | All of Hetu has this look, which that card offers, or with `"look": null` its own, for this person |
| `PUT /desk/api/settings` `{ "scheme": "dark" }` | Hetu is dark, or `"light"`, or `null` for what each device is set to ("Theme"), for this person |
| `PUT /desk/api/settings` `{ "noteLinks": "away" }` | when a link in a note asks before it opens: `away` (other sites), `all` or `never`, for this person |
| `PUT /desk/api/settings` `{ "stableLayout": false }` | things may move by themselves to look tidier, or keep their places again ("Stable layout"), for this person |
| `PUT /desk/api/settings` `{ "edge": false }` | no line round the board while an AI is on it, or again, for this person |
| `PUT /desk/api/settings` `{ "quick": ["note", "ai"] }` | the cards in this person's double-click menu, or `null` for the usual ones |
| `PUT /desk/api/settings` `{ "quickMenu": true }` | a double-click on the empty board opens the quick menu, or with `false` doesn't, as at first, for this person |
| `GET`, `PUT /desk/api/profile` `{ "open": "work" }` | which profile this session has open, and opening the other one (owners only, with `WORK_PROFILE=1`) |
| `GET` and `POST /desk/api/feedback` | feedback on Hetu: the tickets this person may see, and sending one |
| `PUT /desk/api/feedback/<id>` `{ "state": … }`, `DELETE` | move a ticket along (owners only), or delete one (its sender or an owner) |
| `GET /login?rd=` | sign in with Google, then back to `rd` |
| `POST /logout` | sign out (`everywhere=1`: every session and every Claude connection of that person); its page drops the steps to undo that the tab kept |
| `POST /invite` | `app`, `email`, `can_invite=1`: share an app with someone |
| `GET` and `POST /join` | where a friend uses an invite code: `code` |
| `POST /codes`, `/codes/show`, `/codes/answer`, `/codes/end`, `/codes/cutoff`, `GET /codes/<id>` | make an invite code, show its letters, answer someone who waits, cancel it, cut off all who came by it, and who came (owners only) |
| `POST /cutoff` | `email`, `app` (empty: every app, Fran only): cut off a person and their branch |
| `POST /unblock` | `email`: let a cut-off person sign in again (Fran only) |
| `POST /admin/trail` | Hetu's tools say what they were called to do (127.0.0.1 and `ADMIN_TOKEN` only). It only adds; nothing reads it back |
| `GET` and `POST /mail/notice`, `POST /mail/notice/send`, `/mail/invite`, `/mail/test` | Fran's notices, invites that wait, and a test email (only from this site itself) |
| `GET` and `POST /mail/stop/<code>` | the link in every email: stop email to that address, or allow it again (no sign-in) |
| `GET /admin/people`, `POST /admin/invite`, `/admin/cutoff`, `/admin/unblock` | the same for Hetu's tools (127.0.0.1 and `ADMIN_TOKEN` only). Inviting and letting back in wait for Fran |
| `GET /desk/api/allowed`, `POST /desk/api/allowed/back` `{ kind, id, stamp }` | everything the person allowed that still counts, and taking one back (from the desk page itself) |
| `POST /asked`, `POST /desk/api/ais/asked` | their yes or no to one of those, from `/account` and from the desk. A yes needs a fresh check |
| `POST /disconnect` | `app=<name>`: end the signed-in person's Claude connections to that app only (listed on `/`) |
| `GET /verify?app=` | nginx's check (404 through the public site) |
| `/.well-known/oauth-authorization-server`, `/.well-known/jwks.json` | discovery and the public key |
| `/oauth/register`, `/oauth/authorize`, `/oauth/token` | the OAuth flow Claude uses |
| `/boards/mcp` | MCP for a person's own boards and apps, with `OWN_BOARDS=1`, and for an owner's Work with `WORK_PROFILE=1`; `/boards/mcp/about` says how to sign in |
