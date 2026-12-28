# Hetu (河图)

A place of one's own for boards: notes, pictures, sound, AI and small programs as cards, joined by cords that carry what one card makes to the next.
It runs on your own server, and an AI such as Claude can connect to it and work on the same boards.

**To run one:** [`selfhost/README.md`](selfhost/README.md). It takes a server with Docker, a domain name and a Google account.

Hetu is the River Chart a dragon-horse carried out of the Yellow River. The texts and comments here say "Fran" where they mean the owner of a Hetu; on yours,
your name stands there. It can also link other apps of its owner's: an inventory (Invento), a thought garden, a reference of herbs (erb) and a to-do app. Those
aren't part of this repository, and Hetu works without them. Its instructions for building cards and boards are 洛书 (Luoshu), the Luo Writing: see `auth/desk/docs/luoshu.md`.

| Folder | What |
|---|---|
| `auth/` | The desk with its boards and cards, and the sign-in. [`auth/README.md`](auth/README.md) leads to a page for each part |
| `src/` | The graph that links what's on the boards, in notes and in apps, and Hetu's MCP server. Below |
| `pieces/` | Notes, with every version kept |
| `selfhost/` | All of it in one container |

- To report a security problem: [`SECURITY.md`](SECURITY.md).
- To change something: [`CONTRIBUTING.md`](CONTRIBUTING.md).
- The licence is the GNU Affero General Public License, version 3 only: [`LICENSE`](LICENSE). Anyone may run, change and share Hetu. Whoever lets others use a changed
  one, also over the internet, offers them its code (`SOURCE_URL` in `selfhost/.env.example`). Copyright © 2026 the maker of Hetu and its contributors.
- Other people's code in here, with its own licences: [`THIRD-PARTY.md`](THIRD-PARTY.md).

# The graph

One knowledge graph over the owner's apps, notes and boards, so a question can cross them. Each app stays the source of truth: the graph pulls a read-only
export from each one every 15 minutes, keeps nodes and links in SQLite, and answers through a small HTTP API and an MCP server for Claude, which also passes
through each app's own tools.

## Connecting Claude

In Claude, add a custom connector with the address `https://graph.home.test/mcp`. Claude registers itself, sends you
to sign in with Google (only `ALLOWED_EMAILS`) and to press Allow, then holds a token that acts as you. Only
Claude's own return address (or Claude Code on your computer) can connect.

The apps' tools are read live from each app (cached 30 seconds), so a tool added or changed in Invento or the
garden shows in Claude without touching the graph: in a new conversation, or once Claude lists tools again (the
server says its list can change). An app that is down drops out of the list and its calls say so; the graph's own
tools and the other app keep working.

## What's in it

| From | Nodes | Links |
|---|---|---|
| Invento | inventory, box, item | item `IN_BOX` box, box/item `IN_INVENTORY` inventory, box `LOCATED_AT` place, item `TAGGED` tag |
| Thought garden | thought | thought `LINKS_TO` thought (by id and by `[[Title]]`), `TAGGED` tag, `CITES` web page |
| Pieces (`pieces/`) | note | note `LINKS_TO` note (by `[[Title]]`), `TAGGED` tag; between apps a note links like a thought |
| erb | herb, formula, pattern, symptom | formula `CONTAINS` herb (role, dose), herb/formula `INDICATED_FOR` pattern/symptom, pattern `HAS_SIGN` symptom |
| To-do | list, task | task `IN_LIST` list, task `SUBTASK_OF` task, task `TAGGED` tag (open tasks, and those done in the last 30 days) |
| The desk (`auth/`), Fran's own boards only | board, card, artifact (a custom card's page), app | card `FEEDS` card (its cords, from the one that gives to the one that takes; a Chain card, that board's In and Out cards), card `ON_BOARD` board, `IN_STACK` stack card, `SHOWS` app or artifact, Chain card `RUNS` board, an item or Entry card `SHOWS` its thing; a note card is the note's own node |
| Between apps (rebuilt every sync) | | shared tag and place nodes; thought `ABOUT` tag when its title is a tag; thought `MENTIONS` box when it names a box code (B-001); item `MENTIONS` thought for `[[Title]]` in notes; whole-name mentions either way, marked `inferred`; tag or thought `ABOUT` an erb herb/formula named like it (hanzi, pinyin or English), and thought `MENTIONS` one named in its text (`inferred`); task `MENTIONS` thought for `[[Title]]` and box for its code; a note and a thought `MENTIONS` each other for `[[Title]]`; a note, a thought or a prompt `MENTIONS` an item, box, herb, formula or thought it names (`inferred`; for a long item name the part before its first comma is enough) or links to by its address (exact); a Semantic card's prompt `MENTIONS` things the way a thought does |

Tags are shared: "light bars" in Invento and "Light bars" in the garden are one node. An app that fails to sync
keeps its last good data, and its error shows in `/api/stats`. Purchase prices and photos stay in Invento: an item only says which photo is its first.

Boards are checked before every answer and read again only when one, or a prompt, has changed. API keys, webhook addresses,
Claude's answers, past runs and what custom cards keep never come here, and a card that people's feedback reaches comes as its
kind and cords alone (`auth/src/boards/graph.js`). Whoever may use the graph can search and read Semantic cards' prompts;
`BOARD_PROMPTS=0` keeps only the titles and box codes they name, and not the first words a card is titled with. A path never runs through a board, stack, app or inventory,
since two things in one aren't joined by it.

## How it fits together

- `src/adapters/`: one file per app, turning its export into nodes and links. To add an app, write an adapter
  with `name` and `pull(cfg)`, list it in `src/adapters/index.js`, and give it a URL and token in `.env`.
- `src/linker.js`: the links between apps.
- `src/store.js`: SQLite (Node's built-in `node:sqlite`), with full-text search (FTS5).
- `src/mcp.js`, `src/server.js`: the API and MCP endpoint. No framework and no dependencies.
- `src/answers.js`: the few tools at `/mcp/answers`, for a Claude that Hetu calls to answer a message on a card (`auth/src/agents/caller.js`).
- `src/oauth.js`: the graph's own Google sign-in and OAuth flow for Claude (dynamic registration, PKCE, rotating refresh tokens).
  Being replaced by the shared home.test sign-in in `auth/` (see `auth/README.md`); it stays while `LEGACY_OAUTH=1`.
- `src/authjwt.js`: checks access tokens from the shared sign-in when `AUTH_ISSUER` is set, and answers Claude's
  discovery for each address in `PUBLIC_HOSTS`, so graph.home.test and hetu.home.test both work.
- `pieces/`: Hetu's pieces, a service of its own (`pieces/README.md`): notes with every version kept, reached by
  Claude through the graph as `pieces_…` tools. Stage 2 of the design "Pieces and containers on Hetu".
- `src/boards.js` (its sockets in `src/sockets.js`): tools that let Claude make custom cards for the desk's boards and plug them in (`artifact_guide`, `artifact_make`, `artifact_show`, `artifact_update`,
  `artifact_get`, `artifact_list`, `board_get`, `board_selected`, `board_view`, `board_performance`, `board_picture` (`src/pictures.js`), `card_check`, `board_make`, `board_add_card`, `board_set_card`, `video_make`, `video_get`, `note_add_files`, `board_send`, `access_ask`, `board_cords`, `board_card_look`, `board_look`, `board_remove_card`), to see and make what Fran wished for on a board (`src/wishes.js`: `pending_messages`, `wish_take`, `wish_done`), to read a card's chat and add to it (`src/talks.js`: `card_chat`, `card_chat_add`), and to send and read feedback on Hetu (`src/feedback.js`: `feedback_send`, `feedback_list`, `feedback_get`). The sign-in service does the
  work (`auth/desk/custom/README.md` and `auth/desk/settings/README.md`), reached with `AUTH_ADMIN_TOKEN` like the people tools.
- Everyone else's AIs don't come here. They connect to the sign-in service, at `/boards/mcp`, and reach only their person's own boards and apps
  (`auth/desk/agents/README.md`, "An AI on one's own boards").
- `src/connected.js`: the texts of `app_tools` and `app_use`, for looking things up and changing them in apps Fran connected to Hetu (`auth/desk/agents/README.md`, "When an agent uses a connected app").
- `src/trail.js`: tells the log of every tool call (`auth/src/system/README.md`, "The trail"). A call that changes something is refused when it can't be written down.
- `src/relay.js`: the apps' own tools (Invento, the garden, erb, pieces), passed through. Each app's `/mcp` takes the graph's `GRAPH_RELAY_TOKEN` from the
  same server only (never through nginx) and acts as that app's `GRAPH_EXPORT_EMAIL`.
- Each app serves `GET /export/graph`, off unless `GRAPH_EXPORT_TOKEN` (and `GRAPH_EXPORT_EMAIL`) is set in its
  `.env`; nginx answers 404 for `/export/` from outside.

## API

The read API takes `Authorization: Bearer <GRAPH_TOKEN>`. `/mcp` takes that token or a token from signing in.

- `GET /api/search?q=matrix portal&type=item` words, each as a prefix
- `GET /api/node?id=tag:light bars` a node with everything it links to and from
- `GET /api/path?from=Touch sensing&to=hall closet` shortest chain of links (ids or words)
- `GET /api/nodes?type=tag`, `GET /api/stats`, `POST /api/sync`
- `POST /api/boards`, for the desk's service alone and not through nginx: reads the boards again before it answers, so that a card just marked as sensitive is gone from the graph.
- `POST /mcp` MCP (streamable HTTP, JSON). Tools: `search`, `get_node`, `find_path`, `list_nodes`, `graph_stats`, `sync_now`.

For Claude Code: `claude mcp add --transport http graph https://graph.home.test/mcp` (it signs in the same way).

## Run it on your computer

Needs Node 22.13 or newer. `npm test` runs the tests (no install needed). `npm install` once, for the two checks that need it: `npm run lint`, for
slips in the code, and `npm run test:desk`, which opens the desk in a browser (without one: `npx playwright install chromium`).

```bash
GRAPH_TOKEN=$(openssl rand -hex 32) DEV_LOGIN_EMAIL=me@example.com ALLOWED_EMAILS=me@example.com INVENTO_URL=http://127.0.0.1:8790 INVENTO_TOKEN=… npm start
```

The graph holds nothing that isn't in the apps or on the desk's boards: if its database is lost, the next sync rebuilds it.
