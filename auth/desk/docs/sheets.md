<!-- {"title":"A card on top of another","about":"Drawing see-through over another card on a closed stack's front"} -->
A closed stack can show one custom card on top of another, in the same place: lines over a picture, marks over a map. The card on top is see-through,
and presses, the wheel and pinches go to the card below. Only the places the card on top asks for are its own.

The person chooses it, in the stack's menu under View, “Choose what shows…”. A card is offered there once its code says it can:

```js
let over = false;
hetu.sheet((on) => { over = on; draw(); });               // on: it lies over another card now
hetu.spots([{ x: 90, y: 40, w: 40, h: 40, cursor: 'grab' }]); // what takes a press, in pixels of the page
```

- While `on` is true, Hetu takes the ground off the page, `.card-root` and `.card-look`. Draw no ground of your own then, and no copy of what's below.
- The page covers exactly what the card below draws in its `.card-look`, so both have the same middle. Its size changes then, so use a `ResizeObserver`.
- Say the spots again whenever they move, as after each drawing. Up to 24 count, and `[]` takes them away. While one is held, it stays held wherever the hand goes.
- Presses on a spot come as pointer events and a click, on the element that lies there. `setPointerCapture` works. They don't count as real presses
  (`isTrusted` is false), so nothing that needs one opens, and a text field or a menu has no place on a spot.
- Buttons in the `.card-bar` stay, in the corner at the bottom right, and need no spot. The rest of the bar goes.
- The wheel over a spot goes to the card below, and so do both fingers of a pinch, even when one of them is on a spot. A drag that had begun gets `pointercancel`.
- The two cards know nothing of each other. What one should hear from the other goes along a cord.
- A card that's marked Locked, Private or Live is never on top of another, and never has one on top of it.
- While Hetu asks something on the card on top, or it has an error, it lies there as an ordinary card. If the card below doesn't run, the one on top is out of sight.

```html {"name":"Marker","about":"A dot to drag over another card","width":360,"height":288}
<main class="card-root">
  <div class="card-look full" id="look"><i id="dot"></i></div>
</main>

<style>
  #look { touch-action: none; }
  #dot { position: absolute; width: 2rem; height: 2rem; translate: -50% -50%; border-radius: 50%; background: var(--accent); }
</style>

<script>
  const look = document.getElementById('look'), dot = document.getElementById('dot');
  let at = [0.5, 0.5], held = null;
  function draw() {
    const [x, y] = [at[0] * look.clientWidth, at[1] * look.clientHeight];
    dot.style.left = `${x}px`; dot.style.top = `${y}px`;
    hetu.spots([{ x: x - 16, y: y - 16, w: 32, h: 32, cursor: 'grab' }]);
  }
  dot.addEventListener('pointerdown', (e) => { held = e.pointerId; dot.setPointerCapture(held); });
  dot.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held) return;
    at = [e.clientX / look.clientWidth, e.clientY / look.clientHeight].map((n) => Math.max(0, Math.min(1, n)));
    draw();
  });
  for (const type of ['pointerup', 'pointercancel']) dot.addEventListener(type, () => { held = null; hetu.save(at); });
  hetu.ready.then((kept) => { if (kept) at = kept; draw(); });
  hetu.sheet(draw);
  new ResizeObserver(draw).observe(look);
</script>
```
