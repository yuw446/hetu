<!-- {"title":"Fitting into Hetu","about":"What to use before you write a custom card, and which kind of thing to use for what"} -->
Hetu already has a place for most things. Use that place first, and write a custom card only for what's missing. A page of code that
holds everything itself works on the day it's made, but search can't find what's in it, no other card can use it, and it goes out of date.

## The ladder

Start at the top and stop at the first step that does the job.

1. **It's already there.** Look with `card_find`, which finds a card by what it does, `search` and `board_get`. Use it as it is, or set up differently. If an app holds it (an item, a task, a note, a thought, a herb), show it
   from there. Never copy it into a card.
2. **A built-in card does it.** [[Cards to plug into]] lists them. Rows that belong to no app go in a Records card.
3. **A few cards joined by cords do it.** For example, a Timer starts a Semantic card, and its answer goes into a note. Stack them if they should
   look like one.
4. **It's a real thing.** It's an item in Invento, and a card for its type shows it: a light bar, a tool, a material.
5. **Nothing above does it.** Write a custom card, for the missing part only, and say in one line why the steps before it didn't do.

When close cards exist, `artifact_make` makes nothing yet and shows them. Use one, or say what they don't do (`not_these`, `why_new`): that line goes in the new card's version history.

A page someone brings from Claude or ChatGPT skips the ladder. So does a card they ask for as code. See [[Bringing in artifacts]].

You can put a card for an item, a list of items, tasks, the garden’s thoughts or a real thing on a board, but only empty: the person chooses what it shows, on the card, and
plugs an item in. Say so, and build the rest around it. A file is added by the person alone. None of that is a reason to write a copy.

## Look at the cards that are there

A request comes to a board that already has a shape. `board_get` gives each card's kind, name and what it's for (`is_for`), and the cords. Read that first, then choose:

| The request | Do |
| --- | --- |
| Belongs to what one card does | Change that card. A small request stays small |
| Is a job of its own | A new card, joined by cords |
| Doesn't fit how the jobs are divided | Say so before you build, and suggest a new division |

Suggest a new division only when you can name the reason: one card does two jobs, two cards do the same one, or a card needs what's inside another. Show it short, as before and
after, with each card in a line, and wait for a yes, also when your changes go through without asking. Then the settings and cords go to the new cards. Take none of the old ones away until the new ones work, and say how
to get them back.

## A custom card that fits

- It does one thing. Two jobs are two cards and a cord.
- What it works on comes in by an inlet, and what it finds goes out by an outlet. See [[Ports and cords]].
- What it gives out is data, not a picture of it, and it keeps its pace when nobody looks at the card. See [[Data keeps its pace]].
- It keeps only its own settings. Things, tasks, texts and rows stay where they belong.
- It joins controls, it doesn't replace them. A number inlet holds one cord, so for a Slider and a MIDI card on one figure, write a small card with an inlet for
  each.
- No list, name or figure is typed into its code when it exists somewhere else.

## The same wish, two ways

| Wish | On its own | The Hetu way |
| --- | --- | --- |
| "Show what's left to build on the lamp" | A checklist card that keeps its own ticks. The to-do app, its reminders and search never see them | Tasks in the to-do app, in a list or with a tag for the lamp, and a Tasks card on the board |
| "Track what this project costs" | A dashboard with the figures typed into its code | A note with a table of costs, a small card that adds it up, and one that sets costs against income. The Usage card gives the AI's part by a cord |
| "A card for my light bar" | A page that draws a bar, with its name and length typed in | The bar is an item in Invento. The Light bar card shows it, asks for its length, and has sockets |
| "Put a hat on everyone in the video" | A page that opens the camera, finds faces, draws hats and records | Webcam, one custom card with video in and video out, then Capture. Nothing built in draws hats, so a custom card is right |

## Which one do I use?

| It is | Use |
| --- | --- |
| A thing you could hold or count | An item, in Invento |
| What kind of thing it is | The type of its card. A tag only helps to find it |
| Something to do | A task |
| Text you're working on, or a list or table of your own | A note |
| Something known or believed, to keep | A thought, in the garden |
| Rows with the same columns that no app holds | A Records card |
| Something that shows, changes or makes | A card |
| A subject or a job laid out to see at once | A board |
| Several cards that act as one | A stack |
| Data that has to get from one card to another, or start it | A cord |
| Two things that only have to do with each other | A shared tag, a title in double square brackets, or a box code |
| A figure that changes | A cord from where it comes from, never typed in |

[[Why Hetu is this way]] has the reasons, and what isn't settled.
