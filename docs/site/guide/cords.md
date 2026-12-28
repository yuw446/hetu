# Cords

A cord carries what one card makes to another card. That's how small cards become something larger.

![A webcam connected to a kaleidoscope, with a slider that sets it](../images/cords-light.webp)

## Connect two cards

Drag from a socket on one card to a socket on another. Outputs are at the bottom of a card, and inputs at the top. While you drag, the sockets that fit light up.

You can also press a socket and choose from a list, which is easier on a small screen.

> **Let an agent do it.** With [Claude connected](agents.md), say what should go where, and it adds the sockets a card is missing and connects the cords. For example: *Give the timer card an output for the minutes left, and connect it to the chart.* It can change cards made by you or an agent. Hetu's own cards keep the sockets they have.

## Disconnect

Press the cord, then press `Delete`. Undo brings it back.

## What goes along a cord

A cord connects two sockets of the same type.

| Type | Carries | For example |
| --- | --- | --- |
| Text | Words, tables and answers | A note into a Semantic card |
| Number | A value that can change all the time, 0 to 1 unless you set it otherwise | A Slider into a filter |
| Trigger | A single "now" | A Button that starts a chain |
| Picture | A still picture | Capture into a Picture card |
| Video | Live video | A Webcam into a filter |
| Sound | Live sound | An Oscillator into Volume |

Cords for things that stream are drawn as a double line, and the rest as a single one. The whole list for people who write cards is in [Ports and cords](../../../auth/desk/docs/ports.md).

## Set a control inside a card

A cord can also go to one slider, button or list inside a card. Drag the cord over the card, and the controls it fits light up. While a cord sets a control, your hand can't, and the control shows it.

## Good to know

- **Follow one cord:** press it to see only that cord and its two cards. Press `F` over a card to see what it's connected to.
- **Add a card in the middle:** right-click a cord and choose **Add a card in between…**
- **Hide a long cord:** make it wireless in the same menu. It still carries everything.
