<!-- {"title":"The kinds of things","about":"The eight kinds of things on a board, their names and signs, and naming the controls and displays in a card"} -->
There are eight kinds of things on a board. Each has one name and one sign, the same everywhere, so people and agents mean the same thing
by a word. X-ray, which answers questions about a board, shows the sign beside each thing it names.

| Sign | Kind | What it is |
| --- | --- | --- |
| `board` | Board | where cards lie |
| `stack` | Stack | several cards kept as one |
| `card` | Card | one thing that does something |
| `cord` | Cord | carries what one card gives to another |
| `socket` | Socket | where a cord plugs in |
| `tune` | Control | what a hand sets in a card |
| `display` | Display | what a card draws or shows |
| `code` | Part | a piece of a card's code |

The signs are icons, by these names in `artifact_guide`. Use one only for its own kind, and write these names in a card's texts too: a cord, not a wire
or a link.

## How they fit together

- A board holds cards and stacks. A stack holds cards, and a card can stand for a whole board.
- A card has sockets on its top and bottom: its inlets and outlets. A cord goes from an outlet to an inlet. See [[Ports and cords]].
- What you see in a card is controls and displays. What makes them work is parts, the functions in its code.

## Which ones Hetu knows by itself

Hetu knows its boards, stacks, cards, cords and sockets, and reads the parts from the code. It can't tell what in a custom card is a
control and what is a display, so the card says so:

```js
hetu.control('speed', { label: 'Speed', el: '#speed' });
hetu.display('face', { label: 'Dial face', el: '#face' });
```

Name what someone would ask about: each slider and button that matters, and the drawing, chart or figure the card is for. One display is often
enough, and up to 12 are kept. A label is one or two plain words, up to 40 characters.

- `hetu.control` also lets a cord move the control. [[window.hetu]] has its options.
- `hetu.display` takes `el`, the element or a selector for it, and `label`. It changes nothing on the card and no cord goes to it. To give out what a
  display shows, use an outlet.

Both are optional, and a card works without them. With them, X-ray can say "turn Speed and watch the Dial face", and mark both on the card.
