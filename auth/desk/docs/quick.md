<!-- {"title":"Keeping a card quick","about":"Rules that keep a board fast: when to draw, what to leave out while nobody sees the card, and shaders that don't freeze the browser"} -->
A board can hold 40 cards or more, and in Chrome and Firefox their pages share one thread. So a card that draws for nobody slows the others.

- **Draw only when something changed.** Keep what you drew last, and compare. At rest a card draws nothing.
- **Set a limit on frames.** A slow swell looks the same at 20 a second, and most movement at 30. Answer a hand at once. When a frame comes too soon, leave before you
  clear the canvas, or it flashes.
- **Leave out your own face when nobody sees it.** `hetu.seen` is `false` while the card is scrolled away, collapsed or in a closed stack. A card there may still be
  asked for its data or its picture, and works on with nobody looking. Work out and send as before, and skip only the drawing nobody takes. A canvas you send is no
  such drawing. Draw your face once with `hetu.whenSeen(fn)`, which runs each time the card comes back.
- **One graphics context for each card**, for all its views. Begin 3D when there's something to show, and in steps: a piece each frame, never all at once.
- **Don't add or take away elements each frame.** Change the ones that are there.

```js
hetu.on('video', (picture) => {
  work(picture);                  // what the cards after this one need
  hetu.send('video', result);
  if (hetu.seen) drawFace();      // what only somebody looking needs
});
hetu.whenSeen(drawFace);
```

**3D that draws only on a change needs `hetu.whenSeen` too.** The browser empties a WebGL canvas right after showing it, so a picture of the card, for a chat, an agent or a test,
would come out without it. Hetu then runs what you gave to `whenSeen` once more, and takes the picture right after. A page brought from elsewhere can't call it: ask for its
context with `preserveDrawingBuffer: true`.

An `IntersectionObserver` can't tell: in a closed stack a card still counts as in view there. And never let what you send depend on `hetu.seen`, or the cards after yours
change when somebody folds a stack.

## Large shaders

All of Chrome draws through one process. While that waits for a shader of yours, every tab stands still, so a large fragment shader needs care:

- **Give it one output.** On a Windows PC with a fast graphics card, two large shaders with several outputs (`layout(location = 1)` and up) froze Chrome for 10 and 23 seconds
  at their first drawing, though the browser had already called them ready. With one output it was under a second. Need several pictures? Pack them into one
  `RGBA32UI` target, and take them apart with a small second shader. Small shaders may have several outputs.
- **Wait for it without holding anything up.** Compile and link, then look once a frame whether `COMPLETION_STATUS_KHR` (from `KHR_parallel_shader_compile`) is true. Draw
  nothing with it before that.
- **Say so meanwhile.** It can take 10 seconds or more, so the card shows words such as "Getting the picture ready".

A Mac, or a computer without a graphics card, may not show any of this. So try a large shader on a Windows PC too.
