<!-- {"title":"3D","about":"A small space in 3D, plan and elevation, and the handles that move, turn and size what's in it"} -->
`hetu.space` is a view of a small space, with a floor and plain boxes. People turn it by dragging, zoom with two fingers, and switch between 3D, plan and
elevation. With `change`, the box that's picked gets a gumball: arrows move it, arcs turn it, squares size it, the dot moves it freely.
A press on a handle, without dragging, takes a typed value such as `25 cm` or `45°`.

Places are `[x, y, z]` in metres: x to the right, y towards you, z up. Angles are degrees.

```html {"name":"Small room","about":"Three boxes to move, turn and size","inlets":[],"outlets":[],"width":600,"height":456}
<main class="card-root">
  <div class="card-look full"><div class="card-space" id="view"></div></div>
  <div class="card-bar"><p class="card-said" role="status" id="said">Press a box to pick it</p></div>
</main>
<script>
  const $ = (id) => document.getElementById(id);
  const things = [
    { id: 'Bench', at: [-0.9, 1.9, 0], size: [1.4, 0.45, 0.45], turn: 0 },
    { id: 'Shelf', at: [1.1, 0.25, 0], size: [1, 0.4, 1.7], turn: 0 },
    { id: 'Table', at: [0.6, 1.8, 0], size: [0.9, 0.7, 0.72], turn: 20 },
  ];
  let on = 'Table', was = null;
  const it = () => things.find((t) => t.id === on);
  function show() { const t = it(); view.gumball.show(t ? { at: [t.at[0], t.at[1], t.at[2] + t.size[2] / 2], axes: hetu.axes(t.turn), size: t.size } : null); $('said').textContent = t ? `${t.id}, ${t.size.map((n) => n.toFixed(2)).join(' × ')} m, ${Math.round(t.turn)}°` : 'Press a box to pick it'; }
  const view = hetu.space($('view'), {
    room: [[-2, 0, 0], [2, 3, 2]],
    draw(pen) { for (const t of things) pen.box({ ...t, on: t.id === on, color: t.id === on ? pen.accent : pen.dim }); },
    pick(id) { on = id; show(); view.draw(); },
    change({ does, axis, by, first }) {
      const t = it(); if (first) was = structuredClone(t);
      if (does === 'move') t.at = was.at.map((n, i) => n + hetu.axes(was.turn)[axis][i] * by);
      if (does === 'free') t.at = was.at.map((n, i) => n + by[i]);
      if (does === 'turn') t.turn = was.turn + by;
      if (does === 'size') t.size = was.size.map((n, i) => (i === axis ? n + by : n));
      t.at[2] = Math.max(0, t.at[2]);
      show();
    },
  });
  show();
</script>
```

## hetu.space(box, options)

- `room`: the two far corners of what's to be seen, `[[-2, 0, 0], [2, 3, 2]]`.
- `draw(pen)` puts everything in, each time it's drawn. `pen.box({ id, at, size, turn, color, on })`: `at` is the middle of its foot. `pen.line(places, color, width)` and
  `pen.words(text, place)` lie over the boxes. `pen.accent`, `pen.dim` and `pen.fg` are the card's colours.
- `pick(id)`: a box was pressed, or `null` for beside them.
- `change(what)`: see below. Without it there is no gumball.
- `look`: `space`, `plan` or `front`, to begin with.

It gives back `draw()` to draw again after something changed, `look(name)`, `at(place)` (where a place is drawn, in pixels) and `gumball`.

## The gumball

It only asks, and your code decides. `change` gets `{ does, axis, by, first, done }`:

- `does` is `move`, `turn`, `size` or `free`, and `axis` is 0, 1 or 2 for x, y or z.
- `by` is metres or degrees, or `[x, y, z]` for `free`. It counts from where the drag began, not from the last call. So keep a copy when `first` is true,
  and work from that.
- `done` is true at the end: that's when to `hetu.save` and send it on. After Escape, or a second finger, it ends with `by` at 0, or `[0, 0, 0]` for `free`.

Hold it to what may be, such as inside the room, and then show it where it is now:

- `gumball.show({ at, axes, size, can })`. `axes` are its directions, `hetu.axes(turn)` for something that stands upright. `size` is needed for the squares.
- `can` says which handles there are: `{ move: 'xy', turn: 'z', size: '', free: true }`. Without it, it moves and sizes every way and turns around z.
- `gumball.show(null)` puts it away. `gumball.busy()` is true while a handle is held.

## Over your own drawing

`hetu.gumball(box, { to, change })` puts the same handles over anything. `box` is the element over the drawing, with `position: relative` and `touch-action: none`.
`to(place)` says where a place is drawn, as `[x, y]` in CSS pixels of the box. Call `gumball.draw()` after the view turned.

`hetu.space`, `hetu.gumball` and `hetu.axes` are for cards written for Hetu, not for a whole page or a React file that was brought in.
A box in front covers one behind, but boxes that go through each other don't cut each other. For models, light and shadows, draw with WebGL and lay the gumball over it.
