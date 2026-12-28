<!-- {"title":"MIDI events","about":"What a midi inlet gets from a keyboard, pads or knobs, and how to draw notes"} -->
Give the card an inlet of type `midi`, and plug a MIDI card's `midi` outlet into it. `fn` gets every event as it's played:

```js
{ kind, channel, note, value, knob, bend, slide, device, at, raw }
```

| kind | What it is |
| --- | --- |
| down | A key or pad struck. `note` is 0 to 127, and 60 is middle C. `value` is how hard, 0 to 1. `bend` and `slide` are where the note starts |
| up | It was let go. Each `down` gets its `up`, also when the keyboard or the cord is unplugged |
| bend | `value` from -1 to 1 |
| press, slide | `value` from 0 to 1 |
| knob | A knob, fader, wheel or pedal. `knob` is its controller number, `value` 0 to 1 |
| other | A clock and the like. Read `raw`, the message's bytes |

- `channel` is 1 to 16. `at` is when it was played, on `Date.now()`'s clock.
- On a keyboard where each note has its own bend (MPE, like a Roli), a `bend`, `press` or `slide` has the `note` it belongs to. On others `note` is
  `null`, and it's for every key held.
- So keep what you hold by `channel` and `note` together. A full bend is usually 48 semitones on MPE keyboards and 2 on others.
- Don't wait for slow work in `fn`. The next event comes anyway.

```html {"name":"Keys held","about":"The keys that are down","inlets":[{"name":"midi","type":"midi","label":"MIDI"}],"outlets":[{"name":"level","type":"number","label":"Loudest"}],"width":360,"height":240}
<main class="card-root">
  <div class="card-look"><p class="card-big" id="keys" role="status">–</p></div>
</main>

<script>
  const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'], held = new Map();
  hetu.on('midi', (e) => {
    const key = `${e.channel} ${e.note}`;
    if (e.kind === 'down') held.set(key, e);
    else if (e.kind === 'up') held.delete(key);
    else return;
    const keys = [...held.values()].sort((a, b) => a.note - b.note);
    document.getElementById('keys').textContent = keys.map((k) => NAMES[k.note % 12]).join(' ') || '–';
    hetu.send('level', Math.max(0, ...keys.map((k) => k.value)));
  });
</script>
```

## hetu.notes(x, list)

Draws notes on a canvas, each a bar as long as it sounds. Use it for every picture of notes, so that they look the same on all cards and follow
the owner's look ([[Looks]], `notes`). `x` is the canvas's 2d context, scaled so that 1 is one CSS px. Each note is

`{ from, to, at, colour, strength, now, past, hit, thick, faint }`

- `from` and `to` are its left and right in px, `at` the middle of its height, and `colour` any CSS colour.
- `strength` is how hard it's played, 0 to 1. `now` is true while it sounds, `past` once it's over.
- `hit: true` is for a drum, which has no length: a short bar at `from`, stronger the harder it's played.
- `thick` is its height, when it isn't 6. `faint`, 0 to 1, makes it weaker, for a voice that's muted.

It draws only the notes. Clear the canvas and draw what's behind them first, and all of it again when something changes.

```js
const x = canvas.getContext('2d'), accent = getComputedStyle(canvas).getPropertyValue('--accent');
hetu.notes(x, [{ from: 0, to: 40, at: 30, colour: accent, past: true }, { from: 40, to: 96, at: 18, colour: accent, strength: 0.8, now: true }]);
```
