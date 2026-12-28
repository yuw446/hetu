# Repos

A GitHub repo as a card. File names count from `auth/`.

The Repo card (`src/repos/repo.js`, `desk/repos/repo.js`), for owners only: type a GitHub repo's name, see what's in it and what naming its parts
would cost, and make a map of it.

- Code that only reads (`src/repos/repo-read.js`) finds the files, imports, tables, addresses and programs, and what a program's parts are
  handed as it starts. Rules (`src/repos/repo-map.js`) put the files together into about 24 parts, at most 14 for one program, named after their files and described
  by their own opening comments. That's free. JavaScript and TypeScript only; tests, examples and built files are left out.
  Files go together by what uses what, by the folder they're in and by the first word of their names, starting from single files
  however many there are; a file that everything uses counts for little, and one in another folder too. A file over 1 MB isn't read,
  and the card names it.
- "Make it, about $…" asks Claude once for better groups, names and sentences, on the person's Anthropic key. It gets file names,
  sizes, exports, imports, table names, opening comments and the README's start, not the code. The most it can cost is on the card.
- A repository is untrusted, whoever wrote it. It's never run, installed or written to disk. It's read as text in a program of its
  own (`src/repos/repo-child.js`), which gets the archive as it downloads. That program has no settings, may read only Hetu's own code and
  write no files, and gets 120 seconds. When the container (256 MB) runs out of memory, the system stops that program first, and the
  card says the repo is too big; signing in goes on. The AI has no tools; what it answers is held to the real files. Every word from
  either is made plain and short, and shown as text.
- Part names are card names, so any AI connected to Hetu can read them in the graph. The card says so for a private repo.
- Hetu asks GitHub for reading only, at `api.github.com` and `codeload.github.com`. A private repo needs a fine-grained token in
  Settings, with "Contents: Read-only" for the chosen repos. Hetu can't check what a token may do, so that's for its owner to get
  right. It's sent to `api.github.com` alone, and custom cards can't be allowed to use it.
- When the repo has newer code, its board says so in a bar at the bottom (`seeRepo` in `desk/desk.js`; GitHub is asked for the newest
  commit at most every ten minutes, and "Look for new code…" under More in the board's settings asks at once). "See what changed" reads the repo again
  and shows the board as it is beside the way it would be, with what's new, changed and gone (`desk/repos/repo-news.js`). Nothing changes
  until they press "Update the board", and "Put it back" undoes it, keeping what they did since. No AI is asked, ever: names and
  sentences an AI wrote stay, and new parts are named after their files.
  - `src/repos/repo-renew.js` works it out. A part keeps its files, also those that moved. New files make a part when there are enough of
    them, and join the nearest one otherwise. No card moves, a new one goes in a free place near what it's joined to, and one whose
    files are all gone leaves. Their own cards, cords, names and places stay, and what they closed or unplugged stays away.
  - A map never changes: an update makes a new one, and the board's cards point to it. So the board's older versions still open.
  - Routes, owners only: `GET /desk/api/boards/<id>/repo` (`?again` to ask now), `POST` and `GET …/repo/plan`, `POST …/repo/update`.
- A part's code (`desk/repos/repo-code.js`): the button on its card opens the real files in a card beside it, placed like the code editor, as they were at the board's
  commit, and says when one has changed on GitHub since. The server asks GitHub for one file at a time, and only for files the board
  names. Boards made before this have no such button: make them again.
- Looking inside a part (`desk/repos/inside.js`, `src/repos/repo-inside.js`): **Look inside** on its card shows its files over the board, a file its functions, and a function its
  steps in order, with a cord wherever one uses the other; the code opens beside it at the line. The trail at the top or Escape leads back out. It's only a view: no board is made or
  changed, and no AI is asked. The words are the code's own comments, and where there are none the code itself shows.
  The archive is read once per part, and each level is worked out by a program as closed off as the one that reads a repo (`src/repos/repo-inside-child.js`): JavaScript,
  TypeScript and JSX are parsed, never run, by [Acorn](https://github.com/acornjs/acorn) and [Sucrase](https://github.com/alangpratt/sucrase) (`libs/reader` builds both into
  `src/libs/reader.js`: `npm ci --ignore-scripts && node node_modules/esbuild/install.js && npm run build`). Names are looked up where they're declared. What can't be
  known without running the code, such as a function that's handed on and called later, has no cord. A view holds about 36 cards, and the last one leads to the rest.
- Running a file (`src/repos/repo-alone.js`, `src/custom/code-run.js`): a file that only works on what it's handed, with no server, page, network
  or package, can run there, with up to 11 files it imports. Which ones is read from the text, so it's a good guess. It asks once for
  each repo and commit, on each browser. The code runs in the browser, never on the server: in a worker of a sealed page with a
  policy of its own, which reaches no address. That page ends the worker after 2 seconds or one answer. Memory it can't limit.
