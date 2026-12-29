# Overview

## Understand it as you build it

Start rough and take the process apart step by step, until the prototype shows how the thing works.

1. **[Start with one card](first-board.md#add-a-card).** Write a note, or [ask an agent](agents.md#ask-for-something) for the whole thing at once.
2. **[Give each step its own card](cords.md#connect-two-cards).** Connect them with cords, or [ask an agent](agents.md#ask-for-something) to add the sockets and cords for you.
3. **[Run one step at a time](ai.md#your-first-run).** See what goes in and what comes out, and let [X-ray](agents.md#x-ray) explain it.
4. **[Change one part](boards.md#versions-and-history).** The others stay as they are, and you can go back on that part alone.

## Prototype the relationships too

You also see and change what holds between the parts, without rewriting them.

- **[Contract](cords.md#what-goes-along-a-cord).** What a part takes and gives: a cord only fits where both sockets agree.
- **[Order](ai.md#build-a-chain).** What runs first and what waits, set by cords, timers, switches and **Ask me first**.
- **[Resources](ai.md#choose-who-answers).** Which AI, model or computer does each step, and [what it used](ai.md#keep-the-cost-in-hand).
- **[Access](sharing.md#decide-who-may-use-what).** What agents may change on the board, and which steps [need your approval](agents.md#stay-in-charge).

## What it does

- **[Works on top of your code agent](agents.md).** Hetu doesn't replace Claude Code: it gives the agent boards where you see, change and approve its work.
- **[A mini agentic IDE](boards.md#tests).** An agent writes, tests and versions a card's code through MCP.
- **[AI as one card among others](ai.md).** Give one step to Anthropic, OpenAI, Google or a model on your own computer.
- **[Run workloads on the machine of your choice](ai.md#use-several-computers).** Your Mac and PCs form one pool for models, pictures, 3D renders and Claude Code.
- **[You decide who may use what](sharing.md#decide-who-may-use-what).** Set what agents may do on each board, what needs your approval, and what each computer offers.
- **[See how it all connects](agents.md#see-how-it-all-connects).** A knowledge graph links your notes, boards and cards, and [X-ray](agents.md#x-ray) explains them.
- **[Portable, on any platform](../../../selfhost/README.md#backups).** One backup file moves your work, chats and version history between Linux, Mac and Windows.
- **[Your own app for any file type](boards.md#choose-what-opens-a-file).** Make a card the default for a file type, and let it evolve as you need more.
- **[Picture, sound and light](../../../auth/desk/cards/howto.js).** Webcams, synths, MIDI and lamps are cards too, so a sound can set a light.

## Examples

- **Neotype Lab.** Words in a pixel font become a live picture. [Open it](https://hetu.faye.run/?play=neotype) without an account, or see [the website](https://neotype.faye.run) made from it.
- **Light bar.** Touch a lamp and see how it lights the stairs, in 3D. [Open it](https://hetu.faye.run/?play=lightbar) without an account.
- **Background music.** Calm music without end. [Install Hetu](../../../selfhost/README.md#at-home), then add it from the settings.

## Each card is a small project of its own

A card is like a component in an app, with what a software project has and no repository to set up.

| Kept | What that means |
| --- | --- |
| **[Code](boards.md#versions-and-history)** | What the card is and does, with a version for each change |
| **[Content](boards.md#versions-and-history)** | Your text, settings and data, which you can restore without touching the code |
| **[Chats](boards.md#versions-and-history)** | What you asked and what the agent answered, on the card itself |
| **[How-to](../../../auth/desk/cards/howto.js)** | How to use it and what goes in and out, for you and for agents |
| **[Tests](boards.md#tests)** | What should come out when something goes in, run on an agent's new version first |

## Install it

There are two ways to start, and both are free.

**On a Mac,** start with [the app](on-a-mac.md). It opens boards of your own, without an account, a server or Docker.

**On Windows or Linux, or to use Claude Code and paid AI,** run all of Hetu on your computer. You need git and [Docker](https://docs.docker.com/get-started/get-docker/) 28 or newer. On Windows, run this inside WSL.

```bash
git clone https://github.com/yuw446/hetu hetu && sh hetu/selfhost/home.sh
```

It builds for a few minutes and prints a link that opens Hetu signed in. [Hetu at home](../../../selfhost/README.md#at-home) has the details.

## Where to go next

| You want to | Read |
| --- | --- |
| Try it in five minutes | [Hetu on a Mac](on-a-mac.md) or [your first board](first-board.md) |
| Connect cards, or build a chain | [Cords](cords.md) and [Let AI do a step](ai.md) |
| Use it on all your devices, or with others | [Hetu on a server](../../../selfhost/README.md#on-a-server) |
| Look up one card | [Every card](../../../auth/desk/cards/howto.js) |
| Write a card of your own | [洛书, the card guide](../../../auth/desk/docs/luoshu.md) |
