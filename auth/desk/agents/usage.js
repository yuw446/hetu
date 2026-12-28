// What the AIs used, as the desk shows it: a figure on the bar of each card that spends tokens, the board's total in the top
// bar with a list behind it, and the Usage card, which sets off other cards at a limit. The counting is done on the server
// (src/agents/usage.js), and so is setting off (src/agents/ai.js), so both go on with this page closed.
import { METERS, watches } from '../cords/patch.js';
import { makePlanUse } from './plan-use.js';
import { icon } from '../shared/icons.js';

const SPANS = { day: 'Last 24 hours', week: 'Last 7 days', month: 'Last 30 days' };
/** A count of tokens, short: 940, 1.2k, 38k, 1.4M. */
export const short = (n) => {
  for (const [size, unit] of [
    [1e6, 'M'],
    [1e3, 'k'],
  ])
    if (n >= size * 0.9995) {
      const v = n / size;
      return `${v < 9.95 ? Number(v.toFixed(1)) : Math.round(v)}${unit}`;
    }
  return String(Math.round(n));
};
export const dollars = (n) =>
  n > 0 && n < 0.01 ? 'under $0.01' : `$${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`;
const SMALL_PRINT =
  'Your plan and local models cost nothing extra. Amounts are estimates from list prices; the bill is with the service itself. “Runs left” counts any 24 hours, on all boards.';
const tokensOf = (u) => u.in + u.out;
const some = (n, one, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
/** The tokens that were paid for one by one, with an API key: all but those a plan includes, a computer's own, and those Hetu can't tell. */
const metered = (u) => tokensOf(u) - (u.plan || 0) - (u.local || 0) - (u.unknown || 0);
/** What the metered ones cost, an estimate in words, or '' when there were none or none has a price here. Only this is money. */
const costOf = (u) =>
  metered(u) <= 0 || (u.unpriced && u.unpriced >= metered(u)) ? '' : `about ${dollars(u.cost)} metered`;
/** That cost as the bar has room for it: ~$0.02. What it's of is on hover. */
const brief = (cost) =>
  cost
    .replace(/^about under /, '<')
    .replace(/^about /, '~')
    .replace(' metered', '');
/** How many were paid for in another way, in words: ['31k in your subscription']. */
const others = (u) =>
  [
    u.plan ? `${short(u.plan)} in your subscription` : '',
    u.local ? `${short(u.local)} free on your computer` : '',
    u.unknown ? `${short(u.unknown)} not known` : '',
  ].filter(Boolean);
/** Both, as the end of a line. */
const paid = (u) =>
  [costOf(u), ...others(u)]
    .filter(Boolean)
    .map((t) => `, ${t}`)
    .join('');
const add = (a, b) => (a ? Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])) : b);
/** Each way tokens were paid for, for the list: [{ name, tokens, says, more }]. */
export const ways = (u) =>
  [
    {
      name: 'Metered',
      tokens: Math.max(0, metered(u)),
      says: costOf(u).replace(' metered', '') || 'no known price',
      more: 'By the token, with an API key',
    },
    {
      name: 'Subscription',
      tokens: u.plan || 0,
      says: 'included',
      more: u.worth ? `Metered, it would be about ${dollars(u.worth)}` : '',
    },
    { name: 'Local', tokens: u.local || 0, says: 'free', more: 'On your own computer' },
    {
      name: 'Not known',
      tokens: u.unknown || 0,
      says: 'no cost shown',
      more: 'Hetu can’t tell how these are paid for',
    },
  ].filter((w) => w.tokens);
/** A card's line on hover: "1,204 tokens in the last 24 hours, about $0.02 metered, 3 runs. 30 days: 38k, about $0.61 metered." */
export function about(u) {
  const failed = (x) => (x.failed ? `, ${x.failed} failed` : '');
  return `${some(tokensOf(u.day), 'token')} in the last 24 hours${paid(u.day)}, ${some(u.day.runs, 'run')}${failed(u.day)}. 30 days: ${short(tokensOf(u.month))}${paid(u.month)}.`;
}
/** What a run used on average, { tokens, cost, runs, span }, or null when there was none: over the last 24 hours, or 30 days when
 * nothing ran in those. A run counts once an AI was asked, also when it then failed or was stopped. cost is null when it isn't
 * known for every token, was nothing, or not all of them were metered. */
export function average(u) {
  const span = ['day', 'month'].find((k) => u[k].runs && tokensOf(u[k])),
    x = u[span];
  return x
    ? {
        tokens: tokensOf(x) / x.runs,
        cost: x.unpriced || !x.cost || metered(x) < tokensOf(x) ? null : x.cost / x.runs,
        runs: x.runs,
        span,
      }
    : null;
}
/** The cost of one run: often under a cent, so in two figures that say something. */
const small = (n) => (n >= 0.1 ? dollars(n) : n < 0.0001 ? 'under $0.0001' : `$${Number(n.toPrecision(2))}`);
/** A card's line on hover while it shows the average: "Average per run: 3,643 tokens, about $0.025 metered, over 14 runs in the last 24 hours." */
export function each(u) {
  const a = average(u);
  return a
    ? `Average per run: ${some(Math.round(a.tokens), 'token')}${a.cost === null ? '' : `, about ${small(a.cost)} metered`}, over ${some(a.runs, 'run')} in the ${SPANS[a.span].toLowerCase()}.`
    : 'Average per run: no runs yet.';
}
const SHOWS = 'hetu-desk:tokens'; // what the cards' figures say, 'total' or 'each', kept in this browser

/** What several cards used together, or null when none did. */
export const together = (cards, ids) =>
  ids
    .map((id) => cards[id])
    .filter(Boolean)
    .reduce((sum, u) => (sum ? Object.fromEntries(Object.keys(SPANS).map((k) => [k, add(sum[k], u[k])])) : u), null);

/**
 * h: the desk's helpers. pane(id), set(id, change), flush(), refresh(): as in ai.js; tell and power are its own.
 * cards(): the board's cards, [{ id, title, accent, node, inside }]: node is the card on the page, inside the ids of a folder's cards.
 * allow(): their yes to more AI runs. button: the total in the top bar. panel: the list it opens. boardName(). addCard(): put a Usage card on the board.
 * taken(): whether they took the total out of the bar; it's there all the same once the day's runs are used up. With nothing used it's away by itself, and the pin stays. pin(): the button for that, or null. owner(): whether an owner looks, for the AI plans.
 */
export function makeUsage(
  h,
  {
    pane,
    set,
    flush,
    refresh,
    allow,
    tell,
    power,
    cards,
    button,
    panel,
    boardName,
    addCard,
    taken = () => false,
    pin = () => null,
    owner = () => false,
  },
) {
  const { el, fill, iconButton } = h,
    views = new Set();
  let last = null,
    span = 'day'; // what the server last said: { usage, meters, left, moreRuns }
  /** Small print behind an info icon. */
  const tipOf = (id, text) =>
    el(
      'span',
      { class: 'card-info' },
      iconButton('info', 'About', null, { 'aria-expanded': 'false', 'aria-describedby': id }),
      el('span', { class: 'card-tip', id, role: 'tooltip' }, text),
    );
  const plans = makePlanUse(h, {
    hers: owner,
    changed: () => {
      if (last) show(last);
      const at = panel().querySelector('.spend-plans');
      if (at && !panel().hidden && at.matches('.are-known') !== plans.any()) toggle(true);
      else plans.fillIn(at);
    },
  });
  let given = 0; // how many runs they just allowed, said in the question's place until the list closes
  let shows = (() => {
    try {
      return localStorage.getItem(SHOWS) === 'each' ? 'each' : 'total';
    } catch {
      return 'total';
    }
  })();

  // ---------- on the cards, and for the board ----------
  function show(state) {
    last = state?.usage ? state : null;
    marks();
    const out = !!last?.moreRuns; // the day's runs are used up, and it's theirs to allow more
    const has = !!last && (out || plans.any() || tokensOf(last.usage.all.month) > 0),
      none = has && !tokensOf(last.usage.total.day); // then it says how the plans are, if any
    button().hidden = !has || (!out && (taken() || (none && !plans.any()))); // a 0 says nothing, so then the row isn't there
    button().toggleAttribute('data-has', has);
    button().classList.toggle('used-up', out);
    if (last) {
      const u = last.usage.total.day,
        cost = costOf(u);
      fill(
        button(),
        icon('tokens'),
        out ? null : el('span', { class: 'spent-name' }, none ? 'AI plans' : 'Tokens used'),
        el('span', { class: 'spent-sum' }, out ? 'AI runs used up' : none ? plans.most() : short(tokensOf(u))),
        cost && !out ? el('span', { class: 'spent-cost' }, `· ${brief(cost)}`) : null,
      );
      button().title = out
        ? `${last.moreRuns.n} AI runs in 24 hours, as many as may run without asking you. Press to allow more.`
        : none
          ? plans.says()
          : `${boardName()}: ${about(last.usage.total)}`;
      button().setAttribute(
        'aria-label',
        `${out ? 'AI runs used up' : none ? 'AI plans' : 'Tokens used'}. ${button().title}`,
      );
      if (!out) button().removeAttribute('title'); // the quick look says it
    }
    if (!has) toggle(false);
    else if (!panel().hidden) list();
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        views.delete(v);
        continue;
      }
      v.refresh();
    }
  }
  /** The figure on each card's bar, and on a folder's the sum of what's in it. */
  function marks() {
    for (const c of cards()) {
      const mark = c.node?.querySelector('.pane-bar .spent');
      if (!mark) continue;
      const u = last && together(last.usage.cards, c.inside || [c.id]);
      mark.hidden = !u || !tokensOf(u.month);
      if (mark.hidden) continue;
      const a = shows === 'each' && average(u),
        text = shows === 'each' ? `${a ? short(a.tokens) : '–'}/run` : short(tokensOf(u.day));
      const says = shows === 'each' ? `${each(u)} Press for the total.` : `${about(u)} Press for the average per run.`;
      if (mark.textContent !== text) fill(mark, shows === 'each' ? null : icon('tokens'), el('span', {}, text));
      if (mark.title !== says) {
        mark.title = says;
        mark.setAttribute('aria-label', `Tokens used: ${says}`);
      }
    }
  }
  /** Turn the cards' figures, all of them, between the total and the average per run. */
  function turn(to = shows === 'each' ? 'total' : 'each') {
    shows = to;
    try {
      localStorage.setItem(SHOWS, to);
    } catch {
      /* until the page closes */
    }
    marks();
    const pick = panel().querySelector('.spend-shows select');
    if (pick) pick.value = to;
  }
  function toggle(open = panel().hidden) {
    panel().hidden = !open;
    button().setAttribute('aria-expanded', String(open));
    given = 0;
    if (!open) return;
    const pick = el(
      'select',
      {
        'aria-label': 'Over how long',
        onchange: () => {
          span = pick.value;
          list();
        },
      },
      Object.entries(SPANS).map(([k, t]) => el('option', { value: k }, t)),
    );
    pick.value = span;
    const show = el(
      'select',
      { onchange: () => turn(show.value) },
      el('option', { value: 'total' }, 'Total'),
      el('option', { value: 'each' }, 'Average per run'),
    );
    show.value = shows;
    const known = plans.any(), // then they stand first, and the tokens under a head of their own
      tokens = [el('h2', {}, 'Tokens used'), pick],
      its = el('div', { class: `spend-plans${known ? ' are-known' : ''}` });
    fill(
      panel(),
      el(
        'div',
        { class: 'spend-head' },
        known ? el('h2', {}, 'AI plans') : tokens,
        pin() || '',
        iconButton('close', 'Close', () => {
          toggle(false);
          button().focus();
        }),
      ),
      el('div', { class: 'spend-more' }),
      known ? [its, el('div', { class: 'spend-head' }, tokens)] : '',
      el('div', { class: 'spend-body' }),
      known ? '' : its,
      el('label', { class: 'spend-shows' }, 'On the cards', show),
      el(
        'div',
        { class: 'spend-foot' },
        el(
          'button',
          {
            type: 'button',
            title: 'A card that sets off others when a limit is reached',
            onclick: () => {
              toggle(false);
              addCard();
            },
          },
          icon('plus'),
          'Usage card',
        ),
        el('p', {}, 'Only metered use costs.'),
        tipOf('spend-tip', SMALL_PRINT),
      ),
    );
    plans.fillIn(its);
    plans.load();
    list();
    pick.focus({ preventScroll: true });
    panel().onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        toggle(false);
        button().focus();
      }
    };
  }
  /** What so many more runs would cost, by one of the AIs that would do them, as [figure, line under it]. */
  const priceOf = (m, more) =>
    m.way === 'plan'
      ? ['Included', 'In your subscription’s flat price']
      : m.way === 'local'
        ? ['Free', 'On your own computer']
        : m.way !== 'metered'
          ? ['Price not known', 'Hetu can’t tell what this AI charges']
          : m.all === null
            ? ['Price not known', 'Metered: it costs money, and Hetu has no price for it yet']
            : [`About ${dollars(m.all)}`, `Metered: about ${small(m.each)} a run`];
  /** Once the day's runs are used up: whether to allow some more. It's drawn again only when it says something else, so nothing moves under their finger. */
  function ask() {
    const at = panel().querySelector('.spend-more'),
      x = last.moreRuns,
      is = x ? JSON.stringify(x) : given ? `given ${given}` : '';
    if (!at || at.dataset.is === is || at.querySelector('[aria-busy]')) return;
    at.dataset.is = is;
    if (!x) {
      fill(
        at,
        given
          ? el(
              'p',
              { class: 'spend-given', role: 'status' },
              `${given} more AI runs allowed, for 24 hours. Cards that stopped can be run again.`,
            )
          : null,
      );
      return;
    }
    const some4 = x.minds.slice(0, 4),
      rest = x.minds.length - some4.length,
      bad = el('p', { class: 'bad', role: 'alert' });
    const go = el(
      'button',
      {
        type: 'button',
        class: 'card-go',
        onclick: async () => {
          go.disabled = true;
          go.setAttribute('aria-busy', 'true');
          bad.textContent = '';
          const r = await allow();
          go.disabled = false;
          go.removeAttribute('aria-busy');
          if (r.ok) given = r.more;
          else bad.textContent = r.error || 'That didn’t work. Try again.';
          if (r.ok && last) {
            last.moreRuns = null;
            last.left = r.left;
            show(last);
          }
        },
      },
      icon('check'),
      `Allow ${x.more} more`,
    );
    fill(
      at,
      el('p', { class: 'ai-wrote' }, `Let AIs run ${x.more} more times?`),
      el('p', { class: 'ai-would' }, `They ran ${x.n} times in 24 hours, the most without asking you.`),
      some4.length
        ? [
            el(
              'p',
              { class: 'ai-would' },
              some4.length > 1 ? `What ${x.more} runs cost, if one AI does them all:` : `What ${x.more} runs cost:`,
            ),
            el(
              'ul',
              {},
              some4.map((m) => {
                const [figure, more] = priceOf(m, x.more);
                return el(
                  'li',
                  {},
                  el(
                    'span',
                    { class: 'name', title: m.model || m.name },
                    m.model ? `${m.name} · ${m.model.replace(/^claude-/, '')}` : m.name,
                  ),
                  el('span', { class: 'figure' }, figure),
                  el('small', {}, more),
                );
              }),
            ),
          ]
        : el('p', { class: 'ai-would' }, 'What they cost isn’t known: no AI card ran lately.'),
      rest > 0 ? el('p', { class: 'ai-would' }, `And ${some(rest, 'other AI')}.`) : null,
      el(
        'p',
        { class: 'ai-would' },
        'Any AI card may use them, also ones that a timer or an event starts. Prices are estimates.',
      ),
      el('div', { class: 'ai-bar' }, go),
      bad,
    );
  }
  function list() {
    ask();
    const { usage, left } = last,
      total = usage.total[span],
      here = cards().filter((c) => !c.inside),
      at = panel().querySelector('.spend-body');
    const rows = here
      .map((c) => ({ ...c, u: usage.cards[c.id]?.[span] }))
      .filter((r) => r.u && (tokensOf(r.u) || r.u.failed));
    const gone = Object.entries(usage.cards)
      .filter(([id]) => !here.some((c) => c.id === id))
      .map(([, u]) => u[span])
      .reduce(add, null);
    if (gone && tokensOf(gone)) rows.push({ title: 'Cards no longer here', accent: 'var(--dim)', u: gone });
    rows.sort((a, b) => tokensOf(b.u) - tokensOf(a.u));
    const most = Math.max(1, ...rows.map((r) => tokensOf(r.u))),
      // How they were paid for is said once, above the cards, unless it was in more than one way.
      split = (u, of) => (ways(of).length > 1 ? others(u) : []),
      everywhere = usage.all[span],
      line = (u, one = false) =>
        [
          costOf(u),
          ...(one ? split(u, total) : []),
          `${some(u.runs, 'run')}${one && u.runs > 1 && tokensOf(u) ? ` of ${short(tokensOf(u) / u.runs)}` : ''}`,
          u.failed ? `${u.failed} failed` : '',
        ]
          .filter(Boolean)
          .join(' · ');
    fill(
      at,
      el(
        'p',
        { class: 'spend-total' },
        el('b', {}, short(tokensOf(total))),
        el('span', {}, `${boardName()} · ${line(total)}`),
      ),
      others(total).length
        ? el(
            'ul',
            { class: 'spend-ways', 'aria-label': 'How they’re paid for' },
            ways(total).map((w) =>
              el(
                'li',
                {},
                el('span', { class: 'name' }, w.name),
                el('span', { class: 'figure' }, `${short(w.tokens)} · ${w.says}`),
                w.more ? el('small', {}, w.more) : null,
              ),
            ),
          )
        : null,
      rows.length
        ? el(
            'ul',
            {},
            rows.map((r) =>
              el(
                'li',
                {
                  style: { '--accent': r.accent, '--at': String(tokensOf(r.u) / most) },
                  title: `${some(r.u.in, 'token')} in, ${r.u.out.toLocaleString()} out`,
                },
                el('span', { class: 'name' }, r.title),
                el('span', { class: 'figure' }, short(tokensOf(r.u))),
                el('span', { class: 'spend-bar', 'aria-hidden': 'true' }),
                el('small', {}, line(r.u, true)),
              ),
            ),
          )
        : el('p', { class: 'spend-none' }, 'No card on this board used any then.'),
      el(
        'p',
        { class: 'spend-all' },
        `All boards: ${[short(tokensOf(everywhere)), costOf(everywhere), ...split(everywhere, everywhere), some(everywhere.runs, 'run'), `${some(left, 'run')} left`].filter(Boolean).join(' · ')}`,
      ),
      total.unpriced && costOf(total)
        ? el(
            'p',
            { class: 'spend-all' },
            `${short(total.unpriced)} of these tokens are from a model without a known price, so they aren’t in the cost.`,
          )
        : null,
    );
  }

  /** The quick look at it (glance.js): the last 24 hours, what used the most, and 30 days. */
  function glance() {
    if (!last || last.moreRuns) return null;
    const { total, cards: each, all } = last.usage,
      u = total.day,
      line = (x) =>
        [costOf(x), ...others(x), some(x.runs, 'run'), x.failed ? `${x.failed} failed` : '']
          .filter(Boolean)
          .join(' · ');
    const most = cards()
      .filter((c) => !c.inside && each[c.id] && tokensOf(each[c.id].day))
      .sort((a, b) => tokensOf(each[b.id].day) - tokensOf(each[a.id].day))
      .slice(0, 3);
    return [
      ...plans.lists(),
      el('h2', {}, 'Tokens used'),
      el(
        'p',
        { class: 'spend-total' },
        el('b', {}, short(tokensOf(u))),
        el('span', {}, `${boardName()}, last 24 hours`),
        el('span', {}, line(u)),
      ),
      most.length
        ? el(
            'ul',
            {},
            most.map((c) =>
              el(
                'li',
                { style: { '--accent': c.accent, '--at': String(tokensOf(each[c.id].day) / tokensOf(u)) } },
                el('span', { class: 'name' }, c.title),
                el('span', { class: 'figure' }, short(tokensOf(each[c.id].day))),
                el('span', { class: 'spend-bar', 'aria-hidden': 'true' }),
              ),
            ),
          )
        : null,
      el(
        'p',
        { class: 'spend-all' },
        `30 days: ${[short(tokensOf(total.month)), brief(costOf(total.month))].filter(Boolean).join(' · ')}`,
      ),
      el(
        'p',
        { class: 'spend-all' },
        `All boards, 24 hours: ${[short(tokensOf(all.day)), brief(costOf(all.day))].filter(Boolean).join(' · ')}`,
      ),
    ];
  }

  // ---------- the Usage card ----------
  const figure = (what, n) => (what === 'cost' ? dollars(n) : what === 'tokens' ? short(n) : n.toLocaleString());
  const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  /** What the server read for a card, or null when that was for what it was set to before. */
  const readingOf = (p) => {
    const m = last?.meters?.[p.id];
    return m?.set === watches(p) ? m : null;
  };
  /** How near the limit it is, 0 to 1, or null when it isn't known. */
  const level = (id) => {
    const p = pane(id),
      m = p && readingOf(p);
    return m ? Math.max(0, Math.min(1, m.value / p.limit)) : null;
  };
  function view(p) {
    const now = () => pane(p.id) || p;
    // Saved before it's asked about, so the reading is for what's chosen now.
    const change = async (c) => {
      set(p.id, c);
      view.refresh();
      await flush();
      refresh();
    };
    const on = iconButton('power', 'Turn on', () => change({ on: now().on ? undefined : true }));
    const what = el(
      'select',
      { onchange: () => change({ what: what.value, limit: METERS[what.value].limit }) },
      Object.entries(METERS).map(([k, m]) => el('option', { value: k }, m.label)),
    );
    const limit = el('input', {
      type: 'number',
      inputmode: 'decimal',
      onkeydown: (e) => e.stopPropagation(),
      onchange: () => {
        const n = Number(limit.value),
          m = METERS[now().what];
        change({
          limit:
            limit.value && Number.isFinite(n) ? Math.max(m.least, now().what === 'cost' ? n : Math.round(n)) : m.limit,
        });
      },
    });
    const of = el(
      'select',
      { onchange: () => change({ of: of.value === 'all' ? 'all' : undefined }) },
      el('option', { value: 'board' }, 'This board'),
      el('option', { value: 'all' }, 'All boards'),
    );
    const unit = el('span', {}),
      more = el(
        'div',
        { class: 'card-more', hidden: true },
        el('label', {}, 'Watch', what),
        el('label', {}, unit, limit),
        el('label', {}, 'On', of),
      );
    const tune = iconButton(
      'tune',
      'What it watches',
      () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
      },
      { 'aria-expanded': 'false' },
    );
    const tip = `tip-${p.id}`,
      info = tipOf(
        tip,
        'It goes off when the limit is reached, at most once an hour, also with this page closed. What the cards it sets off use isn’t counted here, so it can’t set itself off. Cost is what your API keys are charged for. What a subscription includes isn’t in it.',
      );
    const big = el('p', { class: 'card-big' }),
      bar = el('span', { class: 'card-fill' }),
      line = el('p', { class: 'card-empty' });
    const view = {
      root: el(
        'div',
        { class: 'card-root' },
        el(
          'div',
          { class: 'card-look usage-look' },
          big,
          el('div', { class: 'card-row' }, el('div', { class: 'card-gauge' }, bar)),
          line,
        ),
        more,
        el('div', { class: 'card-bar' }, on, tune, info, el('span', { class: 'card-said', role: 'status' })),
      ),
    };
    view.refresh = () => {
      const x = now(),
        m = readingOf(x),
        at = m ? m.value : null;
      power(on, x.on);
      h.turns(p.id, { on: !!x.on, flip: () => on.click() });
      what.value = x.what;
      of.value = x.of || 'board';
      unit.textContent = x.what === 'cost' ? 'Limit $' : 'Limit';
      limit.min = String(METERS[x.what].least);
      limit.step = x.what === 'cost' ? '0.01' : '1';
      if (document.activeElement !== limit) limit.value = String(x.limit);
      big.textContent = at === null ? '–' : figure(x.what, at);
      bar.style.setProperty('--at', String(level(p.id) ?? 0));
      line.textContent = `${x.what === 'cost' ? 'Metered cost, estimated' : METERS[x.what].label}, of ${figure(x.what, x.limit)}${x.what === 'waiting' ? '' : ' in 24 hours'}${x.of === 'all' ? ', all boards' : ''}${m?.plan ? `. ${short(m.plan)} more tokens are in your subscription` : ''}`;
      view.root.closest('.pane')?.classList.toggle('working', !!x.on);
      const over = x.on && at !== null && at >= x.limit,
        fired = m?.firedAt;
      if (!x.on) tell(view.root, 'Off');
      else if (m?.owed)
        tell(
          view.root,
          'Waits for runs',
          false,
          'The limit is reached, but the day’s AI runs are used up. It goes off when there are some again.',
        );
      else if (over && !m.over && fired) tell(view.root, `Rests until ${time(fired + 3600_000)}`);
      else if (over && !fired)
        tell(
          view.root,
          'Over already',
          false,
          'It was over the limit when it was turned on. It goes off the next time the limit is reached.',
        );
      else tell(view.root, fired ? `Went off ${time(fired)}` : 'On');
    };
    views.add(view);
    view.refresh();
    return view.root;
  }

  return {
    show,
    /** What was taken out of the bar has changed. */ again: () => show(last),
    marks,
    turn,
    toggle,
    glance,
    view,
    level,
  };
}
