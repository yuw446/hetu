// The README of a stack saved as a folder of code (as-code.js): how to run it, where things are, and what didn't go along.

/** One line of plain words. */
export const line = (v, most = 80) =>
  [...String(v ?? '').replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ')].slice(0, most).join('').trim();
/** Words in the README: nothing in them makes a link, a picture or a heading. */
const plain = (v) => line(v, 300).replace(/[\\`*_[\]<>#|!]/g, '\\$&');

/** g: all that the folder is made of. classes: its custom cards, by their artifact. */
export function readme(g, classes) {
  const list = (rows) => rows.map((r) => `- ${r}`).join('\n'),
    part = (head, rows, after = '') => (rows.length ? `\n## ${head}\n\n${list(rows)}\n${after}` : ''),
    given = [...classes.values()].filter((c) => c.a.given);
  return `# ${plain(g.name)}

A stack of cards from Hetu, translated to code. It runs by itself, without Hetu and without installing anything but Node.

\`\`\`
npm start    # then open http://localhost:4173
npm test     # the cords fit, and each card's code is as it was
\`\`\`

With \`npm start\` running, http://localhost:4173/check.html compares what the cards give here with what they gave last in Hetu.

## Where things are

- \`board.js\`: the stack. One object for each card, and one line for each cord.
- \`cards/\`: the custom cards. Each has its sockets in \`index.js\` and its code, unchanged, in \`card.html\`.
- \`saved.json\`: what the cards had saved, for a wide screen. \`inputs.json\`: what last came in from outside the stack. \`recorded.json\`: the texts the cards gave last.
- \`hetu.json\`: which card and version in Hetu each piece of code is.
- \`lib/\`: what makes cards and cords run.
${part('What didn’t go along', [
  ...g.stays.map((c) => `**${plain(c.name)}** (${plain(c.kind)}): ${plain(c.why)}`),
  ...g.goes
    .filter((c) => c.kept)
    .map((c) => `What **${plain(c.name)}** saved: it has ${plain(c.kept)} in it. The card starts as new.`),
  ...g.left.map(
    (c) =>
      `The cord from **${plain(c.from)}** to **${plain(c.to)}**${c.label ? ` (${plain(c.label)})` : ''}: ${plain(c.why)}`,
  ),
])}${part(
    'Open ends',
    g.openings.map(
      (o) =>
        `\`board.in.${o.key}\`, a ${o.is.type}: came from **${plain(o.name)}**. ${o.last === undefined ? 'Nothing comes in until you give it something.' : 'It starts with what came in last.'}`,
    ),
    '\nGive one something with `board.in.<name>.give(…)`.\n',
  )}${part(
    'Before you pass this on',
    given.map((c) => `**${plain(c.a.name)}** came from someone else’s board file. Ask whoever made it.`),
  )}
Keep any notice about a font or a license that’s in a card’s code.
`;
}
