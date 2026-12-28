<!-- {"title":"Played live","about":"For a card that people play with, like a game: how friends see it while its owner plays, with hetu.live and hetu.follow"} -->
The owner can show cards to friends live. A friend's copy hears what comes along the cords and takes over what's
saved, but not keys, presses or anything the card works out as it goes. So say what it takes to draw it, and draw it from that in the friend's copy:

```js
function tick() {
  if (following) return;        // it goes as the owner's does, not by itself
  step();
  draw();
  hetu.live?.({ x, y, pose });
}
hetu.follow?.((state) => {
  following = !!state;
  if (state) { ({ x, y, pose } = state); draw(); }
});
```

- `live`: call it each time you draw. The state is anything JSON can hold, up to 1,000 characters, and goes out at most 30 times a second, only while the card is shown to someone.
  Send places and poses, not pictures, and round the numbers.
- `follow`: `fn` runs in each frame while something changes, about a quarter of a second late. Numbers move evenly from one state to the next, also inside lists of the same length. Words
  and `true` or `false` change when the next state is there.
- When something starts over or is put elsewhere, say `{ jump: true }`, or friends see it slide there.
- **Friends see all of a state**, also what you don't draw. Put nothing in it that the card doesn't show.
- `fn` is never called on the owner's desk, in a test, or once a friend tries the card themselves: then it runs like any other. A card that starts anew in a friend's page gets
  the last state again, so a state should be enough to draw by itself.
- The `?.` is for a page of Hetu that was open before it knew these.
