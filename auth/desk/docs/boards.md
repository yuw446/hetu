<!-- {"title":"Making boards","about":"Boards an agent makes: places, settings, a synth, and chains that run by themselves"} -->
- `board_make` makes a new board, with all its cards and cords in one go if you give them. Agents can make 10 a day in all, and only the owner renames or deletes one.
  Past that, Hetu asks the owner to allow 5 more. The answer says `waiting`, and nothing is made. Tell the owner, and call again once they've allowed it.
- `cords` in `artifact_make` and `board_add_card` plugs a new card in at once. Write `"this"` for its own id.
- `board_cords` does all of its cords or none, and says which one was wrong.
- `cords_changed` in `board_get` is what was plugged and unplugged in the last day, and whether a person or an agent did it. Look there before you undo or repeat somebody's wiring.
- `risks` in `board_get`, `card_tools` and `app_tools` is what a card or tool may do that the owner would want to know of, as Hetu worked it out. Name them when you ask for a yes. None found isn’t a promise that it’s safe.
- A new card lands near what it's plugged into, or by the wish you took. Give `at` to say where you want its top left corner. It never lands on another card: then it takes the nearest free room, and the answer says where. In `board_make` either every card has one or none does.
- A board holds 40 cards. The owner can make room for more, 40 at a time and up to 160: a refused call on a full board says how to ask. Bigger boards are slower, most of all with many AI cards. `board_make` takes 40.
- Before you make or change a card, look at the ones that are there, and decide where the request belongs: [[Fitting into Hetu]].
- Cords are part of the task. When what was asked only works with a cord, a card or a setting, do that too, and don't tell the owner how to wire it. If Hetu refuses it, ask with `access_ask` where the refusal has an id, or say in one line what it's for.
- Before you finish, look at the board around what you changed: a new socket nothing is plugged into, a cord that came out, a setting next door. Do what the task needs, and only say what would be nice. If nothing follows, leave it at that.
- Leave the rest of the board as it was.

## A synth, or any card with settings

`settings` says how a Wave, a Range or a sound card starts. What each takes is in `board_add_card`.

- A synth is a Piano, some Oscillators, a Sound filter, an Envelope and a Volume card. The Piano's `midi` goes to each Oscillator and to the Envelope, and `sound` from one card to the next.
- Two Oscillators tuned a little apart, 0.497 and 0.503, sound fuller than one. One with `octave: "slow"` into the filter's `sweep` moves its cutoff.
- Drums are a Pads card and one Sample for each pad, with its `shape` and `pad`.
- End with a Volume card. The owner presses **Play** on it to hear anything, so say so.

```json
{ "key": "bass", "kind": "oscillator", "settings": { "shape": "saw", "octave": "-1", "knobs": { "tune": 0.503 } }, "at": { "x": 0, "y": 288 } }
```

A Style card takes `look`, `always` and `never`. Only the person adds pictures to it.

A Picture boxes card says what goes where in a picture. Plug pictures into its `image`, and its `image` out into a Picture card. Each box is
`[top, left, bottom, right]`, from 0 to 1000 whatever the shape. `what` is for a thing in the picture plugged in: `stays` (with `was` for where it is now, when it moves) or `goes`.
What stays may shift a little: keep other boxes off it, and let the words agree with the boxes.

```json
{ "key": "where", "kind": "picture_boxes", "settings": { "boxes": [{ "box": [80, 600, 360, 860], "name": "Moon", "words": "Full and pale" }] } }
```

## Sending a whole board

`board_send` takes a board file, the kind that "Save as a file" makes. It waits on the desk until the owner looks at it and presses **Add this board**. No tool can do that.

The smallest file. A custom card is `{ "id": "c2", "kind": "made", "code": "a1", … }`, with `{ "id": "a1", "name", "inlets", "outlets", "code" }` in `code`; its code and a card's `prompt` are lists of lines:

```json
{ "format": "hetu-board", "version": 3, "code": [],
  "boards": [{ "id": "b1", "name": "Dim", "cords": [],
    "cards": [{ "id": "c1", "kind": "slider", "x": 0, "y": 0, "w": 336, "h": 168 }] }] }
```

- A file of up to 200,000 characters goes in the call as `file`. For a longer one give its `size`, and send it to the address in the answer.
- An agent's file may hold what `board_make` could make: no Key, Lights, Desk event or Desk action, no cord into a control, and no card over another. The answer names what has to come out.
- Its custom cards stay closed until the owner lets each run, and its chains wait for **Start**.
- 3 can wait at once, for 7 days. After a no, wait an hour, and send another only if the owner asks for it.
- `board_send` with `sent` says whether it was added.

## When changes have to be suggested

The owner can ask to see changes to boards first. The board tools then answer `suggested: true`, and the board stays as it was.

- Go on as if each change were made. A card you added goes by the name in `card`, such as `step3`, in later calls.
- Changes to one board wait together. When you’re done, tell the owner that they wait on the desk.
- `your_suggestions` in a later answer says what was applied, with the cards’ ids, or cancelled. After a cancel, don’t suggest it again unless the owner asks.
- `board_get` shows the board as it is, and what of yours waits for it in `you_suggested`.

## Asking for access

Some refusals end with an id. That means the owner can allow it once: call `access_ask` with that `refusal` and `why`.

| Can be asked for | Note |
|---|---|
| An empty Desk event, Desk action or Lights card | `board_add_card`, without cords |
| Room for 40 more cards on a full board | Once it’s allowed, it stays |
| Taking a built-in card off a board | Not one that runs, or has rows |
| One cord into a control | Not when it sets off an AI, a sender or a lamp |
| One cord from a card with rows, an item or a file | Only when nothing after it sends anything out |
| A change to what leads to a Live card (`live` in `board_get`, and every Send webhook and API call) | A prompt, a setting, a cord or a card. Within 5 minutes of the yes. Code and notes that lead to it only the owner changes |

- Plug such a cord in by itself with `board_cords`, or there is no id.
- The question waits at the gold AI icon. `access_ask` with `asked` says how it stands. After a yes, make the same call again within the hour, or within 5 minutes for a Live card.
- A yes is for one call and those cards as they were. If they change, ask again.
- What came to a card by such a yes stays on the desk: you can't plug that card on to an AI, a sender or a note later. The owner can.
- Keys, tools, real lamps, sensitive cards and shut boards can't be asked for.

## Boards that run by themselves

An agent can put in Semantic cards (an AI answers a prompt; once it has, each table, list and section of the answer has an outlet too, in `blocks` of `board_get` for that card; with `outputs` it always gives values you name, such as a score from 0 to 10, checked, each from an outlet of its own), Picture cards, triggers, switches, loops and Chain cards, which run another board. What each does is in `board_make`. Those you put in,
change or plug a cord into do nothing until the owner presses Start on the board. A Loop card also shows the most AI runs it could
make, and waits until the owner allows that number. No tool can do either, so say that it's ready and how many runs it asks for.

Which AI answers a card or makes its picture is the owner's choice, for the whole board or card by card, and no tool sets it. The cards you
put in follow the board's.

What a note says isn't covered by that wait: a note plugged into a started card's `prompt` changes what the card does, the next time
it runs. So don't rewrite such a note unless the owner asked for it.

A Usage card an agent puts in is off until the owner turns it on. A Repo card starts nothing: the owner presses its button.
A board can't be added as a card: use `board_stack` to make several cards one.

A stack can be a linked copy of another: a change to the original's settings, cards or cords is meant for every copy, and what's changed in a
copy is that copy's own. `board_get` says so on the stack: `follows`, or `followed_by` with the boards. A change that an agent makes to an
original waits at each copy until the owner presses Update there, so say so. Only the owner makes a linked copy, from the stack's menu.

A round can't hold a custom card, another loop, or a Semantic card that uses other cards as tools.
