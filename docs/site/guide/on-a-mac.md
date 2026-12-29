# Hetu on a Mac

The quickest way to try Hetu: an app with boards of your own. You need no account, server or Docker, and it works without internet.

[Download Hetu for Mac](https://github.com/yuw446/hetu/raw/client-files/Hetu-Client.dmg)

It needs a Mac with an Apple chip and macOS 13 or later.

## Install it

1. Open the file and drag **Hetu Client** to **Applications**.
2. Open **Hetu Client**. Apple hasn't checked this app, so your Mac stops it the first time. If you trust it, open **System Settings**, then **Privacy & Security**, scroll down and press **Open Anyway**.
3. In the app's Settings window, press **Use it on this Mac**. A board opens in your browser.

## What works there

| In the app | With [Hetu at home](../../../selfhost/README.md#at-home) or [on a server](../../../selfhost/README.md#on-a-server) |
| --- | --- |
| Boards, notes and cords, with their versions | The same, with files in notes too |
| AI cards with a model on your Mac, from Ollama or LM Studio | Also Anthropic, OpenAI and Google, with your API key |
| Not yet: Claude Code working on your boards | [Claude Code through MCP](agents.md) |

Your boards stay on your Mac. Once a day the app asks its maker's server if there's a new version. It sends nothing about your boards. The server sees your network address, as when you visit a site.

## Next

- [Boards and cards](boards.md): moving around, stacking and tidying up
- [Cords](cords.md): what connects to what
- [Hetu at home](../../../selfhost/README.md#at-home): when you want paid AI or Claude Code, or have Windows or Linux
