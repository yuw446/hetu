# Open cards

Hetu’s own cards whose code anyone may read and change: Slider, Wave, Range, Filter and Button so far. File names count from `auth/`.

## One file, run in two ways

Each is one file in `desk/basics/`, written like any custom card, against `window.hetu`. Its first line says its name, sockets, size, icon and colour.

- **As Hetu ships it**, the desk runs that code itself (`desk/basics/host.js`), with no page of its own to load. The board still says `app: 'slider'`, so
  boards, files, agents and older pages see no difference. The browser can’t make code out of text on the desk, so the server hands the file out as a
  module (`src/basics/basics.js`): `/desk/basics/card-slider.js`. Only Hetu’s own files run that way. No board, file or agent has a say in it.
- **Changed**, that one card is a custom card like any other, sealed in its own page.

The code gets the same from both: `hetu.sdk` and every stable call (`desk/custom/sdk.js`), and none that other cards don't have. Open cards use stable calls only. `host.js` has those of cords and
saving, `host-calls.js` the rest, and `test/basics/calls.test.js` and `test/custom/sdk.test.js` hold them against the list. A few things differ in the desk:

- `hetu.ends` and `hetu.size` do nothing: the desk reads the ends from the board, and the size from the file's first line.
- `hetu.control` takes numbers only so far, no triggers, lists or text. A control gets its socket once `CONTROLS` in `desk/cords/patch.js` names it for that kind.
- `hetu.display` is only checked: X-ray doesn't point at parts of an open card yet.
- The name from `hetu.name` isn't kept on the board, so agents don't see it. The code gives it again each time it starts.
- An open card can't state sites, an item or a data part yet, and `src/basics/basics.js` refuses a file that does. `hetu.fetch`, `item`, `photo`, `draw` and `tell` answer as for any card
  without them.

A picture that comes into a **Filter** is a real one when it’s sealed. In the desk it only has a width and a height, since all filters there share one
graphics context and the picture stays on it from card to card (`desk/video/filter-card.js`). So its code may only give it to `hetu.effects`. The desk also writes
why no video comes, with a button that starts the webcam. A changed one can’t start a camera, and says what to plug in.

A **Button** says what a new press does with the press itself (`hetu.send`’s `busy`). In the desk the board has that already, as `busy`, so only the sealed one’s
is read. Why nothing started is written under the card by the desk, in both. Sealed, its trigger starts AI at most once every 2 seconds, like any custom card’s, and a
stack’s front can’t press it.

A card nobody sees isn’t drawn, but a Wave has to go on for the cards after it: whoever reads its number runs its next frame.

The desk keeps rules of its own for these numbers (`desk/cards/number-rules.js`, `desk/cards/numbers.js`), for stacks, board files, and cards that aren’t drawn yet.
`test/custom/open-rules.test.js` holds the two against each other, and `test-browser/open-cards.test.js` runs each file both ways.

## Make it yours

In the card’s menu, for owners (`desk/basics/owning.js`). The server makes a custom card of Hetu’s code (`src/custom/own.js`) and gives it what the card kept. The
page then changes the card on the board: same place, size, name, settings and cords. So undo takes it back like any change.

- The server keeps **what it began as**: the kind and Hetu’s code of that day. When Hetu’s file moves on, one can still say what each side changed. The menu says that
  it has changed, and the two can be joined (below).
- One that was never changed, and that no card shows any more, is used again for the next card of its kind. Two cards never share one.
- **Go back to Hetu’s**, under More, puts Hetu’s card in its place, with the settings it has now. Cords to sockets that only the changed one had are unplugged, and the menu says how
  many. The changed one stays in the list of cards.
- An agent that’s asked for more than the card’s settings can do is told to offer it (`src/basics/yours.js`). In a Work chat a button under its answer does it (`src/agents/next-step.js`).
- No agent’s tool reaches either, and a sensitive card asks for its check first.

## Yours beside Hetu’s

**Compare with Hetu’s**, under More and in the card version history (`desk/basics/comparing.js`). Yours is a branch, and Hetu’s file is main. `src/custom/joining.js` holds three texts together: what both
began as, yours, and Hetu’s of now.

- The window shows the cards themselves (yours, Hetu’s, joined), sealed, with a copy of the settings and without cords, sites or sound. Only Hetu’s starts by itself. A private or
  locked card is shown as a new one. In a browser that can’t seal, there are only the words.
- A place only Hetu changed is picked already. Where both changed the same lines, or lines that touch, yours stays until Hetu’s is picked. Sockets are compared by themselves, with
  the cards that would come unplugged. Sites, keys and what the card saved are never joined.
- Changes that don’t touch can still not go together: Hetu renames a function that your new line calls. So the joined code is read before it’s offered, without running
  it (`src/custom/join-check.js`): it has to be whole, use no name or socket that’s gone, and fit what the card saved. Nothing tries whether it does the right thing. The window says so.
- **Use joined** counts for the three texts that were shown, by their prints. It saves a version like any other, and Hetu’s of now becomes what both come from. Back at the version
  before, it’s the older one again. **Keep mine** only does the last: these changes aren’t offered again. **Not now** changes nothing.
- **Ask an agent** is there when something needs you, on a card that agents may read. It puts words in the card’s chat for you to send. For two hours, and only while neither text
  changes, `card_read` in that chat has what both began as, Hetu’s of now and the places both changed (`src/custom/join-agent.js`), and nothing the card saved.
- What that agent suggests is a join. It’s refused with a site, a socket, a name or an unseen character that neither side had, or when it wouldn’t pass the checks above. It always
  waits, also where new versions go in at once, and only this window takes it whole: the card, the chat and an Apply on a board lead here. Once either text changed, or the two hours
  are over, it’s refused too, until the agent reads the card again.
- The window then shows the agent’s version in place of the joined one. `takenApart` first sees which of Hetu’s changes it has, each at its own place. Every line in which it still
  differs from yours with those in it is told: **New from the agent**, **Yours it leaves out**, **Hetu’s changes it leaves out**. No other tool of an agent reaches any of this.

## Security

A file in `desk/basics/` runs in the desk's own page, with no wall around it: what `host.js` hands it keeps things tidy, and nothing more. So each change of one, and each
new kind, is a change of the desk's own code and gets a security look as such. Text from people, boards or cords never goes into the page as markup there.

## Adding one

1. Write `desk/basics/<kind>.html`: its settings in the first line, one `main` with the class `card-root`, one `script`. No `id`s, since several are on one page, and
   no styles of its own. Don’t name anything at the top like something every page has (`top`, `name`, `status`): sealed, that stops the code.
2. Name it in `desk/basics/open-kinds.js` with what it keeps on the board.
3. Let the desk show it by `host.view`, as `desk/cards/numbers.js`, `desk/video/filter-card.js` and `desk/agents/ai-starters.js` do, and list its script in `WITH` (`desk/shared/parts.js`).
4. Compare the load of a board full of them with what it was. Text that changes many times a second is put into the text node there is (`firstChild.data`).

A card can only be opened when its code can do all it did through `window.hetu`.
