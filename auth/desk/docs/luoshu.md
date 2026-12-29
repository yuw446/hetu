<!-- {"title":"洛书","about":"What Hetu’s instructions are made of, and which part to read first for which job"} -->
洛书 (Luoshu) is everything Hetu tells whoever builds on it: the instructions, the ready-made parts, and the checks. Agents and people
read the same words, so what they make looks and works like the rest of the desk.

In the old Chinese story the River Chart, 河图 (Hetu), has a companion, the Luo Writing, 洛书: nine numbers in a square, where every
line adds up to fifteen. Here 河图 is the surface, all that you see and press, and 洛书 the principles it follows.

It's also a schema for the world: which kind of thing stands for what, such as an item for a thing you can hold. [[Fitting into Hetu]] has that. What's on a board
is one of eight kinds, each with its name and sign: [[The kinds of things]].

## Its parts

| Part | What it settles | Read it with |
| --- | --- | --- |
| The design guide | How a card looks and behaves, and the design pass before anyone sees it | `artifact_guide`, or [[How a card looks]] |
| The kit | The ready-made parts, colours, sizes and icons, and five whole cards to start from | `artifact_guide`, or [[Parts, icons and colours]] |
| The code conventions | The order of a card's code, its names and its comments | [[How the code reads]] |
| The docs | What a card can do: `window.hetu`, ports, saving, web services, limits and errors | `desk_docs` |
| The how-tos | How to use one card that's there | `card_howto`, or the book on the card |
| The tools' own texts | What each tool takes and answers | The tool's description, which an agent has already |
| The front door | How the owner wants things done, in their own words. It's theirs and not part of 洛书 | `start_here` |
| The checks | Whether a card works, and where it strays from the design | `artifact_test`, then `tried`, `problem` and `look` in the answer to `artifact_make` |

## The design system

The board 洛书 shows it with live parts: Settings, Hetu’s boards adds it, and the palette on top of the docs opens it. Change a colour or size there and every card on it follows.

| | What it is | Read | On the board |
| --- | --- | --- | --- |
| Principles | The rules a design is held to | [[How a card looks]] | Principles, Density |
| Tokens | Colours, sizes, words, icons and the fade, each with a name | [[Parts, icons and colours]] | Colours, Sizes, Words, Icons |
| Components | The ready-made parts of a card, and Hetu's own menus and notices | [[Parts, icons and colours]] | Buttons, Fields and sliders, Lists, Table and chart, States, More parts, Menus and notices |
| Kits | Whole cards to start from, and what draws charts, sliders and 3D | `artifact_guide`, [[Charts of your own]], [[Sliders]] | The cards called “Start from”, A whole card, Chart, 3D, Notes |
| SDK | What a card's code can ask of Hetu, all through `window.hetu` | [[window.hetu]], [[Calls that stay]] | SDK |

## Where to start

| To | Read first | Then |
| --- | --- | --- |
| Decide what to use: a card, an item, a note, a task | [[Fitting into Hetu]] | [[Why Hetu is this way]] if it isn't settled there |
| Make a card | [[Fitting into Hetu]], then `artifact_guide` | [[How the code reads]], [[Ports and cords]] if it plugs into others, and the page on what it uses |
| Make a card that moves, or sends something on all the time | [[Data keeps its pace]], [[Keeping a card quick]] | [[Ports and cords]] |
| Draw a poster, a cover or a word that moves | [[Posters and type]] | `artifact_guide` for the card around it |
| Make a card that people play with, like a game | [[Keeping a card quick]], [[Played live]] | [[Touch and light]] |
| Change Hetu itself, like its cursor | [[Mods]] | `artifact_guide` |
| Make a card that deletes, resets, sends, shares or pays | [[Actions with a risk]] | `artifact_guide` |
| Change how a card looks | `artifact_get` for its code, then `artifact_guide` | `artifact_test` |
| Mend a card that doesn't work | `artifact_get` for its last problem | [[Errors and testing]] |
| Name a thing on a board, or the controls and displays in a card | [[The kinds of things]] | [[window.hetu]] |
| Use or plug into a card that's there | `card_howto` | [[Cards to plug into]] |
| Make a board, or a chain that runs by itself | [[Making boards]] | `board_make` |
| Show how something outside Hetu stands | [[Cards fed by a source]] | [[Ports and cords]] |
| Ask a web service | [[Web services and keys]] | [[What's sealed off]] |
| Bring in a page from Claude or ChatGPT | [[Bringing in artifacts]] | It keeps its own look, so no design guide |
| Make a first card by hand, on the desk | [[Your first card]] | [[window.hetu]] |
