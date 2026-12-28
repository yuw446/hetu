# The shelf

A public page with packs: boards to take home, each with a picture and an Install button. `/shelf` shows them, `/shelf/<pack>` one of them with its cards' code to read.

It's off until `SHELF=1`. Off, every address below it is a 404. The page works before any script and gets no cookie.

## Installing one

Install is a link to `/?pack=<name>&release=<hash>`. Someone signed in goes straight there. For anyone else `shelf-page.js` asks first:

- **I sign in here:** the same link, kept through the sign-in.
- **I have my own Hetu:** they type its address, and it opens in a new tab without an opener or a referrer. The button says the whole host. The address can only be typed, never comes from a link, and stays in this browser.
- **I don't have a Hetu:** `/?play=<name>` puts the board on a visitor's desk (`src/boards/shown.js`), or they save the file. Only a pack whose code is known can be played.

## Opening one

- The desk reads `pack` and `release`, takes them out of the address (`desk/shared/links.js`) and does nothing with them before a sign-in. A pack is 1 to 40 of a-z, 0-9 and -, and a release is a whole SHA-256. Neither is ever shown.
- `packs.js` here reads the list of the one shelf this Hetu knows (`SHELF_FROM`), then the file: no cookies, no redirects, no referrer, and at most 12 MB, counted as it comes. The file's hash has to be on the list. Another file is never opened, so "from hetu.home.test/shelf" in the window is true.
- A release that's no longer on the shelf gives the newest one, and the window says so.
- After that it's a board file like any other ("Keeping and sharing boards"): checked, shown, and added by a press. Nothing on it runs until its owner says so.

`SHELF_FROM` is `https://hetu.home.test/shelf/` if nothing is set, or `off`. It's only in the server's settings, and the page's `connect-src` allows that one origin and only for someone signed in.

## Labels

`pack-labels.js` works them out from the board file: what can send something out first (AI, addresses, keys), then camera, microphone, screen and code. The shelf and the install window both do it, each from the file it has, so a maker can't leave one off, and the window doesn't trust the shelf.
They can't tell what somebody plugs in later. That's what Access on the board is for ("Around custom cards").

"It all runs in your browser" is said only when no label sends something out and the code is known.

## Adding a pack or a release

1. Save the board as a file. Read its words, what its cards saved, and its code: everyone gets all of it.
2. Put it in `src/shelf/packs/`, and a line in `PACKS` (`src/shelf/packs.js`). A new release goes last with the next number, and the older ones stay as long as they should be found.
3. `known: true` says that whoever runs this Hetu wrote or read exactly that code. Without it there's no Play, and no "It all runs in your browser". Read the code again for each release.
4. New pictures, light and dark, 1600 wide: `<pack>-light.webp` and `<pack>-dark.webp`.

A pack may hold cards that need a key, such as a Picture card. It then has an AI label, and a visitor's desk can't run that card.

Not built: telling a board that there's a newer release (the shelf says to install it again, as another board), and packs by other people.
