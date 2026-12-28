<!-- {"title":"Links into Hetu","about":"Addresses that open a board, a card, the search or a page of Settings, or fill in a note or a card for the owner to add"} -->
Give one of these as a link in a message, so the owner needn't look for the place. Each starts with this Hetu's own address, like
`https://hetu.example`. The board tools give the link of a board and of its cards in their answers, so copy those.

| Address | What it opens |
| --- | --- |
| `/?board=<board id>` | The board |
| `/?card=<card id>` | The board the card is on, at the card |
| `/?card=<card id>&code` | A custom card's code, in the editor. Owners only |
| `/?settings=<page>` | A page of Settings: `board` (with the sounds), `menu` (the double-click menu), `computers`, `passkeys`, `sites`, `storage`, `performance`, `developer` (with the mods) or `keys` |
| `/?fill#find=<words>` | The quick search, with these words in it |
| `/?fill#title=<title>&note=<text>` | A new note, filled in. The text is Markdown |
| `/?fill#name=<name>&code=<code>` | A new custom card, with its code to read |

## A link only shows and fills in
Opening one saves, runs, sends and allows nothing. The owner adds the note or the card with a button. So say in your message what's left to
press, and don't say that it's done.

- Code out of a link gets a warning when Hetu doesn't know it, and on the board it waits for "Let it run". If you're connected to Hetu, use
  `artifact_make` instead: see [[The tools for agents]].
- There's no link for a prompt, a key, a site to allow or a person to invite. Tell the owner where to find it.

## Writing one
Encode each text for an address, as `encodeURIComponent` does: a space is `%20` and a new line is `%0A`. The most is 200 characters to find,
300 of title, 20,000 of note, 60 of name and 120,000 of code. Many apps cut or don't open long links, so keep yours short.

Text after the `#` isn't sent to any server when the link is opened. The message the link is in has all of it, though, so put nothing secret there.
