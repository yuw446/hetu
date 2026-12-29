<!-- {"title":"Sliders","about":"Showing that a cord sets it, marks and numbers under a slider, points that hold it, fine steps, a value to type over, and scales in dB or Hz"} -->
An `<input type="range">` works without anything more. When its value matters, call `hetu.slider` on it. People can then set it exactly:

- **Marks** with numbers stand under it.
- **Points** hold it when it comes near: the marks and the start value. With Alt held it passes them.
- **Fine steps** come with Shift, or with a finger moved away from the slider, up or down. The arrow keys go a step, with Shift a tenth of one,
  and Page Up and Page Down go to the next point.
- **A double press** puts it back where it started.
- **Its value** at the end of the row can be pressed and typed over.

```html {"name":"Tempo","about":"A tempo and a gain, to set exactly","outlets":[{"name":"bpm","type":"number","label":"Tempo","about":"Beats a minute"},{"name":"db","type":"number","label":"Gain","about":"In dB"}],"width":336,"height":240}
<main class="card-root">
  <div class="card-look">
    <div class="card-rows">
      <label class="card-row"><span>Tempo</span><input type="range" id="tempo"><output></output></label>
      <label class="card-row"><span>Gain</span><input type="range" id="gain"><output></output></label>
    </div>
  </div>
</main>

<script>
  const keep = () => hetu.save({ tempo: tempo.value, gain: gain.value });
  const tempo = hetu.slider('#tempo', { from: 40, to: 160, step: 1, start: 90, marks: [40, 90, 160], on: (n) => { hetu.send('bpm', n); keep(); } });
  const gain = hetu.slider('#gain', { from: -60, to: 6, step: 0.5, scale: 1.4, start: 0, unit: 'dB', marks: [[-60, 'Off'], -24, -12, 0],
    words: (n) => (n <= -60 ? 'Off' : `${n.toFixed(1)} dB`), on: (n) => { hetu.send('db', n); keep(); } });
  hetu.ready.then((kept) => { if (kept) { tempo.value = kept.tempo; gain.value = kept.gain; } hetu.send('bpm', tempo.value); hetu.send('db', gain.value); });
</script>
```

## What it takes

| Option | What it is |
| --- | --- |
| `from`, `to` | The ends |
| `step`, `fine` | How far it goes at a time. `fine` is a tenth of `step` when left out |
| `start` | Where it starts, and where a double press puts it |
| `scale` | `'linear'`, `'log'` for pitch and time (both ends above 0), or a power: above 1 gives the upper end more room, as dB wants |
| `marks` | Numbers under it, each alone or with its words: `[0, 'Off']`. An empty word leaves the line alone |
| `snap` | The points that hold it, when they aren't the marks and the start. `[]` for none |
| `unit`, `words(n)` | What stands behind the number, or the whole text |
| `typed(text)` | The number in what somebody typed, when it isn't just the number: 40% that means 0.4 |
| `on(n)` | Called at each change by hand or by a cord |

It answers an object: `value` reads and sets it. Setting it doesn't call `on`.

The value goes into the `<output>` of its row by itself, so don't write there. The input keeps sending `input` and `change`, and `hetu.control` works
with it. With another scale than `'linear'` the input's own value is the place from 0 to 1, so read the number from `on` or `value`.

Marks make a row a little higher. Leave them out where there's no room: everything else still works. Numbers that would touch are left out by themselves
on a narrow card.

## Ends that people set

A port states how far its number goes (`from` and `to`), the same for every card of that code. When people type the ends on the card, say so at the start and
at each change, before `hetu.send`: `hetu.ends('level', { from: -12, to: 12 })`. It holds for that one card. Without it the number stops at what the port states.

On its `card-row`, the class `filled` makes the slider a bar that fills up, `large` puts its value large over it, and `upright` stands it up in the height that's left.
They go together. An upright one needs a card about 336 high.

Such fields go in a `card-ends` under the slider, each a `label` with a `span` and an `input`. A row of `card-rows` can end in one too: an `<input type="text" class="card-number">`. With
`short` on the `card-rows`, names of a few letters leave the room to the sliders.

A number that comes in brings the ends it stays between: `hetu.on('level', (n, { from, to }) => …)`. Those are 0 and 1 unless the card it comes from says otherwise. An
inlet that takes any number states `from: -1000000, to: 1000000`.

## Showing that a cord sets it

While a number comes into a control, it's drawn as the end of a cord, in the colour of the card it comes from. The hand can't move it, and a press on it
names that card and leads there. When no number comes any more it's free again, where the hand had it. A button or a list that a cord only
presses or steps on has a ring, and the hand can use it too.

`hetu.control` does all that by itself. For an inlet on top that sets a slider, a field or a list in the card, say so on the element:

```html
<input type="range" id="pull" min="0" max="100" data-inlet="pull">
```

A slider then goes from its `min` to its `max` with the number, without an `input` event, so do the work in `hetu.on('pull', …)`. If your scale is another,
set its value there: that comes after. A field or a list only shows it, so set its value yourself. Save what the hand set, not
what came in.

## On a board whose controls are locked

People can lock the controls of a board, so nothing on it changes by accident. Then a card's code hears no press and no key of a person, while its cords, timers and scrolling go on. There's nothing to do for it.
A button that only changes what's looked at, like the next page of a book, can say so with `data-look`, as in `<button data-look="next">`, and goes on working. Give it to nothing that saves, sends or changes something.
