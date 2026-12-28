// Times in what's allowed: when a yes ends, and up to when it lets an agent read (src/agents/histories.js).

/** The time, with the day when that isn't today. at: by this computer's clock. */
export const endsAt = (at, now = Date.now()) =>
  new Date(at).toLocaleString([], {
    ...(new Date(at).toDateString() === new Date(now).toDateString() ? {} : { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });

/** What a yes for older content covers, in the same words wherever it's asked or listed. */
export const covers = (upTo) => `Up to ${endsAt(upTo)}. For newer ones it asks again.`;
