// The time of a version, in words.
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** When it was, as short as it can be: the time alone today. */
export const when = (ms, now = Date.now()) => {
  const d = new Date(ms),
    t = new Date(now),
    y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return clock(ms);
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${clock(ms)}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === t.getFullYear() ? {} : { year: 'numeric' }) })}, ${clock(ms)}`;
};
