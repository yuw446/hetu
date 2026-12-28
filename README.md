<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg" />
    <img src="docs/images/logo-light.svg" alt="" width="96" />
  </picture>
</p>

<h1 align="center">Hetu 河图</h1>

<p align="center"><b>An agentic personal prototyping interface</b><br />
  Everything you make keeps its history: the code, the content and the chats behind it.</p>

<p align="center">
  Build on a canvas out of small parts, called cards: a note, a picture, an AI step or a working app.<br />
  Connect two with a cord, and what one makes goes to the other. You host it yourself.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="selfhost/README.md">Self-hosting</a> ·
  <a href="docs/site/guide/index.md">Docs</a> ·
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

## What it does

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/agent.svg" alt="" width="40" height="40" /><br />
      <b>Works on top of your code agent</b><br />
      Hetu doesn't replace Claude Code. The agent keeps its own tools, models and permissions, and builds on boards where you can see, change and approve its work.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/boards.svg" alt="" width="40" height="40" /><br />
      <b>Boards of cards</b><br />
      Put notes, files, web pages, charts and small apps side by side, and connect them with cords. What one makes goes to the next.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/history.svg" alt="" width="40" height="40" /><br />
      <b>Each card remembers how it came to be</b><br />
      Its code, its content and its chats are each kept. Restore one part and leave the rest alone, and see what you asked for at each version.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/ai.svg" alt="" width="40" height="40" /><br />
      <b>AI as one card among others</b><br />
      A Semantic card reads what's connected to it and passes its answer on. Use Anthropic, OpenAI, Google, a router or a model on your own computer.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/pool.svg" alt="" width="40" height="40" /><br />
      <b>One pool of computers</b><br />
      Your Mac and PCs can share the work of one board: models, pictures, 3D renders and Claude Code. Hetu can pick a computer that's on and least busy.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/portable.svg" alt="" width="40" height="40" /><br />
      <b>Portable, on any platform</b><br />
      Hetu runs on Linux, Mac and Windows, at home or on a server. One backup file moves your work to another machine, with its chats and version history.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/icons/own.svg" alt="" width="40" height="40" /><br />
      <b>Cards of your own</b><br />
      An agent can write a new card as a small web page. Each one runs sealed off from the rest of Hetu and asks before it reaches anything.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/icons/live.svg" alt="" width="40" height="40" /><br />
      <b>Picture, sound and light</b><br />
      Webcams, video filters, synths, MIDI and lamps are cards too, so a slider can set a sound and a sound can set a light.
    </td>
  </tr>
</table>

## Boards that come with it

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
    <td><b>Light bar.</b> A lamp and the stairs it lights, simulated.</td>
  </tr>
</table>

These come with Hetu, and so does Neotype Lab in the picture at the top. You can take all of them apart.

## Quick start

You need git and [Docker](https://docs.docker.com/get-started/get-docker/) 28 or newer. On Windows, run this inside WSL.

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

The [docs](docs/site/guide/index.md) are made into a site by `node docs/site/build.mjs`, out of the same texts that Hetu shows. To build cards, start with [洛书 (Luoshu)](auth/desk/docs/luoshu.md), Hetu's own guide. People and agents read the same one.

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
