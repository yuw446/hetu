# Let AI do a step

A **Semantic** card reads what's connected to it, follows your prompt, and passes its answer on. Connect several, and each does one step.

![A list of what's in the kitchen goes to a card that suggests a dinner, and on to one that writes an invitation](../images/chain-light.webp)

Everything else in Hetu works without AI, so you can skip this page.

## Choose who answers

| Way | What you need | What it costs |
| --- | --- | --- |
| **An API key** | A key from Anthropic, OpenAI, Google or a router such as OpenRouter | What that company charges for each run |
| **A model on your computer** | The Hetu client, and an app such as Ollama | Nothing for each run |

### Add an API key

1. Open the Hetu menu at the top left, then **API keys**.
2. Paste the key and save it.

Hetu keeps the key encrypted on your server. Boards, versions and files you export never contain it.

### Use a model on your computer

This needs a Hetu on a server, or at home on the same computer.

1. Open Settings, **Computers**, and press **Add a computer**.
2. Follow the steps there. They install the client and connect it.
3. On the Semantic card, press the name of the AI and choose your computer.

> **Pictures and video** work in the same way: a **Picture** card uses a key or an app on your computer, and a **Video** card uses a Google key.

## Your first run

1. Add a **Note** and write a few things you have in the kitchen.
2. Add a **Semantic** card, and connect the note to its **Text** input.
3. Write the prompt: *Suggest a dinner from this. Three short steps.*
4. Press **Run**.

Change the note and run it again. The card keeps its past runs, so you can compare them.

## Build a chain

Connect the answer of one Semantic card to the next. When the first is done, the next one runs by itself.

- **Start it** with a **Button**, or with a **Timer** that runs every so many minutes or once a day.
- **Check before it goes on** with **Ask me first**. The answer waits there until you say yes.
- **Take one of several ways** with a **Switch**.
- **Repeat** with a **Loop**. It tells you first how many AI runs it can take.

## Keep the cost in hand

- A new Hetu allows 100 AI runs in 24 hours. On a server you can change that with `AI_RUNS_PER_DAY`.
- A **Usage** card shows the tokens and the cost.
- Closing the page doesn't stop a Timer. Turn it off on the card.
