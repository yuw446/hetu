# Work with Claude on a board

Hetu is also an MCP server. Connect Claude, and it can read your boards, add and connect cards, write new ones and test them, while you watch.

> **Hetu works on top of your code agent.** It doesn't replace Claude Code. The agent keeps its own tools, models and permissions, and Hetu gives it boards to build on, where you can see, change and approve its work.

## Connect it

**Claude Code**, with [Hetu at home](../../../selfhost/README.md#at-home):

```bash
claude mcp add --transport http hetu http://localhost:8800/mcp
```

Then type `/mcp` in Claude Code, choose **hetu** and sign in.

**Claude in the browser and on your phone** needs a [Hetu on a server](../../../selfhost/README.md#on-a-server). In Claude, open Settings, **Connectors**, add a custom connector, and give it your address with `/mcp` at the end, like `https://hetu.example.com/mcp`.

Hetu's sign-in accepts only Claude for now, so ChatGPT, Gemini and other apps can't connect yet. They can still answer Semantic cards.

## Ask for something

> Look at my board "Kitchen". Add a card that shows how many days each thing keeps, and connect it to the list.

> Split this card into one card for each step. Give each the inputs and outputs it needs, and connect them.

> Make a card that draws a slow tide from a number, and test it before you show me.

Agents get the same instructions you can read here, under *Build cards*. So a card an agent makes looks and behaves like the others.

## See how it all connects

Three ways to understand what you have, from the whole to one line of code:

| | What it shows | Who uses it |
| --- | --- | --- |
| **The knowledge graph** | Your notes, boards, cards and tags, and the links between them: which card feeds which, what's on a board, which note names another | Agents, with `search`, `get_node` and `find_path` |
| **[X-ray](#x-ray)** | How the open board works. Point at a card, ask, and the answer lights up the cards and cords it names. It needs an AI | You |
| **Look inside** | The code of one card: its functions, then the steps in each | You, from X-ray with **Open it up** |

The links have names, such as *feeds* or *is on*, and come from what you connected. A link that Hetu guessed from a name in a text is marked as inferred.

### X-ray

1. Press **X-ray** in the board's bar, beside Play mode.
2. Point at a card or a cord, or leave it at the whole board.
3. Ask, for example: *What happens when I press this button?* The answer numbers the cards and cords it names, and lights them up.

It only reads and explains, and changes nothing. The talk is gone when you leave X-ray. Each question is a run of the AI your board uses.

## Stay in charge

- **You see it work.** While an agent is on a board, its circle is at the top right. Press it to see what it does, or to pause it.
- **Risky steps need your approval.** Starting an AI, sending something out or deleting asks you first.
- **Its cards are sealed off.** A custom card can't read the rest of Hetu, and it asks before it reaches a website.
- **You can go back.** What an agent changes is a version of its own, so you can restore what was there before.

A **Connected AIs** card shows every call as it happens. To end a connection, open your account page, at `/account`.
