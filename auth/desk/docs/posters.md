<!-- {"title":"Posters and type","about":"Drawing with letters: a poster, a title page or a moving word that a rule lays out from any text"} -->
For what's drawn inside a card: a poster, a cover, a word that moves. The card around it follows [[How a card looks]]. Inside the drawing, colours, fonts and
sizes are yours, so it needs rules of its own.

## The rules

1. **Start from real words.** They come in by a text inlet: the first line is the title, `Name: value` is a fact, any other line a sentence. Never fill a
   poster with a word that repeats, or with made-up text.
2. **A rule places things, chance only picks.** Say the rule in one line before you code, like "each row fills the same 15 units in other steps". A seed
   chooses one of its outcomes, and each has to look meant. Random places, angles and sizes look like an accident.
3. **Three sizes, far apart.** The title as large as its field allows, something in the middle, and small text at about 0.023 × √(width × height). Each at least twice
   the next. With only huge and tiny there's nothing to read second.
4. **The word or the facts make the picture.** Letters built of the thing they name, a picture drawn by the weight of words, a circle as large as the day is long.
   A shape that stands for nothing can go.
5. **Never stretch a letter.** Use the font's own widths and weights (`wdth`, `wght`), break the word into rows, or build the letters from strokes and move the
   strokes while their thickness stays.
6. **Few edges, and something that breaks them.** Texts and fields share left edges. Then let one thing run off the page or fill its field to the rim.
7. **Leave one field empty.** Space is a part of the rule, not what's left over.
8. **Paper, ink and one hot colour.** Flat, and no gradients. Small text is ink on paper, 4.5 to 1 at least. Take a palette by an inlet of kind `palette`:
   `{"kind":"palette","paper":"#f4ead2","inks":["#1c1b4b","#e5352b"]}`.
9. **Motion shows how it's made.** Fields glide to their next places, a weight swells through a word. Slowly, with a pause button, and still for people who
   ask for less motion.

## Chinese and Latin together

- Give each its own field or line. Chinese is as large as its square, so it needs no capitals, italics or spacing between letters.
- Centre a big character by what's drawn (`actualBoundingBoxAscent` and the other three), not by its line.
- From Google Fonts only a font's Latin letters come along. For heavy Chinese, load
  `https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@6.0.0/chinese-simplified-900.css` (1.1 MB), and name `"PingFang SC", "Microsoft YaHei"` after it.
- Wait for `document.fonts.load('900 20px "Noto Sans SC"', '河')` before you measure or draw.

## An example

The rows of the 洛书 square are 4 9 2, 3 5 7 and 8 1 6. Each number is how wide its field is, and the first of a row how tall the row is. Turned, it's another page.

```html {"name":"Square poster","about":"A title and its facts, laid out on the square of 洛书","inlets":[{"name":"words","type":"text","label":"Words","takes":"one","about":"The title, then a fact on each line"}],"outlets":[{"name":"video","type":"video","label":"Picture"}],"width":384,"height":576}
<main class="card-root">
  <div class="card-look full" id="look"><canvas id="page" role="img" aria-label="The poster"></canvas></div>
  <div class="card-bar"><button class="icon card-go" type="button" data-icon="reload" aria-label="Turn the page" id="turn"></button></div>
</main>

<style>#look { min-height: 200px; } #page { display: block; width: 100%; height: 100%; }</style>

<script>
  const page = document.getElementById('page'), x = page.getContext('2d');
  const PAPER = '#dfe3e6', INK = '#0c1a2b', HOT = '#ff5a1f', FACE = 'system-ui, sans-serif';
  let words = 'Minor Cold\nDate: 5 January\nDay: 9 h 17 long', turns = 0;
  /** The nine fields: k is a field's number. */
  function fields(W, H, m) {
    let square = [[4, 9, 2], [3, 5, 7], [8, 1, 6]], y = m;
    for (let i = 0; i < turns % 4; i++) square = square[0].map((_, c) => square.map((row) => row[c]).reverse());
    const u = (W - 2 * m) / 15, v = (H - 2 * m) / 15;
    return square.flatMap((row) => { let left = m; const top = y, h = row[0] * v; y += h; return row.map((k) => { const f = { k, x: left, y: top, w: k * u, h }; left += f.w; return f; }); });
  }
  /** The largest size at which these lines fit a field. */
  function fit(lines, w, h, weight) {
    x.font = `${weight} 100px ${FACE}`;
    return Math.min((w / Math.max(...lines.map((l) => x.measureText(l).width))) * 100, h / lines.length);
  }
  function draw() {
    const W = page.width = page.clientWidth * devicePixelRatio, H = page.height = page.clientHeight * devicePixelRatio;
    if (!W || !H) return;
    const [title, ...facts] = words.split('\n').map((l) => l.trim()).filter(Boolean), small = Math.max(10 * devicePixelRatio, Math.sqrt(W * H) * 0.026), m = Math.min(W, H) * 0.05;
    const left = new Set(fields(W, H, m)), take = (score) => { const f = [...left].sort((a, b) => score(b) - score(a))[0]; left.delete(f); return f; };
    x.fillStyle = PAPER; x.fillRect(0, 0, W, H);
    // A field's shape decides what goes in it, never its place
    const sign = take((f) => Math.min(f.w, f.h)), side = Math.min(sign.w, sign.h);
    x.fillStyle = HOT; x.fillRect(sign.x, sign.y, sign.w, sign.h);
    // The first letter, sized and centred by what is drawn of it
    const letter = [...title][0].toUpperCase(), box = () => { const b = x.measureText(letter); return [b.actualBoundingBoxLeft, b.actualBoundingBoxRight, b.actualBoundingBoxAscent, b.actualBoundingBoxDescent]; };
    x.fillStyle = INK; x.font = `900 100px ${FACE}`; let [l, r, a, d] = box();
    x.font = `900 ${(90 * side) / Math.max(l + r, a + d)}px ${FACE}`; [l, r, a, d] = box();
    x.fillText(letter, sign.x + (sign.w + l - r) / 2, sign.y + sign.h - side * 0.05 - d);
    const lines = title.split(' '), name = take((f) => fit(lines, f.w, f.h, 700)), size = fit(lines, name.w - small, name.h - small, 700);
    x.font = `700 ${size}px ${FACE}`; lines.forEach((l, i) => x.fillText(l, name.x + small / 2, name.y + size * (i + 0.85)));
    const dark = take((f) => f.w * f.h); x.fillRect(dark.x, dark.y, dark.w, dark.h);
    // Its number, as that many dots
    x.fillStyle = PAPER; const wide = dark.w > dark.h, step = Math.max(dark.w, dark.h) / dark.k, dot = Math.min(step, Math.min(dark.w, dark.h)) * 0.32;
    for (let i = 0; i < dark.k; i++) { x.beginPath(); x.arc(dark.x + (wide ? (i + 0.5) * step : dark.w / 2), dark.y + (wide ? dark.h / 2 : (i + 0.5) * step), dot, 0, 7); x.fill(); }
    x.fillStyle = INK; x.font = `500 ${small}px ${FACE}`; const list = take((f) => Math.min(f.w, small * 13) * Math.min(f.h, small * 5));
    const cut = (s) => { let t = s; while (t && x.measureText(t).width > list.w - small / 2) t = t.slice(0, -1); return t === s ? s : `${t.slice(0, -1)}…`; };
    facts.slice(0, Math.floor(list.h / small / 1.35)).forEach((s, i) => x.fillText(cut(s), list.x + small / 2, list.y + small * (1.2 + i * 1.35)));
    hetu.send('video', page);
  }
  document.getElementById('turn').addEventListener('click', () => { turns++; draw(); hetu.save({ turns }); });
  hetu.on('words', (text) => { words = text.trim() || words; draw(); });
  new ResizeObserver(draw).observe(document.getElementById('look'));
  hetu.ready.then((kept) => { turns = kept?.turns || 0; draw(); });
</script>
```

## Before you show it

Look at it with a long title, one letter, only Chinese, no facts and ten of them, tall and wide, and at 240px. Cover the title: does the picture still say what
it's about? Then compare two seeds. If both could be anyone's poster, change the rule, not the colours.
