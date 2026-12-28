<!-- {"title":"Kinds of text","about":"Saying what the text in a socket is, like a screen or a pixel font, and the list of what turns into what"} -->
Cards that work together often pass each other something of their own as text: a screen, a pixel font, a light setup. To a cord it's all text, so a
font goes into a card for screens, where it means nothing. Say what it is, at both ends:

```json
{ "name": "font", "type": "text", "label": "Font", "about": "The font the words are set in", "kind": "pixel font" }
```

- A kind is a word or two in lowercase, up to 24 characters. An inlet that takes several names them with commas: `"screen, layer"`, up to four.
- Use the word that the card at the other end uses. `card_howto` shows its ports. Leave `kind` out for words that a person writes or reads.
- It only informs. A cord goes in all the same; when it brings another kind, the desk says so in a line. People see the kind when they point at the socket.
- An outlet that says nothing is known by its text, if that's JSON with a `kind`: `{ "kind": "pixel-font", … }` is `pixel font`. So put `kind` in what you give out.

## Its form

When that text is JSON, state its form too, in `schema`. Then the desk compares both ends of a cord, and says what's missing or of another kind:

```json
{ "name": "font", "type": "text", "label": "Font", "kind": "pixel font",
  "schema": { "type": "object", "required": ["now", "fonts"], "properties": {
    "now": { "type": "string" },
    "fonts": { "type": "array", "items": { "type": "object", "required": ["name", "h"], "properties": {
      "name": { "type": "string" }, "h": { "type": "number", "description": "How many cells high" } } } } } } }
```

- It's a small part of JSON Schema: `type`, `properties`, `required`, `items`, `additionalProperties`, `enum`, `title` and `description`. At most 4 levels, 200 names and
  4,000 characters. `enum` is for readers and isn't compared.
- For an inlet, state only what your code needs. A name that isn't in `required` may be missing, and names you don't state don't matter.
- For things listed by names that aren't the code's own, like `{ "Basil": 3 }`, say what they hold with `additionalProperties`.
- An outlet that states no schema is compared by the text it gives. One that has given nothing yet can't be compared, so state it there too.
- Two things can have the same form and mean something else. So give a `kind` with it: when the kinds differ, that's what the desk says.
- The schema belongs to this version of the card. `artifact_get` and `card_howto` show it.

## When a new version stops fitting

With a new version of a card, Hetu compares the sockets at both ends of each of its cords, by `kind` and `schema`. When your version makes one stop fitting,
nothing is saved, and the answer names the cord and what's missing. That goes for an outlet that no longer states its `schema` too, when the card after it needs one.

- Most often it's a slip: a name that was changed, or a `schema` left out when you sent all the outlets. Put it back.
- If it's meant, send the same call with `anyway: true`, then change the cards at the other end. The answer lists them under `stops_fitting`.
- Going back with `restore_version` isn't refused, nor a change that you can only suggest to the owner. Their answers have the same list.
- A cord that didn't fit before isn't named, nor one where a socket states nothing. Whether the code really sends what its socket states isn't checked: `artifact_test` with the next cards (`with`) shows that.

## Forms Hetu knows

Some things can go along a cord in several ways. Name the ways your port knows in `forms`, best first, and Hetu does the rest:

```json
"outlets": [
  { "name": "screen", "type": "text", "label": "Screen", "about": "The words, moving", "forms": ["letters"] },
  { "name": "video", "type": "video", "label": "Video", "about": "The same as live frames", "forms": ["video"] }
]
```

They all do one thing, a **moving picture**:

| Form | Port | What it holds |
| --- | --- | --- |
| `drawing` | text | `{ "kind": "screen", "draw": "…" }`, lines of a small drawing language, read and never run as code |
| `letters` | text | `{ "kind": "screen", "type": { "glyphs": [ ["0110…", 8] ], "rows": [ [0, 1] ], … } }`, letters as cells with colors and motion |
| `loop` | text | `{ "kind": "screen", "src": "data:image/png;base64,…", "across": 4, "down": 6, "fps": 12 }`, a few frames in one picture |
| `video` | video | Live frames, as canvases |

The three texts may also hold `name`, `line`, `url` and `tube`.

- The ports of one side that have forms of the same thing are **one socket** on the card. In the code they stay two: `hetu.on('screen', …)` and `hetu.on('video', …)`.
- A cord takes the first form in the outlet's list that the inlet takes too. So put what loses least first: a drawing or letters stay sharp at any size, and a website of one card carries no video.
- Give out every port you state, all the time. The code isn't told which form a cord goes by, nor what's at its other end.
- People see the form when they point at the socket, and choose another in the cord's menu.
- An outlet that lists several texts gives one of them at a time. List only what an inlet's code really reads.
- Hetu keeps the schemas of these forms, so leave `kind` and `schema` out. For something else of your own, use those two and no `forms`.
- Older cards without `forms` go on as they are.

## What turns into what

The **Mappings** card lists what each custom card turns into what, from these words and the types of the other ports. A card whose sockets say
their kinds shows up there by itself.
