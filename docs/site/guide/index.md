# Overview

## Understand it as you build it

Start rough, then take the process apart one step at a time. The prototype ends up showing how the thing works.

1. **Start with one card.** Write a note, or ask an agent for the whole thing at once.
2. **Give each step a card of its own.** Connect them with cords, and you see what each one needs and what it passes on. An agent can add the sockets and connect the cords for you.
3. **Run one step at a time.** Look at what goes in and what comes out. X-ray can explain a card, or how several work together.
4. **Change one part.** The others stay as they are, and you can go back on that part alone.

## Prototype the relationships too

A process is its parts and what holds between them. On a board you can see each of these, and change it without rewriting the parts.

| Between the parts | How you set it |
| --- | --- |
| **Contract:** what a part takes and gives | Each socket has a type, and can name the exact form of its data. A cord only fits where the two agree |
| **Order:** what runs first, and what waits | The cords, with a Button, a Timer, a Switch, a Loop, or **Ask me first** |
| **Resources:** who does the work | Which AI, model or computer runs each step, and what it used |
| **Access:** who may do what | What agents may change on the board, and which steps need your approval |

## What it does

- **Works on top of your code agent.** Hetu doesn't replace Claude Code. The agent keeps its own tools, models and permissions, and builds on boards where you can see, change and approve its work. [Work with Claude](agents.md)
- **A mini agentic IDE.** An agent writes a card's code through MCP, tests it and saves it as a version. Each card has its own how-to, tests, versions and chats, and an agent's new code that fails a test waits for you. [How a card is kept](boards.md#versions-and-history)
- **AI as one card among others.** A Semantic card reads what's connected to it and passes its answer on. Use Anthropic, OpenAI, Google, a router or a model on your own computer. [Let AI do a step](ai.md)
- **Run workloads on the machine of your choice.** Your Mac and PCs form one pool for models, pictures, 3D renders and Claude Code. Choose the machine for each step, or let Hetu pick one that's on and least busy. [Use your computers](ai.md#use-several-computers)
- **You decide who may use what.** Set what agents may do on each board, and which steps need your approval, such as spending money or sending. Cards an agent makes run sealed off. Choose what each computer offers, and lend one for a while. [Set who may do what](sharing.md#decide-who-may-use-what)
- **See how it all connects.** Hetu keeps a knowledge graph of your notes, boards and cards, and of what feeds what, which agents can search and follow. X-ray explains a board, and Look inside opens a card's code down to single steps. [Find your way around](agents.md#see-how-it-all-connects)
- **Portable, on any platform.** Hetu runs on Linux, Mac and Windows, at home or on a server. One backup file moves your work to another machine, with its chats and version history. [Move to another machine](../../../selfhost/README.md#backups)
- **Your own app for any file type.** Ask an agent for a card that opens your 3D models, fonts or tables, and make it the default for that type. When you want it to do more, ask for a change: the card evolves and your files stay the same. [Choose what opens a file](boards.md#choose-what-opens-a-file)
- **Picture, sound and light.** Webcams, video filters, synths, MIDI and lamps are cards too, so a slider can set a sound and a sound can set a light. [Every card](../../../auth/desk/cards/howto.js)

## Each card is a small project of its own

A card is one part of what you're making, like a component in an app. It has the things a software project has, in a lighter form and without a repository to set up.

| Kept | What that means |
| --- | --- |
| **The code** | What the card is and does. Each change by you or an agent is a version you can go back to |
| **The content** | What's in it: your text, settings and data. You can look at earlier saves and restore one without touching the code |
| **The chats** | What you asked for and what the agent answered, on the card itself. Each version says what changed, why, and what you asked |
| **The how-to** | How to use it and what goes in and out. You open it from the card's menu, and agents read the same text |
| **The tests** | Examples of what should come out when something goes in. An agent's new version runs them first |

[Versions and history](boards.md#versions-and-history) says what's kept for which kind of card, and [Tests](boards.md#tests) how those run.

## Install it

You need git and [Docker](https://docs.docker.com/get-started/get-docker/) 28 or newer. On Windows, run this inside WSL.

```bash
git clone https://github.com/yuw446/hetu hetu && sh hetu/selfhost/home.sh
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
