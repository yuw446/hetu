<!-- {"title":"Files","about":"Working on a whole file from a File card, of any kind"} -->
A `file` inlet takes in the files of the File cards plugged into it, whatever their kind: a 3D model, a Pd patch, a zip, a table. Use it
when your code reads the file itself. For the words in a PDF, a table or text take `text`, and to show a picture or a video take `video`: File cards give those out too.

`fn` gets a list, one for each cord, from left to right on the board: when your card opens, when a cord goes in or out, and when a file gets a new version.

```json
[{ "id": "3f9c0a7be1d24c58", "name": "chair.stl", "type": "model/stl" }]
```

- `await hetu.file(id)` gives the file as a `File`: `await f.text()`, `await f.arrayBuffer()`, or `URL.createObjectURL(f)`. It throws an error when the
  file isn't plugged in any more, has more than 50 MB, or can't be reached.
- Ask for one at a time, and wait for it before the next.
- `type` goes by the name's ending, so a file can be something else than it says. Anyone could have made it: check what you read, and say so on the card when it isn't what you expected.
- State the endings your code reads as the port's `opens`, like `"opens": [".stl", ".3mf"]`, up to 12. The owner can then open such a file in your card itself: with
  "Open with" in the file card's menu, or each time one is dropped, once they allowed it in Settings, Files. Your code gets it in `fn` as if a cord brought it. Name only what you
  really read, and one inlet for each ending.
- Your card keeps its file for good: don't save its bytes, and don't ask for it to be dropped again.
- Say which files your card reads, in the port's `about` and in its how-to: "A 3D model as STL".
- A card can also have an `<input type="file">`, for a file that needn't stay on the board. A file dropped anywhere on the card then goes into that field, if its `accept`
  allows it, and `input` and `change` come as after choosing. So you need no drop area. The field may be hidden behind a button, but it has to be in the page. Your own `dragover` and `drop` come first.
  In a card without a field, a dropped file gets a File card on the board, plugged in if it fits.
- Only the owner plugs a File card in. `artifact_test` gives a small CSV.

```html {"name":"File size","about":"What a file is called, and how big it is","inlets":[{"name":"file","type":"file","label":"File","about":"Any file, from a File card","takes":"one"}],"width":312,"height":216}
<main class="card-root">
  <div class="card-look"><p class="card-off" id="name">Plug a File card in.</p></div>
  <div class="card-bar"><span class="card-said" id="said" role="status"></span></div>
</main>

<script>
  const $ = (id) => document.getElementById(id);
  let shown = '';
  hetu.on('file', async (files) => {
    const last = files.at(-1);
    shown = last?.id || '';
    $('name').textContent = last ? last.name : 'Plug a File card in.';
    $('said').textContent = '';
    if (!last) return;
    try {
      const f = await hetu.file(last.id);
      if (shown === last.id) $('said').textContent = `${f.size.toLocaleString()} bytes`;
    } catch (e) {
      if (shown === last.id) $('said').textContent = e.message;
    }
  });
</script>
```
