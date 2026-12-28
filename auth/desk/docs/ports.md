<!-- {"title":"Ports and cords","about":"The types a port can have, what plugs into what, and what starts an AI card"} -->
A cord goes from an outlet to an inlet of the same type. A card has up to 5 inlets and 5 outlets, and its artifact says what they
are, not its code.

```json
{ "name": "speed", "type": "number", "label": "Speed", "about": "How fast the rain falls" }
```

- `name` is what the code calls it: a lowercase letter, then up to 19 lowercase letters, digits or `_`.
- `label` is the word in the socket, the only thing people read without pointing at it. One plain word, two at most, up to 14 characters: "Light",
  "Fade time". Say it as a person would: "Someone here", not "Presence state".
- `about` says what it's for, in a sentence of up to 100 characters, for someone who has never seen the card. It shows when
  people point at the socket. Give every port one.
- `takes` is for a text inlet: `"many"` when your code uses every cord in it (`parts` in [[window.hetu]]), like lamps or layers, `"one"` when only the
  latest counts, and a new cord takes its place. State it for each. Many looks like a small pile. Trigger, touch, image and file inlets are many unless you say one.
- `kind` is for a text port whose text isn’t plain words, and `forms` for a moving picture ([[Kinds of text]]).
- A number runs from 0 to 1: say in the how-to what those stand for ("1 is 40 °C"). Read `card_howto` for one you plug in. Other scale: `"from": -12, "to": 12`.
- A video port is always named `video`, so there's at most one on each side.
- A sound port is always named `sound`, one on each side at most.
- `midi`, `image` and `file` are for inlets only.
- A power inlet is always named `power`, and a power outlet `feeds`.
- Sockets lie half over the card's edge. One shows its mark alone when the card is too narrow for all the words. In a card without a `card-bar`, keep the lowest 9px free of text and buttons for its outlets.

## The types

| Type | Carries | A card can give out |
| --- | --- | --- |
| text | One text, the latest | As often as it likes; passed on 5 times a second |
| number | A level from 0 to 1, or `from` to `to`, all the time | As often as it likes; read once a frame |
| trigger | Nothing: it sets something off | 20 a second; to AI cards one every 2 seconds |
| video | Pictures, one after another | One at a time: a frame is skipped while the last is on its way |
| midi | Every event, none left out | Only a MIDI card gives it |
| image | The last pictures made | Only a Picture card; a Style card to Hetu’s own |
| file | A whole file: [[Files]]. `opens` says which endings the card reads | Only a File card, or a card with a file open in it |
| style | How pictures should look: a Style card’s words and pictures | Only between Hetu’s own cards. A custom card takes the Style card’s `text`. Text plugged into a Style card, in lines that begin `Look:`, `Always:` and `Never:`, is offered to its owner there |
| touch | Fingers going down, moving and coming up | As often as it likes; passed on 30 times a second, every down and up included |
| light | What a light shows, the latest | As often as it likes; passed on 30 times a second |
| power | Volts and watts, both ways along the cord | As often as it likes; passed on once a second |
| sound | A microphone, or what plays | All the time while it's on. Hetu carries it, and the code never gets it ([[Sound]]) |

A number, video, light or power inlet holds one cord, so a new one takes the old one's place. The others hold many, unless they say `takes: "one"`; sounds are mixed. A cord
can't make a loop, except back into a Records card or into a Loop card's Result, Prompt, Enough or Wait, when there's a `touch` cord in the loop,
or when every cord in it is `light` or `power` ([[Touch and light]], [[Power]]).

Some built-in cards have ports a custom card can't have: `event`, `key` and `tool`, and an `image` outlet. [[Cards to plug into]]
lists them all.

## When a number stops

A number that stands still sends nothing, and nor does one that stopped. To tell them apart:

```js
hetu.on('level', (n) => {
  $('now').textContent = n === null ? '–' : n.toFixed(2);
  hetu.send('level', n);   // null: what comes after hears that it stopped too
}, { none: true });
```

`fn` then gets `null` when the cord comes out, and when the card at its other end has no number, like a Mic that was turned off. It isn't called before a first number came.

## Controls

A slider, a button or a list inside a card can take a cord too, with `hetu.control` ([[window.hetu]]). It isn't one of the 5 inlets. Its cord ends at the card's left side,
at a slim tab; a press on the tab shows a socket for each control. Use an inlet for what the card works on, and a control for what a hand could set.
People can also put a control on the front of a stack this card is in, and set it there. A `text` one is only for that: no cord goes into it.

A control or a slider that a cord sets shows it: see "Showing that a cord sets it" in [[Sliders]].

### Lists that go on by steps

A `<select>` named with `hetu.control` takes a text cord from a custom card that gives steps, like Step: 1 is the next choice, -1 the one before, 3 three ahead, round at the
ends. Choices that are `disabled` or `hidden` are passed over. The list sends `input` and `change`, as when a hand picks. The hand can still pick while the cord is in, and what was picked stays when it comes out. With `set: (n) => …` you get how
many places to go, below 0 for back, and never `null`. Don't name a list where a wrong step costs something: who may see
something, or what gets sent, bought or deleted.

To give steps, send this from a `text` outlet at each press. `total` counts all your steps so far and has to be saved, since a cord holds only the last
text and brings it again when a board opens. `from` is any id of your card's own, up to 40 letters and digits, and `at` is the time in milliseconds:

```js
hetu.send('step', JSON.stringify({ kind: 'step', step, total: (kept.total += step), from: kept.id, at: Date.now() }));
```

To set off a Semantic card with a trigger, see [[Setting off an AI card]].

## A value for Hetu's bar

The desk's owner can pin a figure from a custom card to Hetu's own bar, from the menu of a text outlet. The outlet offers that while its text is this JSON:

```json
{ "label": "Balance", "value": 312.4, "unit": "USD", "state": "good", "missing": 1 }
```

- `value` is a number, or `null` when it can't be worked out. Don't send 0 for unknown.
- `unit` is a currency's three letters, `%`, `h`, `W`, `kWh`, `°C`, `°F`, `kg`, `GB`, or left out. 25 with `%` is 25%.
- `state` is `good`, `low` (drawn red), `none` (no value) or left out. `missing` is how many amounts are unknown.
- `label` is a suggestion of up to 16 letters and figures. The owner words it, and Hetu draws it all: nothing else you send is shown.

Send it when it changes. Other cards can read the same text. Only the owner can pin, on the desk. From then on agents can't read what's in the card, or in the
cards it feeds. If you change the card's code later, the bar keeps the last value until the owner has looked and kept it.

## A card that can be passed by

A card that changes something on its way, like a filter or a lampshade, can be taken out of a chain by its owner and put back with one press. What comes
in then goes straight on, and the cords stay. For that to work, give what goes out the same name and type as what comes in: `video` in and `video` out,
`envelope` in and `envelope` out. An outlet whose name isn't among the inlets passes on the only inlet of its type. With two or more to choose from, it
gives nothing while the card is passed by. The card after it then gets what came in just as it was, so don't count on a card in between to leave out or
hide anything. `board_get` says `passed_by` on such a card.

## When a port changes

`artifact_update` with `inlets` or `outlets` replaces that whole side, so name all of them. A cord whose port is gone, or has another
type now, comes out, and the answer lists it under `unplugged`.

When the card at the other end needs new code too, send both as one: `goes_with`, the ids of the other artifacts, in the `artifact_update` of each,
and `cords` in the last for what to plug in between them. Nothing is in use until the last is there; then all of it is, or it waits for the owner as
one press, with one undo. It's for up to 4 cards on one board. To correct one, send it again. `goes_with: []` takes it out.
