// How often a website was opened, on its Website card (website.js): a button in the bar with today's visits, and over the bar, once that's pressed, the last
// 30 days. Hetu counts them on the server (src/cards/site-seen.js) and says no more than how many there were.
import { setIcon } from '../shared/icons.js';
import { drawChart } from '../shared/kit.js';

const SHOWN = 30; // days in the chart
const visits = (n) => (n === 1 ? 'visit' : 'visits');
const many = (n) => Number(n || 0).toLocaleString('en-US');
/** '2026-12-28' as "Dec 28", with its year when that isn't this one's. */
export function dayName(day, now = new Date()) {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...(d.getUTCFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}
/** What's not among the visits, in words, or ''. */
export const besides = ({ signed, other }) =>
  [signed && `${many(signed)} signed in to Hetu`, other && `${many(other)} by bots`].filter(Boolean).join(', ');

/** The button and what it opens. show(seen): the counts as they are now, or null when there are none. */
export function visitsView({ el, fill }) {
  const mark = el('span', { class: 'site-mark' }),
    today = el('span', {}),
    words = el('span', { class: 'site-word' }, ' today'),
    figure = el('p', { class: 'card-figure' }),
    chart = el('div', { class: 'card-chart', role: 'img' }),
    from = el('span', {}, `${SHOWN} days`),
    since = el('span', {}),
    more = el('p', { class: 'site-more' }),
    strip = el('div', { class: 'card-more site-visits', hidden: true }, figure, chart, el('p', {}, from, since), more),
    button = el(
      'button',
      {
        type: 'button',
        class: 'site-seen',
        hidden: true,
        'aria-expanded': 'false',
        onclick: () => {
          open = !open;
          show(now);
        },
      },
      mark,
      el('span', {}, today, words),
    );
  setIcon(mark, 'chart', 'Visits');
  mark.removeAttribute('title');
  let open = false,
    now = null;
  function show(seen) {
    now = seen;
    button.hidden = !seen;
    strip.hidden = !seen || !open;
    button.setAttribute('aria-expanded', String(!strip.hidden));
    if (!seen) return;
    today.textContent = many(seen.today);
    button.title = `${many(seen.today)} ${visits(seen.today)} today`;
    if (strip.hidden) return;
    fill(
      figure,
      el('b', {}, many(seen.today)),
      el('span', {}, `${visits(seen.today)} today`),
      el('small', {}, `${many(seen.hour)} this hour`),
    );
    const days = seen.days.map((d) => d.visits);
    while (days.length < SHOWN) days.unshift(0); // a day keeps its width from the first one on
    drawChart(chart, days, { bars: true, from: 0, to: Math.max(1, ...days) });
    chart.setAttribute(
      'aria-label',
      `Visits a day: ${seen.days.map((d) => `${dayName(d.day)} ${d.visits}`).join(', ')}`,
    );
    since.textContent = `${many(seen.total)} since ${dayName(seen.since)}`;
    const rest = besides(seen);
    more.hidden = !rest;
    more.textContent = rest && `Not counted: ${rest}`;
  }
  return { button, strip, show };
}
