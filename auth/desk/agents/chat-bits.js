// Two small parts of a card's chat (talks.js): how a time is written, and a button that asks once more.

/** The time of a message: with its day when that isn't today, and its year when that isn't this one. */
export const when = (at, now = Date.now()) => {
  const d = new Date(at),
    time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString()
    ? time
    : `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
};

/** A button that asks once more: the first press says so in said. */
export function askTwice(iconButton, name, warn, said, does) {
  let sure = 0;
  const b = iconButton('trash', name, async () => {
    if (!sure) {
      b.classList.add('held');
      said(warn);
      sure = setTimeout(() => {
        sure = 0;
        b.classList.remove('held');
        said('');
      }, 5000);
      return;
    }
    clearTimeout(sure);
    said(await does(), true);
  });
  return b;
}
