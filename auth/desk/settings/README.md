# Settings

The windows for a person’s own choices, connecting an AI, and feedback. File names count from `auth/`.

- Settings (`desk/settings/settings.js`) and API keys (`desk/settings/keys.js`) are windows of one kind (`desk/settings/window.js`): a list at the left, a page beside it and a
  row of controls under that. They keep their size, so nothing moves, until they drag the corner; that size is kept on the device
  (`hetu-desk:windows`). The two share one, since API keys lies over Settings; the docs' window has its own. A new setting is one more
  `settingRow` on its page.
- The search over the list (`desk/settings/setting-search.js`) reads the rows of every page when something is typed: names, groups, choices and what the info icons say, so a new
  `settingRow` is found by itself. `ALSO` there adds what people call a thing besides, by the row's id. It finds what's inside Connected apps and API keys too, from what `list-says.js` asks
  the server anyway, and opens that window at it. Typos and ranking are the quick search's (`find` in `desk/boards/search.js`). The setting is marked for a moment (`.set-found`).
  With a mouse the field has the caret when Settings opens; by touch it waits for a press. On a phone what's found lies over the page.
- The Board page (`desk/settings/board-page.js`) has its rows in groups, in two columns where there's room, so all of it is in view at once: Look, AIs, Sound, Layout, Cards and
  Performance. A new one goes in the group it's about. The double-click menu's cards have a page of their own, and mods are a group under Developer, whose switch they need.
- Travel mode is on the page Computers (`desk/settings/travel.js`): a last day, on and off. `travel-key.js` is this device's half, the passkey and a key that can't leave the browser. What is signed, and that the computer decides: `client/CONTRACT.md`, “Travel mode”.
- The Files page (`desk/settings/openers-page.js`) says which card a dropped file opens in: a choice for each type that has one, and above them the custom cards that ask to open
  some, with Allow and Not now. A type with only the File card isn't listed by itself. The rules are in `desk/cards/open-rules.js`.
- Beside a page's name stands what there is on it (`desk/settings/list-says.js`): the mode that's on, how many computers, passkeys, apps and keys there are, and what's stored.
- Connected apps (`desk/settings/linked.js`) is a window of that kind too, for owners: what agents may look up and change in apps outside Hetu (`desk/agents/README.md`,
  "When an agent uses a connected app"). Settings leads to it, and so does the way back from an app's sign-in (`/?apps`).
  The rows of an app are in `linked-rows.js`, and what's for all of it at once in `linked-all.js`. YOLO mode (`yolo.js`) is a row under Developer, there only while Developer mode is on.
- In Work, Computers is about Claude Code alone (`desk/settings/work-computers.js`): before the code comes what happens to the words, and each computer says how its Claude Code stands. Personal's page has a row with how many Work has.
- Vouching (`desk/settings/vouching.js`), for everyone but an owner: whom they vouch for and who asks to vouch for them (`src/people/README.md`, "Vouching"). While somebody
  waits for an answer the Hetu menu's button has a dot (`vouch-dot.js`), and the menu a row that leads there.
- Under Computers stands what's lent to friends (`desk/settings/lending.js`): to whom, how each picture went, and Stop lending. How lending works: `src/system/README.md`.
- "Who runs the AI" in Settings opens a window over it: one choice for all boards (`desk/agents/chains.md`, "Who runs its AI").
- "Agent instructions" in Settings (`desk/settings/agent-words.js`), for owners: the words every board's agent gets now, read-only, and the ways to change them on the board "How agents work",
  to its steps for a wish, and to the 洛书 docs. Its icon, `scroll`, stands for what agents are told, and `signpost` for a step; `flag` is for reports and warnings.
- "Theme" in Settings (`scheme` in `desk_settings`) is Light, Dark, or System, what each device is set to, until a person chooses. It's kept with the person, on every device.
  - The server writes it on the page (`<html data-scheme>`), so the loading screen is right from the start. The styles follow it (`guide/card.css`), and so
    does anything written with `light-dark()`. In a style here, use that and never `prefers-color-scheme`, which only knows the device. A script asks `DARK`.
  - The page of a custom card is told in its frame's name, and later over its channel. `desk/settings/scheme.js` then makes its styles and `matchMedia` answer as if the device were set so,
    so a card written for `prefers-color-scheme` needs nothing more.
  - A choice there, and a new colour for a board, cross-fades the whole page (`crossFade` in `desk/desk.js`, with the browser's view transitions): 360 ms, or 200 ms
    with Less Motion. It's at once on a device that asks for less motion, and when the device itself turns dark or light, which the browser tells only afterwards.
    A press during the fade ends it, and still counts.
  - The pages for signing in, Allow and `/account`, and the board without a sign-in, read a cookie (`hetu_theme`) that the desk keeps up to date.
  - An app in a pane, such as Invento, and a web page have their own look. Whether they follow is up to the browser.
- "Animations" in Settings (`calm()` in `desk/desk.js`, `less_motion` in `desk_settings`) is Dynamic until a person chooses Less Motion:
  - Dynamic: cards, windows and panels grow as they come and shrink as they go, and a card is stretched to its new size.
  - Less Motion (`body.less-motion`): they fade at one pace (`--fade` in `guide/card.css`, 200 ms). A card that's collapsed, opened or fills the window has
    its new size at once and fades in there (`fadeIn` and `settle`).
  - In both, a card that goes to another place glides, such as into its stack, to show where it went. A device that asks for less motion gets neither.
  - Whatever is added that grows, zooms or bounces needs a fade for Less Motion too.
  - Fading is the default for everything that comes or goes, at `--fade`. Take a window, menu or notice off the page with `fadeAway(node)` (`desk/shared/fading.js`), never
    `node.remove()`; give a panel shown with `hidden` a place in the list in `desk/shared/fading.css`. Windows (`<dialog>`) fade by themselves. Only opacity and transforms move.
- Personal and Work (`desk/settings/profile-pick.js`), at the top of the Hetu menu for whoever has a Work profile: a press opens the other one in this browser, in all its tabs. The first time
  it says what Work is and asks. In Work the mark in the bar is blue and says Work, on a phone only blue. What Work can't do yet isn't in the menu, in Settings or among the cards to add
  (`NOT_IN_WORK` in `desk/cards/not-here.js`), so take a kind of card out of that list when Work answers what it asks. Before the other profile opens, every tab saves what it hasn't sent
  (`openProfile` in `desk/shared/whose.js`): what's written somewhere and sent later has to say so with `keepWith`. What's kept apart is up to the server: `src/people/README.md`, "Personal and Work".
- "Keep this browser in Work" stands below those two once Work was opened. It says what it does, and turns on only when every tab has saved, since the browser then clears what it keeps of
  Personal and turns safe mode on (`desk/shared/kept.js`). Personal has a lock then: a passkey opens it for an hour, and the menu says until when. The server decides all of it (`src/people/keep.js`).
- A question that opens inside a menu, such as "Open Work?", is a card in it (`.menu-ask` in `desk/boards/carry.css`). A button in a menu with a colour of its own needs its own colour under the mouse too: the menu's
  grey for rows wins otherwise (`test-browser/menu-hover.test.js` measures each).
- A setting that doesn't save says why and what to do (`desk/settings/saving.js`). `set` answers true, or those words. `test-browser/work-settings.test.js` presses every switch in Work.
- Modes (`desk/settings/modes.js` has the rules, `mode-pick.js` the choice in the Hetu menu and the Modes page in Settings): Everyday, Building, Playing and
  Heavy work each lay a few settings over the person's own. Whoever shows such a setting asks `modes.on(key, their own choice)`, and `modes.hear` says when to look again.
  - It's kept in the browser, for each person (`hetu-mode:<email>`), so an iPad can be Playing while a computer is Building. The board without a sign-in, and a copy on a computer, have none.
  - Play mode and X-ray are switches of a mode too. In Playing every board is held, and Edit opens one until a mode is turned on again. A board's own padlock is kept apart and is as it was afterwards.
    With X-ray in a mode it opens on every board, except on a phone, and asks an AI nothing by itself.
  - Heavy work: the board it's turned on from goes on when it's left, and no other does. What may go on, and what ends it, is as in `boards/running.md`. Custom cards draw on out of view, and performance mode is on where it works (`custom/README.md`).
  - A setting changed by hand while a mode sets it is changed for that mode. Settings no mode sets change everywhere, as before.
  - Developer mode can only be turned off by a mode, never on, since anything that writes to the browser's storage could then let cards change Hetu. Building opens its page in Settings when it's off.
    The page is asked for with a cookie (`hetu_no_dev`), and the server takes the staging copies out of what may be framed (`noDev` in `src/system/web.js`).
  - Only a real press in the menu turns a mode on. Safe mode beats every mode, and the logo's button wears the icon of the one that's on.
  - A new switch goes in `SWITCHES`, and never one that gives an AI, a card or a site more, skips a question, or spends.
- Connect your AI (`desk/settings/connect.js`, in the Hetu menu): a popup with the MCP address and, side by side where
  there's room, the steps for Claude and Claude Code. Someone with Hetu gets Hetu's address; anyone else gets their own apps' (the first of `APP_<NAME>_RESOURCES`). For them it says that the
  AI reaches those apps and not their boards. With `OWN_BOARDS=1` they also get the address for their own boards. An app with
  `APP_<NAME>_MCP` comes through that one, so it isn't listed apart.
- Feedback (`src/cards/feedback.js`, `desk/settings/feedback.js`): "Send feedback" in the Hetu menu, for anyone signed in. Each one is a ticket.
  - Its sender sees their own tickets and where they stand. Owners see everyone's on a Feedback card (the + panel, under
    Sources), with the sender's address, browser and window size, and move them: New, Chosen, Being fixed, Done, Not now.
  - 10 a day per person (owners: no limit), 4,000 characters each. They're in `auth.db`, so in the nightly backup.
  - Sorting: "Start sorting" on the Feedback card makes a board, turned on, where new tickets set off a chain (Feedback, Event
    trigger, a Semantic card, Ask me first). Each ticket gets a run of its own. Tickets still New from before are sorted too.
    Yes on Ask me first moves the ticket to Chosen, and no to Not now. The pencil there changes the text first, and what was said yes to
    is kept with the ticket. Moving or deleting a ticket by hand ends its chain, unless you said yes and it's still going ahead. When sorting fails the ticket stays New, with a button to try again.
  - At most 20 tickets are sorted in any 24 hours, within `AI_RUNS_PER_DAY`; the rest wait. One that cost nothing, as when Claude couldn't be reached, doesn't count. Up to 20 wait for a yes at once.
  - Fran's agent, through Hetu's MCP (`src/cards/feedback.js`, `forAgent`): `feedback_send` sends a ticket that says an agent sent it, 10 a
    day at most. `feedback_list` and `feedback_get` read everyone's tickets, marked as data, and say whether Fran, an agent or someone else sent
    each, never who. An agent can't move, sort or delete one.
  - A Work chat passes on what Hetu itself lacks as a ticket too (`src/agents/pass-on.js`, see `desk/agents/chats.md`), within the same 10 a day.
  - It's other people's writing, so it stays out of the graph, and no other tool of the MCP gives any of it. An agent gets nothing that a custom card saved, gave out or
    reported once feedback has reached that card, nor the prompt, answers or problems of a chain's card it has reached, along any cords or chains, also after they're pulled (`src/cards/private.js`), and can't plug
    feedback into one itself. Sorting sends Anthropic a ticket's words and browser, and how
    the last 40 others start, never who sent them. Claude has no tools there. Only the text an owner said yes to may go on to an agent that does the work by itself.
