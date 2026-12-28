What the quick search uses to find a card by what's meant (`../meaning.js`), in the browser: 43,586 pieces of English and Chinese
words, and 256 numbers for each. Made by `../../libs/meaning/build.mjs` from potion-multilingual-128M, and kept and sent gzipped.

| File | What's in it |
|---|---|
| `words.txt.gz` | A piece on each line, then how likely it is. `▁` begins a word |
| `table.bin.gz` | A float for each piece, how large its numbers are, then the numbers, 4 bits each |

The table: MinishLab, https://huggingface.co/minishlab/potion-multilingual-128M (MIT), itself made from BAAI's bge-m3 (MIT). The
list of English pieces that chose the rows: https://huggingface.co/minishlab/potion-base-8M (MIT). See `LICENSE`.

When a file changes, change `MEANING` in `../../src/system/desk-files.js` and its address in `../desk.js`, so browsers fetch it again.
