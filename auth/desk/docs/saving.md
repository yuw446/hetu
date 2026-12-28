<!-- {"title":"Keeping things","about":"What a card can save, where it goes, and when to use a Records card"} -->
Each card on a board keeps its own things. Two cards of one artifact share the code and nothing else.

```js
const kept = await hetu.ready;          // what was saved last, or null
hetu.save({ text: 'hello', size: 3 });  // the whole of it, each time
```

Save an object with a name for each setting, and what tells one card from another as `id`. A name that begins with `hetu:` is Hetu's own. People can paste settings from one card into
another, name by name, and an `id` then stays with its own card.

- `save` replaces all that was there. It holds 200,000 characters of JSON. In a chat, a card holds 16,000.
- It's sent about 2 seconds after the last change, so it's fine to save on each key. In a list of hundreds, wait a little yourself.
- It goes with the board to another device. It's in the nightly backup.
- Over 16,000 characters, `artifact_get` gives only how it begins (`state_begins`), and Hetu refuses it when the person's room is used up: the card says so. AI cards also read only the first 16,000 characters of a text a card sends.
- All of it is sent and drawn into the page each time, so save when something ends, like letting go of a slider, not on each step of it.
- Hetu keeps some older saves of each card, fewer when they're large. Someone can look at them and go back to one, alone or with the code that saved it, under "Content version history…" in the
  card's menu. The card then opens again with that data. Agents only read them, if allowed: `card_saves`.
- To show an older save, the card is opened with it once more, next to the one on the board, and hears what's plugged into that one: `save` keeps nothing there,
  `hetu.fetch` fails and `send` goes nowhere. Someone can also have it drawn by the older code that saved it.
- Hetu notes the names in what a card saves and what kind each is, so its "Content version history…" can say that an older save may not fit the newest code. Keep a name's kind the same,
  and use a new name for something new. Things with names of someone's own go in a list, `[{ "name": "Basil" }]`, and not as names of a group.
- The same goes for JSON that comes in as text through a cord. When new code of the card before yours leaves out a name that was always there, or changes its kind, your card says so on the board.
- Saving `null` empties the card. It deletes no older saves: only the card's menu does, under "Delete what it saved…".
- `localStorage` and Claude's `window.storage` work too, and are kept with the card in the same 200,000 characters.
  `sessionStorage` is gone when the card opens again.

## Open well

- Show something before `hetu.ready` answers, and don't let what was saved replace what somebody typed meanwhile.
- Expect older shapes: a new version of your code gets what the old one saved.
- Send your outlets again once you have it, or the cards after yours stay empty.
- Something that runs on time, like a timer: save when it ends (`Date.now()` plus the time left), and go on from that. A closed board runs
  nothing, so what ended meanwhile is told on opening, once.

## Undo, while the card goes on

Undo, or another page that shows the card, can change what it saved. The card then starts again, unless its code says how to go on:

```js
hetu.ready.then((saved) => {
  take(saved);             // show it, and use it from now on
  hetu.changed(take);      // the same, each time it was changed from outside
});
```

- `fn` gets all that's saved now, or `null`, like `hetu.ready`. Don't save it again there.
- Drop a save that waits on a timer: it's old.
- If `fn` fails or takes over a second, the card starts again after all. So does one with a data part or a `hetu/saves` script, and any card when someone goes back to an older save.

## When what you save changes

Say in the code what it saves, and give older data a way in. Then nothing is lost when a name goes or changes its kind.

```html
<script type="hetu/saves">
{ "kind": "room plan", "schema": {
  "type": "object",
  "properties": {
    "walls": { "type": "array", "items": { "type": "object", "properties": { "cm": { "type": "number" } }, "required": ["cm"] } },
    "title": { "type": "string" }
  },
  "required": ["walls"]
} }
</script>
<script>
  hetu.convert((old) => ({ title: old.title, walls: old.walls.map((m) => ({ cm: m * 100 })) }));
  hetu.ready.then((kept) => draw(kept)); // always in the new form, or null
</script>
```

- The schema is a small part of JSON Schema: `type`, `properties`, `required`, `items`, `additionalProperties`, `enum`, `title` and `description`. Up to 4,000 characters, 4 levels deep.
  `enum`, `title` and `description` are only for whoever reads it. Things listed by a name of someone's own go under `additionalProperties`. Hetu looks at the first 50 things in a list.
- `kind` is a word or two in small letters. Give it another one when the same names now mean something else, like meters that became centimeters: Hetu can't see that by itself.
- `hetu.convert` runs before `hetu.ready` answers, only when the saved data doesn't fit the schema or was saved as another `kind`. Call it as the script begins. It gets the old data, whichever version it's from, so
  look at what's there. What it gives is saved. If it fails, or gives what doesn't fit either, the card gets the old data and says so, and nothing is saved.
- What was there before stays under "Content version history…", and an older save shown there is converted too.
- Without `hetu.convert`, `artifact_update` refuses code whose schema doesn't fit what a card with it has saved. Going back to an older version isn't refused.
- Try it with `artifact_test`: give the old form as `saved`.
- A React file has no place for that script, so it reads older forms itself.

## What makes it go

- Closing the card and deleting it for good from the board's closed cards. The artifact and its versions stay.
- Deleting the artifact, for all its cards.
- "Delete what it saved…" in the card's menu: only the older saves, or all of it.

While someone tries unsaved code in the editor, the card saves nothing.

## Room for more

`await hetu.room(5)` asks the owner for 5 MB, up to 20. Say what for in `reasons`, under `storage`. The desk asks once, on the card and in Access, and answers `true` or `false`. Ask as someone does what needs it, and
work without it: `false` can mean "not now", and in a chat, on a website or as a mod it always is. What was given holds for this card and new versions of your code, not for its other cards.

```js
if (await hetu.room(5)) await hetu.store.set('font 1', font); // JSON of up to 200,000 characters
const font = await hetu.store.get('font 1');                  // or null
const { used, most, pieces } = await hetu.store.list();       // bytes, and [{ name, size, at }]
await hetu.store.delete('font 1');
```

- A name is up to 100 letters, digits, spaces and `_ . : / -`. A card keeps up to 1,000 pieces. Cut what's larger into several.
- `set` fails with a reason when it's full or the owner took the room back. Then `get`, `list` and `delete` still work: catch it, say so on the card, and offer to delete something.
- Keep a list of what's there with `hetu.save`, and the large things here. Going back to an older save doesn't bring older pieces back, so expect that one is missing.
- It's in no copy of the card, board file or website, and agents can't read it. "Delete what it saved…", all of it, empties it.
- `artifact_test` says yes and keeps the pieces until the test ends. Code that isn't saved yet can read them on the desk, but not change them.

## When there's more to keep in rows

Put a Records card on the board, and plug it both ways: its `rows` outlet into a text inlet of yours, and a text outlet of yours into its
`changes` inlet. It keeps up to 1,000 rows with 12 columns, on Hetu's server.

`rows` gives all rows as JSON: `[{ "id": "rice", "Name": "Rice", "Done": false }]`. To change them, send this text:

```json
{ "log": [
  { "n": "k3v9-1", "put": { "id": "rice", "Done": true } },
  { "n": "k3v9-2", "drop": "beans" }
] }
```

- `put` changes only the columns it names. It makes the row if there is none, and a new column too. Without an `id` it's always a new row.
- `n` is a text of your own for each change, never used before. Each counts once, so sending the log again is safe.
- A cord carries only the latest text. Keep the last 20 or so changes in the log, so that none is lost.
- An agent can plug in a Records card only while it's empty. After that, only its owner can, on the desk.
- Once it has rows, new code for a card that can change them waits for the owner. `artifact_update` answers `suggested`, and the card
  shows a button, "Use the new version". Ask them to press it, and say in a sentence what the change does. `artifact_get` says
  `suggestion` while it waits. If the owner lets new versions in at once, the answer has the new `version` instead, and there's nothing to press. After that there's a new version, or they turned it down: then ask before you send it again.
