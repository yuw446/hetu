# What a card is built from

The ready-made parts, icons, colours and sizes. How to put them together is in `guide.md`.

## Which part

| You need | Use |
| --- | --- |
| Buttons, settings and a status under the card | `card-bar` |
| Sliders or levels with a name and a value | `card-rows` |
| Something to type in | A plain `input` or `textarea`, in a `card-field` if it needs a name |
| Rows to tick or read | `card-list` |
| Rows to choose one from | `card-pick` |
| Rows with columns | `card-table` |
| A line or bars | `card-chart` and `hetu.chart` |
| Something in 3D | `card-space` |
| A long text to put away | `card-tab` |
| Nothing yet, or still loading | `card-empty`, with `aria-busy="true"` while it loads |
| Something went wrong | `card-said bad`, with a button to try again |
| Something lost for good | `card-risk`, then a `card-ask` |

## The parts

```html
<main class="card-root">
  <div class="card-look">…</div>
  <div class="card-bar">
    <button class="icon card-go" type="button" data-icon="play" aria-label="Run"></button>
    <button class="icon" type="button" data-icon="history" aria-label="Version history"></button>
    <label><span>Speed</span><input type="range" min="0" max="1" step="0.01"></label>
    <span class="card-said" role="status">6:46 PM</span>
  </div>
</main>
```

- `card-root` holds everything, once. Straight in it go only `card-look`, and under that, when there are any, `card-said bad`,
  `card-ask`, `card-more`, `card-gauge` and `card-bar`. Fields, tables and lists go in `card-look`, which keeps them off the edges.
- `card-look` is what you look at, centred. Add `text` for something to read or fill in (from the top, scrolls), `full`
  for a canvas or picture to the edges, `wide` to put its two children side by side from 480px.
- `card-bar`: icon buttons, then settings, then `card-said`, a short status, and `card-count`. The
  buttons show at the right, the first one in the code at the very end. Leave an empty bar out.
- `card-said bad` is a notice with a mark, between `card-look` and `card-bar`. Say what to do. If trying again can help:
  `<p class="card-said bad" role="status"><span>The weather didn't come.</span><button type="button">Try again</button></p>`.
- `card-ask`, in the same place, asks before a risk: a `p` and two buttons with words, the safe one first, then the `card-risk`. Code: page `risks`.
- `card-more` holds the settings behind `tune`, each with its name in front: `<label><span>Goal</span><input></label>`. Toggle its `hidden` and the button's `aria-expanded`.
- `card-empty` is the one quiet line in the middle when there's nothing yet. Say what to plug in or press.
  While it loads, say so ("Getting the weather…") and set `aria-busy="true"`: no spinner.
- `card-off` shows until something is started: a `p` and `<button class="icon card-start" …>`. In a `full` look
  it's the empty line too: the `p` alone, with `card-off card-fade`.
- `card-field` is a label over its input: `<label class="card-field"><span>Name</span><input></label>`. `card-row` is a
  name in front of a slider, value or gauge. One slider goes in the bar, more in `card-rows`.
- `card-rows` holds `card-row`s under each other, and lines them up: `<div class="card-rows"><label
  class="card-row"><span>Size</span><input type="range"><output>40%</output></label></div>`. With `answers` the
  values show large.
- `hetu.slider` gives a row marks and a value to type (`card-slider`, `card-ticks`, `card-value`): page "Sliders".
  `card-ends` under it: its two ends to type. `card-number`: a number to type, last in a row. `card-spare`: a word that goes when narrow.
- `card-gauge` with a `card-fill` inside shows a number from 0 to 1: `fill.style.setProperty('--at', n)`.
  Right before `card-bar` it's a slim line across the card. Else it goes in a `card-row`.
- `card-fill-in` (a card's one textarea) and `card-press` (its one button) take all the room.
- `card-fields` puts short `card-field`s side by side.
- `card-figure` is an answer on one line: `<p class="card-figure"><b>44</b> <span>words</span> <small>220 characters</small></p>`.
  In a narrow bar the `small` goes, the icon buttons fold behind "…", and the `b` is cut.
- `card-big` is the one figure or word it's about. With its explanation (`card-empty`) in a `card-answer`, it sits in
  the middle.
- `card-list` is a `ul` of rows: `<li><label><input type="checkbox"><span>Rice</span><small>2 kg</small></label></li>`, or
  without label and tick: `<li><span>Rice</span><small>next</small><button class="icon" type="button" data-icon="trash" aria-label="Take
  out"></button></li>`. It scrolls by itself.
- `card-pick` is rows to choose from: `<div class="card-pick"><button type="button" data-icon="sun"
  aria-pressed="true"><span>Today</span><small>3</small></button></div>`. Set `aria-pressed` on each. A `small` inside the `span`
  is a second line.
- `card-offer`: what waits for a yes: `p`, `dl`, `card-row`.
- `card-thumbs`: small pictures in a row, each a `card-thumb` with a `button`, `img` and numbered `span` (`used`: in use).
- `card-table` goes around a plain `table` with a `thead`, and scrolls under it: `<div class="card-table" tabindex="0">`. Give the
  cells of a column of figures `class="number"`, its head too. Three short columns fit a narrow card. For more, put
  `class="extra"` on its cell in the head and in every row, and it goes when it's narrow. One word a cell. A row's button gets a last cell
  of its own. Set no heights.
- `card-chart` fills the room left with a line or bars: `<div class="card-chart" role="img" aria-label="Steps this
  week"></div>`. In a custom card, `hetu.chart(box, [4, 5, 3], { from: 0, to: 8, marks: [0, [6, 'Goal 6']], dot: true })` draws in it,
  anew on each call; `bars: true` draws bars. Uses
  `card-line`, `card-marks`, `card-dot`, `card-under`. `card-own`: [[Charts of your own]].
- `card-axis` is what a line in a `card-chart` stands for: `<span class="card-axis" style="left: 50%">1 s</span>` stands
  under the chart, `<span class="card-axis up" style="top: 25%">75%</span>` on the line at the left. 3 or 4 do.
- `card-space` in a `card-look full` is a view in 3D, by `hetu.space`: page "3D".
- `card-info` is small print behind an icon, which opens on hover and on a tap by itself: `<span class="card-info"><button
  class="icon" type="button" data-icon="info" aria-label="About" aria-expanded="false" aria-describedby="tip"></button><span
  class="card-tip" id="tip" role="tooltip">…</span></span>`.
- `card-fade` fades when you toggle its `hidden`. So does `card-more`.
- `card-extra` is hidden when only the essentials show.
- `card-copy` is text to copy that isn't in a `p`, `pre`, `code`, `blockquote`, `card-look text` or `card-table`.
- `card-swap` holds things that take each other's place, like an empty line and a result: they fade as you toggle their `hidden`.
- `icon held` is a button that's on (also set `aria-pressed`).

A long text, like a prompt, sits behind a narrow tab on the left. Toggle the page's `hidden` and the tab's `aria-expanded`,
not its width.

```html
<div class="card-pages">
  <button class="card-tab" type="button" aria-expanded="false"><span>Prompt</span></button>
  <div class="card-page" hidden><textarea aria-label="Prompt"></textarea></div>
  <div class="card-look text">…</div>
</div>
```

A form says it's sent where it was written: a `card-swap` with the textarea and
`<button type="button" hidden>Sent. Tap to write another</button>`. Swap them once it's sent, and move the focus along.

A yes or no is an `<input type="checkbox">` in a `label`. `<span class="card-tick">` in an `aria-pressed` button is the same box.

Inputs, lists, sliders and buttons with words look right without a class. Don't make buttons bigger:
a finger reaches past their edge.

## Icons

`<button class="icon" type="button" data-icon="pin" aria-label="Pin">` draws itself. To change one, call
`hetu.icon(button, 'stop', 'Stop')`. Icons for cards work too, their name in quotes. Don't draw your own.

The title bar has an icon and a colour too, `icon` and `colour` in `artifact_make`: don't repeat them inside. There, `--accent` is that colour.

## Colours and sizes

- Colours: `--surface` (the card), `--well` (inside a field), `--fg`, `--dim` (labels, status), `--rule` (lines: `var(--hair) solid var(--rule)`),
  `--accent`, `--bad`, `--tint` (behind what you point at). They follow Light or Dark in Settings. In a canvas, read them with
  `getComputedStyle` each time you draw.
- The main button: a `card-go` icon has the card's colour; `card-start`, or a `card-go` with words, is filled with the board's
  (`--go`, `--go-fg`), which nothing else uses.
- Text: `--t-0` for reading, `--t--1` for labels and status, `--t-1` or `card-big` for a figure. One font: the page's.
- Space: `--s-1` 4px, `--s-2` 8px between things, `--s-3` 16px at the edges. Corners `--radius`. Buttons and rows are 28px, two-line rows 40, fields 36.

The desk draws a card's inlets and outlets itself: give each its right type and a one-word label, and don't draw or name them inside.
