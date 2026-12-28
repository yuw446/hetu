<!-- {"title":"Looks","about":"Hetu in other colours, sizes and parts, offered by a card"} -->
A look is Hetu with other colours, sizes and parts. A custom card offers one with `hetu.look`, and Hetu draws the row for it under the card:
**Use in all of Hetu**. Only a person can press that, never an agent and never the code. It's their own desk and the cards on their
boards. Other people keep theirs.

## hetu.look(look)

`{ all, light, dark, parts }`, each optional, with only what's different. Call it again when something changes, or with `null` for nothing.

- `light` and `dark` have colours as `#rrggbb`: `--surface`, `--bg`, `--well`, `--fg`, `--dim`, `--rule`, `--accent`, `--theme`, `--axis-x`, `--axis-y`, `--axis-z`.
  The red of a problem stays Hetu's.
- `all` has sizes: `--t-0`, `--t--1`, `--t-1`, `--s-1` to `--s-4`, `--radius`, `--target`, `--button`, `--button-side` and `--tick` in rem or px, and `--fade` in ms.
- `parts` has settings for one part by its name. Each is a number: px, a percentage, or a choice.

| Part | Settings |
| --- | --- |
| `text-box` | `edge` (0 all round, 1 below, 2 none), `line`, `fill` (0 field, 1 tinted, 2 clear), `corners`, `height`, `sides`, `words`, `focus` (0 to 2) |
| `chart` | `kind` (0 line, 1 curve, 2 bars), `line`, `fill` (%), `dots` (0 as the card asks, 1 all, 2 none), `dot`, `wide` (a bar's, %), `grid` (lines across) |
| `button` | `edge` (0 or 1 for none), `fill` (0 clear, 1 tinted), `corners`, `height`, `sides`, `words`, `weight` (1 is bold) |
| `notes` | Notes of music: `corners`, `height`, `gap`, `drawn` (1 for outlines), `colour` (1 for one colour), `waiting` (how strong one shows that isn't sounding, %) |

`button/main`, `button/quiet` and `text-box/quiet` are kinds of those, with their own settings on top.

```js
hetu.look({ light: { '--accent': '#a8398f' }, all: { '--radius': '16px' }, parts: { chart: { kind: 1, fill: 25 } } });
```

What isn't in these lists is left out, and a number too small or too large is moved to the nearest that's allowed. Hetu makes a colour stronger where words would be hard to read.

## A name of your own

A part you made can have a name, so a look can change it: `<div data-part="my-dial">`, and `parts: { 'my-dial': { corners: 4 } }`. Small letters, digits and
hyphens, up to 32. It takes `edge`, `line`, `fill`, `corners`, `height`, `sides`, `words` and `weight`. `my-dial/small` is one kind of it.
Only cards whose code has that name are told of it.

## Good to know

- Nothing on your card has to change to follow a look: use the kit's parts and `var(--…)`. Colours your card sets itself stay.
- What's used is a copy of how it was at the press. Later changes wait for another press.
- The code can't tell whether its look is in use.
- Windows and questions where Hetu asks for a yes keep Hetu's own look, and so do safe mode and a card's test.
- A card that rows, items or feedback reach can't put a look to use.
