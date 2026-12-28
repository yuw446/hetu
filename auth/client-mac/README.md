# Hetu Client for the Mac

An icon in the menu bar with a short menu, a Settings window, and the questions. It's only a front: it runs the service in `../client-go`, which does the
work and also runs by itself on a computer without a screen. What the menu and the window hold, what a press does and when an answer counts is
worked out in `../client-front`, which the Windows app uses too: a new option goes there. Its README has the rules.

- `app_darwin.go` starts it, `menu_darwin.go` draws the menu, `window_darwin.go` the Settings window, `ask_darwin.go` a question in Hetu's look, and
  `dialog_darwin.go` macOS's own alerts: for what is typed, for an update, and where a page can't be shown. All of it goes through
  [purego](https://github.com/ebitengine/purego), so it's built without a Mac.
- `view_darwin.go` shows a page with WKWebView: the one it's given, from memory. It can go nowhere else, keeps nothing on the disk, and only its own text messages are heard.
- `news_darwin.go` shows notifications with macOS's own centre, which asks the person for permission after the first switch. It needs a bundle, so a bare program has none.
- `unseen_darwin.go` is for when macOS doesn't draw the Settings page: it ends WebKit's helper when that takes over 3 seconds to start, as when the sound system
  hangs (Dec 27, 2026). The window then says so, with Try Again and the same rows as a menu. When it's too long is worked out in
  `../client-front/drawing.go`; a page that says late that it's drawn is loaded once more, as WebKit goes on without a picture then.
- `own_darwin.go` does what only the Mac has: the update, and boards without the internet.
- Before the Mac sleeps, the app has the lamps put back.
- `offline.go` runs the program that opens the boards kept on this Mac (`../home`). In an app without that program or
  Node, Open Hetu Offline and the boards in Settings can't be pressed.
  A second run of it, with `--mine`, opens the boards that live here without an account, and takes in a board file. Both end before an update and with the app.
- `update.go` puts a newer app in the place of this one, after a press on Update. The service has checked who signed it. The new app then says that it runs (`../client-front/outcome.go`).
- `build.sh` makes `Hetu Client.app` for Apple chips, with Node and the offline program inside, and puts it in `Hetu-Client.dmg`.
- `plain.js` takes Faye's name and what's private out of the offline program on the way in: see "What it carries" in `../client-files/README.md`.

It isn't signed by an Apple developer, which costs $99 a year. A Mac that downloaded it with a browser blocks it the first time.

To try a build beside the app in use, give it another `CFBundleIdentifier`, sign it again, and open it with a settings folder of its own:
`open -n --env HETU_CLIENT_HOME=/tmp/hetu-try "Hetu Client.app"`.
