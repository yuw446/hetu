<!-- {"title":"What's sealed off","about":"What a card's page can't do, and what to do instead"} -->
A card's code may come from anyone, so its page is sealed. It runs in a frame of its own, apart from the desk, the apps and other cards.
It knows only what cords bring it and what it saved.

Don't trust a `message` event of the window: a web page in a Browser card on the same board can send one. What comes from the board
comes through `window.hetu`.

| It can't | Do this instead |
| --- | --- |
| Reach the network: `fetch` to any address, a WebSocket, a remote picture | `hetu.fetch` for a service in the artifact's `hosts`, with a key or without; `data:` or `blob:` addresses for pictures, sound and fonts |
| Use the camera or the screen | A Webcam or Screen card, plugged in |
| Hear the microphone, or any sound on the board | A `sound` port: Hetu carries the sound, and the code gets only how loud it is ([[Sound]]) |
| Read MIDI | A MIDI card, plugged into a `midi` inlet |
| Open windows, or show `alert`, `confirm` or `prompt` | Say it on the card, in `card-said`. Ask in a `card-ask` ([[Actions with a risk]]) |
| Read cookies, the desk's page or other cards | A cord from the card that has it |
| Start a worker or a frame inside | Do the work in the page, a little at a time |
| Have the keyboard before someone presses in it or comes to it with Tab. `focus()` does nothing until then, and a card that takes it another way again and again is stopped | Show where to press, and call `focus()` in that press. After a finger, only when the press was to write there: a tablet’s keyboard covers half the board |
| Send a form | Listen for `submit` and read the fields |

While someone types a key or a password in Hetu, custom cards are closed, and open again afterwards. So keep what matters with `hetu.save`.

It runs only while its board is open on a page, not on the server. For something that has to happen with the page closed, use a Timer with
a Semantic card.

## Code that never ends

A loop without an end stops every custom card on the page, and in some browsers the whole desk. After about 12 seconds the desk offers
to start them again. Break long work up with `await new Promise((r) => setTimeout(r))`.

## Browsers

Only Chrome and Edge on a computer, version 152 or later, can seal a card fully. Elsewhere the card first shows "Open it here", once for each
version of the code. The owner can also trust an agent for a while, and then what that agent writes opens without it. A card that came in someone else's board file runs only after its owner pressed "Let it run".

In a browser where the owner turned safe mode on, in Settings, every card waits for "Let it run". It asks again when its code changes, when
something new is plugged in, or when what it leads to grows.

A card with little room shows only the way to Access, the board's list of what its cards ask for and were allowed (the shield beside the
board's name). Anything allowed there can be taken back at any time: the card stops, and asks again. So a card must stand being closed
in the middle of its work, and a request to a site or with a key can be refused after it once worked.

These yeses are the owner's. An agent can't give them, and shouldn't look for a way round: say what's waiting, and why.
