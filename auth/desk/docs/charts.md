<!-- {"title":"Charts of your own","about":"Write how numbers are drawn, use it for every chart in Hetu, or give it a name that cards ask for"} -->
A chart of your own is code that takes numbers and answers with shapes. It lives in a custom card, in a script of its own type with a name:
`<script type="hetu/chart" data-name="petals">`. Hetu draws a row under that card, which only a person can press:

- **Use for every chart** draws with it wherever a custom card calls `hetu.chart`.
- **Use as “petals”** draws with it only where a card asks: `hetu.chart(box, values, { as: 'petals' })`. A card may ask for a name nobody
  uses. It gets the usual chart then, and isn't told.

```html {"name":"Petals","about":"A chart that draws numbers as the petals of a flower","width":408,"height":384}
<main class="card-root"><div class="card-look text"><div class="card-chart" role="img" aria-label="Seven days as petals"></div></div></main>
<script type="hetu/chart" data-name="petals">
function draw({ values, names, from, to, wide }) {
  const x = wide / 2, near = 9, far = 38, turn = (2 * Math.PI) / values.length, best = Math.max(...values), out = [];
  const at = (a, r) => `${x + Math.sin(a) * r} ${50 - Math.cos(a) * r}`;
  values.forEach((v, i) => {
    const a = i * turn, r = near + (far - near) * Math.max(0, Math.min(1, (v - from) / (to - from))), w = Math.min(1, turn * 0.42), mid = near + (r - near) * 0.62;
    out.push({ is: 'path', d: `M${at(a, 5)}C${at(a - w, mid)} ${at(a - w * 0.7, r)} ${at(a, r)}C${at(a + w * 0.7, r)} ${at(a + w, mid)} ${at(a, 5)}Z`, fill: 'accent', see: v === best ? 1 : 0.4 });
    if (names[i]) out.push({ is: 'text', x: x + Math.sin(a) * 45, y: 52 - Math.cos(a) * 45, size: 5.5, says: names[i], fill: v === best ? 'fg' : 'dim' });
  });
  out.push({ is: 'circle', cx: x, cy: 50, r: 4.5, fill: 'surface', line: 'accent' });
  return out;
}
</script>
<script>hetu.chart(document.querySelector('.card-chart'), [3.1, 5.4, 4.2, 6.6, 5.8, 8.1, 7.2], { as: 'petals', names: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], from: 0, to: 9 });</script>
```

## What draw gets

One object for each drawing: `values` (numbers, up to 2,000), `names` (words for them, or empty), `from` and `to` (the bottom and top; `to` is always larger),
`marks` (`[number, words]` each), `bars` (the card asked for bars), `wide` (the box is always 100 high and this wide), `dark`, `still` (someone wants less motion)
and `style`, the chart's settings in the look in use: `line`, `fill`, `dots`, `dot`, `wide`, `grid` and `kind` (page [[Looks]]).

## What it gives back

A list of up to 600 shapes, drawn in that order, 0 0 at the top left:

| `is` | Takes |
| --- | --- |
| `path` | `d`, as in SVG |
| `line` | `x1`, `y1`, `x2`, `y2` |
| `rect` | `x`, `y`, `w`, `h`, `round` |
| `circle` | `cx`, `cy`, `r` |
| `text` | `x`, `y`, `size`, `says` (up to 40 characters), `at`: `start`, `middle` or `end` |

Each may have `fill` and `line`, colours by name: `accent`, `fg`, `dim`, `rule`, `surface`, `well` and `bad`. `width` is the line's, and `see` goes from 0 to 1.
A number is at most 10,000, and all shapes together have at most 6,000.

## Good to know

- `draw` works things out from what it's given, and nothing else: no page, no `hetu`, no addresses. It has to be done within a fifth of a second.
- On its own card, with `as` and its name, it's drawn from the code as it is, and a mistake shows there. artifact_test shows it too.
- Elsewhere, when it breaks or takes too long, Hetu's own chart stands there. Nobody is told, since that would say something about another card's numbers.
- What's in use is the code as it was at the press. A new version waits for another press.
- A name is up to 32 small letters, digits and hyphens. `chart`, `button` and `text-box` are Hetu's.
- Hetu's own pages, such as costs and limits, keep Hetu's charts, and so do safe mode and open boards. On a card, `own: true` keeps them too.
