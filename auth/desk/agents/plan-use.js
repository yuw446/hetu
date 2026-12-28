// How much of their AI subscriptions is used, at the top of Tokens used (usage.js) and in its quick look. The figures come from the makers' own
// programs on their computer, by way of the server (src/system/plan-use.js). It knows no maker by name: what comes is shown as it's called there.
import { api, OPEN } from '../shared/api.js';

const AGAIN = 10 * 60_000, // as often as a computer says it
  DAY = 24 * 3600_000,
  FULL = 0.8; // from here on it stands out

/** When a limit starts again: today by the clock, within a week by the day too, and later by the date. */
export function startsAgain(at, now = Date.now()) {
  const d = new Date(at),
    clock = { hour: 'numeric', minute: '2-digit' };
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString([], clock);
  return at - now < 6 * DAY
    ? d.toLocaleString([], { weekday: 'short', ...clock })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
/** 62%, and never 100% before it's all used. */
export const partUsed = (x) =>
  x === null ? '–' : x > 0 && x < 0.01 ? 'under 1%' : `${x < 1 ? Math.min(99, Math.round(100 * x)) : 100}%`;
/** The limit that is nearest its end, of all plans: { plan, limit }, or null. */
export const nearest = (plans) =>
  plans
    .flatMap((plan) => plan.limits.map((limit) => ({ plan, limit })))
    .filter((x) => x.limit.used !== null)
    .reduce((most, x) => (!most || x.limit.used > most.limit.used ? x : most), null);

/** hers(): whether an owner looks, so never in Work: nobody else has plans here. changed(): what's known is another now. */
export function makePlanUse({ el, fill }, { hers, changed }) {
  let plans = [],
    can = false,
    was = '',
    none = OPEN, // not for this person
    asked = 0;
  async function load() {
    if (none || !hers() || Date.now() - asked < 5000) return;
    asked = Date.now();
    try {
      const r = await api('/desk/api/plan-use');
      if (r.status === 404) none = true;
      if (!r.ok) return;
      const said = await r.json(),
        is = JSON.stringify(said);
      if (is === was) return;
      was = is;
      ({ plans, can } = said);
      changed();
    } catch {
      /* offline: the next time */
    }
  }
  if (!none) {
    load();
    setInterval(() => document.hidden || load(), AGAIN);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - asked > AGAIN) load();
    });
  }
  const row = (l) =>
    el(
      'li',
      { class: l.used >= FULL ? 'plan-near' : '', style: { '--at': String(l.used ?? 0) } },
      el(
        'span',
        { class: 'name' },
        l.name,
        l.again
          ? el('small', {}, 'started again since')
          : l.resets
            ? el('small', {}, `until ${startsAgain(l.resets)}`)
            : null,
      ),
      el('span', { class: 'figure' }, partUsed(l.used)),
      el('span', { class: 'spend-bar', 'aria-hidden': 'true' }),
    );
  /** Each plan with its limits. */
  const lists = () =>
    plans.map((p) =>
      el(
        'section',
        { class: 'plan-use' },
        el(
          'h3',
          {},
          [p.name, p.tier].filter(Boolean).join(' '),
          p.late
            ? el('small', { title: `Said by ${p.from}, which is off or can’t tell now` }, `as of ${startsAgain(p.at)}`)
            : null,
        ),
        el('ul', {}, p.limits.map(row)),
      ),
    );
  /** The part of the panel they stand in. Someone with a computer that could tell, and doesn't yet, reads how to let it. */
  function fillIn(at) {
    if (at)
      fill(
        at,
        ...lists(),
        can && !plans.length
          ? el(
              'p',
              { class: 'spend-all' },
              'To see how much of your Claude or ChatGPT plan is used, open Settings in the Hetu app on your computer and switch on “Show my AI plans in Hetu”.',
            )
          : null,
      );
  }
  return {
    load,
    lists,
    fillIn,
    any: () => plans.length > 0,
    /** For the button in the bar: the limit nearest its end, short and in words. */
    most: () => partUsed(nearest(plans)?.limit.used ?? null),
    says: () => {
      const x = nearest(plans);
      return x
        ? `${x.plan.name}, ${x.limit.name}: ${partUsed(x.limit.used)} used`
        : 'How much of your AI plans is used';
    },
  };
}
