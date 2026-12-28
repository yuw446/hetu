# Overview

## Works on top of your code agent

Hetu doesn't replace Claude Code. The agent keeps its own tools, models and permissions. Hetu gives it boards to build on, where you can see, change and approve its work. [Work with Claude on a board](agents.md) has the steps.

## Each card remembers how it came to be

A card is one part of what you're making, like a component in an app. Each one has its own history, so you can go back on one part and leave the rest alone.

| Kept | What that means |
| --- | --- |
| **The code** | What the card is and does. Each change by you or an agent is a version you can go back to |
| **The content** | What's in it: your text, settings and data. You can look at earlier saves and restore one without touching the code |
| **The chats** | What you asked for and what the agent answered, on the card itself. Each version says what changed, why, and what you asked |

[Versions and history](boards.md#versions-and-history) says what's kept for which kind of card.

## Install it

You need git and [Docker](https://docs.docker.com/get-started/get-docker/) 28 or newer. On Windows, run this inside WSL.

```bash
git clone https://github.com/https://github.com/yuw446/hetu hetu && sh hetu/selfhost/home.sh
```

It builds for a few minutes and prints a link that opens Hetu signed in. No account, domain or API key is needed. [Hetu at home](../../../selfhost/README.md#at-home) has the details.

## Where to go next

| You want to | Read |
| --- | --- |
| Try it in five minutes | [Your first board](first-board.md) |
| Connect cards, or build a chain | [Cords](cords.md) and [Let AI do a step](ai.md) |
| Use it on all your devices, or with others | [Hetu on a server](../../../selfhost/README.md#on-a-server) |
| Look up one card | [Every card](../../../auth/desk/cards/howto.js) |
| Write a card of your own | [洛书, the card guide](../../../auth/desk/docs/luoshu.md) |
