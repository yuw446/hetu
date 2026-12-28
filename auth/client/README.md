# The Hetu client in Node

This was the first one. Settings now offers the one in `../client-go`, which needs no Node and takes over this one’s pairing.

A small program for macOS, Windows and Linux that lets your Hetu boards use what is on your own computer. For now that is
AI models, through [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai) or anything else that speaks the OpenAI
chat format. It needs [Node](https://nodejs.org) 22.13 or newer, and nothing else.

## Set it up

1. In Hetu, open Settings and press **Add a computer**. Download the client there and unpack it with the command shown.
2. Run the `pair` command shown there. The code works once, for ten minutes.
3. `node hetu-client models` lists the models on this computer. `node hetu-client share` shares the only one, or shows a
   command for each.
4. `node hetu-client start` connects. Leave it running; Ctrl+C stops it. It reconnects by itself after sleep.

Run these from the folder that holds `hetu-client`, or write its full path.

## What it may do

- It calls Hetu; nothing calls it. It opens no port.
- Hetu can use only the models you shared here, by name. It can't switch one on, and it never sends an address, a path or code.
- Its pass opens nothing in Hetu but its own jobs. Settings shows this computer, and Remove cuts it off at once.
- What a card sends to a model, and the answer, pass through Hetu's server. The model itself runs here, unless `models` says
  it runs on a service's servers, as Ollama's cloud models do.
- If someone broke into Hetu's server, they could ask the models you share questions and read what cards send them. They
  couldn't run anything else here through the client.
- The client is downloaded from Hetu, so installing or updating it is the moment you trust Hetu's server most.
- It never updates itself unasked. When there's a newer version it says so, and the apps for the Mac and Windows can put it in place after a press on Update.

It keeps the pass and what you shared in one file only you can read: `~/Library/Application Support/Hetu client` on macOS,
`%APPDATA%\Hetu client` on Windows, `~/.config/hetu-client` on Linux. `node hetu-client forget` deletes it.

## Good to know

- One question at a time. Others wait their turn.
- Ollama reads only so much at once: about 4,000 tokens on a computer with under 24 GB of video memory, unless you raise the
  context length in its settings. A long note may need that.

- On a Linux machine without a screen it runs as it is. To start it with the machine, save this as
  `~/.config/systemd/user/hetu-client.service`, then run `systemctl --user enable --now hetu-client` and
  `loginctl enable-linger`:

  ```ini
  [Unit]
  Description=Hetu client
  [Service]
  ExecStart=/usr/bin/env node %h/hetu-client start
  Restart=on-failure
  RestartSec=30
  [Install]
  WantedBy=default.target
  ```

## Another client

This one can be replaced by one in another language: [CONTRACT.md](CONTRACT.md) says what it has to do, and a test checks it.

## Another kind of ability

Each one is a module in `engines/`, listed in `engines/index.js`, which says what it has to give. The server accepts only the
kinds it knows too (`ABILITIES` and `offer` in `src/system/clients.js`), and a computer has to be paired again to get a new one.
