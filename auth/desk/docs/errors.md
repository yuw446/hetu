<!-- {"title":"Errors and testing","about":"Finding out what went wrong, what each message means, and trying a card before it's done"} -->
## Where a problem shows

An error your code didn't catch shows at the bottom of the card, with the line in your code. An agent hears of it in three ways:

- The answer to `artifact_make` and `artifact_update` waits up to 12 seconds for the open desk to run the code. `tried` says whether it
  ran, `problem` what went wrong, and `next` what to do.
- A problem that comes later goes along with a later answer of any Hetu tool.
- `artifact_get` has the last `problem` of each card. It's empty when there was none, but also when the card hasn't opened yet.

The code only runs once its board is open on a page. When `tried` is `no`, say that the card is untested. `tested` is about `artifact_test`: `yes`, `with problems`, or `no` when it hasn't run that very code.

After 3 versions in a row with a problem, stop: tell the owner what goes wrong and what you would try. After 6, Hetu takes no new code for
that card for ten minutes.

`look`, in the answer to `artifact_make` and `artifact_update`, is something else: places where the card strays from the design. It
doesn't stop the card.

## What the messages mean

| Message | What to do |
| --- | --- |
| There's no outlet called … | The name in `hetu.send` isn't in the artifact's `outlets`. Names are lowercase |
| … takes a number from 0 to 1 | Send a number, not text. Divide by the biggest value first |
| a video outlet takes a canvas | Send the `<canvas>`, not its picture or its context |
| Blocked: connect-src … | The code asked an address itself. Use `hetu.fetch`. See [[Web services and keys]] |
| Blocked: img-src … | A remote picture. Put it in the code as a `data:` address |
| … isn't in this artifact's hosts | Add the host to `hosts` with `artifact_update` |
| a card can save 200000 characters | Save less, or use a Records card. See [[Keeping things]] |
| There's no icon called … | The message lists the names there are |
| This card stopped answering | The code never ended. See [[What's sealed off]] |
| It lost its WebGL context twice … | The browser's graphics failed while it drew. Compile fewer shaders without waiting for each, and draw less. See [[Data keeps its pace]] |
| Hetu closed suddenly last time | The page went down while the card ran, by its own doing or another's. It starts at a press |

## Trying it

On the desk, "Try it" in the code editor runs what you typed in that one card, before it's saved. Meanwhile it saves nothing, uses no
API key and starts no AI card. Ctrl or ⌘ with Enter does the same.

An agent tries a card with `artifact_test`. A copy runs out of sight on the open desk, and does the `steps` you give, in order, up to
20. Each step does one thing:

| Step | What it does |
| --- | --- |
| `{ "in": "text", "value": "hello" }` | Puts a value into an inlet. A trigger needs none, and a video inlet gets a test picture |
| `{ "press": "Count one" }` | Presses something, by its name or a CSS selector |
| `{ "drag": "#knob", "by": [40, 0] }` | Drags it, in pixels right and down |
| `{ "fill": "Your question", "value": "Why?" }` | Sets a field, slider, choice or tick box |
| `{ "key": "Enter" }` | Presses a key |
| `{ "wait": 500 }` | Waits, up to 5000 milliseconds |
| `{ "look": true }` | Takes a picture now |

With `card` beside it, a step is done on another card of the same test: see below.

The answer has what came out after each step, what went wrong, what's written on the card, a picture, and `comfortable_size`: the
width and height at which all that's in it fits, for `artifact_make`. Pass `code` for code that isn't
saved, `saved` for what `hetu.ready` gives, `replies` for what `hetu.fetch` gets, and `width` for a narrow card. By itself the copy has no cords and
no keys, and it saves nothing. A `state` of `not_tested` means that nobody has the desk open in view, or that it's
open in safe mode, where no test runs: say which, as the answer's `next` tells you.

### Tests that stay with a card

With `keep: "A warm day"` the same steps stay with the card, as a test. It's run twice, and what comes out both times is what every later version has to give: a
number within 0.01, a text as it is. Times and random values aren't compared. `shows` adds words that should be on the card at the end.

- From then on your new code goes in once it passes. The answer to `artifact_update` says `passes 3 of 3`, or what failed, and then the version waits on the card for the owner. `artifact_get` lists the tests.
- Keep the few that say what the card is for, with values whose right answer you know: 12 at most. Look at `kept` in the answer: a test of something wrong holds the wrong thing in place.
- When the owner wants the card to behave another way, a test can be out of date. Keep one of the same name again, or `forget` it: that asks the owner, and the old one counts until then.
- They run where `artifact_test` does. With no desk open, the version waits until one is.
- The owner sees and adds them in the card's menu, Tests. Copies of a card on other boards share them. Board files, packs and links leave them out.

### Together with the next cards

By itself, a test shows that the right thing comes out, not that the next card does something with it. When that matters, test them together:
`with` names up to five other custom cards of the same board, and `card` says which card of the artifact is the one you test (in a Work chat that's known).

- Copies of all of them run, joined by the cords the board has between them. `cords` adds some to try, like one to a new outlet: `{ "from", "out", "to", "in" }`. They're never plugged in on the board.
- Each begins with what that card has saved on the board, and so does yours, unless you give `saved`. So the answer can hold what's in those cards: a test counts as reading them.
- Press or drag in one, and look in the others: after each step `others` has what they gave and what went wrong there, and at the end what's written on them. There are three pictures at most, and `pictures_of` says whose.
- Of light, `brightest` is the strongest point of the last one, and `lowest` and `highest` are where that went during the step. So a bar that reacts to a person shows there.
- `not_in_the_test` lists the cords that led out of the test. Nothing came along them, so put in yourself what would have, with `{ "in": "level", "value": 0.4, "card": "p-…" }`.
- Hetu's own cards don't run there, and neither do cards that are private or Live, that hold somebody's held code, or that draw with the graphics card.
- It only runs where the browser seals cards, like Chrome or Edge on a computer, and it doesn't replace the test by itself, which shows how the card starts with nothing saved.

An agent can also show a card in the chat with `artifact_show`, and put something into its inlets with `inputs`. That's a copy: video, MIDI, cords
and keys work only on the desk.

To try a card without what it will be plugged into, plug in something simple: a Note for text, a Slider or Wave for a number, a Button for
a trigger, an Image or video card for video. Plug a text outlet into a Note to read what comes out.

## A card that's frozen

Someone can freeze a card they don't use but want to keep. It's then a still picture: its code doesn't run, it gives nothing out, and what's plugged in after it gets nothing.
`board_get` shows when it was `frozen`. That's no fault to repair. Only the person can unfreeze it, on the board, so ask if you need it.

## Before you say it's done

Do the design pass at the end of [[How a card looks]]. Besides that, try:

1. The same thing twice, and a very long text.
2. Closed and opened again (`saved`): is it back, and are the outlets sent again?
3. No answer to a request (`replies` with a `status` of 500): does the card say so?
