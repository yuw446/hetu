<!-- {"title":"Touch and light","about":"Two ports for something long that is touched and lights up, like a light bar"} -->
A `touch` port carries fingers, and a `light` port carries what a light shows. Both work along a line: `at` is where on it, from 0 at one
end to 1 at the other. Give the card an outlet or an inlet of that type, and name it as you like.

## Touch

```js
hetu.send('touch', { id: e.pointerId, kind: 'down', at: 0.4, press: 0.8 });
```

| Field | What it is |
| --- | --- |
| kind | `down`, `move` or `up` |
| id | Which finger. Send any number or short text that stays the same from its down to its up. What comes in has a new number for each touch |
| at | Where, 0 to 1 |
| press | How hard, 0 to 1. Leave it out where nothing measures it, and it's 1 |
| bar | Which bar, 0 to 15, for something with several. 0 when left out |
| t | When, on `Date.now()`'s clock. Hetu adds it |

Every `down` that comes in gets its `up`, also when the cord is pulled out or the other card closes. Moves in between may be joined, so only
the newest place counts. Up to 10 fingers at once.

## Light

```js
hetu.send('light', { points: [{ at: 0.2, level: 1, cct: 2700 }, { at: 0.8, level: 0 }], fade: 0.5 });
```

| Field | What it is |
| --- | --- |
| points | 1 to 64 of them. Between two points the light goes evenly from one to the other. A point without `at` is for the whole bar |
| level | How much light, 0 to 1. It's light, not how bright it looks: half as bright to the eye is about 0.2 |
| cct | A white, in kelvin, 1000 to 20000 |
| xy | A color in place of that: `[x, y]`, CIE 1931, as Matter and Hue have it |
| fade | Seconds to get there, 0 to 14400 (four hours). The card that shows the light does the fade |
| bend | The shape of the fade, -1 to 1. Below 0 it's quick first and then slow, above 0 the other way around. 0 when left out |
| from | Where the fade begins, as points. Left out: from what the light shows now |
| age | Seconds since the light was sent. Hetu counts it, so leave it out |
| hold | Seconds, counted from when it was sent, after which it goes back to what it does by itself. Left out: it stays |
| bar | As for touch |

Send the whole picture each time, since only the newest one counts. `fn` gets `null` when the last cord comes out.

### A fade

A fade goes in steps that look even, not in even steps of `level`. Every card has to work it out the same way, or two lights that got the
same message drift apart:

```js
const part = (l, age) => (l.fade > 0 ? Math.min(1, age / l.fade) : 1);                       // how much of the time has passed
const bent = (u, b) => (b >= 0 ? u ** (1 + 3 * b) : 1 - (1 - u) ** (1 - 3 * b));             // how much of the way that is
const mix = (a, b, k) => (a ** (1 / 2.8) + (b ** (1 / 2.8) - a ** (1 / 2.8)) * k) ** 2.8;    // the level there, from a to b
```

So a place that goes from `a` to `b` has the level `mix(a, b, bent(part(l, age), l.bend))`. A white or a color goes evenly, by the same
`bent(…)`.

A card that's plugged in or opened in the middle of a fade gets that light with its `age`, so begin at `age`, not at 0. It can only know
where the fade began if the sender said so: send `from` with a fade that takes more than a few seconds. Without it, such a card has only
the end to show.

### On a real light

A Real light card takes one light cord and plays it on a real light at home, such as an LED strip. Only a press on the card starts that,
and the light's address isn't kept with the board. An LED strip that was added in the Hetu app, on a computer at home, plays through that
computer, once someone there said yes for the card. From then on agents can't change what leads to it. Without that, the card opens the light's own page in a window, at an address on the home network, and
posts it this message at every change and once a second. A light that would flash fast waits, and the newest one goes out as soon as it may:
it aims at one flash a second for the whole strip, and three for one block. In some patterns the strip still gets to two. Small parts that light
up one after another along it aren't held back, as long as the strip as a whole stays about as bright. `hold` isn't passed on. When its time is over, Hetu stops sending.

```js
{ hetu: 'light', v: 1, light }   // light: as above, made safe, with its age. null when it's stopped
```

A light that wants to take it serves a page that:

1. Takes the message only from Hetu's own address (`event.origin`), since any site could open that page.
2. Spreads the points over its whole length, does the fade, and shows `level` as it is: the eye's curve is in it already.
3. Once it has reached the light, answers with `event.source.postMessage({ hetu: 'light', v: 1, here: { name, blocks } }, event.origin)`.
4. Goes back to its own light after `null`, or 5 seconds without a message. After `null` it may close its window with `window.close()`.

## Round and back

A hand on a bar can go to a card that answers with light on that same bar. So cords may go round in a circle when one of them is a `touch`
cord, or when all are `light`. A card that draws what another one gives it can tell that one what a hand did there: a room drawn from a
plan, say, gives back where somebody moved a person. Use the finger for it, with `at` and `press` for two directions. Send it only when a
hand moves something, never as an answer to what came in, or the two cards go on answering each other. Cards in such a circle, and those after them, can't be plugged into anything that costs money,
keeps things or reaches outside Hetu: no Semantic card, note, Records or Send webhook card, and no card that asks a web service. A Real light card may be one of them.

A card out of sight draws no frames, so don't work out light in `requestAnimationFrame`. Answer in `hetu.on`, or use a timer. See [[Data keeps its pace]].

```html {"name":"Glow where touched","about":"Lights up where a finger is","inlets":[{"name":"touch","type":"touch","label":"Touch"}],"outlets":[{"name":"light","type":"light","label":"Light"}],"width":360,"height":240}
<main class="card-root">
  <div class="card-look"><p class="card-big" id="held" role="status">0</p></div>
</main>

<script>
  const held = new Map();
  hetu.on('touch', (e) => {
    if (e.kind === 'up') held.delete(e.id); else held.set(e.id, e);
    document.getElementById('held').textContent = held.size;
    const edges = [...held.values()].flatMap((t) => [[-0.1, 0], [0, t.press], [0.1, 0]].map(([by, level]) => ({ at: Math.max(0, Math.min(1, t.at + by)), level, cct: 2700 })));
    const points = edges.length ? edges.sort((a, b) => a.at - b.at) : [{ level: 0 }];
    hetu.send('light', { points, fade: held.size ? 0.05 : 2 });
  });
</script>
```
