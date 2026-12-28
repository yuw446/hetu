// Settings, Sites: reading and searching the web (src/cards/web-page.js, web-search.js). The owner's switch for everyone on this Hetu, what searching cost this month, and
// whose key each of the others searches with. Shown to an owner only.
import { api } from '../shared/api.js';

const WAYS = { off: 'No', own: 'Their own key', mine: 'Your key' };

/** settingRow, choiceRow, info: the window's. Answers { view, load() }. */
export function webPart({ el, fill, info, settingRow, choiceRow }) {
  const view = el('div', { class: 'web-rows' });
  const call = async (path = '', body) => {
    try {
      const r = await api(`/desk/api/web${path}`, {
        method: body ? 'PUT' : 'GET',
        ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, error: 'You seem to be offline.' };
    }
  };
  async function load() {
    const now = await call();
    if (now.ok) show(now);
  }
  const lending = el('p', { class: 'quiet web-use' }, 'With your key, Brave sees you as the one who asks.');
  function show({ on, key, month, perMonth, price, lent, people }) {
    const ways = new Map(people.map((x) => [x.email, x.way])),
      lends = () => (lending.hidden = ![...ways.values()].includes('mine'));
    lends();
    fill(
      view,
      settingRow({
        id: 'set-web',
        name: 'Read and search the web',
        about:
          'For Web page cards, Web search cards and Semantic cards that search, of everyone on this Hetu. Each card still asks its person first. Hetu’s server does the asking, so a site sees this server and not the person. Off, nothing is read or searched.',
        on,
        set: async (yes) => (await call('', { on: yes })).on === yes,
      }),
      el(
        'p',
        { class: 'quiet web-use' },
        key
          ? `Your Brave Search key: ${month.toLocaleString()} of ${perMonth.toLocaleString()} searches this month, about $${(month * price).toFixed(2)}.`
          : 'Searching needs a Brave Search key, in API keys.',
      ),
      people.length
        ? el(
            'div',
            { class: 'set-row web-who' },
            el(
              'span',
              { class: 'set-what' },
              el(
                'span',
                { class: 'set-name' },
                'Who else may search the web',
                info(
                  'set-seek-tip',
                  'About who may search',
                  `With your key you pay, ${lent} searches a day at most for each person. You see how often they searched, and not for what.`,
                ),
              ),
            ),
          )
        : null,
      people.map((x, i) =>
        choiceRow({
          id: `set-seek-${i}`,
          name: x.email,
          about: x.month
            ? `${x.month} ${x.month === 1 ? 'search' : 'searches'} this month.`
            : 'No searches this month.',
          all: WAYS,
          now: x.way,
          set: async (way) => {
            const r = await call('/people', { email: x.email, way });
            if (r.ok) ways.set(x.email, way);
            lends();
            return r.ok || r.error || false;
          },
        }),
      ),
      lending,
    );
  }
  return { view, load };
}
