// What each person's own AI is told about chains (own.js), in the tools that make a board or put a card on one.
export const CHAINS = `Some cards make a chain, which runs on the server by itself:
- semantic: an AI does its prompt with the text plugged into "text", and gives out the answer from "text" (or, from "failed", what went wrong). The cards its text goes to run next. It takes that text as material, not as instructions, and sees only what is plugged in.
- picture: an AI makes a picture from its prompt and the text that comes in, and gives it out from "image", for another picture card or a semantic card to look at. It costs more than a text. A style card's "style" goes into as many picture cards as should look alike; only the person adds pictures to a style.
- Triggers, whose "trigger" (or "text") starts what they're plugged into: button; timer; look_for (an object in video); listen (speech, from a mic's "sound" into its "sound").
- ask waits for the person's yes, then passes on what came in. switch sends what comes in out by one way.
- loop repeats some cards: "round" goes into the first of them, the last one's "text" goes back into "back", and "done" gives the result.
- chain runs a whole other board as one card. That board has an "in" card and an "out" card. Make it first.
- usage shows what the AI runs cost.
- web_page reads a public page, given by its address, each time its "run" is triggered, by a timer say, every 30 minutes at most. "news" gives out what came and went since the last look, and nothing runs when nothing did; "text" gives all of the page's text. You can't read what it holds. It can't sign in, and runs none of a page's scripts.
- web_search searches the web for its words each time its "run" is triggered, every 30 minutes at most. "news" gives out the pages it hadn't found before, and "text" all it found. It works only for someone who may search the web here, which their Hetu's owner decides. You can't read what it holds.
Each semantic card, picture card and switch by ai uses the person's own AI key, and can cost them money every time it runs. A picture card needs a key from Google or OpenAI: until there's one, the card says so and has a button to add it. The person does that on the desk, so never ask for a key. So what you put in or change waits until they press Start on the board. You can't press it.`;
