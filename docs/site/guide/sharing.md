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

## Not in a self-hosted Hetu yet

- Showing cards to friends live
- Websites made from a board
- Emails, such as invitations and warnings
