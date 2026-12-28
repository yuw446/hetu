<!-- {"title":"Video and drawing","about":"Changing live video, and drawing something that moves"} -->
A video inlet and a video outlet are both named `video`. Pictures come one at a time: the next arrives once `fn` is done with the last, so a slow
effect gets fewer pictures and never a queue.

This one turns the picture upside down. The slider's number says how much of it.

```html {"name":"Flip","about":"Video upside down","inlets":[{"name":"video","type":"video","label":"Video"},{"name":"mix","type":"number","label":"Mix"}],"outlets":[{"name":"video","type":"video","label":"Video"}],"width":360,"height":288}
<main class="card-root">
  <div class="card-look full"><canvas id="view" aria-label="The picture, upside down"></canvas>
    <p class="card-off card-fade" id="empty">Plug some video in.</p></div>
</main>

<style>#view { width: 100%; height: 100%; object-fit: contain; }</style>

<script>
  const view = document.getElementById('view'), draw = view.getContext('2d');
  let mix = 1;
  hetu.on('mix', (n) => { mix = n; });
  hetu.on('video', (picture) => {
    document.getElementById('empty').hidden = true;
    if (view.width !== picture.width || view.height !== picture.height) { view.width = picture.width; view.height = picture.height; }
    draw.drawImage(picture, 0, 0);
    draw.save(); draw.globalAlpha = mix; draw.translate(0, view.height); draw.scale(1, -1);
    draw.drawImage(picture, 0, 0); draw.restore();
    hetu.send('video', view);
  });
</script>
```

- Give the canvas the picture's size, and let the style fit it to the card.
- For an effect on the picture, such as a blur, a colour or trails, use `hetu.effects`: the graphics card does it, so it's fast at any size.
- A `<canvas>` you draw by yourself can go out as video too. Send it after each frame, from `requestAnimationFrame`.
- A card that's folded or scrolled away gets no `requestAnimationFrame`, so its drawing rests, unless another card is using its video.
  Pictures plugged into its `video` inlet go on arriving. What isn't video, such as a number, never goes out from there: see [[Data keeps its pace]].
- Read the colours with `getComputedStyle` whenever you draw, since light and dark can change while the card is open.
- Stop drawing when nothing changes. A board can hold 40 cards or more, and all of them share the computer.
- For a line or bars, use `hetu.chart` in place of a canvas. See [[window.hetu]]. For something in 3D, use `hetu.space`. See [[3D]].
- A part with `touch-action: none` keeps two fingers for itself. Anywhere else on a card they zoom the board.

## Effects: hetu.effects(canvas)

`draw(picture, glsl, amount)` puts the picture on your canvas with an effect on it. Send the canvas on after it. The effect is GLSL that answers a
colour, and it's run for each point:

```js
const effects = hetu.effects(view);
hetu.on('video', (picture) => {
  effects.draw(picture, 'return mix(c, vec3(luma(c)), k);', mix);   // black and white, by mix from 0 to 1
  hetu.send('video', view);
});
```

| Name | What it is |
|---|---|
| `c`, `v` | The picture's colour here, and where here is: 0 to 1 across and up |
| `k` | The amount you gave, 0 to 1 |
| `at(p)`, `last(p)` | The picture's colour at another place, and what this effect gave there one picture ago |
| `px`, `size` | How large one pixel is, and the picture's size in pixels |
| `luma(c)` | How light a colour is |

Use one for each canvas, and one effect for each picture: two in a row on one canvas would share what `last` remembers. Hetu's own Filter card is written
this way. In its menu, "Make it yours" opens its code, with twelve effects to start from.

## On a website

The owner tunes a page for each shape of screen: under the Website card they press Upright or a ratio, and what they then change in your card counts for that shape
alone. Your code does nothing for it: it starts with that shape's values from `hetu.ready`, and saves as always. For that to work well:

- Save an object with a name for each setting. Give a slider or list that name as its `id`, or name it with `hetu.control`. Then it shows that it has its own value.
- Measure by the shorter side of the picture that comes in, not by its width, so that a size means the same upright.
- The first card of the chain gets the screen's ratio when it has a `<select id="format">` that takes a number, width by height.

A Website card gives out what visitors do on its page: `click`, a trigger, and `mouse`, a touch. Plug them into your card's trigger and touch inlets, and it
runs on the page too, in each visitor's browser. Its cords may lead back to the picture it shows. They can't reach a card that asks a site or uses a key.

Something of your card can lie over the page, such as an arrow that changes a channel: give it `visibility: visible`, since the page hides every card but the last, and keep its place in `.card-look`,
which fills the page. A press there is your card's, and a click on the page too unless you call `stopPropagation()`. A press on the Website card does the same on the board, so plug nothing else in for it.

`mouse` has where a finger or the mouse is on the picture: `at` from 0 at its left to 1, `press` from 0 at its top to 1. Beside the picture it's `up`. If your card
draws something that follows the pointer over its own canvas, give it a touch inlet too and use both the same way. Otherwise it follows only over your own card, and not
over the Website card that shows its picture.

Its `stats`, a text, says how often the page was opened: `{"kind":"website stats","site":"neotype","since":"2026-12-28","today":3,"total":41,"days":[{"day":"2026-12-28","visits":3}],"signed_in_to_hetu":2,"bots":5}`.
Up to 30 days, the oldest first, up to the last full hour. They're visits, not visitors, and those signed in to Hetu or by bots aren't among them. It's empty until the page is online and counted.
It stays on the board, and it can't go to a card whose trigger sets off a chain: strangers open the page, so they'd spend its owner's money.

A link in your card (`<a href="https://…">`) opens in a new tab there, and `window.open` does too but gives back null. The page may ask the visitor first: the Website
card says when, and `board_set_card` with `leaving` sets it (`away` before other sites, `all` before every link, `never`). So write no warning of your own.

The owner can turn on a message box for the page, on the Website card. It has a button of its own there. A card of the picture that shows a label or a contact can hold it
instead: put one empty element with the attribute `data-letter` in its HTML from the start, about 250px wide or more, on something light. Hetu fills it with a frame up to 400px high,
which your code can't read. Escape in it comes to that element as a `keydown`. While the box is off the element stays empty, so hide it with `:empty`.

A card with a trigger inlet `play` that's plugged by a text cord into a card of the picture gets a music button on the page, which fires `play`. Send
`{"kind":"music","on":true}` as text to show that it plays. Start sound only there: a browser allows it only after a press.
With several kinds of music, add which one plays and the names of all, `"channel":"tape","channels":["tape","drive"]`, and take a name in a text inlet `channel`:
visitors then choose from a list beside the button while it plays.
