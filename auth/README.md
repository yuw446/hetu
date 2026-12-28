# Hetu's sign-in (at hetu.home.test)

One Google sign-in for every home.test app, under Hetu's name: Hetu is Fran's connection service. People land at
hetu.home.test, sign in, see the apps they've been given and open them. nginx (`../deploy/nginx-hetu.conf`) sends
`/mcp` and the graph's paths to the graph, and everything else here.

It lives in this repo for now because the graph is its first user; it has
its own `package.json`, `Dockerfile` and `compose.yaml`, and shares no code with the graph, so it can move to its own
repo later without changes.

## Where to read what

Each folder of the desk and the server has a page on what it does and its rules. A subject’s page covers the desk (`desk/`) and the server (`src/`) together.

| Page | What |
|---|---|
| [People, keys and permissions](src/people/README.md) | Who may sign in and use what, what asks for a fresh check, the email Hetu sends, API keys, and how much room each person has. |
| [The server itself](src/system/README.md) | The log of every call, how the server is doing, people’s own computers, and the desk without a sign-in. |
| [The addresses Hetu answers](src/routes/README.md) | One file for each subject, asked in the order of the list in `src/server.js`. |
| [Boards](desk/boards/README.md) | How a board is saved, found, set up and kept in step between devices. |
| [Moving round a board](desk/boards/moving.md) | Zooming, going from place to place, finding a card, and what shows from far away. |
| [Arranging cards on a board](desk/boards/arranging.md) | Collapsing, stacking, tidying, copying and moving cards, boards inside boards, and undo. |
| [What runs on a board](desk/boards/running.md) | The order cards run in, how a card at work looks, boards in the background, and what a board asks of the device. |
| [Keeping and sharing boards](desk/boards/keeping.md) | Closed cards, versions and their signatures, sensitive cards, board files, and boards kept on a computer. |
| [The shelf](desk/shelf/README.md) | A public page of packs, how one gets into anyone’s Hetu, the labels that say what it asks for, and how to add one. |
| [Showing cards to friends live](desk/friends/README.md) | Friends who watch what you do on a board, or work on it with you: what goes out, who gets in, and when it ends. |
| [Cards](desk/cards/README.md) | What every card has, whatever its kind: icon, border, name, how-to, the library, freezing, and packages of new kinds. |
| [Hetu’s own kinds of card](desk/cards/kinds.md) | Files, web pages, rows, items, tasks, the garden, lights, sources, and the cards about Hetu itself. Other kinds are with their subject: notes, sound, video, cords, agents, repos and custom. |
| [Cords and sockets](desk/cords/README.md) | What goes from card to card, and how the cords and the sockets they’re plugged into are drawn. |
| [Sound](desk/sound/README.md) | Synth cards, Pure Data, MIDI, and the sounds of the desk itself. |
| [Video](desk/video/README.md) | Live pictures and what changes them. |
| [Notes](desk/notes/README.md) | Notes as cards, the words in them that link, and the files they hold. |
| [Repos](desk/repos/README.md) | A GitHub repo as a card. |
| [Open cards](desk/basics/README.md) | Hetu’s own cards whose code anyone may read and change, and making one yours. |
| [Custom cards](desk/custom/README.md) | Small web pages that agents write, each sealed off from the desk. |
| [Around custom cards](desk/custom/around.md) | How they start and get their size, what they may reach, their older saves, their errors, and how they can change Hetu’s looks. |
| [Agents](desk/agents/README.md) | How an AI connects to Hetu, uses its cards, asks for what it may not do, and is seen at work. |
| [Chains](desk/agents/chains.md) | Semantic cards, triggers and what else runs one after another. |
| [Chats](desk/agents/chats.md) | The chat a card can have. |
| [X-ray](desk/agents/xray.md) | Seeing how the open board works. |
| [Agents on a board](desk/agents/boards.md) | How an agent makes a board, sends a whole one, moves the view, and learns what’s selected and in view. |
| [Settings](desk/settings/README.md) | The windows for a person’s own choices, connecting an AI, and feedback. |
| [What every part of the desk may use](desk/shared/README.md) | Menus, windows, links, sliders, what loads first, and how cards look. |

## What it does

1. **Signs you in once.** Google sign-in (only `SIGNIN_EMAILS`), then a random session id in the `fran_session`
   cookie for `.home.test`. The session lives in this service's SQLite, so "Sign out everywhere" ends it everywhere.
2. **Answers "who is signed in?"** for an app: `GET /verify?app=<name>` on 127.0.0.1 gives 200 with
   `X-Auth-Email`, 401 (send them to `/login?rd=<address>`) or 403. Either nginx asks it in front of the app, or the app's own server asks it,
   passing on the browser's `Cookie` header (erb, which stays public and only signs people in for some parts).
   Both need `COOKIE_DOMAIN=.home.test`, so the app's address receives the cookie.
3. **Is the OAuth server for Claude connectors.** An app's `/mcp` names this service in its protected resource
   metadata. Claude registers itself here (only claude.ai's and claude.com's return addresses, or Claude Code on the
   same computer), Fran signs in and presses Allow, and Claude gets:
   - an access token for one hour: a JWT signed with this service's Ed25519 key, `aud` set to the one MCP address it
     was given for (RFC 8707 `resource`), `email` set to who signed in. Apps check it with
     `/.well-known/jwks.json`; the graph's checker is `../src/authjwt.js`.
   - a refresh token for 180 days, turned over on every use (the replaced one works once more within a minute, for a
     lost answer). A refresh can move between one app's addresses (graph.home.test and hetu.home.test), never to
     another app.
   Connecting Claude asks for a fresh check first (`src/people/README.md`): a connection lasts for months, and every home.test app is sent the
   session cookie.

## Who may use what

All in the environment (`../selfhost/settings.js` sets it from the few lines of its `.env`):

- `SIGNIN_EMAILS`: who may sign in at all (`*` for any verified Google account).
- `APP_<NAME>_EMAILS`: who may use that app (`*` for everyone who may sign in; no line or an empty one: nobody).
  So `SIGNIN_EMAILS=*` opens only the apps that say `*` themselves. Hetu may never be `*` (the service won't start).
- `APP_<NAME>_HOSTS`: the app's web addresses. Sign-in only ever sends you back to these (or to itself).
- `APP_<NAME>_RESOURCES`: the app's MCP addresses, if it has a Claude connector.

An app with no `APP_` lines gets nothing: `/verify` answers 403 and a connector for it is refused.

## The shared cookie

`COOKIE_DOMAIN=.home.test`: the session cookie is sent to every `*.home.test` address, so nginx's
check in front of Invento, the garden or erb, or erb's own server, can tell who is signed in. It is HttpOnly and
random, and only this service can turn it into a person, but whatever runs on a home.test subdomain receives it. So
keep every home.test subdomain on the VPS, and remove a DNS record as soon as its app is gone. The forms here
(sign out, invite, cut off, Allow) only accept posts from Hetu's own address, so another home.test page can't use
the cookie to press them. Sessions from before the switch, in a cookie for hetu.home.test only, keep working, and
signing in or out clears that older cookie. Leave `COOKIE_DOMAIN` empty to keep the session on Hetu's address alone.

## The desk

Signed in, hetu.home.test's home page is the desk: a board you pan and zoom, where each app you may use opens as a
pane (the app's own page in a frame), snaps to a grid, resizes from its corner and fills the window on request. You
can keep several boards, and each person's boards are saved here (`desk_boards` in this service's SQLite), so the
layout follows you between devices. A board stores only which app sits where, never the apps' data. On a phone the
same cards stand in one column (`desk/boards/stack.js`): cards joined by cords are a group, in the order things flow, and the others
follow. Each is as high as what is in it, an app opens full screen at a tap, and cards collapsed there stay as they were on the computer. The old landing page (your apps, invitations, cut-offs,
Claude connections) is at `/account`, linked from the desk's menu. The concept, and the stages after this one, are in
Fran's "home.test desk" doc.

- `desk/`: the page's script and styles, plain modules with no build step. `camera.js` comes from mor.
- `src/server.js` starts everything and asks the files in `src/routes/` in turn, in the order of its list. A file answers its own addresses and gives `NEXT`
  (`src/system/web.js`) for the others. `src/routes/api.js` checks the sign-in and where a request comes from, for everything in `src/routes/api/`.
- The page may frame only the apps the signed-in person may use (its Content-Security-Policy names their hosts), and
  nothing may frame the desk.
- Developer mode (a switch in Settings, under Developer, for anyone signed in and only for themselves, saved per person in `desk_settings`) opens what lets
  cards change Hetu itself. `canDev` in the settings isn't it: that means an owner. For an owner alone it also lists each
  app's staging copy from `APP_<NAME>_STAGING_HOSTS`, as "<app> (staging)" right after the app. Switching it reloads
  the page, because the hosts the page may frame change with it. Mods, Desk events and Desk actions need it too.
- Each app keeps its own sign-in for now. If a pane shows its sign-in page, open the app in its own tab from the pane's
  arrow, sign in there, then reload the pane. (Google's sign-in won't run inside a frame.)

## Run it on your computer

```bash
DEV_LOGIN_EMAIL=me@example.com SIGNIN_EMAILS=me@example.com APP_HETU_RESOURCES=http://127.0.0.1:8792/mcp npm start
npm test
```

## On a server

See [`../selfhost/README.md`](../selfhost/README.md).
