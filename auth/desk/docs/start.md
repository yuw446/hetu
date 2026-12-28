<!-- {"title":"Your first card","about":"What a custom card is, and the steps from an idea to a card on a board"} -->
A custom card is a small web page that sits on a board. Its inlets are on its top edge and its outlets on its bottom
edge, and cords join them to other cards. The code is one string of HTML, with its own `<style>` and `<script>`.

This one takes text in and gives it out in capitals:

```html {"name":"Shout","about":"Text in capitals","inlets":[{"name":"text","type":"text","label":"Text"}],"outlets":[{"name":"loud","type":"text","label":"Capitals"}],"width":360,"height":240}
<main class="card-root">
  <div class="card-look text">
    <p id="out" role="status"></p>
    <p class="card-empty" id="empty">Plug some text in.</p>
  </div>
</main>

<script>
  const out = document.getElementById('out'), empty = document.getElementById('empty');
  hetu.on('text', (text) => {
    const loud = text.toUpperCase();
    out.textContent = loud;
    empty.hidden = !!loud;
    hetu.send('loud', loud);
  });
</script>
```

The page needs no `<html>` or `<head>`. The styles, the icons and `window.hetu` are there already.

## With an agent

1. Look first: `card_find` for a card that does it already, and `board_get` for what's on the board. [[Fitting into Hetu]] says what
   to use before a custom card.
2. Read `artifact_guide` once. It has the rules for how a card looks, the ready-made parts and five whole cards to start from. [[How the code reads]] says how to
   order and name what's in the code.
3. Try the code with `artifact_test`, which saves nothing.
4. Make it with `artifact_make`: a name, the code, the inlets and outlets, and `cords` to plug it in at once.
5. Read the answer: `tried` and `problem` say how the code went on the open desk, and `look` where the card strays from the design. Fix
   those with `artifact_update`. See [[Errors and testing]].

## On the desk

- Press "Make this card" under an example here. It goes on your board with its inlets and outlets.
- "Edit its code" in a custom card's menu opens the editor. "Try it" runs what you typed in that one card, and Save makes a
  new version.
- "Paste an artifact" in the + panel brings in a page or a React file from Claude or ChatGPT. See [[Bringing in artifacts]].
- The editor changes code, not ports. To add or change an inlet or outlet, ask an agent that's connected to Hetu.

## Its size

When a new card first opens, Hetu looks whether what's in it fits, and gives it the room it lacks, up to 720 by 624. The next card of the
same artifact starts at that size.

- Hetu can't tell for a drawing that shrinks to any height. Give that a `min-height` in its style, or call
  `hetu.size({ width: 360, height: 456 })`: the size in pixels at which the whole card is comfortable, its 40-pixel title bar included, up to
  1200 each way. Leave one out and only the other is said. `hetu.size(null)` takes it back.
- It's done once for each version of the code. More text or rows later don't resize the card, so let those scroll.
- A size somebody gave the card by its corner stays, whatever the code says. "Give it a comfortable size" in the card's menu, or a
  double-click on its corner, brings it to this one.
- A card that agents can't see into, like one with rows of a Records card, keeps the size it was placed at, since its size could tell what's in it.
- `artifact_test` answers with `comfortable_size`. Give those numbers to `artifact_make`, so that the cards round it leave the room.

## Collapsed to its essentials

The arrow on a card's bar collapses it in two steps: to its essentials, at most about 240 by 190, and then to its bar. Holding the arrow goes straight to the bar. Your page keeps
running at the small size. Hetu hides its buttons, menus, side pages and small print, and the fields over an answer. Give `card-extra` to
anything else that can go, so that the figure, chart or list has the room.

## What to read next

[[window.hetu]] has every call. [[Ports and cords]] says what each type carries. [[How a card looks]] is for the design. [[洛书]] shows how all of it fits together.
