<!-- {"title":"Mods","about":"Changing Hetu itself, such as a cursor of one's own and a trail behind it"} -->
A mod is a custom card that changes Hetu itself, in one browser. The card calls `hetu.mod`, and Hetu puts a switch on it:
**Use everywhere in Hetu**. Only a person can press that, never an agent and never the code. Up to three can be on at a time.

## What one can do

`hetu.mod({ cursor, move, press })`. Each is optional. Call it again when a setting changes. It works on the card itself at once, to try it.

- `cursor` has a picture for each of `arrow`, `hand` (to press), `grab` and `grabbing` (the board). Each is `{ picture, colors, at, pixel }`:
  rows of letters, a `#rrggbb` for each letter, the `[column, row]` it points with, and how many px one dot is, 1 to 4. It can be 32 px wide and high, and it
  has to point with a coloured dot, at most two dots from the main shape. A new one is taken up to 10 times a second. Letters without a colour are clear. Without a picture, the browser's own shows.
- `move(p)` runs when the pointer has moved, at most once a frame, and `press(p)` when it's pressed. Both answer with a list of marks, or nothing. An answer
  counts for 0.3 s.
- `p` is `{ x, y, px, py, kind, down, dark }`: where it is and was the last time, `'mouse'`, `'pen'` or `'touch'`, if it's held down, and if the page is dark.

A mark is a small square that Hetu draws:

| Part | What it is |
| --- | --- |
| `x`, `y` | Where, in the same px as `p`: at most 64 px from the line the pointer took |
| `size` | 1 to 12 px |
| `colors` | Up to four, each `#rrggbb`, that it goes through |
| `life` | How long it's there: up to 1500 ms |
| `vx`, `vy`, `fall` | Its drift, in px a second, and its fall, in px a second each second. It ends 120 px from where it began |
| `step` | The grid it keeps to, in px, so it moves like a pixel. Its size if you leave it out |
| `shrink` | `true` makes it smaller until it's gone |

Up to 40 marks in one answer, and 400 at a time.

## What one can't do

- It never sees the page, the boards, other cards, or what's typed. It can't put words, pictures or buttons on Hetu.
- In use, the code runs again, out of sight, with what its card saved last. There, `hetu.save`, `hetu.send` and `hetu.fetch` do nothing: save
  settings on the card, and the mod starts again with them.
- Marks show on the board and its cards, and pass under Hetu's bars, menus and windows. None is drawn over a question.
- It rests while a window is open, and where Hetu asks something.
- No mod runs unless Developer mode is on, nor in safe mode. People who ask for less motion get no marks. A finger has no cursor, and leaves marks while it's down.
- Inside an app's page or a web page, it does nothing.
- New code isn't used until the person presses **Use its new code**, unless every change since is the person's own. One that stops answering is put out of use.
- In Firefox and Safari, code that never ends can freeze all of Hetu. Close the tab and open Hetu again: mods are usually off then. Else open
  `/?safe` at Hetu's address, turn mods off in Settings, Developer, then leave safe mode.

## A cursor that leaves pixels

```html {"name":"Pixel trail","about":"A pixel cursor that leaves a trail","inlets":[],"outlets":[],"width":360,"height":336}
<main class="card-root">
  <div class="card-look full"><canvas id="view" role="img" aria-label="The cursor and its trail"></canvas></div>
  <div class="card-more" id="more" hidden>
    <div class="card-rows">
      <label class="card-row"><span>Size</span><input type="range" id="size" min="2" max="8" step="1"></label>
      <label class="card-row"><span>Variance</span><input type="range" id="vary" min="0" max="1" step="0.05"></label>
      <label class="card-row"><span>Length</span><input type="range" id="life" min="200" max="1400" step="50"></label>
    </div>
    <label><input type="checkbox" id="own"> Pixel cursor too</label>
  </div>
  <div class="card-bar">
    <button class="icon" type="button" data-icon="tune" aria-label="Settings" aria-expanded="false" aria-controls="more" id="tune"></button>
    <label><span>Colors</span><select id="look"></select></label>
  </div>
</main>

<style>#view { width: 100%; height: 100%; }</style>

<script>
  const $ = (id) => document.getElementById(id);
  // Each goes from new to old. The first is the cursor's own.
  const LOOKS = { River: ['#35b6c9', '#3a86d1', '#5a5fc7', '#7a4fa8'], Ember: ['#ffb02e', '#f4722b', '#d8453c', '#8c2f4b'], Meadow: ['#b5cf4a', '#6fae4e', '#3b8a5a', '#2b6470'], Candy: ['#ff8fb8', '#e36bd0', '#9b7bea', '#5fb4ee'] };
  const ARROW = ['O', 'OO', 'OFO', 'OFFO', 'OFFFO', 'OFFFFO', 'OFFFFFO', 'OFFFFFFO', 'OFFFFOOOO', 'OFOFFO', 'OO.OFFO', 'O..OFFO', '....OO'];
  const HAND = ['...OO', '..OFFO', '..OFFO', '..OFFO', '..OFFOOO', '..OFFOFFOO', 'OOOFFOFFOFO', 'OFOFFFFFFFO', 'OFFFFFFFFFO', '.OFFFFFFFFO', '..OFFFFFFO', '..OFFFFFFO', '..OOOOOOOO'];
  const OPEN = ['.....OO', '..OOOFFOO', '.OFFOFFOFO', '.OFFOFFOFOO', '..OFFOFOFOFO', 'OOOFFFFFFOFO', 'OFFOFFFFFFFO', '.OFFFFFFFFO', '..OFFFFFFFO', '...OFFFFFO', '...OOOOOOO'];
  const SHUT = ['..OOOOOOO', '.OFFOFFOFOO', '.OFFFFFFFFFO', '..OFFFFFFFFO', '.OOFFFFFFFFO', '.OFFFFFFFFO', '..OFFFFFFFO', '...OFFFFFO', '...OOOOOOO'];
  const night = matchMedia('(prefers-color-scheme: dark)'), edge = () => (night.matches ? '#f7f3ea' : '#1d1b22');   // the line round the cursor
  let now = { look: 'River', size: 4, vary: 0, life: 700, own: true };

  /** One pixel's size, by chance (0 to 1): the same, up to under half and over twice. It keeps it while it's there. */
  const sizeOf = (chance) => Math.max(1, Math.min(12, Math.round(now.size * 2 ** ((chance * 2 - 1) * 1.3 * now.vary))));
  const dots = (x, y, more) => ({ x, y, size: sizeOf(Math.random()), step: now.size, colors: LOOKS[now.look], life: now.life, ...more });
  /** Two for each step along the way, one that goes sooner, a little beside it, falling slowly. */
  function move({ x, y, px, py }) {
    const far = Math.hypot(x - px, y - py), n = Math.min(18, Math.ceil(far / now.size)), all = [];
    for (let i = 0; i < n; i++) {
      const k = i / n, side = () => (Math.random() - 0.5) * now.size * 2.5;
      for (const long of [1, 0.45]) all.push(dots(px + (x - px) * k + side(), py + (y - py) * k + side(), { life: Math.max(80, now.life * long * (0.5 + Math.random() / 2)), vy: 6, fall: 60 }));
    }
    return all;
  }
  const press = ({ x, y }) => Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 2 * Math.PI; return dots(x, y, { life: now.life * 0.7, vx: Math.cos(a) * 110, vy: Math.sin(a) * 110, fall: 160 }); });

  function use() {
    const colors = { O: edge(), F: LOOKS[now.look][0] }, one = (picture, at) => ({ picture, colors, at, pixel: 2 });
    hetu.mod({ move, press, ...(now.own ? { cursor: { arrow: one(ARROW, [0, 0]), hand: one(HAND, [3, 0]), grab: one(OPEN, [5, 5]), grabbing: one(SHUT, [5, 3]) } } : {}) });
    draw();
  }
  /** What it looks like, standing still: the same every time. */
  function draw() {
    const c = $('view'), w = c.clientWidth, h = c.clientHeight, d = c.getContext('2d'), s = now.size, colors = LOOKS[now.look]; if (!w || !h) return;
    c.width = w * devicePixelRatio; c.height = h * devicePixelRatio; d.scale(devicePixelRatio, devicePixelRatio);
    const long = 0.25 + 0.75 * (now.life / 1400), n = Math.round((w * long) / s);
    const by = (n) => Math.abs(Math.sin(n) * 43758.5453) % 1, at = (k) => [w * (0.8 - 0.65 * long * k), h * (0.48 + 0.2 * Math.sin(k * long * 6))];
    for (let i = 0; i < n * 3; i++) {
      const k = i / (n * 3), r = by(i * 12.9898), q = by(i * 78.233); if (r < k * 0.75) continue;
      const [x, y] = at(k), z = sizeOf(by(i * 39.425));
      d.fillStyle = colors[Math.min(3, Math.floor(k * 4))]; d.fillRect(Math.round((x + (r - 0.5) * s * 4) / s) * s, Math.round((y + (q - 0.5) * s * 4 + k * 14) / s) * s, z, z);
    }
    if (!now.own) return;
    const [x, y] = at(0).map(Math.round);
    ARROW.forEach((row, j) => [...row].forEach((p, i) => { if (p !== '.') { d.fillStyle = p === 'O' ? edge() : colors[0]; d.fillRect(x + i * 2, y + j * 2, 2, 2); } }));
  }
  function show() { $('look').value = now.look; $('size').value = now.size; $('vary').value = now.vary; $('life').value = now.life; $('own').checked = now.own; use(); }

  $('look').replaceChildren(...Object.keys(LOOKS).map((k) => new Option(k)));
  $('tune').addEventListener('click', () => { const open = $('more').hidden; $('more').hidden = !open; $('tune').setAttribute('aria-expanded', open); });
  $('look').addEventListener('change', () => { now.look = $('look').value; use(); hetu.save(now); });
  $('own').addEventListener('change', () => { now.own = $('own').checked; use(); hetu.save(now); });
  for (const k of ['size', 'vary', 'life']) { $(k).addEventListener('input', () => { now[k] = Number($(k).value); use(); }); $(k).addEventListener('change', () => hetu.save(now)); }
  night.addEventListener('change', use);
  new ResizeObserver(draw).observe($('view'));
  hetu.ready.then((was) => { if (was && LOOKS[was.look]) now = { ...now, ...was }; show(); });
</script>
```
