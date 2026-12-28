<!-- {"title":"Power","about":"A cord like a real cable: a supply and what it feeds know each other's volts and watts"} -->
A power cord stands for a real cable. Both its ends know of each other: a supply hears what it feeds, and what it feeds hears the supply.
Nothing real is switched, and nothing but numbers goes along it.

The inlet is always called `power`, for a card that needs power, and the outlet `feeds`, for one that gives it. A card has one of each at most.
No other port of that card may have the same name.

```js
hetu.send('feeds', { volts: 12, watts: 60 });   // what this card can give
hetu.on('feeds', (all) => { /* what each card plugged in needs: [{ volts: 12, watts: 28 }, {}] */ });

hetu.send('power', { volts: 24, watts: 28 });   // what this card needs
hetu.on('power', ([from]) => { /* what the supply gives, or undefined with no cord */ });
```

- `volts` goes from 0 to 1000, and `watts` to 100000. Leave out what isn't known: `{}` means something is plugged in and nothing is known of it.
- `hetu.on` gets the whole list each time, one for each cord, and an empty one when the last cord comes out. It's called at most once a second.
- Say it again when it changes. A card that starts later hears it too.

Since each end learns something of the other, a power cord counts both ways wherever Hetu asks what a card can reach: a card with an item from
Invento passes its figures to both sides. A cord of another type between two cards that power joins would make a loop, and is refused. Only
`touch` and `light` may go round there ([[Touch and light]]). Two cards can't feed each other either.

```html {"name":"Socket strip","about":"Adds up what's plugged in","outlets":[{"name":"feeds","type":"power","label":"Power"}],"width":288,"height":192}
<main class="card-root">
  <div class="card-look"><p class="card-big" id="sum" role="status">0 W</p></div>
</main>

<script>
  hetu.send('feeds', { volts: 230, watts: 2500 });
  hetu.on('feeds', (all) => {
    document.getElementById('sum').textContent = `${all.reduce((n, x) => n + (x.watts || 0), 0)} W`;
  });
</script>
```
