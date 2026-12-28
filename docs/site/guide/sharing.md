# Share with others

This needs a [Hetu on a server](../../../selfhost/README.md#on-a-server). A Hetu at home opens only on your own computer.

## Let someone in

Each person signs in with a Google account and gets boards of their own. They don't see yours.

1. Add their Google address to `HETU_PEOPLE` in `.env`, with commas between addresses.
2. Run `docker compose up -d`.
3. Send them the address of your Hetu yourself, because a self-hosted one doesn't send email.

You can also invite people on your account page, at `/account`, which needs no restart. Set `OWN_BOARDS=1` if they may connect an AI of their own.

Each person can use 5 GB unless you set `STORAGE_GB`.

> **The privacy notice is yours to write.** Hetu's own notice describes another server, so yours doesn't show it.

## Give someone a board

1. Open the board's menu, then **Share**, **Export…**. That saves the board as one file.
2. The other person opens their Hetu menu and chooses **Install a board from a file…**

Before it's installed, Hetu lists every card and what it asks for. API keys are never in the file.

## Decide who may use what

| What | Who may use it | Where you set it |
| --- | --- | --- |
| **A board** | Your agents: **Look**, **Suggest** or **Edit**, for all of them or one by name | The shield on the board, then **Users** |
| **Risky steps** | For each agent, whether it may delete, spend money, send, or use a computer or the internet, and which of those ask you first | The same place |
| **Your API keys** | You. People you let in add keys of their own | Settings, **API keys** |
| **Your computers** | You, and only the models and programs you switched on there | The Hetu app on that computer |
| **A PC's image generator** | One person you lend it to, for 30 days, with a limit for each day. You can stop it at any time | Settings, once lending is switched on at that PC |

These rules hold back what an agent does through Hetu. An agent with a shell or browser of its own, such as Claude Code on your computer, isn't held by them there.

Whoever borrows a PC sees first that their words and pictures go through it, and has to agree. Lending works for pictures on Windows so far.

## Not in a self-hosted Hetu yet

- Showing cards to friends live
- Websites made from a board
- Emails, such as invitations and warnings
