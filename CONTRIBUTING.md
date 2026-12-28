# Working on Hetu

Plain Node and plain modules, with no build step, and no dependencies when it runs. `docs/graph.md` is the graph and its MCP; `auth/README.md` leads to a page for
each folder of the desk and the server. Read the page of the folder you change, and keep it right in the same change.

- `npm test` runs every test but those in a browser. `npm run test:desk` opens the desk in a browser and uses it, and `npm run lint` finds names that aren't defined
  and the like. Both need `npm install` once.
- Code sits in folders by subject, with the same names in the desk (`auth/desk/`), the server (`auth/src/`) and their tests (`auth/test/`). The server finds a new
  file by itself: any `.js` or `.css` in the desk's folders is public, so nothing secret goes there.
- A code file has at most 500 lines, `shared` uses no other folder, and no files need each other in a circle (`auth/test/system/tidy.test.js`).
- For a card, read `auth/desk/docs/luoshu.md` first, then `auth/desk/guide/guide.md` and `parts.md`.
- After changing a library's version, run `auth/libs/notices.mjs`.

This repository is a copy of the one Hetu is made in, brought up to date with each release. So a change is taken over there and comes back here with the next release.
What you send in comes under Hetu's licence (`LICENSE`), so send only what's yours to give.
