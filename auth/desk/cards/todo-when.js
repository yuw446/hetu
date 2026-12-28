// The same file as shared/when.js in its own repository, the to-do app: change it there first, then copy it here. Below this line nothing differs.
// Dates, repeats and quick add, shared by the page and the server (plain ES module, no dependencies).
// A due date is a wall-clock date in Fran's time zone, written 'YYYY-MM-DD', with an optional time 'HH:MM'.
// All date maths here runs on those strings through UTC, so a device's own zone never shifts a date.

const DAY = 864e5;
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WD_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const pad = (n) => String(n).padStart(2, '0');
const toUtc = (d) => {
  const [y, m, x] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, x);
};
const fromUtc = (ms) => {
  const t = new Date(ms);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtc(toUtc(s)) === s;
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const addDays = (d, n) => fromUtc(toUtc(d) + n * DAY);
export const weekday = (d) => new Date(toUtc(d)).getUTCDay();
/** Monday of the week after the one `d` is in (from a Monday, the Monday after). */
export const nextWeek = (d) => addDays(d, 7 - ((weekday(d) + 6) % 7));
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY);
const monthLen = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m is 0-based

/** The date `n` months after `d`, on day `day` (or d's own day), kept inside short months (Jan 31 + 1 month = Feb 28). */
export function addMonths(d, n, day) {
  const [y, m, x] = d.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12),
    nm = total % 12;
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(day || x, monthLen(ny, nm)))}`;
}

/** Today's date in a time zone ('America/New_York'), as 'YYYY-MM-DD'. */
export function todayIn(tz, now = Date.now()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(now))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** How far a zone is ahead of UTC at a moment, in ms. */
function offsetAt(ms, tz) {
  const p = Object.fromEntries(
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
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

/** The moment a wall-clock date and time happen in a zone (ms since 1970). */
export function zonedMs(date, time, tz) {
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const guess = toUtc(date) + (h * 60 + mi) * 60000;
  const t = guess - offsetAt(guess, tz);
  const again = guess - offsetAt(t, tz);
  if (again === t) return t;
  // Across a clock change: the answer that reads back as the asked time, or in the spring gap (02:30 doesn't
  // exist) the later one, as clocks do.
  for (const c of [again, t]) if (c + offsetAt(c, tz) === guess) return c;
  return Math.max(t, again);
}

// ---------- repeats ----------
// A repeat rule: { every: n, unit: 'day'|'week'|'month'|'year', days?: [0-6] (weeks), day?: 1-31 (months) }.

/** The next date on a rule strictly after `after`, counting from `from` (the task's due date). */
export function nextOn(rule, from, after) {
  if (!rule || !isDate(from)) return null;
  const every = Math.max(1, Math.min(999, Number(rule.every) || 1));
  if (rule.unit === 'day') {
    const gap = daysBetween(from, after);
    const steps = gap < 0 ? 1 : Math.floor(gap / every) + 1;
    return addDays(from, steps * every);
  }
  if (rule.unit === 'week') {
    const days = (rule.days && rule.days.length ? rule.days : [weekday(from)]).slice().sort();
    // Weeks counted from the Sunday of the start week, so "every 2 weeks on Mon, Thu" keeps its rhythm.
    const week0 = addDays(from, -weekday(from));
    let d = addDays(after, 1);
    if (daysBetween(d, from) > 0) d = from; // never before the start
    for (let i = 0; i < 7 * every * 2 + 7; i++, d = addDays(d, 1)) {
      const wk = Math.floor(daysBetween(week0, d) / 7);
      if (wk % every === 0 && days.includes(weekday(d)) && daysBetween(from, d) >= 0 && daysBetween(after, d) > 0)
        return d;
    }
    return null;
  }
  if (rule.unit === 'month' || rule.unit === 'year') {
    const step = rule.unit === 'year' ? every * 12 : every;
    const day = rule.day || Number(from.slice(8));
    for (let k = 1; k < 5000; k++) {
      const d = addMonths(from, k * step, day);
      if (daysBetween(after, d) > 0) return d;
    }
  }
  return null;
}

/** Where a repeating task goes when it's done: the first date on its rule after both its due date and today. */
export function nextDue(due, rule, today) {
  if (!due || !rule) return null;
  const after = daysBetween(due.date, today) > 0 ? today : due.date;
  const date = nextOn(rule, due.date, after);
  return date ? { date, time: due.time || null } : null;
}

/** The first date on a rule from today on (today counts), for a new repeating task with no date of its own. */
export function firstOn(rule, today) {
  if (rule.unit === 'week' && rule.days && rule.days.length) return firstWeekly(rule, today);
  if (rule.unit === 'month' && rule.day) {
    const d = addMonths(today, 0, rule.day);
    return daysBetween(today, d) >= 0 ? d : addMonths(today, 1, rule.day);
  }
  return today;
}
function firstWeekly(rule, today) {
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i);
    if (rule.days.includes(weekday(d))) return d;
  }
  return today;
}

/** A rule in words: "every day", "every 2 weeks on Mon, Thu", "every month on the 1st". */
export function repeatText(rule) {
  if (!rule) return '';
  const n = Number(rule.every) || 1;
  const unit = n === 1 ? rule.unit : `${n} ${rule.unit}s`;
  if (rule.unit === 'week' && rule.days && rule.days.length) {
    const d = rule.days.slice().sort().join(',');
    if (n === 1 && d === '1,2,3,4,5') return 'every weekday';
    if (n === 1 && d === '0,6') return 'every weekend';
    const names = rule.days
      .slice()
      .sort()
      .map((x) => WD_NAMES[x].slice(0, 3))
      .join(', ');
    return n === 1 ? `every ${names}` : `every ${unit} on ${names}`;
  }
  if (rule.unit === 'month' && rule.day) return `every ${unit} on the ${ordinal(rule.day)}`;
  return `every ${unit}`;
}
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

/** A rule from words, or null: "daily", "every 3 days", "every weekday", "every mon and thu", "every month on the 15th". */
export function parseRepeat(text) {
  const s = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  if (!s) return null;
  const simple = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year' };
  if (simple[s]) return { every: 1, unit: simple[s] };
  let m = /^every (other |(\d+) )?(day|week|month|year)s?(?: on (?:the )?(\d{1,2})(?:st|nd|rd|th)?)?$/.exec(s);
  if (m) {
    const r = { every: m[1] === 'other ' ? 2 : Number(m[2] || 1), unit: m[3] };
    if (m[4] && r.unit === 'month') {
      const d = Number(m[4]);
      if (d < 1 || d > 31) return null;
      r.day = d;
    }
    return r;
  }
  if (s === 'every weekday') return { every: 1, unit: 'week', days: [1, 2, 3, 4, 5] };
  if (s === 'every weekend') return { every: 1, unit: 'week', days: [0, 6] };
  m = /^every (?:(other |\d+ )weeks? on )?(.+)$/.exec(s);
  if (m) {
    const parts = m[2].split(/\s*(?:,|\band\b|&)\s*/).filter(Boolean);
    const days = parts.map(dayIndex);
    if (days.length && days.every((d) => d >= 0)) {
      const every = !m[1] ? 1 : m[1] === 'other ' ? 2 : Number(m[1]);
      return { every, unit: 'week', days: [...new Set(days)].sort() };
    }
  }
  return null;
}
function dayIndex(w) {
  const k = String(w).toLowerCase().replace(/s$/, '').slice(0, 3);
  return WEEKDAYS.indexOf(k);
}

/** Keeps only a well-formed rule. */
export function cleanRule(r) {
  if (!r || typeof r !== 'object' || !['day', 'week', 'month', 'year'].includes(r.unit)) return null;
  const out = { every: Math.max(1, Math.min(999, Math.floor(Number(r.every) || 1))), unit: r.unit };
  if (r.unit === 'week' && Array.isArray(r.days)) {
    const days = [...new Set(r.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    if (days.length) out.days = days;
  }
  if ((r.unit === 'month' || r.unit === 'year') && Number.isInteger(Number(r.day)) && r.day >= 1 && r.day <= 31)
    out.day = Number(r.day);
  return out;
}

// ---------- dates in words ----------

/** "Today", "Tomorrow", "Wed", "Dec 24", "Jan 3, 2027", relative to today. */
export function dateText(d, today) {
  const gap = daysBetween(today, d);
  if (gap === 0) return 'Today';
  if (gap === 1) return 'Tomorrow';
  if (gap === -1) return 'Yesterday';
  if (gap > 1 && gap < 7) return WD_NAMES[weekday(d)].slice(0, 3);
  const [y, m, x] = d.split('-').map(Number);
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${x}${y !== Number(today.slice(0, 4)) ? `, ${y}` : ''}`;
}
/** "7:30 PM" from "19:30". */
export function timeText(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}
export const longDate = (d) => {
  const [y, m, x] = d.split('-').map(Number);
  return `${WD_NAMES[weekday(d)]}, ${MONTH_NAMES[m - 1]} ${x}`;
};

// ---------- quick add ----------
// "Water change every wed 7pm #Housekeeping @aquarium p2" -> title, due, repeat, list, tags, priority.

const TIME =
  /(?:^|\s)(?:at |@ ?)?((?:[01]?\d|2[0-3]):[0-5]\d(?: ?[ap]\.?m\.?)?|(?:1[0-2]|0?[1-9]) ?[ap]\.?m\.?|noon|midnight)(?=\s|$)/i;
const MONTH_RE =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WD_RE =
  '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';

function readTime(raw) {
  const s = raw.toLowerCase().replace(/\./g, '').replace(/\s+/g, '');
  if (s === 'noon') return '12:00';
  if (s === 'midnight') return '00:00';
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = Number(m[2] || 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  return h < 24 && mi < 60 ? `${pad(h)}:${pad(mi)}` : null;
}

/** The first date at or after today with this month and day (this year, or next if it has passed). */
function monthDay(mo, day, year, today) {
  if (!(mo >= 0 && mo <= 11) || day < 1 || day > 31) return null;
  const y = year || Number(today.slice(0, 4));
  if (day > monthLen(y, mo)) return null;
  let d = `${y}-${pad(mo + 1)}-${pad(day)}`;
  if (!year && daysBetween(today, d) < 0) d = `${y + 1}-${pad(mo + 1)}-${pad(Math.min(day, monthLen(y + 1, mo)))}`;
  return d;
}

/**
 * Reads a quick-add line. `lists` are the list names that exist (for #Multi word names); `today` is 'YYYY-MM-DD'.
 * Returns { title, due: {date, time} | null, repeat, priority (1-4, 4 = none), list (name) | null, tags }.
 */
export function parseQuick(text, { lists = [], today }) {
  let s = ` ${String(text || '')
    .replace(/\s+/g, ' ')
    .trim()} `;
  // Cuts a match out of the text only when it reads as a value ("Read 13/40 pages" keeps its numbers).
  const take = (re, fn) => {
    const m = re.exec(s);
    if (!m) return null;
    const v = fn(m);
    if (v === null || v === undefined || v === false) return null;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return v;
  };
  const out = { title: '', due: null, repeat: null, priority: 4, list: null, tags: [] };

  // #List: the longest existing name first (names may have spaces), else one word.
  for (const name of [...lists].sort((a, b) => b.length - a.length)) {
    const i = s.toLowerCase().indexOf(` #${name.toLowerCase()}`);
    const end = i >= 0 ? i + 2 + name.length : -1;
    if (i >= 0 && (end >= s.length || /\s/.test(s[end]))) {
      out.list = name;
      s = s.slice(0, i) + ' ' + s.slice(end);
      break;
    }
  }
  if (!out.list)
    take(/\s#"([^"]{1,80})"(?=\s)|\s#([\p{L}\p{N}_\-]{1,80})(?=\s)/u, (m) => {
      out.list = (m[1] || m[2]).replace(/_/g, ' ');
      return true;
    });
  // @tags (quoted, or one word with _ for spaces)
  for (let g = 0; g < 20; g++) {
    if (
      !take(/\s@"([^"]{1,60})"(?=\s)|\s@([\p{L}\p{N}_\-]{1,60})(?=\s)/u, (m) => {
        const t = (m[1] || m[2]).replace(/_/g, ' ').trim();
        if (t && !out.tags.includes(t)) out.tags.push(t);
        return true;
      })
    )
      break;
  }
  take(/\s(?:p|!)([1-4])(?=\s)/i, (m) => {
    out.priority = Number(m[1]);
    return true;
  });

  // Repeats
  const rep = take(
    new RegExp(
      `\\s(every (?:other |\\d+ )?(?:days?|weeks?(?! on )|months?|years?)(?: on (?:the )?\\d{1,2}(?:st|nd|rd|th)?)?|every weekday|every weekend|every (?:(?:other |\\d+ )weeks? on )?${WD_RE}(?:(?:,? and |, ?| & )${WD_RE})*|daily|weekly|monthly|yearly|annually)(?=\\s)`,
      'i',
    ),
    (m) => parseRepeat(m[1]),
  );
  if (rep) out.repeat = rep;

  // Time
  const time = take(TIME, (m) => readTime(m[1]));

  // Date
  let date = null;
  const at = (re, fn) => {
    if (!date) {
      const d = take(re, fn);
      if (d) date = d;
    }
  };
  at(/\s(today|tonight)(?=\s)/i, () => today);
  at(/\s(tomorrow|tmrw?)(?=\s)/i, () => addDays(today, 1));
  at(/\s(\d{4})-(\d{2})-(\d{2})(?=\s)/, (m) => (isDate(`${m[1]}-${m[2]}-${m[3]}`) ? `${m[1]}-${m[2]}-${m[3]}` : null));
  at(/\sin (\d{1,3}) (day|week|month|year)s?(?=\s)/i, (m) => {
    const n = Number(m[1]);
    const u = m[2].toLowerCase();
    return u === 'day'
      ? addDays(today, n)
      : u === 'week'
        ? addDays(today, 7 * n)
        : addMonths(today, u === 'month' ? n : 12 * n);
  });
  at(/\snext week(?=\s)/i, () => nextWeek(today)); // next Monday
  at(/\snext month(?=\s)/i, () => addMonths(today.slice(0, 8) + '01', 1));
  at(new RegExp(`\\s(?:on )?${MONTH_RE} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?(?=\\s)`, 'i'), (m) =>
    monthDay(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), Number(m[2]), m[3] && Number(m[3]), today),
  );
  at(new RegExp(`\\s(?:on )?(\\d{1,2})(?:st|nd|rd|th)? ${MONTH_RE}(?: (\\d{4}))?(?=\\s)`, 'i'), (m) =>
    monthDay(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), Number(m[1]), m[3] && Number(m[3]), today),
  );
  at(/\s(?:on )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s)/, (m) =>
    monthDay(Number(m[1]) - 1, Number(m[2]), m[3] && (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])), today),
  );
  // A bare weekday counts only as the line's last word ("Pack sun hat" keeps its sun); "on fri", "this fri" and
  // "next fri" count anywhere. "next fri" is Friday in next week (weeks start on Monday).
  at(new RegExp(`\\s(?:(next|this|on) ${WD_RE}(?=\\s)|${WD_RE}(?=\\s*$))`, 'i'), (m) => {
    const wd = dayIndex(m[2] || m[3]);
    if (m[1] && m[1].toLowerCase() === 'next') {
      const monday = addDays(today, 7 - ((weekday(today) + 6) % 7));
      return addDays(monday, (wd + 6) % 7);
    }
    return addDays(today, (wd - weekday(today) + 7) % 7);
  });

  if (out.repeat && !date) date = firstOn(out.repeat, today);
  if (date || time) out.due = { date: date || today, time: time || null };
  out.title = s.replace(/\s+/g, ' ').trim();
  return out;
}
