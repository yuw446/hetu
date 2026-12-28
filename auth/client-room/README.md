# Hetu Room, a draft

A program for the Mac's screen that shows a board as cards in a 3D room. You walk with the mouse and keys. It's a first step towards Hetu in a
headset, and it isn't part of the Mac app or of any release.

**How it works.** One hidden page holds the whole board, as in any browser (`app.js`, `page.cjs`). Each card in the room (`room.js`) shows its own part of
that page's picture. A press on a card goes back to the same spot on the page. So the cords, the sealed frames and what each card may do stay Hetu's
own.

- Only what changed on the cards you can see is sent to the room, and the next part once the last one is drawn (`pass` in `app.js`). Without that, a
  board as big as Lamplight froze the room.
- The page sees the board at 100% in a window as large as the board. `page.cjs` gives it that view in what Hetu answers, and puts the person's
  own view back in what it saves. Where a card stands in the room is kept nowhere. In the room the desk keeps to that view (`applyCamera` asks
  `window.hetuRoom.still`), so a wheel over a card can't zoom the page away under the cards.
- A sealed card is a page in a process of its own, and in a window without a screen Electron's own presses never get into one. `inside.js` sends them
  through the debugger's interface (`webContents.debugger`, inside the program, with no port open) to that card's frame. The page's guard on questions
  hears each press first, as before.
- The page can't use a camera, a microphone or the clipboard, download anything, or leave Hetu's address. A link opens in the browser only within a
  second of a real press.
- A press on a card's title takes it in the hand; pressing it again puts it down. Drag the title to move it. Esc leaves a card you were typing in.

**Where cards stand** (`standing.js`). Not as on the board: in a ring around you, at a size that can be read, from left to right as they are on the
board. The cards of an open stack stay in one column, notes are to the right, and cards that are only a bar are on a shelf at the left. It's laid out
as you come to a board. After that a new card goes past the last one, and nothing moves by itself. The board's own layout isn't touched.

**Cords** are hidden. The card you rest on or hold shows its own, and C, or the panel, shows them all.

**What feeds the card you hold.** The room asks the desk to single it out (`stream` in `../desk/boards/in-room.js`), as a press on its bar does there. So
the fading and the arrows come with the picture, by the desk's rules. The bar at the bottom goes up or down the chain, and shows the whole of it.

**What's within reach** (`reach.js`; its looks in `panel.js`, `slab.js`). Space calls a panel: boards, the cards here, a new card, back and forward
(`trail.js`), undo and redo. A right click, or M, opens a card's own menu. The keys show on a first visit. All of it is pressed by a ray, so a
hand controller can do the same later. The desk tells what's on it: `window.hetuRoom.hear` gets `../desk/boards/in-room.js`, and the menu is the
desk's own menu in plain words. A new item there is in the room by itself. `app.js` lets the room ask only for the words it lists, and for nothing but
`look` while a question is in front. An older Hetu, without `in-room.js`, still gives the boards.

**Signing in** (`signin.js`; Hetu's half is in `../src/people/README.md`, "A program that shows the desk"). Sign in opens the normal browser, and the program
listens on 127.0.0.1 for five minutes at most. The pass is kept with the system's keychain (`safeStorage`), and the page has it only as a cookie in
memory. Where there's no keychain it lasts until the program closes. Sign Out ends it on Hetu first, and says so when Hetu can't be reached. Removed in
Settings, the program clears its pictures and asks to sign in again.

**Questions** (`page.cjs`). A press or a key meant for something that asks is stopped in the page until the room has shown it whole, and for 0.6 seconds
after. A question inside a card comes with its card in your hand. A dialog comes to the front on a sheet of its own. If it changes, it has to be seen
again. If it doesn't fit, the room says to answer it in the browser. The desk marks what asks with `data-asks`, `.pane.asking` or a dialog
(`ASKS`, the same words as in `desk/custom/mods.js`): a new kind of question needs one of those.

**Starting it** takes no arguments (`args.js`): one it doesn't know ends it before it reads the pass, since `--remote-debugging-port` and the like would
hand the page to whoever started it. `pack.mjs` builds it with the fuses that close the ways around that.

**Not there yet**

- A real Mac. A build for one can be made anywhere, but has to be signed on a Mac (`pack.mjs`). Only the one for Linux was tried.
- X-ray ("Explain it") and menus that a button in a card opens past its edge aren't seen. Windows from a card's own menu (its chat, how-to, icon
  and colour, versions) are. Folded stacks and boards on boards are untried.
- Speed on a real Mac. Without a graphics card, a board of 4,056 by 2,328 draws about twice a second (`try/big.mjs`), nearly all of it the hidden
  page's own drawing. Electron's shared textures would save copying that picture.
- Talking to Claude about the card in hand, and headsets.

**Trying it**

```sh
cd auth/client-room && npm install
sh try/up.sh &                         # a test copy of Hetu on port 8799
npx electron try/main.js --url=http://127.0.0.1:8799 "--start=/login?rd=%2F%3Fboard%3Droom"
xvfb-run -a node try/try.mjs           # the checks, on Linux with Playwright
xvfb-run -a node try/signin.mjs        # signing in and out, questions, links, and the arguments it refuses
xvfb-run -a node try/panel.mjs         # sealed cards, the wheel, cords, the panel, a card's menu, and what feeds a card
xvfb-run -a node try/big.mjs           # a big board, and how fast it is
npm run pack                           # the program itself, in dist/
```

`try/main.js` starts the same app on a test copy and takes arguments. It isn't in the build.
