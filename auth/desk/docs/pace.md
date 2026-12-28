<!-- {"title":"Data keeps its pace","about":"What a card does when it's out of view: it stops drawing, and its data goes on as fast as before"} -->
A card that's folded or scrolled away stops drawing ([[Keeping a card quick]]). What it gives out keeps its full pace, because the cards after it are often still in view.
So a card has two jobs, and Hetu gives each a place of its own:

- **The data part** works out what's true now, and sends it. It's a `<script type="hetu/data">`. It runs beside the page, not in it, so no drawing
  holds it up, and it goes on at full pace when the card is out of view.
- **The page** draws what's true now, with `hetu.draw`. It's called at most once a frame, and rests out of view.

Send data down the cord, not a picture of it. The card after yours then draws it in its own way, at its own size and its own frame rate, and it
doesn't matter whether anyone looks at yours.

```html {"name":"Breath","about":"A level that rises and falls, slowly","outlets":[{"name":"level","type":"number","label":"Level","about":"0 when breathed out, 1 when breathed in"}],"width":288,"height":288}
<main class="card-root">
  <div class="card-look"><div id="dot" role="img" aria-label="A dot that grows and shrinks"></div></div>
  <div class="card-bar"><label><span>Seconds</span><input type="range" id="slow" min="4" max="16" value="8"></label></div>
</main>

<style>#dot { width: min(60cqw, 120px); aspect-ratio: 1; margin: auto; border-radius: 50%; background: var(--accent); }</style>

<script type="hetu/data">
  // What's true now, and nothing about how it looks. There's no page in here.
  let seconds = 8, turns = 0, last = Date.now();
  hetu.tell((n) => { seconds = n; });

  setInterval(() => {
    const now = Date.now();
    turns += (now - last) / 1000 / seconds; last = now;
    const level = (1 - Math.cos(turns * 2 * Math.PI)) / 2;
    hetu.send('level', level);
    hetu.draw({ level });
  }, 16);
</script>

<script>
  // How it looks, and what a hand does.
  const dot = document.getElementById('dot'), slow = document.getElementById('slow');
  hetu.draw(({ level }) => { dot.style.scale = 0.2 + 0.8 * level; });
  slow.oninput = () => { hetu.tell(Number(slow.value)); hetu.save(slow.value); };
  hetu.ready.then((kept) => { if (kept) { slow.value = kept; hetu.tell(Number(slow.value)); } });
</script>
```

## What the data part has

| Call | In the data part | In the page |
| --- | --- | --- |
| `hetu.on(inlet, fn)` | What comes in, except pictures and video | Everything |
| `hetu.send(outlet, value)` | Everything but video. A trigger gives no answer here | Everything |
| `hetu.draw` | `hetu.draw(state)` hands the newest state to the page | `hetu.draw(fn)` calls `fn(state)` in a frame, when there's a new one and the card is in view |
| `hetu.tell` | `hetu.tell(fn)` calls `fn(value)` with what the page told | `hetu.tell(value)` says what a hand did |
| `hetu.ready` | What the card last saved | The same |

- A card has one data part. It has no `document`, no canvas on the page and none of the page's variables: what it needs comes by an inlet, `hetu.ready` or
  `hetu.tell`. `state` and `value` are anything `structuredClone` takes.
- Saving, `hetu.fetch`, controls and everything else stay in the page. A control's `set` calls `hetu.tell`.
- An inlet reaches both. Take each one in one place, or the card does its work twice.
- Code in it that never ends stops only itself, and Hetu ends it after a while.
- A card that only answers what comes in, like one that turns text into capitals, needs no data part: `hetu.on` in the page works out of view too.

## Getting it right

- **Never send data from `requestAnimationFrame`.** Out of view, Hetu then has to keep such a card drawing, about 30 times a second, for as long as a cord takes its
  data. That's work nobody sees, and it stops with the tab. `artifact_test` says so when a card does it.
- **Go by the clock, not by counting.** A browser may slow a timer down, and then `n += 0.01` at each tick runs slow. A value worked out from
  `Date.now()` is right whenever it's asked for. In the page, a timer waits for every drawing on the board, runs at most about 30 times a second out of view in
  Safari, and is slowed by every browser while the tab is hidden. The data part is held up by none of these, though
  what it sends still goes through the board, which slows down while the tab is hidden. So don't cap how much time one step may count, or a slow timer makes everything run slow.
- **Keep the drawing out of the data's way.** Don't measure the page or read from a canvas to find out what to send. Keep the state in the
  data part, and hand it over with `hetu.draw`.
- **Send only what changed.** When nothing moves, stop the timer.
- **Come back right.** The first frame after a rest draws what's true now. It doesn't catch up on what was missed.
- **Never wait for a shader.** Cards share one thread, so asking for `COMPILE_STATUS` or `LINK_STATUS` right after compiling holds up every card, and a big shader can
  bring the browser's graphics down. Compile and link them all, then look once a frame whether `COMPLETION_STATUS_KHR` (from `KHR_parallel_shader_compile`) is true,
  and only then ask for the result. Start 3D when there's something to show. A card that loses its WebGL context twice in ten minutes is stopped.

## When its board goes on in the background

Someone can let a board run while another one is open ("Run in background", a switch under Settings in the board's menu). Your card's page and its data part stay loaded and nothing is drawn. Then:

- `hetu.send`, `hetu.on` and `hetu.save` work, between the custom, synth, Pd, Wave, Slider and Range cards of that board. Other cards stop, notes too, so an inlet fed by one keeps what it last had.
- `hetu.fetch` waits until the board is open again, and so does a new `hetu.name`. A trigger starts no Semantic card. A box in a note can't be ticked, and pictures can't be asked for.
- Sound your page plays goes on. Plan notes some seconds ahead by the clock, since the tab may be hidden as well.

## When someone keeps it running

A card nobody sees stops drawing, and a card that moves on only while it draws stands still. Someone can turn that off for one custom card, with "Run out of view" in its
menu under View. Hetu then asks for its frames, about 30 a second, while it's scrolled away, collapsed or in a closed stack. So a card that counts frames runs at about half its speed there:
go by the clock. In a hidden tab it slows down all the same.

## Choosing what to send

| It is | Send |
| --- | --- |
| One level | `number`, read once a frame |
| Light along a line, or fingers on it | `light` or `touch`, passed on 30 times a second. See [[Touch and light]] |
| Something longer or with its own shape | `text` with JSON in it, passed on 5 times a second |
| Really a picture: a camera, a filter, a drawing no numbers stand for | `video`. See [[Video and drawing]] |

When something moves faster than its cord, send how it moves, not each place it's at: where it began, when, where it goes and how long it takes. The next card
works out each of its own frames from that. `light` has this built in, as `fade` and `age`.

While a card in view needs your `video`, Hetu goes on asking for your picture out of view, about 30 times a second at most. That's a drawing nobody
looks at, passed along card by card, so it costs far more than the numbers it was drawn from. If you have the numbers, send those too, or in its place.

## Checking it

Plug a card that shows the value into yours, scroll yours out of view, and watch the other: it should move just as before. `artifact_test`
says when a card gives out data only while it draws.
