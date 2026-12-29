/** A day in words, with its year when it isn't this one: "Dec 3". */
export const dayOf = (ms) => {
  const d = new Date(ms);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
};
/** The time of a moment, with its day when it isn't today: "Dec 3, 4:05 PM". */
export const when = (ms) => {
  const d = new Date(ms);
  return `${d.toDateString() === new Date().toDateString() ? '' : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, `}${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};
