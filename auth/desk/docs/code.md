<!-- {"title":"How the code reads","about":"Conventions for a card's code: what goes in and out on top, then the settings, named numbers, and comments that say why"} -->
Someone will read this card's code who didn't write it: its owner in the code editor, another agent, or you in a month. Write it for them.

## The order

Every script of a card goes in the same order, so a reader knows where to look:

1. **What it does**, in a line or two. Then `In`, `Out` and `Saved`, a line for each: its name, what it is, and its unit or range.
2. **Settings**: every number, colour and word that somebody may want to change, each with a name.
3. **What it knows now**: the few things that change while it runs.
4. **The work**, then **the drawing**, as functions.
5. **What sets it off**, last: `hetu.on`, presses, timers and `hetu.ready`.

```html {"name":"Too much","about":"Sets something off when a level gets too high","inlets":[{"name":"level","type":"number","label":"Level"}],"outlets":[{"name":"over","type":"trigger","label":"Too much"}],"width":360,"height":240}
<main class="card-root">
  <div class="card-look">
    <p class="card-big" id="now">–</p>
    <p class="card-empty" id="says" role="status">Plug a level in.</p>
  </div>
</main>

<script>
  // Sets something off when a level gets too high, once each time and not again and again.
  // In:  level  a number, 0 to 1
  // Out: over   a trigger, when the level goes above TOO_MUCH

  // Settings
  const TOO_MUCH = 0.8;
  const CALM_AGAIN = 0.7;   // lower than TOO_MUCH, or a level that trembles there would set it off each time

  // What it knows now
  let over = false;

  const now = document.getElementById('now');
  const says = document.getElementById('says');
  const percent = (level) => `${Math.round(level * 100)}%`;

  function show(level) {
    now.textContent = percent(level);
    says.textContent = over ? 'Too much' : `Fine, up to ${percent(TOO_MUCH)}`;
  }

  hetu.on('level', (level) => {
    const was = over;
    over = level > (was ? CALM_AGAIN : TOO_MUCH);
    if (over && !was) hetu.send('over');
    show(level);
  });
</script>
```

A small card needs no more than this. Leave out a part that would be empty.

## The rules

- **No number without a name.** `limit = 40 - sens * 30` tells nobody what 40 is. Name it for what it means, with its unit at the end: `HOLD_MS`, `ROOM_M`. Numbers that belong
  together go in one object, like `FACE = { smallest: 0.18, sizes: 6 }`. What needs no name: 0, 1, 2 for a half or a double, 100 for percent, 1000 from seconds to milliseconds, and sizes in the styles.
- **Say each thing in one place.** A number that both the data part and the page need goes from one to the other, with `hetu.tell` or `hetu.draw`. Written twice, one of them gets forgotten.
- **Names are words.** `lastSign`, not `ls`. One letter is fine for `x`, `y`, `i`, or inside one short line. A function is called what it does: `findFaces`.
- **A comment says why**, or what can't be seen: a unit, a range, what a list holds, what goes wrong without this line. It doesn't repeat the code. A function whose name
  doesn't say it all gets one line above it, `/** … */`: what it takes and what it gives.
- **One thing on a line.** Steps go under each other, not after each other behind semicolons, and a function does one job and fits on a screen.
- **What's no longer true goes.** Change the comments and the lines on top in the same version as the code, and take out code that's no longer used.
- **The kit answers the mouse.** Write no `:hover` for its parts: what has a ground or an edge gets a grey tint, a link a thicker line, a field a darker edge, a slider a ring, and by finger there is none of it.
  What you drew yourself needs its own. What's chosen of several has the accent colour at 14%, never the grey of what's under the mouse.

| Instead of | Write |
| --- | --- |
| `if (now - t < 1500)` | `if (now - face.at < FACE_STAYS_MS)` |
| `i++; // add one to i` | `i++;` |
| `let on = null;` | `let on = null;   // null until something has come in` |
| `const a = [], b = 0, W = 64, H = 48;` | The settings on top, what changes under them |

## Ports and settings

The ports you give to `artifact_make` are what counts, and `about` there is what people read on the card. The lines on top are for whoever reads only the code, so keep both the same.

A setting that people change often belongs on the card, as a slider or a field that's saved. One that only somebody who edits the code changes stays in the settings on top.

## Changing a card that's there

Write your own part this way, and leave the rest as it is: a small change can be read and taken back. Name the numbers you had to understand. Put a whole card in order only when you're asked
to, as a version of its own that changes nothing else, and compare what comes out before and after with `artifact_test`.

Code brought in from Claude or ChatGPT keeps its own way. See [[Bringing in artifacts]].
