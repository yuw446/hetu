<!-- {"title":"Code in a field","about":"Colouring code or a script that people write in a textarea: comments, quoted text, numbers and calls"} -->
When people write code, a script or JSON in a card, call `hetu.code` on its `<textarea>`. Comments go quiet, and calls, numbers and quoted text get a colour each.

```html {"name":"Shape text","about":"A short script to write, with colours","outlets":[{"name":"script","type":"text","label":"Script","about":"What's written"}],"width":384,"height":264}
<main class="card-root">
  <div class="card-look text">
    <textarea class="card-fill-in" id="script" aria-label="Script" spellcheck="false" autocapitalize="off"></textarea>
  </div>
</main>

<script>
  const field = document.getElementById('script');
  hetu.code(field, { comment: '#' });
  const give = () => hetu.send('script', field.value);
  field.addEventListener('input', () => { give(); hetu.save(field.value); });
  hetu.ready.then((kept) => { field.value = kept ?? '# A plate\nwide = 40\nplate = box(wide, 20, 4)'; give(); });
</script>
```

It stays an ordinary field: read and set `value`, listen for `input`, and undo, the keys and choosing words work as before. Call it once.

| Option | What it is |
| --- | --- |
| `comment` | What starts a comment that goes to the end of the line, like `'#'` or `'--'`, or a list of them. `'//'` when left out, and then `/* … */` is a comment too |
| `words` | The language's own words, like `['if', 'for', 'return']`. They get a colour of their own |

- It knows no language, only what most have in common, and it doesn't check anything. Say what's wrong yourself, in a `card-said bad`.
- The letters become the small ones for code, all as wide as each other. The colours are Hetu's, light and dark, so set none.
- Don't use it for words that people write to each other or to an AI: a prompt isn't code.
- Over 40,000 characters, and in older browsers, the text is plain and works the same.
- It needs `hetu.code` written out in the card's code, and a card written for Hetu, not a page brought from elsewhere.
