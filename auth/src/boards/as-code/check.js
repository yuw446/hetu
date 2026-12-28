/* Runs the stack in this browser and compares each text its custom cards give with the one they gave last on the board in Hetu. */
import { board } from './start.js';

const recorded = await (await fetch('recorded.json')).json(),
  rows = document.querySelector('tbody'),
  WAIT = 4000;
await new Promise((r) => {
  setTimeout(r, WAIT);
});
for (const [key, outs] of Object.entries(recorded))
  for (const [out, text] of Object.entries(outs)) {
    const card = board.named[key],
      now = card.out[out].last,
      says = card.problems.length
        ? `Broke: ${card.problems[0]}`
        : now === undefined
          ? 'Gave nothing yet'
          : now === text
            ? 'The same'
            : 'Different';
    const row = rows.insertRow();
    for (const t of [card.name, card.out[out].label || out, says]) row.insertCell().textContent = t;
  }
document.getElementById('says').textContent = rows.rows.length
  ? 'Different isn’t always wrong: a card that goes by chance, the time or its size gives something new each time.'
  : 'None of these cards gave a text on the board, so there’s nothing to compare.';
document.documentElement.dataset.check = 'done';
