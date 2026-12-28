<!-- {"title":"window.hetu","about":"Every call a card can make: on, send, ready, save, changed, name, fetch, picture, keep, drop, file, icon, chart, slider, ends, space, gumball, axes, control, item, photo, tick, show, draw, seen, whenSeen, live, follow, tell, waiting, sound and effects"} -->
The card's one way to the board, there before your script. What stays: [[Calls that stay]].

## hetu.on(inlet, fn)

`fn` runs each time something comes in, and at once if something came before you asked. What it gets depends on the inlet's type:

| Type | fn gets |
| --- | --- |
| text | `(text, parts)`. `parts` is `[{ title, text }]`, one for each cord, left to right, with `note: true` when it comes straight from a Note card. `text` is all of them, with an empty line between, and empty once the last cord is out |
| number | `(n)`, from 0 to 1 or `from` to `to`, at most once a frame, when it changed. When it stops: [[Ports and cords]] |
| trigger | nothing |
| video | `(bitmap)`, an `ImageBitmap` of at most 960 pixels on its longer side. Draw it before `fn` ends, since it's closed after that |
| midi | `(event)`, one for each key, knob or pad. See [[MIDI events]] |
| touch | `(event)`, one for each finger that goes down, moves or comes up. See [[Touch and light]] |
| light | `(light)`, what to show from now on, or `null` once the cord is out. See [[Touch and light]] |
| power | `(ends)`: `[{ volts, watts }]`, one for each cord, also at a power outlet. See [[Power]] |
| image | `(pictures)`: `[{ id, title, words, at }]`, oldest first, up to 20 for each cord. See [[Pictures]] |
| file | `(files)`: See [[Files]] |

## hetu.send(outlet, value)

| Type | value |
| --- | --- |
| text | A string, up to 200,000 characters. The rest is cut off |
| number | From 0 to 1, or the port's `from` to `to`, and kept inside. `null`: none from now on |
| trigger | Leave it out: `hetu.send('done')` |
| video | A `<canvas>`. Call it after each frame you draw |
| touch, light | An object. See [[Touch and light]] |
| power | `{ volts, watts }`, also into a power inlet. See [[Power]] |

A trigger can set off AI cards ([[Setting off an AI card]]), which may not start: the board isn't started, or the day's runs are
used up. `const no = await hetu.send('done')` gives the reason as a sentence, or `''` when there's none. The desk shows it
under the card too. A card that waits for an answer stops waiting when there's a reason.

Send text again when the card opens: the board doesn't keep it for the cards after yours. The same text twice is passed on once.

## hetu.ready, hetu.save(value), hetu.changed(fn), hetu.convert(fn), hetu.room(megabytes) and hetu.store

`await hetu.ready` gives what was last saved, or `null`. `hetu.save(value)` keeps anything that JSON can hold, up to
200,000 characters. `convert` is for older data, `changed` for Undo, `room` and `store` for large things. See [[Keeping things]].

## hetu.draw(fn), hetu.tell(value), hetu.seen and hetu.whenSeen(fn)

`draw` takes what a data part hands over, `tell` tells it what a hand did. `seen` is `false` while nobody sees the card, `whenSeen` runs `fn` when
it's back. See [[Keeping a card quick]].

## hetu.sound

For a `sound` port: settings, start, stop, loudness. See [[Sound]].

## hetu.name(text) and hetu.size({ width, height })

`name` names this one card after what it shows, on its title bar, in lists and far away. For several cards of one artifact on
a board: `hetu.name(herb.name)`. Up to 60 characters. `hetu.name('')` gives the artifact's name back.

- The board keeps it until the code changes. Call it again then. A count belongs on the card, not in the name.
- A name its owner gave goes over it. `board_get` gives them as `title`, `calls_itself` and `renamed_to`.

`size` says at which size the card is comfortable: [[Your first card]].

## hetu.fetch(url, options)

Asks a web service, with an API key from Settings where it takes one, and answers with a `Response`, as `fetch` does. The owner allows it
first. See [[Web services and keys]].

## hetu.picture(id), hetu.keep(id), hetu.drop(ids) and hetu.file(id)

[[Pictures]] as a `Blob`: get, keep, let go. A file: [[Files]].

## hetu.icon(button, name, label)

Changes a `<button class="icon">`. The icons' names are in `artifact_guide`.

## hetu.chart(box, values, options)

A line in a `<div class="card-chart">`, anew at each call ([[Charts of your own]]). Options: `from` and `to` (bottom and top),
`marks` (numbers with a thin line across, alone or with words, like `[6, 'Goal 6']`), `dot: true` for a dot on the last value, and `bars: true`.

## hetu.slider(input, options), hetu.ends(outlet, ends), hetu.notes(x, list)

[[Sliders]], [[MIDI events]].

## hetu.space(box, options), hetu.gumball(box, options), hetu.axes(turn), hetu.effects(canvas)

[[3D]], and effects on [[Video and drawing]].

## hetu.control(name, options) and hetu.display(name, options)

`hetu.display` names what the card shows: [[The kinds of things]]. `hetu.control` lets a cord move one slider, press one button, or step through one list, without an inlet for each.
People pull a cord over the card and let go on a control. `name` is up to 19 lowercase letters, digits or `_`; the cord is kept by it, so don't change it.

- `el` is the element, or a selector for it. An `<input type="range">` moves by itself, a `<button>` is clicked and a
  `<select>` goes on by steps: no more is needed.
- `set: (n) => …` does it instead, for anything you drew yourself. It gets a number from 0 to 1, or nothing for a trigger. When the cord comes
  out it gets `null`: go back to the value the hand had set.
- `type` is `number`, `trigger`, `list` or `text`. Left out, a button is a trigger, a `<select>` is a list, a text field is text and the rest are numbers. `label` is what people see.
- `value: () => …` says where a control you drew yourself is now, from 0 to 1, or its text. An `<input>` or `<textarea>` needs none.

`hetu.control(name, null)` takes it away. While a number comes in, the hand can't move it. A card can have up to 64.
A press that came by a cord has `event.isTrusted` false.

A `list` goes by steps: [[Ports and cords]].

```js
hetu.control('speed', { label: 'Speed', el: '#speed' });
hetu.control('rain', { label: 'Rain', type: 'number', el: '#rain', set: (n) => draw(n ?? mine) });
```

## hetu.item(fn) and hetu.photo(element)

For a type of card from a package that stands for one thing from Invento. `fn` gets the item each time something about it changes, or `null`
when the card has none. `hetu.photo` says where Hetu draws the item's photo: over that element, or nowhere with `null`. The code never gets
the picture. See [[Packages of cards]].

## hetu.tick(inlet, { part, line, on }) and hetu.show(element, { in, part, line })

For a note plugged straight into a text inlet. `part` is its place in `parts`, 0 if left out, and `line` is a line of that part's `text`, counted
from 0.

- `hetu.tick` ticks the box on that line in the note itself, or unticks it with `on: false`. It only works just after someone presses something in your card.
  Tick only the box they pressed: each tick is a version of the note with your card's name. The
  owner is asked once for each card and note, and again when the code changes. `const no = await hetu.tick('steps', { line: 4, on: true })` gives the reason it
  wasn't ticked as a sentence, or `''`. If anything but ticks changed in the note, nothing is ticked and `fn` gets the new text.
  The answer waits while the owner is asked. Until a tick is in the note, say so on the card.
- `hetu.show` has Hetu draw the picture on that line over an element, all of it, as large as fits. The code never gets the picture, or hears whether it came.
  Up to 12 at once; `hetu.show(element, null)` takes one away. Keep the element where it doesn't scroll, and call it again if something moved it.

A card can't change anything else in a note. While it's tested, no note is plugged in, so `hetu.tick` gives a reason.

## hetu.mod(options), hetu.look(look), hetu.waiting(fn)

See [[Mods]], [[Looks]] and [[Setting off an AI card]]. `hetu.sheet`: [[A card on top of another]]. `hetu.live`, `hetu.follow`: [[Played live]].

## A card that uses most of it

```html {"name":"Counter","about":"Counts presses","inlets":[{"name":"add","type":"trigger","label":"Add"}],"outlets":[{"name":"count","type":"text","label":"Count"}],"width":288,"height":240}
<main class="card-root">
  <div class="card-look"><p class="card-big" id="count" role="status">0</p></div>
  <div class="card-bar">
    <button class="icon card-go" type="button" data-icon="plus" aria-label="Count one" id="add"></button>
    <button class="icon" type="button" data-icon="clear" aria-label="Start from zero" id="clear" disabled></button>
  </div>
</main>

<script>
  const $ = (id) => document.getElementById(id);
  let count = 0;
  function show() {
    $('count').textContent = count;
    $('clear').disabled = !count;
    hetu.send('count', String(count));
  }
  function set(n) { count = n; show(); hetu.save(count); }
  hetu.ready.then((kept) => {
    count = Number(kept) || 0;
    show();
    $('add').addEventListener('click', () => set(count + 1));
    $('clear').addEventListener('click', () => set(0));
    hetu.on('add', () => set(count + 1));
  });
</script>
```
