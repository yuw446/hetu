# The Hetu app's menu and Settings window

What a person sees of the client: a short menu, a Settings window with five groups (General, AI, Programs, Lights, Copies), and the questions. It's only a front. The
service in `../client-go` does the work and holds every limit; this part shows what it says and sends it the presses. The Windows app (`win/`) and the Mac's
(`../client-mac`) draw it.

- `travel.go` has the rows for travel mode and the words of its question.
- `service.go` runs the service and reads its lines. `busy.go` says what is under way. `page.go` and `page_more.go` decide what each group of Settings holds, `menu.go` what the menu holds,
  `question.go` and `words.go` the questions, and `app.go` what a press does. None of them needs Windows: `go test .` presses every row on any system.
- `mine.go` has the boards that live on this computer without an account: their rows, and what a press on them does. The app hands it the program that opens them
  (`Boards`); one without it, such as the Windows app, shows the way in grey.
- `news.go` has the words of a notification, what a press on it opens, and its part of General.
- Pictures for friends (`friends` in `page_more.go`): the switch, the most a day for all of them, and the folder with their words and pictures. Whom it's lent to is chosen in Hetu.
- `page/` has the two pages that are built into the program: the Settings window (`page.*`) and a question (`ask.*`). They load nothing from anywhere.
  Settings can only name a row that was drawn, and a question only the place of a button.
- `awake.go` has the row that keeps the computer awake, and the question that offers it once: after a press that lets Hetu use this computer, or when someone opens
  Settings where Hetu already may. It never comes by itself.
- `aside.go` opens Settings at the number of answers in chats when a chat asked for it, without the keyboard and never later. How often is counted in `../client-go/day.go`. Only the Mac's UI can.
- `asking.go` decides when an answer to a question counts. Every system uses it, so the rules below hold on all of them.
- `outcome.go` says how an update or an installation ended: that the new version runs, or the step, the error and what to do, with a button that copies that.
- `drawing.go` tells a Settings page that stays empty from one that's only slow, for the Mac: a page can run without ever being drawn.
- `win/` draws it all on Windows with the system's own calls, and no library: the icon by the clock and its menu (`app_windows.go`, `menu_windows.go`), questions
  (`ask_windows.go`), notifications (`news_windows.go`), Windows' own dialogs (`dialog_windows.go`), the window (`window_windows.go`, `view_windows.go`), where it lives and removing it (`home_windows.go`), installing it by hand (`setup_windows.go`), and the update that puts itself
  in place (`own_windows.go`, with the steps for the files in `update.go`, whose tests run anywhere).

A new option gets a row in `page.go`, in the group it belongs to. It goes in the menu only if it shows something that runs, or stops it.

The menu and Settings have the same lines in the same order on every system. What a system can't do yet stands in its place, grey, with the reason: Open Hetu
Offline, the boards kept here, boards without an account and Browser cards on Windows, and Blender scenes on a Mac. On a Mac without a kept board, the menu says that under Open Hetu Offline.

Without a pairing the first window offers both ways: pairing, and "Use it on this Mac", which says what the app asks hetu.faye.run once a day. After the second, Settings
has General, AI and Copies, and Open Hetu opens those boards. It does so too once a Hetu has removed this computer: the service then goes on for them alone. The models they may use are ticked apart from
those for a Hetu, and ticking one list never changes the other.

## Rules it keeps

- A press counts only for the drawing it was made on, and not in the first moment after a window came up. A question's default button is No.
- Whatever lets Hetu do more is asked again in a window of its own, which the Settings page can't draw, fill or press.
- A question counts one answer, with the random word it was given. A yes counts only once the end of its text was in sight and the window was in front for a
  second, by the app's own clock; the second starts again when it moves or comes back to the front. Return, Escape and closing are a no, unless Tab went to a yes.
- A question from Hetu is over all other windows, also while another app is in use or Settings is minimized. On Windows its button in the taskbar blinks until
  it's in front. Coming up answers nothing: a yes waits for its second, and a key counts for nothing in the first one, not even as a no.
- One question at a time. Names and values from a card, an AI, a file or a tool stand in a box, apart from Hetu's own words. The link to the card is made by
  the app and never by the page, and following it answers nothing.
- Paired with Work (`work.go`), the window has General and AI alone. Claude Code can only be switched on once an account was chosen in a question that names who is signed in, and before that one says where the words go.
- The look helps to recognise a question and proves nothing, as anyone can draw such a window. So it never asks for a password or a code.
- Windows' own dialog asks before anything is installed, replaced or removed, about an older client, and wherever the page can't be shown in three seconds, or isn't drawn three seconds after its window came up. The page hears that it's drawn from `requestAnimationFrame`, which WebView2 calls only for a page on the screen.
- A notification is the system's own, with words made here. It names a card only if Hetu gave the name, goes away once nothing waits, and a press opens the card and answers nothing.
- A state in the menu says first whether it's connected. The computer's name stands on its own line in quotes: one is called “Not”.
- It never runs as administrator. It installs for this person only, after a yes, in `%LOCALAPPDATA%\Programs\Hetu Client`, and takes itself out again from Windows' list of apps.
- Installing by hand over an app that runs closes that first, after a yes, as Quit in its menu would. Only one that doesn't end within 20 seconds is ended by Windows, after a second yes that names the program. Then the steps are an update's, so one that doesn't start goes away again.
- What *Copy Details* copies is the app's own words, versions, the system's error and the app's place, a name before each and never a key. The person's folder is written as `~`.
- After an update or an installation the new version takes no jobs and changes no settings until it has settled, which is one rename that the old version waits for. Without it the old one goes back, and the menu says so.
- Pairing and settings are the terminal client's (`%APPDATA%\Hetu client`), so either can take over from the other. Only one runs at a time.

## Building

It's `../client-go`, built with `-tags app`, which adds `app_windows.go` there:

```bash
win/build.sh <folder for the result>
```

Claude Code in chats can be tried without a PC, in Wine and with the real `claude.exe` (npm's `@anthropic-ai/claude-code-win32-x64`), as far as needs no sign-in: in `../client-go`, `GOOS=windows go test -c -o t.exe .`, then
`HETU_TRY_CLAUDE='Z:\path\to\claude.exe' wine t.exe -test.run 'RealClaude|StartAlone|HelpWindows'`.

The window needs Microsoft's WebView2, which Windows 11 has. Without it, the same rows come as a menu. `win/resources.sh` makes the icon and manifest again after a change.

It has no paid certificate, so Windows warns when it's opened the first time. To try it beside a client that is in use, set `HETU_CLIENT_HOME` to another
folder first: then it asks nothing about installing. In Wine everything but the WebView2 window can be tried, an update too.
