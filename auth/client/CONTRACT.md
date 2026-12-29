# What a Hetu client has to do

The client here is written in Node. Another one, in any language, may take its place if it keeps to this page.
`auth/test/system/contract.test.js` checks that, from the outside:

```
HETU_CLIENT="/path/to/another-client" node --test auth/test/system/contract.test.js
```

This is contract **1**. The server's side is `auth/src/system/clients.js`.

## Two parts, two edges

- The **service** runs in the background on a person's computer. It pairs, holds what the person allowed, and does the jobs.
- A **front** only shows things and passes on what someone pressed. Hetu's Settings is one, the commands below are another, and
  a small window could be a third.
- Between Hetu and the service is the *line*: the four calls below, over HTTPS, all made by the service.
- Between a front on the same computer and the service are the *commands* and the settings file. Hetu can't reach either one, so
  what is shared can only be changed at that computer.

## The line

JSON in UTF-8. Every body is under 64 KB. All calls but the first carry `Authorization: Bearer <token>`.

| Call | Sends | Gets |
|---|---|---|
| `POST /desk/client/pair` | `{ contract: 1, code, name, system, version, abilities: ["model"] }`, and `"browser"`, `"open"`, `"light"`, `"tool"`, `"render"`, `"agent"` or `"card"` too from one that has live jobs, programs for files, lights, tools, renders, Claude Code for cards’ chats or a browser to draw cards with. `work: true` from one that keeps to “Paired with Work” | `{ id, name, token }`, or `{ error }` in words to show. `work: true` beside them: see “Paired with Work” |
| `POST /desk/client/renew` | `{ contract: 1, code, version, abilities, token }`: a code made for this computer, all its client can do, and the token it wants from now on | `{ id, may }`, what it may do now, or `{ error }`. See “Doing more later” |
| `GET /desk/client/jobs?run=<run>` | `run`: made up afresh each time the service starts | an event stream that stays open |
| `POST /desk/client/offer` | `{ version, offers: [{ engine, id, name, sees, on, away?, plan? }], keeps?, can?, news? }`, `engine` being `"model"`, `"picture"` or `"browser"`. `can`: the abilities this client has, which may be more than it was paired for | `{}`, and `google` to one that offers Google, see “Google” |
| `GET /desk/client/boards` | only from a service that `keeps` boards | `{ boards: [{ id, stamp }] }`: the ones to keep. A 404 is an older Hetu |
| `GET /desk/client/boards/<id>` | | the board, as JSON, to keep as it is |
| `PUT`, `DELETE /desk/client/file/board/<id>` | what was changed in that copy offline, packed (see "Boards kept") | 200, or why not |
| `GET /desk/client/update` | | `{ text, sig }`: the newest app for this computer's system, a Mac or Windows, as signed. A 404 means there is none. Without a token too, for a computer that isn't paired: only the Mac app, from version 0.15.28, and only one whose `BUILT.json` has `words` |
| `GET /desk/client/update/file` | | that app, a `.dmg` or an `.exe`. One at a time, 10 a day for each computer. Without a token: 3 a day for each internet address, and 100 a day and 4 at once for all of them |
| `POST /desk/client/say` | `{ says: [...] }` | `{ gone: [job, ...] }`: jobs to drop, and `begun`, see “Google” |
| `POST /desk/client/live/<job>` | a JPEG as it is, 500 KB at most: not JSON, and over 64 KB | `{}`. See “Live jobs” |
| `PUT /desk/client/file/<job>?at=<byte>` | up to 4 MB of an answer, as it is | `{ got }`: the bytes Hetu has. See “Google” |
| `POST /desk/client/travel` | `{ n, ok, error?, numbers?, today?, fresh? }`: the answer to a `travel` that came down. See “Travel mode” | `{}` |
| `POST /desk/client/figures` | `{ cpu?, mem, memAll, disk, diskAll }`, only from a service where someone switched that on. See “How the computer is doing” | `{}`. A 404 is an older Hetu, or one that doesn’t keep them |
| `POST /desk/client/plans` | `{ plans: [{ maker, name, tier?, limits }] }`, only from a service where someone switched that on. See “AI plans” | `{}`. A 404 is an older Hetu, or one that doesn’t keep them |

The stream has one JSON object after each `data: `, a line each. Lines that start with `:` only show that it's alive, every 20 seconds.

| Comes down | Means |
|---|---|
| `{ type: "hello", contract, name, latest, update? }` | Connected. Send `offer` now. `latest` is the newest version of the client, or empty when there's none to offer for this system: on Windows, while its app isn't among the downloads. `update: true`: Hetu has a signed one for the Mac |
| `{ type: "job", job, engine, id, request }` | Do this. For `model`, `id` is one it offered and `request` is `{ system?, messages, maxTokens? }` in the OpenAI chat format. For `picture`, see below |
| `{ type: "do", job, n, at, do }` | Something someone did to a live job |
| `{ type: "travel", job, do }` | Something for travel mode, to answer with `n` as `job`. See “Travel mode” |
| `{ type: "stop", job }` | Nobody waits for it any more. Stop the model, and say nothing |
| `{ type: "forget", chats }` | Delete these conversations, see “Agent” |
| `{ type: "boards" }` | The boards to keep changed. Ask for the list |
| `{ type: "news", kind, name?, card?, shut?, other?, n? }` | Something to tell the person here. See “News” |
| `{ type: "removed" }` | Cut off in Settings. End, and don't come back. A 401 on any call means the same |
| `{ type: "replaced" }` | Started again elsewhere with the same token. End |

What is said about a job, in order, `n` counting up from 0 for each job:

| Say | When |
|---|---|
| `{ job, n, took: true }` | At once, before its turn comes. Hetu gives up after 15 seconds without it. Time in which its own server was held up doesn’t count, and a computer that says something else meanwhile gets longer, two minutes in all at most |
| `{ job, n, begins: true }` | Of a model, once: its first piece came, which may be a thought that isn’t passed on. Until then the desk says “Starting”. Left out by older clients |
| `{ job, n, text }` | A piece of the answer. Several may be joined into one |
| `{ job, n, asks: true }`, `{ job, n, ready: true }`, `{ job, n, event }` | Of a live job: someone at the computer has to say yes first, it’s open, and something happened there |
| `{ job, n, done: true, tokens: { in, out }, cut }` | It's over. `cut`: the model ran out of room |
| `{ job, n, error, offline }` | It failed, in words for the card. `offline`: nothing was asked |

**Doing more later.** What a computer may do is fixed when it's paired, and a newer client may be able to do more. Settings then shows what (`can`) and makes a code for that computer
alone. The client makes a new token (`hetu_pc_` and 43 characters), writes it down as `next`, and sends it with the old one to `renew`. Hetu then knows the computer by the new token only, under the same id, so what was shared,
the limits, the kept boards and the cards that use it stay. Every open job ends. If the answer is lost, a 401 with the old token means the new one may count: try it before taking it as removed. A stolen
token can't do this without the code, and nobody else's code fits.

A contract that Hetu doesn't know is refused at pairing with a 400 and an `error` in words, and the code can still be used.

A type or a field it doesn't know is passed over. An engine it doesn't know gets an `error` with `offline: true`.

**Pictures.** A program on this computer that makes pictures may be shared too, as `{ engine: "picture", id, name, sees, on }`. `sees`: it can
start from a picture. `joins`, 2 to 6, if it can start from several at once: then `request` may have `images`, a list of JPEGs in base64 in the order the
prompt numbers them, in place of `image`, each at most 2 MB and 4 MB together. Hetu never sends `images` to one that doesn't say so, nor more than it says.
Whoever paired for models needs no new pairing: like a model, it takes words, gives something back and does nothing else.

- The job's `request` is `{ prompt, width, height, image? }`. `image` is a JPEG in base64, at most 2 MB, without `data:`. The client keeps
  `width` and `height` to multiples of 64 from 256 to 1536, and makes `image` the size it needs.
- The answer is one JPEG in base64, said as `text` in as many pieces as it takes, at most 3,000,000 characters. `tokens` are 0. Hetu checks
  that it's a picture, and which kind, by its own first bytes.
- It waits its turn with the models, since they share the memory. Hetu's 10 minutes include the wait.

**When things go wrong.** The service opens the stream again by itself, waiting longer each time, up to a minute, with some chance in
it. It gives a stream up after 60 seconds without a sign. Jobs go on meanwhile, with the same `run`. A `say` that got no answer, a 429 or
a 5xx is sent again with the same numbers, so Hetu hears it once.

## What it must hold to, whatever Hetu says

Hetu's server might be broken into. These are the service's own, and the tests play a hostile Hetu to check most of them.

1. It calls out only. It listens on no port, with one exception: while a browser is open for a Browser card, a proxy for that browser listens on
   127.0.0.1 alone, at a port and with a password made for that one time. The password goes to the browser through a pipe, never in a command line.
2. Hetu's address is `https://`, or this computer itself for trying things out. Certificates are always checked, and no redirect is followed.
3. It does only the kinds of job built into it, and only with what the person shared here. Hetu can't widen that.
4. A job never makes it run, open or fetch something the job names, except a browser, which goes to the addresses someone types. The request is built again from the parts it knows; a picture must be
   inside the message.
5. It has limits of its own: 20 jobs, 10 minutes and 400,000 characters for each (3,000,000 for a picture), 12 MB for one line of the stream.
6. The token is in one file that only this person can read. It's never printed or put in an address.
7. Text from Hetu or from a model's program is cleaned of control characters before it's shown in a terminal.
8. It never updates itself with something that isn't signed by a key Hetu's server doesn't hold, and never without a press at that computer.

Models answer one at a time.

## Live jobs

A live job stays open. It takes what someone does as it happens and shows pictures of what comes of it, such as a web page in a browser on
this computer. Only `"browser"` is one, and only the Go client has them.

- **Pairing:** it needs the ability `"browser"`, so a computer that was paired before needs a `renew`. Someone with a stolen token
  could otherwise offer a browser of their own and read what is typed into it.
- **Offer:** `{ engine: "browser", id, name, on }`. It’s off until someone switches it on at that computer (`browser on`). Hetu
  opens it only on a computer that the person chose, never on “any”.
- **A yes at the computer:** each time, the client asks whoever is there, says `asks`, and waits up to 2 minutes. They may allow it for
  once or until midnight. The client keeps that itself, forgets it when it ends, and Hetu has no way to answer or to change it. After a question without a yes, also one that a `stop` or a dropped line took back, it asks nothing for
  a minute, after a second in a row for 5, and after a third until someone at the computer lets it. A client with no front to ask through opens nothing. The one way around the question is a signature, see “Travel mode”.
- **Job:** a `job` as usual. It doesn’t stand in line with the models. The client says `took` at once and `ready` when it’s open, within 30
  seconds (150 after `asks`), or an `error`.
- **Commands:** `do` is `{ type, … }`, with `go`, `input`, `size` or `look` as the type; another is passed over, and so is one over 16 KB. `n` counts up from 0, and a number that isn’t higher
  than the last is passed over. `at` is how many milliseconds after the job began Hetu sent it. The two clocks are never compared: the client takes the
  earliest start that fits what has come so far, and drops a command that is over 5 seconds behind, because a press would land on something else by
  then. A `size` still counts when it’s late.
- **Pictures:** a post of its own for each, one at a time, at most 10 a second. A newer one takes the place of one that waits. A 404 means
  nobody waits for the job any more: end it. A 413 is an older nginx site. After any other failure the newest goes again a second later.
- **Events:** `{ kind, text?, on?, host?, why? }`, and for what a page asks `n`, `first`, `choices` and `at`. Hetu cuts, cleans and shows them as text.
- **The end:** `stop` from Hetu, `done` or `error` from the client. It also ends on both sides as soon as the stream drops, with no waiting for it to come back, and when
  it’s switched off at the computer.
- **The client’s own limits:** one at a time, counted until it has really closed, 10 minutes without a `go` or an `input`, and 2 hours in all. The front shows that one is
  open and whose page it shows, and the line `close` on its input closes it and takes back “until midnight”. The service doesn’t end before they have.
- The offline program’s line never gets one.

**A browser** is the one installed on this computer (Chrome, or one built like it), run out of sight. The rest is the client's to hold to:

- It has an empty profile, deleted when it closes, or at the next start after a crash. None of this person's sign-ins, passwords or keychain are in it.
- Every connection goes through the proxy, which looks each name up itself and connects to the address it checked: public ones only, on port 443, or 80 for
  plain http. No IPv6 at all, because a home's own devices have public addresses there, and nothing on a network this computer is itself on. This computer, the home network and Hetu's own domain stay closed. Ways past a proxy (QUIC, WebRTC) are off.
- A link to another program, such as a `mailto:` one, does nothing. Chrome would otherwise open the mail program without asking.
- It asks for nothing and gets nothing: no camera, place, notifications, downloads or file choosers. For a download, a file chooser or a redirect to another program the client says `said` (`why`: `download`, `file`, `program`). Only `http` and `https` pages open, and a new window opens in the
  same place.
- `go` is `{ type, to }`: an address, or `back`, `forward`, `reload`, `stop`. `input` is `{ type, event }`, with a `press`, `scroll`, `text`, `key`, `all`, `answer`, `move` (the mouse rests there), `right` (its right button), `copy`, `take`, `let` or `read` as the event.
  `size` is `{ type, w, h, scale }`. `look` is `{ type, on }`: whether anyone sees the page. While nobody does, no pictures are made.
- **What a page asks** (`chrome_asks.go`): a list that is pressed, and `alert`, `confirm` and `prompt`, which Chrome would show outside the picture. The event is
  `{ kind: "ask", n, why: "list", "alert", "confirm" or "prompt", host, text, first?, choices?, at?, on? }`. `n` is made by the client. `choices` are `{ text, no? }`, 300 at most, and `at` is the one
  it's on. `on` offers to close the page, after three questions with nothing done between them. The answer is `{ type: "answer", n, yes, text?, pick? }`, and counts once, for the `n` that still waits.
  A list's choice counts only if the list still says the same there. `asked` with `n` says that it's over. A question is cancelled after a minute, and by leaving the page; until then nothing else that's pressed reaches the page.
- `{ type: "copy", n }` is answered once with the event `copied` (`n`, `text`): what is marked in the page, 10,000 characters at most, and nothing from a password field or a frame of another site. The client never sends it unasked. An older client passes `move`, `right`, `copy` and `take` over.
- `{ type: "take", n }` is answered with one or more events `taken` (`n`, `host`, `text`, `on`: more follow, `why`: `cut` when the page had more): the words on the page, 20,000 characters at most, without what is typed in
  fields or stands in a frame of another site. The client never sends it unasked, either.
- **Agents reading the page** (`chrome_reads.go`) takes the ability `"read"` as well, so a computer that was paired before needs a `renew`, and `browser reads on` at that computer, off at first. The offer
  then says `reads: true`. `{ type: "let", at }` lets agents read one origin, and counts only if the page is there now; an empty `at` ends it. The client ends it by itself after an hour and at the first page of another
  origin, also when that one comes back. Nobody at the computer is asked: the tick there and the press on the card are the two yeses.
- `{ type: "read", n }` is answered with `pictured` (`n`, `text`: a piece of a JPEG in base64), if there's a picture, and then `read` (`n`, `host`, `text`, `on`, `why`: `cut`): the words in view, 20,000 characters at most. Instead of them
  `why` says why there's nothing: `off` (not let, switched off, over, or a question or a list is open), `moved`, `secret` (a field for a password or a one-time code is anywhere on the page, also hidden or in a closed shadow root) or `failed`.
  Left out are fields and editable parts, frames, what's hidden, nearly see-through, cut off, under something else or outside the view, and every title, address and attribute. In the picture the fields and
  frames are painted over. If the page has one that can't be found, or something moved while the picture was made, it's words only. The site is checked again just before the answer goes.
- A page that crashed or doesn't answer for 8 seconds is opened again by its address, never by sending a form again (`said`, `why: "again"`). If it happens again before anyone did something, the job ends.
- Its events: `at` and `title` (`text`), `loading` and `field` (`on`; a field has the focus), and `blocked` (`host`, `why`).
- Go can't hand a program the pipes on Windows, so there is no browser there yet.

## Travel mode

For some days, whoever a computer belongs to opens Browser cards on it with nobody there to say yes. The Go client has it (`travel.go`, `travel_proof.go`). Hetu passes everything on and
decides nothing: the client checks each signature itself, so a stolen sign-in or token opens nothing.

- **The press at home:** `travel on` at that computer. For ten minutes it takes one passkey, which has to sign a number made there; its public key comes along from Hetu then, and only then. Five at most. No press, no passkey.
- **On:** that passkey signs the last day, from anywhere: 30 days at most, by this computer's calendar. A clock that is set back gives no more days.
- **Each day, on each device:** the passkey is asked for again. What it signs names the public half of a P-256 key the browser made and can't give out. Five devices at most.
- **Each opening:** a job's `request` has `travel: { said, sig }`, `sig` being that device key's signature. Without `travel` the question comes up at the computer as ever. With one that is wrong, the job is an `error` and no question.
- **What is signed** is a text of lines, in this order and nothing else, read strictly: `hetu travel <key|on|day|open> v1`, `origin <Hetu's>`, `until <YYYY-MM-DD>` (of `on`), `device <key>` and `name <iPad…>` (`open` has no name; `key` has neither),
  and for each computer `computer <id> <number>`. A passkey signs its SHA-256 as the challenge. The client takes only its own Hetu's origin, no frame inside another site, the right site's hash, and a passkey that checked the person.
- **Numbers** are 32 random bytes from this client. Each counts once, for five minutes.
- **`do`** in what comes down: `{ do: "number", device? }` is answered with two `numbers`, `today`, and `fresh` when that device needs no passkey now. `key`, `on` and `day` have `said` and `proof: { id, client, data, sig }`, and `key` the passkey's public `key` too. `off` ends the days that are on.
- **The offer** has `travel: { ready?, waits?, until? }`, also when all three are left out: that is how Hetu knows a client can. Its answer then has `passkeys`, the ids that Hetu still knows, and the client drops any other.
- **It covers Browser cards alone**, with every limit they have. Agents can't read a page opened this way, and what an AI asks for still needs a yes at the computer.
- **It ends** on its last day, by `travel end`, by Pause, by Turn off in Hetu, and when its passkey is removed there. After 90 days unused it has to be got ready again. `travel off`, `forget` and a new pairing take back everything.
- **Kept here:** `travel.json` beside the settings has the passkeys, the devices, and the last 50 openings: when, from which device, and the first site. The front shows them.

## Drawing for another screen

A custom card that's too heavy for the screen it's looked at on, such as an iPad, is drawn on this computer. The picture goes straight to that screen over the home network, and touches come straight
back. Hetu introduces the two, says who may, and ends it. It sees neither the picture nor the touches. It's a live job, `"card"`, with the ability `"card"`, off until it's switched on here
(`cards on`), and with a question here as a browser has. “Until midnight” is for the one sign-in that asked.

- **Offer:** `{ engine: "card", id: "card", name, on: true }`, from a computer with Chrome or, on Windows, Edge.
- **Job:** `request` is `{ page, seat, size: { w, h, scale }, line }`. `page` and `seat` are stamps (SHA-256) of the card's page and of the sign-in that asks. The client fetches the page once, from
  `GET /desk/client/draw/<page>`, and draws nothing that hasn't this stamp.
- **The two describe themselves** by named fields only, `line`: `{ print, name, word, at: [[address, port]], video }` (`desk/custom/drawn-wire.js`, the same file as `client-go/draw/wire.js`). Hetu, the desk and the
  client each check every field, and each writes the text its own browser needs. Only addresses of a home network count, or the `.local` name a browser hides its own behind. The client gives both of its own. The browser there has to look up the screen's name (mDNS):
  Windows lets nothing in that it didn't ask for, so the way is only found from there. It asks for that name every 2 seconds until they meet, since Wi-Fi loses such questions. No outside
  server helps to find a way (STUN, TURN). The client answers with an event, `{ kind: "line", text }`, `text` being its fields as JSON.
- **It stands only as long as Hetu says so:** the desk asks every few seconds (`POST /desk/api/draw`, `{ do: "stands", id, n }`). Each time Hetu looks at the sign-in and the card again and sends the client
  `{ type: "stands" }`. Without that word for 45 seconds the client ends it, and Hetu does after 25 without the desk.
- **Between the two** are the picture (H.264) and two channels. `desk` has the messages between the desk and the card's page, as they'd go on the desk itself. `hand` has what a hand does,
  `{ do, id, x, y, … }` with `over`, `down`, `drag`, `up`, `wheel`, `land`, `slide`, `rise`, `drop` or `size`. No key is taken.
- **It draws as many pictures as arrive.** On `desk` the screen also says `{ shown }`, how many it showed in the last second, and `{ seen }`, whether anybody can see its page. The client counts what it drew and
  sent, and lets the card draw at most 60 a second, whatever its own screen does: fewer while the video, the network or the screen can't keep up, and none while the page is hidden
  (`client-go/draw/pace.js`, and `paced.js` in the card's frame). A CSS animation goes at the pace of the computer's own screen.
- **The browser there** is the installed one, out of sight, with an empty profile that's deleted, and no way to any address: every request is answered by the client itself. The card is in the same sealed frame as on the
  desk. A browser that draws without its graphics card is refused, since it would be slower than the screen.
- **What stays on the screen:** private, locked and live cards, what anything private or of the owner's own reaches (`desk/custom/heavy.js`: files, things, tables, mail, pages), cards of someone else's, and cards with video or sound. The desk looks before each value goes over
  (`desk/custom/drawn-choice.js`), and Hetu at each `stands` (`src/cards/drawn.js`).
- **Limits here:** one card at a time, 10 minutes without a touch, 2 hours in all. The app's menu says what is drawn and stops it. “Stop everything” on the desk ends it too, and a person may choose it again. The card there can't
  read or write the clipboard.

## Lights

Real lamps that follow a Lights card, through a Hue Bridge. The Go client does it, tested against a pretend Bridge only. It takes the ability
`light`, asked for when pairing: a computer paired before that needs a `renew`. It's a live job with rules of its own: one at a time beside a browser, with
no end but the ones below. Nothing is offered until someone at that computer connected a Bridge (`lights pair <address>`, after a press on its button) and ticked a lamp.

- **Offer:** `{ engine: "light", id, name: "Lights", on }`, one for each card that was allowed at that computer; `id` is the card's. So Hetu knows which cards reach
  something real, and it remembers them while the computer is off. A copy of a card has another id, and is a pretend room. One more, with the id `new`, says that a card
  that isn't allowed yet may ask.
- **The yes** is kept at the computer: one card, the lamps it may use (8 at most), the highest brightness, and whether a good night
  may put them out (off at first). Hetu can't see or change it. A change there ends the job within a second.
- **Job:** a live job with `{ card, name, board }`. For `new` the client says `asks` and shows both names, as what Hetu says; a yes with the lamps ticked there goes on with
  the job. A yes counts only if the ticked lamps are still the ones the question named, and a lamp ticked later isn't in it. The client can't check a card's id, so the list keeps out other cards, not a hostile Hetu: against that the ticked lamps and the limits hold. Lamps are named by the client's own ids, never by an address or by Hue's. No id is given out twice.
- **Commands:** `{ type: "light", lamps: { "<id>": [r, g, b] } }`, each 0 to 1, as a screen has them (sRGB), with the brightness in them. One number that doesn't
  fit and the whole command is passed over; a lamp that isn't allowed is passed over by itself. Only the newest is kept. `{ type: "end", how: "night" }` puts the lamps out,
  each in a slow fade and one after another, and goes on when the board closes.
- **Events:** `{ kind: "lamp", text: "<id>", why }`, after `ready`: `on` (it follows), `off` (it was off, so it's left alone), `changed` (someone changed it, so it was let go), `out` (after good night).
- **The client's own limits**, whatever Hetu sends: a lamp changes at most once a second, however many jobs begin and end, and takes a second to do it. No lamp is ever switched on.
  Before each change it reads the lamp, and lets go of one that someone changed or switched off. After 30 seconds without a color it ends.
- **The end:** lamps that still show what they were told go back to how they were. `lamps.json` beside the settings says which are held, so the next
  start can do it after a crash. It counts for six hours, and ten minutes for a good night. "Stop the Lights" in the menu, quitting and the Mac going to sleep do it too, also during a good night. The client counts the job until the lamps are back.
- **Stopped stays stopped:** after "Stop the Lights" no card gets the lamps, allowed or not, until someone at that computer lets cards use them again. That's kept with the settings, and
  the offers say `on: false` meanwhile. While the Mac sleeps, or is about to, new light jobs are refused.
- **The Bridge:** a private IPv4 address, port 443, no proxy, no redirect. Its certificate has to be signed by Hue and carry the ID it had when it was paired, on every
  connection. A job can read a lamp, set its color and brightness, and put it out. The address and the key stay in the settings.

## Strip

An LED strip that shows the light of a Real light card, through a controller with WLED on the home network. The Go client does it, tested against a pretend WLED only. It
comes under the ability `light`, so a computer that may use lamps needs no new pairing. Someone at that computer connects it first (`strip add <address>`).

- **Offer:** `{ engine: "strip", id, name: "LED strip", blocks, on }`, one for each card that was allowed at that computer and one with the id `new`, as for lamps. `blocks` is 1 to 300.
- **The yes** is kept at the computer, for one card. The question names the card, the strip, its blocks and its highest brightness.
- **Job:** a live job with `{ card, name, board }`, one at a time, beside a browser and lamps. It goes by the strip as it was set up: a change there ends it within a second.
- **Commands:** `{ type: "strip", turn, light }`. `light` is a light as [the desk's docs](../desk/docs/signals.md) give it, or null when nothing is plugged in: then WLED takes the strip back and
  the job stays open. `turn` is a whole number that goes up with each new light. Hetu sends the last one again every 4 seconds with the same `turn` and a new `age`: that says it's still there, and makes up for a
  light that was lost. After 10 seconds without a word the job ends. Only the newest is kept. A light with a wrong field is passed over.
- **Events:** `{ kind: "strip", why, text }`, after `ready`. `why` is `on`, `hidden` (WLED's live override is on), `short` (its segment is shorter than the strip), `dimmed`, or `held` (flashing was
  held back). `text` says it in a sentence for the card, and is left out for `on`.
- **The client's own limits**, whatever Hetu sends: at most 25 pictures a second, the highest brightness set there (50% at first, and all light is dimmed by it, so its shape stays), and no fast flashing. A flash is two turns, there and back, each by more
  than a tenth of the highest brightness, or by 3% of full light when it starts or ends darker than that, counted in red, green and blue each. The strip may turn twice a second and one block six times. The turns of all blocks are added up, so halves or stripes that take turns count as
  the whole strip, and so does a quarter of the blocks turning at once. What would be more waits. The count goes on from one job to the next.
  So one flash a second for the whole strip is the aim and not a promise: in some patterns a trial saw two, and three for one block. Small parts that light up one after another along the strip aren't held back, as long as the strip as a whole stays about as bright.
- **People in the room win:** a strip that is off in WLED is never switched on, and switching it off there ends the job. Hetu can't start WLED's effects or change its settings.
- **White:** light without a color of its own uses the strip's white. A job sets WLED's mix of warm and cool white, at most once a second, and nothing else. `strip.json` beside the settings keeps the old
  one, which goes back at the end or at the next start, unless someone changed it since. It counts for six hours.
- **The end:** it stops sending, and WLED goes back to its own light after 2.5 seconds. "Stop the Lights", quitting and the Mac going to sleep do it too. Stopped stays stopped, as for lamps.
- **WLED:** a private IPv4 address, port 80 for its settings and UDP port 4048 (DDP) for the light, no proxy, no redirect. What answers must say it's WLED and have the MAC address it had when it was added. That's no
  proof: WLED has no sign-in and nothing is encrypted, so anyone on the home network can change the strip or pretend to be it. Nothing secret goes there. The address stays in the settings.

## Files in programs

A File card's file can open in a program on this computer, and what is saved there goes back as the card's next version. The Go client does it,
on a Mac. It takes the ability `open`, asked for when pairing: a computer paired before that needs a `renew`.

- **Offer:** `{ engine: "open", id, name, on }`, one for each program that is switched on (`open blender on`). The list is fixed in the client:
  `blender` (.blend), `preview` (PNG, JPEG), `prusaslicer`, `orcaslicer` and `bambustudio` (STL, and nothing goes back from these).
- **Job:** `{ type: "job", job, engine: "open", id, request: { name, size, sum } }`. `sum` is the first 32 characters of the file's SHA-256. The
  client says `took`, then `asks` when someone there has to say yes, then `done` once it's open, or `error`. No path, address or option comes from Hetu.
- **The file:** `GET /desk/client/file/<job>` gives its bytes, once, within 4 minutes of the press.
- **A save:** `PUT /desk/client/file/<job>?at=<byte>&size=<all>&sha=<SHA-256 of all>` with up to 4 MB, one part at a time from 0 on. Answers: `{ got }`,
  where the next part starts, or `{ done: true }`. 409 with `got`: go on from there. 404: the job is over, and nothing more is taken. 400: this save won't
  be, so don't send it again. After anything else (503: it isn't open yet), begin the save again later.
- **The end:** `stop` from Hetu, or `DELETE /desk/client/file/<job>?why=<words>` from the client. The job outlives the line and a restart of either side.
  The client also ends it when the program was quit: seen running before, gone for 10 seconds, and the last save is in Hetu or was refused. If it
  can't see what runs, the file stays open.
- **The client's own rules**, whatever a job says: a yes for each file, unless it was opened or saved in that program here before; 20 jobs an hour, 5 open, 200 MB a file,
  4 minutes to open, a day, 50 saves and 1 GB back for each, at most one save a minute. After questions without a yes it rests, as for live jobs.
  - The program has to be the one that was switched on: the same maker by its signature, checked before the question and again before the start.
    For Blender, files that Python itself added in `__pycache__` folders are let be; anything else added, changed or missing isn't.
  - Each file gets a folder of its own under a name the client makes, and macOS starts the program. It runs no shell.
  - Blender starts with no scripts allowed and with a fixed line (`client-go/guard.py`) that keeps two things out of every save: pictures packed in from
    elsewhere on the computer, and the preview picture. Without the sign that line leaves, nothing goes back. Only versions it was tried with are used.
    Those are 4.5.15, 5.2.3 and 5.3.1, and later ones with the same first two numbers: in older ones a file could attack Blender while it is read.
  - Only an ordinary file of this person's at that very place goes back, from a copy, and only if it is what its name says.
  - A folder goes a week after its job ended, but never with a save Hetu doesn't have. `opened/log.jsonl` beside the settings lists what was opened and sent.

## One picture of a file

A File card's .blend can be rendered with Blender on this computer, and the finished picture goes back. Someone presses Render on the card for it: no
connected AI, chain or timer can. The Go client does it, on a Mac (`../client-go/still.go`). It takes the ability `render`, and Blender switched on for files.

- **Offer:** `{ engine: "still", id: "blender", name, on }`. `on: false`: the Blender there isn't 5.3.1 or a later 5.3.
- **Job:** `{ type: "job", job, engine: "still", id, request: { name, size, sum } }`, as for a file that opens in a program, and its bytes come the same way. The client
  says `took`, `asks`, `begins` once someone there said yes, then the picture as `text` (a JPEG in base64) and `done`, or `error`. `stop` ends the render.
- **What the client decides, whatever Hetu says:**
  - Each one asks, 30 a day with those that got a no, one at a time, 10 minutes and 200 MB a file at most, with 5 GB free.
  - The program has to be the one that was switched on, by its signature, checked before the question and again right before the start.
  - Blender starts as for the renders below: scripts off, in its offline mode, a bare environment, and the same look at the scene. Here EEVEE may render too. It makes
    one PNG of the frame the file is at, 3840 pixels a side at most.
  - That picture is read here, its size before all of it, and made into a new JPEG. So nothing that Blender wrote gets to Hetu, and none of its words: they're
    in `render.log` beside the settings when it failed. Of what it refuses in a scene Hetu hears only the kind.
  - Blender runs under a watcher, this client's own program once more. When the client ends, however it ends, the watcher ends Blender. The next start
    ends what both left behind, and takes the files away.
- A file can still attack Blender itself. So Hetu offers Render only for files that its owner picked, and what came back from those.

## Tools

Tools of MCP servers that someone added at this computer, for the AIs connected to its owner's Hetu (`src/agents/far-tools.js`). Only the Go client has
them. In this first step they're tools that only look, or say so of themselves.

- **Pairing:** it needs the ability `"tool"`.
- **Offer:** `{ engine: "tool", id, name, on, about, asks, fields }` for each tool that's switched on here. `fields` are what Hetu may fill in:
  `{ name, kind, about?, need?, choices?, min?, max?, most? }`, `kind` being `number`, `whole`, `yes`, `choice` or `text`. Hetu never hears of a
  server's command, its other tools, or a field that was set here. `on: false`: the tools were stopped at this computer.
- **Job:** `request` is `{ args }`, a value for each field by name. The client says `took` at once, `asks` if someone here has to say yes, the answer as
  `text`, 40,000 characters at most, and `done`, with `cut` when there was more. Or an `error`.
- **What the client decides, whatever Hetu says:**
  - Servers are added, looked at and removed at this computer alone, by full path. One that `npx` or `uvx` fetches needs an exact version.
  - All tools are off at first. One that doesn't say of itself that it only looks (`readOnlyHint`) can't be switched on. That's the server's own claim: the client doesn't hold
    the program back, and says so before a server is added. It runs as this person, so it can read and change this client’s own settings, the token included.
    An exact version doesn’t fix the packages it depends on.
  - A field that could name code, a file or an address can't be filled in by Hetu. It's left out, or set here. What the client can't check, it doesn't take.
  - Before each use it reads the server's list again. A tool that isn't the same to the letter is switched off, and gets a new ID when someone looks at it.
  - Each use asks whoever is here, through the front, with every value whole and hidden characters written out. A no holds for 10 minutes. The rests between
    questions are those of the live jobs. Someone here may let a tool through without asking, but not one that seems to show the screen or run code, or that takes a text from Hetu.
  - One use at a time, 100 a day, and 1,000 characters of values. What a server asks back is refused. Only text comes through.
  - The server runs for one use, in an empty folder, and isn't handed the client's token, settings or environment.
  - The log of uses, `tools.jsonl`, stays here. It has what was put in, who said yes how fast, and never the answer.
- The front's line `tools` on the client's input stops the one in use, and keeps them all stopped.
- The offline program's line never gets one.

## Renders

Renders with Blender on this computer, for the AIs connected to its owner's Hetu, by the same way as tools (`src/agents/far-tools.js`). Only the Go
client has them (`../client-go/render.go`), and only on Windows. It has no `"tool"` there: nothing on Windows can put a tool's question yet, and a
`.cmd`, such as `npx`, reads what it's given a second time.

- **Pairing:** it needs the ability `"render"`.
- **Offers:** `{ engine: "render", id, name, on, about, asks, fields }` for `start`, `status` and `stop`, once a scene is added here. `fields` are as with
  tools, and `picture` too once `render send on` was said here. `start` takes `scene`, one of the names added here, `size`, which is `full`, `half` or `quarter`, and `first` and `last`, two frames. `picture` takes `render`, the id that `start` answered with, and `frame`. The others take nothing.
- **Job:** as with tools. `start` is `done` once Blender runs, and the render goes on without the job or the line. `status` and `stop` never ask.
  A render that someone allowed goes on when its AI is paused in Hetu. It ends by itself, by `stop`, or with the client.
  `picture` answers with a finished frame of the render under way, or of the one that ended last, as a JPEG in base64: 3,000,000 characters at most, the
  only use that long. Hetu keeps it as a file for notes, under the limits of the files agents send, and its AI gets the line of Markdown for it, never the picture.
- **What the client decides, whatever Hetu says:**
  - Scenes are added at this computer alone, with `render add <file.blend>`. Blender opens a copy with scripts off and our own script (`scene.py`) says what's
    in it. A scene with something that could read or write elsewhere is refused: linked or unpacked files, output nodes, caches on disk, script nodes, drivers in
    Python. That catches mistakes. It doesn't make a stranger's file safe, so only add files you trust.
  - Each render uses the client's copy, and only while its SHA-256 is still the same.
  - Each start asks whoever is here, with the scene, the frames and the size. The app asks in a window of its own. Without the app the question stands in the window
    that `start` runs in, with a new number of four digits to type. Anything else is a no. Without a window there's no yes. The rests between questions are those of the live jobs.
  - One render at a time, 5 a day and 20 questions, 2,000 frames, 6 hours and 50 GB at most, and it stops when less than 20 GB are free.
  - Blender comes from Program Files alone, 5.3.1 or a later 5.3, with `--factory-startup --offline-mode --disable-autoexec`. It isn't handed the token, settings or environment.
  - The pictures go to a new folder in `Hetu renders`, in this person's home folder. Hetu never gets the folder's name, nor what Blender says: only the
    client's own words, with frames done and times.
  - No picture goes to Hetu until someone here says `render send on`. From then on the question about each render says "Its pictures may go to your Hetu", and
    that yes covers them (`render_send.go`). A render that was allowed without that line, or before it was last switched on, never sends one. Which render it was is
    only in memory, so nothing goes after a restart.
  - Only whoever asked for a render hears its id, and `status` doesn't say it. A frame is ready once Blender began the next one, or ended.
  - Hetu gives a frame's number, within the frames that were allowed, and the client makes the file's name (`frame.go`). It has to be an ordinary PNG or JPEG file
    in that render's own folder, of 200 MB and 40 million pixels at most, and no larger than was allowed or than 8,192 a side. It's made smaller than 3,840 a side if need be and encoded anew, so nothing goes along that
    Blender wrote into it. OpenEXR isn't sent. 30 a day, counted before the file is read, and one at a time.
- Blender ends with the client, however that ends. The computer doesn't go to sleep by itself during a render.

## Pictures

The Go client can make pictures with the Draw Things app, through its API Server on port 7860 or 7859, or at a place added there. It's an engine of
its own, `picture`, and off until someone shares it at that computer. A computer paired for `model` may offer it, with no new pairing: like a
model, it takes words and gives something back, and does nothing else there.

- **Offer:** `{ engine: "picture", id, name, sees: true, on, joins?, boxes?, needs? }`. `sees`: it can start from a picture. `joins`: from that many at once.
  `boxes`: it can be told where in the picture things go.
  `needs`, when `on` is false, is one of these words, and Hetu passes over any other: `closed` (nothing answers there), `silent` (something is there
  and doesn't answer, as when it's busy), `browse` (Enable Model Browser is off), `password` (it asks for one), `joiner` (no model there joins
  pictures), `model` (HTTP, and none is chosen).
- **Request:** `{ prompt, width, height, image? or images?, boxes? }`. `prompt` has at most 10,000 characters. The sides are made multiples of 64 from 256 to
  1536. `image` is a JPEG in base64 of at most 2 MB, with no `data:` in front. The client turns, scales and crops it to the size asked for.
  `images` is a list of them in the order the prompt counts them, at most `joins`, each as `image` is and 4 MB together. The client refuses
  more than it can use, and never leaves one out silently. When it joins more than two it may make the picture smaller, in about the same shape.
- **Boxes:** `boxes` is a list of at most 12 `{ name, what, box, was?, from?, words? }`, only for an offer with `boxes`. `name` has at most 60 characters and `words` 500.
  A place is `[top, left, bottom, right]`, whole numbers from 0 to 1000, counted from the top left corner of the picture. `what` is `new`, `from` (a thing taken from
  one of the pictures), `stays`, `moves` or `goes` (it's taken out). `box` is where the thing goes, or where it is when it goes away. `was` is where
  one that moves was. `from` is the number of the picture it's in, counted from 1, and only a new thing has none. One that isn't right ends the whole
  request, and nothing is drawn. They are hints to the model: things keep to them within a few percent.
- **Two ways:** the API Server speaks HTTP or gRPC, as set in the app. HTTP uses the model and settings chosen in the app, and takes one picture.
  With gRPC the client offers `joins`: it needs Enable Model Browser on there, and a model that joins pictures (FLUX.2, FLUX.3 klein, Qwen Image
  2.1 or Edit). The client then picks the model, at that computer (`draw <model>`), and its usual settings (`studio.go`). Hetu can't choose it.
  Without TLS the client speaks only to its own computer. With it, the app's certificate has to be from the app's makers. It is the same in
  every copy of the app, so this keeps listeners out but doesn't prove which computer answers: for a place added on another computer,
  someone on the same network could pose as it.
- **Answer:** `text` pieces that joined are one JPEG in base64, at most 3,000,000 characters and all in posts of the usual size. Tokens are 0.
  Hetu has to check that it is a JPEG, and its size, because a client's token could be stolen.
- Nothing else from a request reaches the app: no model, steps, count, path or address. It gets a fresh seed and makes one picture.
- Every picture is decoded and encoded again in the client, both ways, after a look at its size (40 megapixels, and 100 passes of a JPEG, at most). The app's own
  files hold the prompt and all its settings.
- `pictures <number>` is the most a day, 100 at first.
- With HTTP the app can't be told to stop (with gRPC, closing the request does it). After a `stop`, the client still waits for it before the next job, so two never run at once.
- Where Draw Things does the work is set in the app. If its Cloud Compute or another server is on, prompts go there and may cost credits. The
  client can't see that, so it says so where pictures are shared.

### With a PC's graphics card

On Windows with an NVIDIA card, the Go client can also make them with a program of its own to start: stable-diffusion.cpp's `sd-cli`, with FLUX.2 klein 4B
or FLUX.3 Image Klein (`painter.go`). It's the same engine, offer, request and answer, `joins` is 6, and each is off until someone shares it there. FLUX.3 is slower and
has `boxes`: the client writes the tags it reads, `<thing_1>` and so on, by itself from the checked list (`boxes.go`). Its files can be there or not, apart from the other's.

- **Files:** the program is in `%LOCALAPPDATA%\Hetu client\painter\program`, the models are in `models` beside it. The client knows each by its size and SHA-256
  (`painter-files.go`) and uses no others. It reads the program's files through before each picture, and refuses if there is one more in their folder. A model is read through once
  after each start, and again when it changed. The client doesn't fetch them: someone puts them there.
- **One picture, one run.** The arguments are fixed, but for the size, a fresh seed and how many pictures there are. There's no shell, no port and no other
  program: Windows ends it with the client, lets it start nothing else, and gives it 24 GB of memory at most. It has 5 minutes.
- **The words** go in a file in the picture's own folder, never on the command line. The program would read `<image:…>` or `<lora:…>` in them as a file to
  open, so every `<` and `>` becomes `‹` and `›`. It would also drop `(`, `)`, `[` and `]`, so each gets a backslash, and so does a backslash. That folder is deleted afterwards, and what a killed client left is at the next start.
- **Room on the card:** a picture needs 10 to 17 GB. If less is free, the client asks Ollama to unload the models that are shared with Hetu, and no others. Then
  it waits up to 2 minutes, and gives up with a fixed sentence. It never ends or closes anything else, such as a game.
- Pictures joined are made at full size up to 7 times 1024 by 1024 points in all, and smaller above that.
- What the program says stays in memory and goes nowhere. Hetu gets one of a few fixed sentences.

## Google

Google goes by where a request comes from, and refuses some servers. So a computer of the owner's may ask it for their cards, with the key that is
saved in Hetu. Only the Go client does it, only on a Mac, only for the main Hetu, and it's off until someone switches it on there (`google on`).

- **Offer:** `{ engine: "google", id: "google", name: "Google", on, key }`. `key` is the public half of an X25519 pair made at that computer, 32 bytes. The
  private half is in a file of its own beside the settings, for this person alone, left out of Time Machine, never in a log or a kept board. All bytes here
  are base64url without padding.
- **A code to compare:** the first 60 bits of the SHA-256 of `hetu google code v1\n` and the public half, five at a time, each a letter of
  `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`: `MN5M-9EYQ-BG4L`. Hetu sends nothing until the owner said yes to that code in Settings, and a new pair needs a new
  yes. The answer to `offer` has `google: "agreed"` or `"asks"`.
- **Job:** `request` is `{ do, model?, of?, body?, key: { pub, iv, box } }`. `do` is one of seven: `write` (`POST
  /v1beta/models/<model>:streamGenerateContent?alt=sse`), `picture` and `clip` (`POST /v1beta/interactions`), `look` (`GET /v1beta/interactions/<of>`),
  `cancel` (`POST` to its `/cancel`), `file` (a finished clip) and `models` (`GET /v1beta/models?pageSize=200`). Never an address, a header or a path. A
  line with such a job may have 16 MB.
- **`body` is text that holds JSON.** The client reads it into shapes of its own, with a fixed list of models, and writes a new one from that. An unknown
  name at any depth, one that stands twice or has other capitals, a file's address or a tool of Google's means no: `offline: true`.
- **The key** is locked for that job alone. `pub` is a fresh X25519 half, `iv` 12 bytes, `box` AES-256-GCM with its tag at the end. The secret is
  HKDF-SHA256 of the shared one, with `pub` and the computer's half as salt and `hetu google key v1` as info. The additional data is `hetu google v1`, the
  computer's id, the job, `do`, `model` or `of` or nothing, and the SHA-256 of `body` in hex, joined by `\n`. [google-example.json](google-example.json) is
  a fixed example, for both ends' tests. The client keeps the opened key in memory only, and sends it only in the header `x-goog-api-key`.
- **Never paid twice:** `took` at once, then `{ job, n, begins: true }`, alone in its post, right before Google is asked. The client asks only when the
  answer is a 200 that names the job in `begun`, and only within 10 seconds of sending that post, counting sleep. Anything else is a no. After a lost answer the same post
  goes again. Once the first byte went out, nothing is asked again.
- **The answer:** `{ job, n, status }` with Google's, and once Hetu has that, the rest: `text` for words as they come, and parts by `PUT` for what is longer,
  `at` counting from 0. 8,000,000 bytes at most, with the key cut out if it's in there. Then `done`, or an `error`; without `offline: true` it may have cost
  something.
- **`file`** first looks if the clip is ready, and if not, answers what Google said. Then parts of up to 4 MB, 64 MB in all, and
  `{ job, n, done: true, size, sha }`. Where the file is comes from Google, never from Hetu: only `https`, only under `googleapis.com` or
  `googleusercontent.com`, and there without the key.
- **The connection** is made for that one request, with no proxy, and goes nowhere else when Google says so.
- **The client's own limits:** 100 pictures, 300 texts and 5 clips a day, unless someone sets other numbers there, noted down before each is sent. Two at
  once. `google off` ends new ones, and the line `google` on the input of `start --front` stops what is being asked.

## Claude Code as a model

The Go client can offer Claude Sonnet, Opus and Haiku through Claude Code, when that is installed on the computer and signed in with a
Claude plan. They're `model` offers like the others, with `away: true` and `plan: true`. It's for the person whose computer and plan it is.

- It's off until someone shares one of them at that computer.
- The client runs the installed program as it is, and never reads its sign-in. It accepts only a sign-in with a plan, and gives the
  program an environment without any key or other address.
- A question can hold several pictures, such as those of a Style card, within the size of a line. They go to Anthropic with the text.
- The program gets text and pictures, and nothing else: no tools, MCP servers, settings, hooks, skills or saved conversations, in an empty
  folder made for that run. Settings and hooks that a computer's administrator manages still apply.
- What the program says it has is checked at every run, and the run is stopped if that is more than nothing. A version not seen before is first tried
  with a fixed line, because the program says so only once it has the question.
- `daily <number>` is the most answers a day, 40 at first. Every start counts, and the count is on disk. When the plan reaches its limit,
  or would go on to paid extra usage, the client leaves it alone until the next day. The program says so only
  during an answer, so where paid extra usage is on in the person's Claude account, one answer may be billed before it stops.
- In the offline copy the client first sees if it reaches `api.anthropic.com`, for at most four seconds. If not, the card is told right away that Claude needs the
  internet, with `offline: true`, and nothing is counted.

## Agent

Claude Code that works on one card, or answers about one board, with a few tools of Hetu's own and none of the computer's. Unlike "Claude Code as a model" it takes several steps,
and it goes on with the same conversation. The Go client does it on a Mac, on Windows and on Linux, with Claude Code 2.1.358 or newer that is signed in with a Claude plan.

- **Pairing:** it needs the ability `"agent"`. A computer paired before gets it by `renew`.
- **Offer:** `{ engine: "agent", id, name, on, away: true, plan: true, alone: true, needs?, day? }`, one for each Claude model that is switched on for it there: `claude-sonnet`, `claude-opus`, `claude-haiku`, in that order.
  Off at first. While `on` is false, `needs` says why: `"limit"`, the day's answers or the plan are used up; `"missing"`, Claude Code isn't installed; `"old"`, it's older than that; `"signin"`, it isn't signed in with a Claude plan; `"account"`, it isn't signed in with the account chosen for Work. The day's number is one for all models together.
  `day`: `{ card: [used, most], look: [used, most], full?: true, opens?: true }` is how the day stands, for chats and boards apart. `on` stays true until both are used up, so Hetu waits with a card's
  message by itself when `card` is. `full`: the plan itself said no more today. Without `day` the client is an older one. It's offered again after each answer, right after a number was changed at that
  computer, and when a new day begins there. A run refused for this says `needs: "limit"` beside `error` and `offline`.
  `alone`: the client says at its computer, before Claude Code is switched on and where that's shown after, that a routine can start it with nobody pressing. Hetu sends a routine's job only to one that says so.
  Such a job is like any `"card"` job, always `fresh`, and counts among the chats of the day. Its tools have the same names and are about the boards' tabs. Hetu has the conversation deleted right after.
- **Showing the number:** while `opens` is there, `{ type: "show", what: "agent-day" }` down the line opens the client's Settings at the number of answers in chats, for an owner who pressed for it in
  a chat. Nothing else in it counts, and an unknown `what` is passed over. The window doesn't take the keyboard, takes no press for its first 0.6 seconds in sight, shows the number as it is, and says which Hetu opened it. The client lets it come once in 30
  seconds and 5 times a day, and not again that day after it was closed twice with the number as it was. It never comes later: not when that computer just woke up, is locked, or has a question open.
- **Job:** `{ type: "job", job, try, engine: "agent", id, request: { for, chat, fresh, system, words, pass } }`. `job` is 24 hex characters, new for every try.
  - `for`: `"card"`, a card's chat, or `"look"`, a question about a board.
  - `chat`: 32 hex characters, for `card` only. It names the saved conversation. `fresh`: begin it. Otherwise go on with it, and if it isn't there say `{ job, n, lost: true }`, which ends the job.
  - `sum`: sum the conversation up before the answer, if it's long enough. The client starts Claude Code with `--autocompact 100k` then, which sums up from about 70,000 tokens on and keeps the new message whole. It isn't sent with `fresh`, and a client that doesn't know it goes on with the whole conversation.
  - `system`, at most 8,000 characters, and `words`, at most 100,000, are text for Claude Code and never options. The client puts the line "From Hetu:" before the words, since Claude Code
    takes a text that begins with `/` as a command.
  - `pass`: `hetu_run_` and 43 characters, good for this job alone.
- **Tools:** one MCP server (streamable HTTP, plain JSON answers) at `<Hetu>/desk/client/live/agent/<job>`, an address the client puts together itself, with the pass as the bearer token.
  `card` has `card_read`, `card_suggest` and `card_test`; `look` has `xray_board`, `xray_card`, `xray_parts` and `xray_show`. The names are a fixed list in the client.
- **What the client says:** `took` at once. Before it starts Claude Code, every 20 seconds and right after the computer wakes it asks `GET` at that same address with its own token: 200 is go on, 404 is over.
  `{ job, n, text, new: true }` begins a new message, and what came before it isn't part of the answer. Then `done` or `error`.
  - What Claude Code says of a summary goes to Hetu, whether Hetu asked for it or not: `{ job, n, sums: "begins" }`, then `sums: "done"` with `from` and `to`, the tokens before and after, or `sums: "failed"`, when it goes on with the whole conversation. Only those numbers: the summary stays on that computer.
  - `held`, with `done` for a `card`: how many tokens the saved conversation takes, by the last request's `usage` (input, written to the cache and read from it). Without it Hetu doesn't offer to sum up.
  - Claude Code goes on by itself, in the same run, after it summed up a conversation that got too long and after an answer that broke off. It writes a `user` line with `isSynthetic` then, which isn't the end:
    the run is over at its `result`. Text that was cut off in the middle of a block goes on without `new`. Turns, time and the plan count as before.
  - `cut` with `done` means that the last words aren't a whole answer. Hetu then goes on with the conversation once, as a new job for the same message. Clients up to 0.15.35 also send it where Claude Code would have gone on.
- **Forgetting:** `{ type: "forget", chats: [id, ...] }` comes down the line. The client deletes those conversations and says so with `POST /desk/client/live/agent/forgot`, `{ chats }`. Hetu
  sends them again after each `hello` until then.
- **The client's own limits**, whatever Hetu says: `card` 2 at once, 10 minutes, 30 turns, 100 answers a day; `look` 1 at once, 3 minutes, 15 turns, 40 a day; one answer at a time in a conversation. Someone at that
  computer can change the numbers a day. They're noted down before each run and outlive a restart. It stops when the plan's limit is reached, when paid extra usage would be next, and when Claude Code hasn't
  said how the plan stands before a second turn.
- **What it holds Claude Code to:** no tools of its own, no settings, skills or commands from files, no question it could answer with yes, and an empty folder. Before anything is taken from it, what it says it started with is
  compared with that: another tool, server or plugin, a key in place of the plan, or an older version ends the run. The pass is in a private file that is deleted, never in the command line or the environment.
  Claude Code tells the model which folder it runs in, so the name of the account on the computer goes to Anthropic with the words.
- **Several computers:** a run whose computer hasn't said a thing for 150 seconds, its question whether it's still wanted included, is over for Hetu and may begin on another one. What keeps two from answering the same message is that Hetu refuses the pass and the answer of a run that's over.
  The first may still go on for a while. That the client ends it after about a minute without Hetu, and asks first after a wake, only saves use of the plan.
- **The end:** `stop` from Hetu, the time, a minute without Hetu, "Stop Claude Code" at the computer, or switching it off. Claude Code is ended with everything it started.
- **Saved conversations** are Claude Code's own files, plain text in `.claude` in the home folder, which any program that runs as that person can read. The question at switching on says so. They're deleted when Hetu says so, 30 days
  after the last message, when it's switched off, and when the computer is removed or told `forget`; if the client was off then, at its next start. A `look` saves none.

## Paired with Work

A code made in the owner's Work (`../src/people/README.md`, "Personal and Work") pairs the computer with Work alone. Hetu answers `work: true`, and only a client that sent `work: true` with the code gets in, because an older one would
answer with whatever account is signed in. Which of the two it is goes by the token from then on: no job names a space, a folder or an account.

- **Claude Code alone.** The client keeps `work` in its settings and passes over everything else in them, whoever switched it on. It has no other Hetu beside it, and one that has can't be paired with Work. Hetu takes only the ability and
  the offers of `agent`, and answers 404 to such a computer for all but `renew`, `offer`, `say`, `jobs`, the agent's own address, and updates.
- **One account.** Someone at the computer chooses it (`agent account`), after seeing its address and organization. Right before each run, in the same folder and with the same surroundings, the client asks Claude Code who is signed in, and
  nothing is sent unless both are the chosen ones. If Claude Code can't name both, runs on a key or goes through another cloud, that's a no too. Before an account is chosen no model can be switched on.
- **Hetu isn't told which.** It hears only `needs: "account"`. The account stays in the client's settings and in what a front shows.
- Choosing another account deletes the conversations the old one had, and so does pairing the computer anew, which forgets the account as well.
- **A gap that's left.** Someone could sign in with another account in the moment between the question and the start of Claude Code. Then that run goes on with the other one, and the next one doesn't.
- Two accounts side by side on one computer aren't possible yet. With an account of its own on the computer, work is kept apart better.

## Boards kept on the computer

A service may keep copies of boards, for a program on the same computer that opens them without the internet. The Node client doesn't.

- It's off until someone switches it on at that computer (`boards on`). Only then does the offer say `keeps: true` and does the service ask
  for boards. Hetu can't switch it on.
- It asks for the list at `hello`, at `boards` and every minute, and fetches a board only when its `stamp` is new. A board that isn't
  listed any more is deleted. Anything but a list changes nothing.
- A board goes into `home/boards/<id>.json` beside the settings, for this person alone. The service only checks that it's JSON: it
  never reads or runs what is on it. An `id` has letters, digits, `-` and `_`, 64 at most. The limits are 200 boards, 16 MB each and 200 MB together.
- What was changed there comes back as `home/back/<id>.json`, which that program writes whole or not at all. With each list the service sends
  one that is new, for a board on the list, before it fetches copies, and those that Hetu couldn't take the last time come after the others: `PUT /desk/client/file/board/<id>` with the file packed by gzip, 4 MB at most, also before
  packing. It doesn't read it. 200: Hetu has it. 404, 408, 429, 5xx or no answer: again with a later list. Any other 4xx: not that file again. A 401 ends the line. It
  notes the file's SHA-256 in `home/back.json`, so a restart sends nothing twice. When the file of one that Hetu took is gone, it says so
  once: `DELETE /desk/client/file/board/<id>`. A board that only left the list says nothing.
  On Hetu a set of changes waits for the owner's yes, so nothing sent here changes a board. The next copy says `back: { sum, how }`: which one was brought in (`in`) or left out (`out`).
- `boards off`, `forget` and being removed in Settings delete the whole `home` folder, with changes that weren't sent. `models --json` counts those (`unsent`), so that a menu can ask first.
- While that program runs, it has `home/line.json`: `{ hetu, id, name, token }`, with a token made for that run. The service then holds a second
  line to it, as above, with the same models and the same queue. `hetu` has to be `http://127.0.0.1:<port>`, and the file has to belong
  to this person and be closed to others. The second line never says `keeps`, and what happens to it changes nothing for the first.
  Whoever runs the program deletes the file once it has ended, a crash included. The service gives up after a few calls that nobody answered.

## Boards that live on the computer alone

Someone can use the Mac app without an account. Their boards are in a folder of their own, `mine`, beside `home`, and a second run of the same program opens
them. The Go client has this, once someone chose it there (`mine on`).

- **The line** to that program is as the one above, from `mine/line.json`, and is held whether or not the computer is paired. From it the service takes only `hello`, `job`, `stop`,
  `removed` and `replaced`, does only model jobs, and offers only the models picked for these boards (`mine share <model>`). They write, and run on this computer; that is looked at again before each answer.
- **That list is apart** from what a Hetu may use, in `own.json` beside `client.json`. Pairing offers none of it to a Hetu, and a Hetu's models aren't on it.
- **Nothing that comes from a Hetu leads there:** no message reads, lists or changes `mine` or `own.json`. `forget`, `boards off` and being removed leave both. Only `mine delete` removes
  them, and not while the program has them open.
- **Without a pairing** `start` runs only the models and this line. It opens no line to a Hetu and looks at none for a copy's program. Its state is `alone`. Once this computer is paired it goes on with
  that Hetu by itself. `start --alone` does the same on a computer that its Hetu removed, whose old token is still in the settings. The apps do that by themselves when these boards were chosen.
- **A newer version:** without a pairing the service asks for the signed text itself, at `https://hetu.home.test` and nowhere else: `GET /desk/client/update`, with no token and
  nothing about this computer, though the server sees the address it comes from. The client compares the version in the signed text itself. It asks once a day at most, counted across restarts; a try that nobody answered doesn't count, and is made again an hour later. The text has to be signed and later, as below.
  A 401 or 404 is nothing new. `update` fetches it after a press, as below, also without a token.

## Who asks

A job that someone at the computer may be asked about can say who it's from: `by`, beside `request`, is `{ card, name }` for a card or `{ name }` for an AI. Hetu
sends it for browsers, files, pictures of files, tools and renders; for lights the client takes the card from the request.

- It's only for showing, and nothing else goes by it. The name stands apart from the client's own words, with characters that don't show written out.
- The client makes the card's address itself, `<the Hetu it's paired with>/?card=<card>`, if the ID looks like one. An address is never taken from Hetu.
- Opening the card doesn't answer the question.

## How the computer is doing

A service may say how busy and how full its computer is, for the Performance page in Hetu's Settings. The Go client does, on a Mac, on Windows and on Linux.

- It's off until someone switches it on at that computer (`figures on`). Hetu can't switch it on, and has no way to ask.
- Every 5 minutes it sends five numbers and nothing else: `cpu`, 0 to 1 over ten seconds, left out if it can't be read; `mem` and `memAll`, `disk` and
  `diskAll`, in bytes. With a graphics card it can read, three more: `gpu`, 0 to 1 over the same seconds, `gmem` and `gmemAll`, in bytes (`gmem` counts what the driver keeps for itself, which `nvidia-smi` lists apart). Never the name of a program, a file, a window or a disk. The service doesn't look at them either.
- On a Mac they come from the system's own `vm_stat` and `iostat`, by full path and with fixed arguments, and from the system itself.
  On Windows they come from the system, and an NVIDIA card's from the library its driver puts in Windows' own folder (`nvml.dll`).
- They go to the main Hetu alone, not to another one or to the offline program. No new pairing is needed.
- Hetu keeps them for the owner's computers only, one reading in about 5 minutes: more gets a 429. It checks that they are numbers that fit.
- `figures off` stops it at once, also a reading under way. Hetu keeps what it has.

## AI plans

A service may say how much of someone's AI subscriptions is used, for "AI plans" in Hetu's Tokens used and the tool `plan_usage`. The Go client does (`plan_use.go`).

- It's off until someone switches it on at that computer (`plans on`, or "Show my AI plans in Hetu"). Hetu can't switch it on, and has no way to ask.
- Every 10 minutes it asks each maker's own program there: Claude Code (`get_usage` on its control line) and Codex (`account/rateLimits/read` of `codex app-server`).
  They use the sign-in they have. The client never reads that sign-in, sends no question to an AI, and uses nothing of the plan.
- `{ plans: [{ maker, name, tier?, limits: [{ name, used, resets? }] }] }`. `maker` is `[a-z0-9-]`, 24 at most, and only tells plans apart. `name`, `tier` and a limit's `name` are
  shown as they are, 40 characters at most. `used` is 0 to 1, and `resets` Unix seconds. 8 plans at most, with 1 to 12 limits each. So another maker needs no change in Hetu.
- `limits: null`: signed in, but it couldn't say now. Hetu keeps the last reading. A plan that isn't in the list is forgotten.
- `plans off` sends `{ plans: [] }`, and Hetu forgets all that this computer said.
- They go to the main Hetu alone. It takes them of the owner's computers only (404), once a minute at most (429), and keeps only the last reading, for a day.

## Staying awake

A computer that sleeps can't answer. A service may keep it from going to sleep by itself. The Go client does, on a Mac and on Windows.

- It's off until someone switches it on at that computer (`awake on`). Hetu can't switch it on, isn't told, and has no way to ask. The app offers it once.
- It holds only while the service runs and the computer is plugged in, looked at every 30 seconds. It ends with the service, however that ends.
- It changes none of the system's power settings: on a Mac it runs the system's own `caffeinate -i`, on Windows it calls `SetThreadExecutionState`. The screen
  may go dark. A closed lid still puts a laptop to sleep, and so does whoever chooses Sleep.

## Copies of files

A service may keep copies of the large files in the person's notes. The Go client does. Hetu's server keeps its own copy of each.

- **Two yeses:** it's off until someone switches it on at that computer (`files on`, with the most GB it may take, 20 if nobody says). Then the offer is
  `{ engine: "keep", id: "files", name, on }`. Hetu sends nothing until the person let that computer in Settings, Storage, after a fresh check that it's
  them. So it needs no ability of its own, and no new pairing.
- **Jobs:** `engine: "keep"`, `id: "files"`, and a `request` with `do`, `sum` (the file's SHA-256 in 64 lowercase hex digits) and `size` in bytes. There are two.
  - `take`: keep this file. The service gets its bytes from `GET /desk/client/file/<job>`, which works once and only while the job is open, and says `done` once
    the file is there. If it's there already, it reads it again, and fetches it only if it isn't as it should be.
  - `give`, with `part` counting up from 0: send that 4 MB of it, the last one shorter, to `PUT /desk/client/file/<job>`. Once for each job, within 90 seconds.
- **There is no job that deletes.** Hetu can't have a copy removed. Switching this off, or `forget`, leaves the copies too and says where they are.
- An `error` with `offline: true` says that it couldn't be done now. With `false`, the copy itself is gone or changed, and Hetu sends the file again.
- Hetu checks each part against a hash it made from its own bytes, right after a copy, once a week for two parts picked at random, and before any of it reaches a page.
- **The client's own limits:** a file is named by its hash, in a folder for that Hetu alone; a link is never followed, and a file with a second name isn't used. Only
  this person can read them. They're plain files, never opened or run. It comes under another name until all of it fits. 2 GB for one file, one coming at a time, and 10 GB of the
  disk stays free.
- They come from the main Hetu alone, not from another one or the offline program.

## Files for your AI

A service may put files from cards and notes on its computer for an AI that asks Hetu for them, so the AI can work with them there. The Go client does, on a Mac and
on Windows. Unlike copies, these are few, short-lived and in a folder the person can see.

- **Two yeses:** it's off until someone switches it on at that computer (`hand on`). Then the offer is `{ engine: "hand", id: "files", name, on }`. Hetu sends nothing until the
  person let that computer in Settings, after a fresh check that it's them. There's no question for each file.
- **The job:** `engine: "hand"`, `id: "files"`, and a `request` with `name`, `called`, `sum` (SHA-256 in 64 lowercase hex digits) and `size` in bytes. The service gets the bytes from
  `GET /desk/client/file/<job>`, once. It answers with `text`, the file's path there, and then `done`. An `error` has `offline: true`.
- **The path** can hold the person's user name. It's for the AI that asked and nobody else, and is in no log, here or in Hetu.
- **Names are made here.** Of `name` only the ending counts, and only one of these: pdf png jpg jpeg webp gif avif mp4 m4v webm mov mp3 m4a wav ogg flac glb gltf stl obj ply 3mf step stp
  blend csv tsv txt md json. Any other becomes `.bin`. `called` is what the person knows the file by. It's shown to them, up to 200 characters, and used for nothing else.
- **The folder** is `Hetu files` in the person's home folder, with a new folder in it for each file. It's opened without following a link. A file is made anew, under another name
  until its size and sum are right, can't be run, and carries the system's mark for something from elsewhere. If it can't be marked it isn't kept.
- **Limits of the client's own:** 200 MB for a file, 2 GB in all, 20 in 24 hours, those that failed included, one at a time, 10 minutes for each, and 10 GB of the disk stays free.
- **Deleted** after 24 hours, or at the next start if the service didn't run then; when it's switched off; with `hand clear`; and when this computer leaves Hetu or is removed. Only what is on
  the client's own list (`handed.json`) goes, and never a file that was changed. One that a program has open is tried again.
- A file is never opened, unpacked or run by the client. It can still hold words that try to mislead the AI, or a script (.blend), so Hetu's answer to the AI says that it's data.
- They come from the main Hetu alone, not from another one or the offline program. A file on its way counts as something under way: `hand` in the state says how many.

## Pictures for friends

A service may make pictures for friends of the person whose computer it is, with their words and their pictures (`src/system/loans.js` has Hetu's side). The Go client does on
Windows, with the graphics card and FLUX.2 klein 4B alone. The service can't check whose job one is: Hetu says so. So what must hold even with a broken Hetu is held at the computer.

- **It's off** until someone says `lend on` at that computer. That makes a `term`, 32 random hex digits, which `lend off`, `forget` and pairing again delete. The next `lend on` makes another.
- **Offer:** `{ engine: "picture-lent", id, name, sees: true, joins, on, term, used, most }`, sent for as long as it's switched on, also while the model can't run (`on: false`).
  A connected computer that offers none lends nothing, and Hetu ends all loans of it. `used` of `most` pictures were made today for all friends.
- **The job:** `engine: "picture-lent"`, and a `request` with `loan`, `term`, `called`, `words`, `frame` and `pictures`. `called` is what the person here calls the friend, 40 characters at most, and never an
  address. `words` has 4,000 characters at most, `frame` is `square`, `wide` or `tall`, and `pictures` holds up to three JPEGs or PNGs in base64, 2 MB each. Nothing else of a request is read: no size, steps, seed or model.
- **The answer** comes as for `picture`. An `error` is one word and never a sentence: `busy`, `game`, `memory`, `off` and `day` when it didn't begin, `needed`, `game`, `off` or `stopped` when it was ended, `picture` when one of
  theirs couldn't be read, or `failed`. They're for the person whose computer it is. Hetu gives the friend a sentence of its own.
- **It never waits and never pushes.** It's refused while anything else of Hetu's is under way there, while something fills the screen, the graphics card is at work or has too little room. No model is unloaded for it. Once it
  runs, a job of the person's own, a card of theirs drawn there for another screen, a full screen or a graphics card that runs full ends it at once, with its program.
- **The term is read from the disk** before it begins and each second after, so `lend off` works without the internet.
- **`lend <number>`** is the most pictures a day for all friends, 30 at first. It's counted on the disk before the program starts, and one that was ended counts.
- **A friend's picture** is looked at for its size first (8,000 a side and 25 million points at most), decoded for ten seconds at most, and written anew. The program gets the copy, never the friend's own bytes.
- **What's kept:** the words, those copies and what was made, for 7 days and 2 GB at most, in `friends` beside `painter`. On Windows only this person's account and the system may open it. Names of files are made here. It's swept at the
  start, each hour, and whenever a front asks for `models --json`. `lend clear` deletes it, and so do `forget` and being removed in Settings.
- **Hetu can't ask for any of it**, and no job names it. An MCP server whose command names that folder or one around it isn't started while the folder is there. A server that finds its folders another way can't be told.
- The log and Hetu's answers have no name, words or pictures. The state of a front has `lent`, the name, and the line `lent` on its input stops the picture under way.

## More than one Hetu

The Go client can serve up to three other Hetus beside the one it was paired with first. `pair <code> --at <address>`, typed at the computer, adds one. It pairs with the ability
`model` alone, and has a line, a token and a `run` of its own. None of this needs anything new from a Hetu's server.

- **What it gets:** answers from the models someone picked for it (`other <address> share <model>`), and nothing else. They are ones that write and whose program is on this
  computer and doesn't say they run elsewhere. If Ollama can't say, the model isn't lent. A program that passes questions on without saying so can't be told apart.
- **The client holds that**, in the offer and again before each answer. From that line it takes only `hello`, `job`, `stop`, `removed` and `replaced`, and refuses every other engine.
- **The main Hetu goes first.** Its jobs have a waiting line of their own, and one that comes ends an answer that is under way for another Hetu. The others take turns.
- **Limits for each:** 5 jobs, 5 minutes, 100,000 characters, and 200 answers a day unless someone sets another number here. A day's count outlasts a restart, and an answer that was ended counts.
- **What it hears:** errors in fixed words, with nothing about the programs here or the other Hetus. It can tell from the wait that the computer is busy.
- **An end counts for that line alone.** After `removed` or a 401 the client deletes that token at once and keeps the address, to show it.
- They are in `more.json` beside `client.json`. An older client leaves that file alone, and doesn't serve them. `forget <address>` leaves one Hetu, and `forget` all of them.

## Updating the app

Only the apps for the Mac and Windows have this, and only when someone presses Update in its menu. Hetu can say that there's a newer one, and nothing else: it can't
start a download or bring up a window.

- `text` is `hetu-client-update 1`, the system (`mac-arm64` or `windows-x64`), the version, the day it was signed, the size and the SHA-256 of the file, a line each, and nothing
  more. `sig` is an ECDSA P-256 signature over it, in base64. Version, day, size and hash count only as they are in that text.
- An app takes only a text with its own system's name.
- It has to be signed by a key in `../client-go/update-keys.txt` and be later than the version that runs. The numbers are compared as numbers.
- An update signed by the second key retires the first at that computer, for good, once that version runs there.
- The file goes into a new folder for this person alone, 200 MB at most, and is deleted if it isn't the signed one. Its signature is checked before
  anything opens it. (A program that already runs as this person could change it after that, but it could change the app itself too.)
- The old app is moved aside, not deleted, until the new one runs. If the new one doesn't, the old one goes back.
- An update brings no new permissions: whatever is new in it is off until someone switches it on there, and the switches stay as they were.
- A front doesn't put it in place while an answer is on its way, Google is being asked, a browser is open for Hetu, or a file is open in a program: saves only go back while the client runs.

On Windows the download goes into the app's own folder. Its version entry has to be the signed version too. The new app takes no jobs until it has settled there, and a version that went back is offered as one that didn't start. Only the installed app does this: a copy that was only run says that there's a newer version, and the person downloads and opens that file, which asks before
it takes the old one's place. So do versions before 0.15.25. The client for a terminal says it too, and has no update.

## News

Hetu can tell the person at the computer that something happened, as a notification of the system's.

- `news` in the offer lists the kinds they want here: `yes`, `done` and `answer`. All are off until switched on at that computer (`news yes on`). Hetu can't switch one
  on, and sends only what the last offer listed. No new pairing is needed: an older client leaves out `news`, and passes over the message.
- `kind` is `yes` (something waits for a yes), `done` or `failed` (a render, a clip, or a chain that ran for a minute or more; both go with the switch `done`), `answer`
  (a card's chat, or a wish), or `over`: nothing that was told about waits any more, so the notification that asks goes away.
- `name` is the card's name, only if agents may read the card. The client takes quotation marks out of it. `shut` is a private card and `other` one made by someone else: both come without a name. `n` counts what waits, if it's more than one.
  Nothing says what's in a card, what was asked or what was answered.
- The client writes the words, and makes the address itself, as under “Who asks”. A press opens that card and answers nothing.
- It takes news from the main Hetu alone, not from another one or the offline program: at most one of a kind in 2 seconds and 30 an hour. Nothing of it goes in a log.
- Hetu sends it to the same person's computers only. It stays quiet about a board that's in view, and while everything is stopped. After a question, the next is told about ten minutes
  later at the earliest, or once the person has answered one in Hetu. The rules are in `../src/agents/pings.js`.

## The commands

`pair <code> [--at <address>]`, `models`, `share <model>`, `unshare <model>`, `place <address>`, `start` and `forget`, as in
[README.md](README.md). A failed one exits with a code that isn't 0. `start` runs until it's told to stop (SIGINT, SIGTERM), is replaced
(exit 0) or is removed (exit not 0). `share` with no name shares the only model there is, and with several it lists them and fails. `share` and `unshare` count within a few seconds in a service that is running.

`tools add <program> <words…>` adds an MCP server here, and `tools` alone lists them, with what else can be done.
`render add <file.blend>` lets the AIs ask for renders of a scene here, on Windows, and `render` alone lists the scenes. For a front `models --json` has `render`: `{ scenes, why, pictures, sends }`, or null where none can be asked for;
`sends` is what `render send on` and `render send off` set.

`strip add <address>` connects an LED strip with WLED, and `strip` alone lists what else can be done.

`mine` shows which models the boards that live here alone may use. `mine on` lets the client run without a Hetu, `mine share|unshare <model>` changes the list, and `mine delete` deletes the boards and the list.

`other` lists the other Hetus. `other <address> share|unshare <model>`, `daily <number>`, `on` and `off` change what one may use.

`google on|off` lets Hetu ask Google from here, `google pictures|texts|clips <number>` is the most in a day, and `google new` makes another pair of halves.

`news yes|done|answer on|off` sets what this computer tells the person about, see “News”.

`agent on|off [model]` lets Claude Code here answer in cards' chats, `agent chats|looks <number>` is the most a day, and `renew <code>` lets Hetu do more on a computer that's paired.

`agent account` says who Claude Code is signed in as, on a computer paired with Work, and `agent account <mark>`, with the mark it gave, chooses that account.

`browser on|off` lets Browser cards open a browser here, and `browser reads on|off` lets the AI connected to Hetu read a page there that its owner lets it. `cards on|off` lets heavy cards be drawn here for another screen. `open <program> on|off` lets File cards open files in one.

`travel on` gets this computer ready for travel mode, or lets one more passkey in. `travel end` ends the days that are on, and `travel off` takes everything back.

`hand on|off` lets an AI have files put here, and `hand clear` deletes them. For a front `models --json` has `hands`: `{ on, folder, files: [{ called, name, size, at }] }`, or null where it can't be done.

`HETU_CLIENT_HOME` names the folder for the settings, `client.json`:
`{ hetu, id, name, token, places: [url], shared: [{ id, place, model, sees }] }`. It's written beside itself and then moved, so nobody reads
half of it. A client may keep more in it, such as `keep` and `quick` in the Go one, and leaves alone what it doesn’t know. A client that keeps this file as it is can take over from another without pairing again.

## A front that runs the service

The Go client (`../client-go`) has two forms of its commands for a front on the same computer, such as the Mac app in `../client-mac` and the Windows app in `../client-front`:

- `models --json`: `{ mine: { on, home, here, models: [{ model, on }] }, paired, name, hetu, others: [{ host, address, on, gone, used, daily, models: [{ model, on }] }], keep, quick, browser, browses, boards, kept, unsent, home, opens: [{ id, name, on }], mayOpen, files, daily, used, full, pictures, made, models: [{ place, model, sees, away, shared, on, makes }] }`, without the token. `google`: `{ on, code, pictures, texts, clips, madePictures, madeTexts, madeClips }`, or null where it can’t be asked. `agent`: `{ models: [{ id, name, on }], chats, looks, usedChats, usedLooks }`, or null without Claude Code; `mayAgent`: whether Hetu allowed it; `lacks`: the abilities a `renew` would add. `tools` and `mayTool`: the MCP servers added here, and whether it was paired for them. `browses`: this client can open a browser. `travel`: `{ keys, waits, until, opened: [{ at, device, host }] }`, how many passkeys may turn it on, whether it waits for one, its last day, and what was opened, the newest first. `opens` are the programs on this computer that may get files, `mayOpen` whether it was paired for that, and `files` the folder with the copies. `kept` is how many boards
  are here, and `home` their folder. `mine` is the boards that live here alone: whether someone chose that, their folder, whether it's there, and the models that could be picked.
- `start --front`: writes `{ state, name, model, for?, line?, back?, others?: [{ host, state }], newer?, live?, host?, ask?, allowed?, held?, file?, size?, in?, files?, unsent?, last?, tool?, from?, given?, using?, used?, google?, agreed?, agents?, still?, scene?, rendering? }`, a line for each change, in place of words. `state` is `connecting`, `connected`,
  `alone` (without a Hetu), `stopped`, `removed` or `replaced`; `model` is what is answering, `line` how many answers are under way or wait, `back` how many parts of kept files Hetu is getting, `newer` the version that is out when this one is older, `live` how many live jobs are open and
  `host` whose page is shown. `ask` is the number of a question: may Hetu open a browser here? `once 3`, `today 3` or `no 3` on its input answers question 3.
  `travel` is the last day of travel mode, while it's on. `allowed`: it opens without one until midnight, which the line `ask` takes back. With `file`, `size` and `in` the question is whether to open that file in that program, and only `once` is a yes. `files` are the open ones, `[{ job, name, in, saves, note? }]`; the line `end <job>` ends one. With `tool`, `from` and `given` the question is whether that tool of that server may be used with these values, a line each, to be shown whole; `using` is the tool in use, and `used` the last one used without a question. `google` is what Google is asked for now, and `agreed` whether Hetu has a yes for the code here. With `still` the question about `file` is whether to render a picture of it. With `scene`, `{ name, first, last, wide, high, hours, sends? }`, it's whether to render those frames of a scene added here; `sends`: its pictures may go to Hetu. `rendering` is what Blender renders now, and the line `render` stops it. `unsent` counts files that ended with a save Hetu doesn't have, and `last` says what opened without a question. `held`: Hetu asked too often, and `ask` lets it ask again. `stop` ends the answer under way, and `close` closes the live jobs. It ends when its input
  closes, so it never outlives the front.
- A line may also have `news`, the last few things to tell, `[{ n, kind, name?, shut?, other?, count?, link? }]`. `n` counts up, so each is shown once. `models --json` has `news`, the kinds that are on.
- On Windows a line may also have `scene`, `{ name, first, last, wide, high, hours, sends? }`: the question `ask` is then whether that scene may be rendered, and only `once` is a yes. `rendering` says
  which render runs, and the line `render` ends it.
- On Windows one client runs for each settings folder. A second `start` says so and ends; `start --front --take`, which the app sends after a press on Use This One, asks the first to
  leave, and that one says `replaced`.
- `start --front --alone` and `update --alone …` leave out the Hetu that removed this computer. Without a pairing they do so by themselves.
- `update`: `{ version, day, size }` of the signed update there is, or an error in words. `update <version> <folder>` fetches that version into the
  folder and gives `{ file, sha256 }`. It takes no other than the one it was asked for.
- `models --json` has `work: true` on a computer paired with Work, and `agent.account` then is the chosen account as it's shown, or empty. `agent account --json`: `{ who, mark, chosen }`, who is signed in now.
- With `newer`, `start --front` also says `ready: true` when Hetu has it signed and this client can check it.

## Not in contract 1

Many small messages a second both ways, such as a slider moved live in Blender or on a home device. That
comes with a two-way connection, as contract 2. Programs like those stay outside the service: it starts or calls them, and holds the
permission.
