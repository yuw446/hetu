// The words and figures of the notice on a heavy board (boardload.js).
export const percent = (work) => `${Math.round(work / 10)}%`;
export const megabytes = (n) => (n >= 999.5e6 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
const list = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
/** The notice's words: [what, what to do]. tip: with how to make it lighter by hand. cards: [{ name, work, canvases }], the ones that take the most first. behind: boards in the background take part in it. */
export function noticeOf(why, { fps, work, memory }, cards, behind = false, tip = true) {
  const these = behind ? 'This board and what runs in the background' : 'This board';
  if (why === 'memory') {
    const most = cards
      .filter((c) => c.canvases >= 50e6)
      .toSorted((a, b) => b.canvases - a.canvases)
      .slice(0, 2)
      .map((c) => `${c.name} (${megabytes(c.canvases)})`);
    return [
      `${these} ${behind ? 'hold' : 'holds'} at least ${megabytes(memory)} of memory here.`,
      `${most.length ? `Most of what can be told apart: ${list(most)}. ` : ''}${behind ? 'Closing cards or stopping boards' : 'Closing cards'} you don’t need frees it.`,
    ];
  }
  if (why === 'slow')
    return [
      `This board draws only ${Math.round(fps)} times a second here.`,
      'Its cards’ code doesn’t explain that. It may be the graphics card or another program, which Hetu can’t see.',
    ];
  const most = cards
    .filter((c) => c.work >= 50)
    .slice(0, 3)
    .map((c) => `${c.name} (${percent(c.work)})`);
  return [
    `${behind ? `${these} take` : 'This board’s code takes'} ${percent(work)} of a processor core here.`,
    `${most.length ? `Most: ${list(most)}. ` : ''}${tip ? 'A card collapsed to its bar, or out of view, stops drawing, unless another card needs its picture or you keep it running.' : ''}`.trim(),
  ];
}
