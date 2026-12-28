// How many cords an inlet is for: 'many', where each one adds to what's there, 'one', where a new one takes the old one's place, or '' when nobody said.
// Hetu knows it of its own cards and of what its type settles. A custom card's text inlet holds several, but only its maker knows what several do there, so it says.
export const TAKES = ['one', 'many'];

const SAYS = ['text', 'image', 'trigger', 'touch', 'file'];
/** What a custom card's port may say of itself: 'one' or 'many' for an inlet of text, pictures, touch, triggers or files, else ''. */
export const saidTakes = (v, side, type) => (side === 'in' && TAKES.includes(v) && SAYS.includes(type) ? v : '');
/** What's wrong with what it says, for the agent that wrote it, or ''. */
export function takesTrouble(v, side, type) {
  if (v === undefined || saidTakes(v, side, type)) return '';
  if (side !== 'in') return 'takes is for inlets only. An outlet goes to as many cards as people like.';
  if (!SAYS.includes(type)) return `an inlet of ${type} can’t choose how many cords it takes. Leave takes out.`;
  return 'takes is "one" or "many".';
}

export function takesOf(port, pane) {
  if (port.single) return 'one';
  if (port.takes) return port.takes;
  return pane?.app === 'made' && port.type === 'text' ? '' : 'many';
}
/** The same, for what an agent reads of a card: left out where nobody said. */
export const takesFor = (port, pane) => {
  const takes = takesOf(port, pane);
  return takes ? { takes } : {};
};
/** The line people read about it, by the socket. */
export const takesSaid = (takes) =>
  ({ one: 'Takes one cord. A new one takes its place', many: 'Takes several. Each one adds to the others' })[takes] ||
  '';
