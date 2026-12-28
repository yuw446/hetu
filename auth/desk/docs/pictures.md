<!-- {"title":"Pictures","about":"Showing the pictures that Picture cards make, and holding on to some"} -->
An `image` inlet takes in what Picture cards make. It holds many cords, so one card can show what several makers did. Pictures from a
Capture card don't go in; for those, use a `video` inlet.

`fn` gets a list each time one of the cards has made another, and at once when your card opens. It has the last 20 of each card, oldest
first, so nothing is missed while the board was closed for a while.

```json
[{ "id": "9f2c…", "title": "Bold route", "words": "A red kite over a harbour", "at": 1798061566228 }]
```

- `title` is the Picture card's, and `words` are what it made the picture from, or empty when that run is no longer kept.
- `await hetu.picture(id)` gives the picture as a `Blob`. Show it with `URL.createObjectURL`, and call `URL.revokeObjectURL` when it's
  off the card.
- `await hetu.keep(id)` holds on to one. It answers `false` when there's no room: a card holds 200, and all cards together 100 MB.
- `await hetu.drop(id)` lets go of one, or of a list. Let go of what you no longer show.

They go 8 at a time for a card, and the rest wait their turn. With 500 waiting, the next one throws an error.

A picture you don't hold goes once its card has made 20 more. So keep it as it comes, and keep its id with `hetu.save` or in a Records
card, since held pictures don't come in again by the inlet.

```html {"name":"Last picture","about":"The newest picture, with the words it was made from","inlets":[{"name":"pictures","type":"image","label":"Pictures"}],"width":360,"height":408}
<main class="card-root">
  <div class="card-look full"><img id="view" alt="" hidden>
    <p class="card-off card-fade" id="empty">Plug a Picture card in.</p></div>
  <div class="card-bar"><span class="card-said" id="said" role="status"></span></div>
</main>

<style>#view { width: 100%; height: 100%; object-fit: contain; }</style>

<script>
  const $ = (id) => document.getElementById(id);
  let shown = '';
  hetu.on('pictures', async (all) => {
    const last = all.at(-1);
    if (!last || last.id === shown) return;
    shown = last.id;
    const blob = await hetu.picture(last.id);
    if (shown !== last.id) return;   // a newer one came meanwhile
    URL.revokeObjectURL($('view').src);
    $('view').src = URL.createObjectURL(blob);
    $('view').alt = last.words || 'A picture';
    $('view').hidden = false; $('empty').hidden = true;
    $('said').textContent = last.words;
  });
</script>
```
