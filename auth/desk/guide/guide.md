# How a Hetu card looks

The design guide of 洛书 (Luoshu). The page `luoshu` in `desk_docs` lists its other parts.

For every card, Hetu's own and agents'. The styles named here are in every card already
(`card.css`), so write only what is this card's own.

## The rules

1. **What you look at comes first.** The picture, answer or figure gets the room. Controls take one slim bar under it.
2. **Use the width, and fill it.** Two things go side by side, from 480px wide, only when each fills its half,
   like a prompt and its answer. In your own `@container card` that's `min-width: 460px`, since the border isn't
   counted. A figure or one short line never gets a half to itself.
3. **Buttons are icons**, each with a name in `aria-label`, shown when you point at it. Use words only where an icon
   would be a guess, or where rule 15 asks for them.
4. **One main button at most**, `card-go`, the first button in the bar's code, which puts it at the right end: the thing
   the card is for.
5. **Hide what rarely changes** behind the `tune` icon, or a long text behind a tab on the left.
6. **Say little, and only words for people** ("1 game", "2 games"). No heading that repeats the card's name (its title bar shows it), no instructions (they go in
   `howto`). When it shows one thing out of many, like a herb, it takes that name: `hetu.name(text)`. An explanation or small print goes behind the `info` icon, in the same row as the button it's about.
   Text that comes in may be Markdown: use its marks (`##` starts a part, whose name is a heading), and don't show them.
7. **Draw every state:** empty, off, working, done and gone wrong. A card is never blank.
8. **Every press answers at once, and every failure speaks.** Set `aria-busy="true"` on a button the moment it's pressed,
   until it's done: it stays held, with a line on it. When it fails, say what went wrong and what to do, in `card-said bad`.
   A press that can't do anything yet says why: a card that's off, or waiting for something, never just stays as it was.
   Catch the errors you can foresee.
9. **Use the colours and sizes below**, never your own, except inside a drawing. `--accent` marks what's live or on, not
   decoration. No gradients, shadows, emoji, or boxes inside the box: the card is the box.
10. **What comes or goes fades**, in and out, and nothing jumps while it does. Toggle `hidden` on the parts below; no
   other movement for show. The desk itself also grows and shrinks things in "Dynamic"; whatever is added there needs a fade for "Less Motion" (`calm()` in `desk.js`). People who ask for less motion get none. In a
   `card-look`, text replaced all at once (`textContent`, `replaceChildren`) fades over by itself.
11. **Fit from 240px wide**, in light and dark. Ask the card's width with `@container card`, never `@media`.
12. **Data flows in.** A card that shows how something is gets it from its source, down a cord or with `hetu.fetch`, and is never filled
   in by hand. What it works out goes on by an outlet, as data, not a picture of it. Out of view the card may stop drawing, but
   its data keeps its full pace: what moves by itself is worked out and sent in a `<script type="hetu/data">`, and drawn with `hetu.draw`. The page `pace` in
   `desk_docs` shows how.
13. **Everything keeps its place.** A new answer, longer text or one more row never moves what's around it. Charts, figures
   and buttons hold on to the bottom, and the text or list above them takes the room that's left and scrolls. Keep room for
   what comes later: disable a button instead of taking it away, and let a long line be cut. Figures that change have digits
   of one width: `card-big`, `card-figure` and `card-said` do, and elsewhere it's `font-variant-numeric: tabular-nums`.
   Where Hetu would move something only to look tidier, it asks "Stable layout" in Settings first (`stable()` in
   `desk.js`): on, things keep their places, even with gaps.
14. **A card is quick.** It draws only on a change, and not its own face while nobody sees it (`hetu.seen`). See the page `quick`.
15. **A risk shows before the press.** Sort all a card does (page `risks` in `desk_docs` has every kind):
   - **Comes back** (clear, reset, start over): do it at once, with `undo` beside it. Make what you can this kind.
   - **Lost for good** (delete, reset what can't be kept): `card-risk`, and it asks first, in a `card-ask`: "Delete all 12 entries?"
   - **Reaches out** (costs money, sends, shares, opens a lock, runs a program): words without `icon`, with how much or to whom. It asks too, unless that's all in sight.
   A trigger never gets past the question.

## Putting it together

Before you write any code, say in one line what the card is for and what the eye should land on. Then choose the shape, and
start from that example:

- **A text and one answer** (count, check, translate a line): the text gets all the room, the answer sits right under it.
- **A few things to fill in, and what comes of them** (convert, split, calculate): short fields across the top, the answer
  big in the middle of what's left, its explanation directly under it.
- **A list** (tick off, pick, look up): a field to add or search on top, rows across the whole width, the sum in the bar.
- **A picture or chart**: to the card's edges, its key figures in the bar. Every line across a chart says what it stands for. Posters: page `posters`.
- **Something picked out of many, and read** (a list and its detail, a prompt and its answer): side by side with `wide`, under each other
  when narrow, each still with its name.

Then hold it to these:

- **One thing is biggest.** If two compete, make one of them small and dim.
- **What belongs together touches.** A figure, its unit and its small facts are one group, on one line or one under the
  other, never in two corners. 8px inside a group, 16px between groups.
- **No empty half.** If a column holds less than half its height, it isn't a column: put it in the bar or under the rest.
- **One left edge, one right edge.** Fields, text and rows start and end on the same two lines.
- **One bar, at the bottom, last in `card-root`.** No second row of buttons, no line drawn around groups.
- **A label earns its place.** Several fields need names, and so does a setting. One field alone has a placeholder and an `aria-label`, not a word
  like "Text" over it.
- **An icon means one thing.** `close` shuts something, `clear` empties it, `trash` deletes it, `undo` takes a step back, `replay` starts over, `pause` waits, `link` is an address, `clip` a file.
- **As big as what's in it.** Pick the width and height so it looks full with the usual in it, no empty band above the bar, and let the text or
  picture take what's added. A drawing gets a `min-height` at which it can be read: Hetu gives a new card the room that what's in it needs.

| Instead of | Do this |
| --- | --- |
| A text on the left, "44" alone on the right, "220 characters" in the corner under it | The text across the card, "**44** words 220 characters" under its left edge, the buttons at the right |
| Three fields in a tall stack, and the answer out of sight below | The fields next to each other (`card-fields`), the answer under them |
| A chart and a row of figures right under a text, going down as the text grows | The chart and the figures at the bottom, the text above them scrolling |

## What it's built from

The parts, icons, colours and sizes are in `parts.md` (`parts` in the answer to `artifact_guide`). Use one
wherever it fits. What none covers, like a drawing, is yours to make.

In the code: first what it does and its ports, then settings, each number named (page `code`).

## The design pass, before you say it's done

Test it with `artifact_test` before you save the code: put in values whose right answer you know and press everything.
Then an empty and an odd value.

Then a design pass, for every change that shows. Look at pictures of it, filled: 240 wide, as it starts, and
720 wide. With none, picture each from your code. Redo what fails, and **look again: two rounds at
least**, before the owner sees it.

1. **Clear:** cover the title. In a second, what is it for, and what's the biggest thing on it?
2. **Light:** can a word, line, box or button go? Is anything heavier than its job?
3. **Room:** is a half empty, a corner crowded, or something far from what it belongs with?
4. **Lined up:** left and right edges, icons with their text, words mid-button, one bar.
5. **Whole:** nothing cut off, overlapping or scrolling sideways; light and dark; empty, full of text, and failed. Can a
   finger hit it?
6. **Calm:** nothing moves when a text grows or an answer comes, and what comes or goes fades.
7. **Answers:** each press shows, and each risk shows before it. Tab through it: every control has a name and shows where you are.
8. **Hetu's own:** beside other cards, does it look like one of them?

If the answer has `look`, fix that too. Say what you tried and what you couldn't.
