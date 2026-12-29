// When a routine runs (routines.js): every day, on weekdays, on one day of the week or on the first of the month, at a time of day where its owner is.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** How often, by the names the desk has words for (desk/agents/routines.js). */
export const OFTEN = ['day', 'weekdays', ...DAYS.slice(1), 'sun', 'month'];
/** One that has no time and runs only when it's pressed, and when that's due by the clock: never. */
export const PRESS = 'press',
  NEVER = 8.64e15;
const LONGEST = 40; // days: a month, and a few

export const isTime = (x) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
export function isZone(x) {
  try {
    return typeof x === 'string' && x.length > 0 && x.length <= 60 && !!new Intl.DateTimeFormat('en', { timeZone: x });
  } catch {
    return false;
  }
}

/** The clock on the wall there at a moment, as if it were UTC. */
function wall(ms, tz) {
  const at = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(ms)
      .map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second);
}
/** The moment the clock there says this, given as if it were UTC. The first of two when it's put back, and an hour on when that hour is skipped. */
function moment(said, tz) {
  const at = [-24, 24].map((h) => {
    const near = said + h * 3600_000;
    return said - (wall(near, tz) - near);
  });
  return at.filter((ms) => wall(ms, tz) === said).sort((a, b) => a - b)[0] ?? Math.max(...at);
}

/** The next time after a moment. Always a later one, so one that's due begins once, whatever the clock does. */
export function nextAt({ often, time, tz }, after) {
  if (often === PRESS) return NEVER;
  const [h, m] = time.split(':').map(Number),
    today = new Date(wall(after, tz));
  for (let d = 0; d <= LONGEST; d++) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + d, h, m)),
      week = day.getUTCDay();
    const fits =
      often === 'day' ||
      (often === 'weekdays' && week > 0 && week < 6) ||
      (often === 'month' && day.getUTCDate() === 1) ||
      often === DAYS[week];
    if (!fits) continue;
    const at = moment(day.getTime(), tz);
    if (at > after) return at;
  }
  throw new Error('no such time'); // only for an often that isn't in OFTEN
}
