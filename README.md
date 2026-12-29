<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg" />
    <img src="docs/images/logo-light.svg" alt="" width="96" />
  </picture>
</p>

<h1 align="center">Hetu 河图</h1>

<p align="center"><b>An agentic, fluid prototyping interface</b><br />
  Everything you make keeps its history: the code, the content and the chats behind it.</p>

<p align="center">
  Build on a canvas out of small parts, called cards: a note, a picture, an AI step or a working app.<br />
  Connect two with a cord, and what one makes goes to the other. You host it yourself.
</p>

<p align="center">
  <a href="https://yuw446.github.io/hetu"><b>Website</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="selfhost/README.md">Self-hosting</a> ·
  <a href="https://yuw446.github.io/hetu/first-board.html">Docs</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-7657c9" alt="License: AGPL-3.0" /></a>
  <a href="selfhost/README.md"><img src="https://img.shields.io/badge/self--hosted-Docker-3a6fbd" alt="Self-hosted with Docker" /></a>
  <a href="docs/graph.md"><img src="https://img.shields.io/badge/works_with-MCP-3f7f34" alt="Works with MCP" /></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp" />
  <img src="docs/images/board-light.webp" alt="A Hetu board: words and a pixel font go along cords into a picture, then through a screen filter to a camera" />
</picture>

## Understand it as you build it

Start rough and take the process apart step by step, until the prototype shows how the thing works.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/steps/rough.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/first-board.md#add-a-card">1. Start with one card</a></b><br />
      Write a note, or <a href="docs/site/guide/agents.md#ask-for-something">ask an agent</a> for the whole thing at once.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/steps/split.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/cords.md#connect-two-cards">2. Give each step its own card</a></b><br />
      Connect them with cords, or <a href="docs/site/guide/agents.md#ask-for-something">ask an agent</a> to add the sockets and cords for you.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/steps/run.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/ai.md#your-first-run">3. Run one step at a time</a></b><br />
      See what goes in and what comes out, and let <a href="docs/site/guide/agents.md#x-ray">X-ray</a> explain it.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/steps/change.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/boards.md#versions-and-history">4. Change one part</a></b><br />
      The others stay as they are, and you can go back on that part alone.
    </td>
  </tr>
</table>

## Prototype the relationships too

You also see and change what holds between the parts, without rewriting them.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/steps/contract.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/cords.md#what-goes-along-a-cord">Contract</a></b><br />
      What a part takes and gives: a cord only fits where both sockets agree.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/steps/order.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/ai.md#build-a-chain">Order</a></b><br />
      What runs first and what waits, set by cords, timers, switches and <b>Ask me first</b>.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/steps/resources.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/ai.md#choose-who-answers">Resources</a></b><br />
      Which AI, model or computer does each step, and <a href="docs/site/guide/ai.md#keep-the-cost-in-hand">what it used</a>.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/steps/access.svg" alt="" width="222" /><br />
      <b><a href="docs/site/guide/sharing.md#decide-who-may-use-what">Access</a></b><br />
      What agents may change on the board, and which steps <a href="docs/site/guide/agents.md#stay-in-charge">need your approval</a>.
    </td>
  </tr>
</table>

## What it does

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/agent.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/agents.md">Works on top of your code agent</a></b><br />
      Hetu doesn't replace Claude Code: it gives the agent boards where you see, change and approve its work.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/ide.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/boards.md#tests">A mini agentic IDE</a></b><br />
      An agent writes, tests and versions a card's code through MCP.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/boards.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/boards.md">Boards of cards</a></b><br />
      Notes, files, web pages, charts and small apps side by side, joined by cords.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/ai.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/ai.md">AI as one card among others</a></b><br />
      Give one step to Anthropic, OpenAI, Google or a model on your own computer.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/pool.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/ai.md#use-several-computers">Run workloads on the machine of your choice</a></b><br />
      Your Mac and PCs form one pool for models, pictures, 3D renders and Claude Code.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/access.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/sharing.md#decide-who-may-use-what">You decide who may use what</a></b><br />
      Set what agents may do on each board, what needs your approval, and what each computer offers.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/map.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/agents.md#see-how-it-all-connects">See how it all connects</a></b><br />
      A knowledge graph links your notes, boards and cards, and <a href="docs/site/guide/agents.md#x-ray">X-ray</a> explains them.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/portable.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="selfhost/README.md#backups">Portable, on any platform</a></b><br />
      One backup file moves your work, chats and version history between Linux, Mac and Windows.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/files.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="docs/site/guide/boards.md#choose-what-opens-a-file">Your own app for any file type</a></b><br />
      Make a card the default for a file type, and let it evolve as you need more.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/live.svg" alt="" width="20" height="20" align="absmiddle" /> <b><a href="auth/desk/cards/README.md">Picture, sound and light</a></b><br />
      Webcams, synths, MIDI and lamps are cards too, so a sound can set a light.
    </td>
  </tr>
</table>

## Boards that come with it

[Neotype Lab](https://hetu.faye.run/?play=neotype), the board at the top, and [Light bar](https://hetu.faye.run/?play=lightbar) open in your browser, without an account. Neotype Lab is also [a website](https://neotype.faye.run), made from the board.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/music-dark.webp" />
        <img src="docs/images/music-light.webp" alt="The Background music board: rhythm and harmony cards feed seven instruments" />
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/light-dark.webp" />
        <img src="docs/images/light-light.webp" alt="The Light bar board: a touch lights up a simulated staircase in 3D" />
      </picture>
    </td>
  </tr>
  <tr>
    <td><b>Background music.</b> Cards that play calm music without end.</td>
    <td><b><a href="https://hetu.faye.run/?play=lightbar">Light bar</a>.</b> A lamp and the stairs it lights, simulated.</td>
  </tr>
</table>

These come with Hetu, and so does Neotype Lab in the picture at the top. You can take all of them apart.

## Quick start

**On a Mac,** start with [the app](docs/site/guide/on-a-mac.md): boards of your own, without an account, a server or Docker.

**On Windows or Linux, or to use Claude Code and paid AI,** run all of Hetu on your computer. You need git and [Docker](https://docs.docker.com/get-started/get-docker/) 28 or newer. On Windows, run this inside WSL.

```bash
git clone https://github.com/yuw446/hetu hetu && sh hetu/selfhost/home.sh
```

It asks what Hetu should call you, builds for a few minutes, and prints a link that opens Hetu signed in. No account, domain or API key is needed.

**On all your devices, or with other people:** put it on a server with a domain name and Google sign-in. [`selfhost/README.md`](selfhost/README.md) has the steps,
and how to update, back up and restore.

**Connect Claude Code** on the same computer:

```bash
claude mcp add --transport http hetu http://localhost:8800/mcp
```

## How it's made

Plain JavaScript on Node, SQLite for the data, no build step and no packages to install when it runs.

| Folder | What's in it |
|---|---|
| [`auth/`](auth/README.md) | The desk with its boards and cards, and the sign-in. Its page leads to the docs of each part |
| [`src/`](docs/graph.md) | The graph that links boards, notes and apps, and the MCP server |
| [`pieces/`](pieces/README.md) | Notes, with every version kept |
| [`selfhost/`](selfhost/README.md) | All of it in one container, at home or on a server |

The [website and its docs](https://yuw446.github.io/hetu) are made by `node docs/site/build.mjs`, out of the same texts that Hetu shows. To build cards, start with [洛书 (Luoshu)](auth/desk/docs/luoshu.md), Hetu's own guide. People and agents read the same one.

The code and its comments say "Fran" where they mean the owner of a Hetu. On yours, your name stands there. Hetu can also link four apps of its first owner's,
which some pages mention: an inventory (Invento), a thought garden, a reference of herbs (erb) and a to-do app. They aren't in this repository, and Hetu works without them.

## Contributing and support

- **A bug or an idea:** open an issue. One person looks after Hetu, so an answer can take some days.
- **A change:** read [`CONTRIBUTING.md`](CONTRIBUTING.md) first.
- **A security problem:** please report it privately, as [`SECURITY.md`](SECURITY.md) says, and not in an issue.

## The name

In an old Chinese story, a dragon-horse came out of the Yellow River with a pattern of dots on its back: 河图 (Hetu), the River Chart. The logo is that chart.

## License

[GNU Affero General Public License, version 3 only](LICENSE). Anyone may run, change and share Hetu. If you let others use a version you changed, also over the internet,
offer them its code too. Other people's code in here keeps its own licenses: [`THIRD-PARTY.md`](THIRD-PARTY.md).

Copyright © 2026 the maker of Hetu and its contributors.

<p align="center"><a href="https://neotype.faye.run">Made by Faye</a></p>
