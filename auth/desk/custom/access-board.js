// What a board says about the sites its cards ask, in Sites (access-sites.js): its setting, its own list and what's blocked there. The server decides
// (src/custom/board-sites.js), by the same rules as board-sites.js here. This shows it and passes presses on.
import { api } from '../shared/api.js';
import { ownId } from '../boards/nest.js';
import { SEARCH, SERVICES } from './services.js';
import { LISTED, boardsOfCards, coversSite, onBoards } from './board-sites.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/sites${path}`, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
/** The site behind a link as a card shows it, whole, as the server's gate has it. */
export const hostOf = (link) => {
  try {
    return new URL(/^https?:/.test(link) ? link : `https://${link}`).hostname;
  } catch {
    return '';
  }
};

/** The lists as last read. here(): the open board's id. boards(): all of the person's. changed(): the cards should look again. */
export function makeBoardRules({ here, boards, changed = () => {}, ask = call }) {
  let now = null,
    begun = null;
  const own = () => now?.boards?.[here()] || { way: 'usual', open: [], blocked: [] };
  async function load() {
    const r = await ask();
    // Only whoever has custom cards has these lists. For anyone else nothing of it shows.
    if (r.ok && r.mode) now = r;
    return !!now;
  }
  return {
    load,
    /** Read them once, for a page that has just opened. */
    need: () => (begun ||= load()),
    on: () => !!now,
    own,
    all: () => now,
    /** Why a card can't ask a site, whatever its own yes: 'settings', 'blocked', 'none', 'unlisted', or ''. */
    stops(card, host) {
      if (!now || !host) return '';
      if (coversSite(now.blocked, host)) return 'settings';
      const how = onBoards(boardsOfCards(boards()).get(ownId(card)) || [], host, (id) => now.boards?.[id]);
      return how === 'open' ? '' : how;
    },
    /** Change one thing. Answers what went wrong, or ''. */
    async tell(path, method, body) {
      const r = await ask(`/boards/${here()}/${path}`, method, body);
      if (!r.ok) return r.error || 'That didn’t save. Try again.';
      await load();
      await changed();
      return '';
    },
  };
}
export const SEARCH_HOST = SERVICES[SEARCH].host;

const WAYS = [
  ['usual', 'As usual'],
  ['listed', 'Only listed'],
  ['none', 'None'],
];
export const wayName = (way) => WAYS.find(([w]) => w === way)?.[1] || 'None';
const ABOUT = {
  each: 'A new site asks you first, on its card and here.',
  list: 'Custom cards read the sites on your list in Settings. Everything else asks you first.',
  any: 'Custom cards read any site you haven’t blocked, as you set in Settings.',
  listed: 'Cards here ask only the sites on this board’s list.',
  none: 'Cards here ask nothing on the internet. AIs that answer cards, connected apps, and pages open in Browser or Website cards still go online.',
};
const WHY = {
  settings: 'Blocked in Settings',
  blocked: 'Blocked on this board',
  none: '', // the setting above says it for them all
  unlisted: 'Not on this board’s list',
};

/** The parts of the page. button, press, section, redraw: as access.js has them. line(link, small, icon, says, buttons): a row of the page. */
export function makeBoardParts({ el, button, press, section, redraw, head, says, board, rules, line }) {
  let offers = null; // the sites that would start the list, while that's asked
  const typed = el('input', {
    type: 'text',
    'aria-label': 'Site',
    placeholder: 'example.com',
    maxlength: '300',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    inputmode: 'url',
    enterkeyhint: 'done',
  });
  const set = (way, open = []) =>
    press(async () => {
      const no = await rules.tell('way', 'PUT', { way, open });
      if (!no) offers = null;
      return no;
    });
  const quiet = (text) => el('span', { class: 'a-from' }, text);
  /** Put what's typed on a list. */
  function put(kind) {
    const site = typed.value.trim();
    if (!site) return typed.focus();
    press(
      async () => {
        const no = await rules.tell(kind, 'POST', { host: site });
        if (!no && typed.value.trim() === site) typed.value = '';
        return no;
      },
      kind === 'open' ? 'Added to this board’s list.' : 'Blocked on this board.',
    );
  }
  /** inUse(): the sites that the cards here may ask now. */
  function ways(inUse) {
    const { way, open } = rules.own();
    const choose = (to) => {
      if (to === way) return;
      const more = to === 'listed' ? inUse().filter((x) => !open.includes(x)) : [];
      if (!more.length) return set(to);
      offers = more;
      redraw();
    };
    return el(
      'div',
      { class: 'a-ways' },
      el(
        'div',
        { class: 'v-tabs', role: 'group', 'aria-label': 'What cards here may ask' },
        WAYS.map(([to, name]) => button(name, () => choose(to), 'v-tab', { 'aria-pressed': String(to === way) })),
      ),
      el('p', { class: 'v-quiet' }, ABOUT[way === 'usual' ? rules.all().mode : way] || ABOUT.none),
    );
  }
  /** Asked before a board first goes by its list: whether what's used now goes on it. */
  const starting = () => [
    head('Only listed', board.name),
    el(
      'div',
      { class: 'v-changes a-sites' },
      says(),
      el('p', { class: 'v-quiet' }, `Cards here ask these sites now. Left off, they stop. ${LISTED}`),
      section(
        'Sites in use',
        offers.map((x) => line(x, '', 'globe', '', [])),
      ),
    ),
    el(
      'footer',
      { class: 'v-foot' },
      button('Cancel', () => {
        offers = null;
        redraw();
      }),
      button('Leave them off', () => set('listed')),
      button('List them', () => set('listed', offers), 'v-go', { key: `List them ${offers.join(' ')}` }),
    ),
  ];
  const allowed = () => {
    const { way, open } = rules.own(),
      { mode, open: all } = rules.all();
    if (way === 'none') return [];
    return [
      ...open.map((x) =>
        line(x, 'Custom cards here, to read', 'globe', 'To change something there, a card still asks you.', [
          button(
            'Take back',
            () => press(() => rules.tell(`open/${x}`, 'DELETE'), 'Off this board’s list.'),
            'v-plain',
            {
              key: `open ${x}`,
              'aria-label': `Take ${x} off this board’s list`,
            },
          ),
        ]),
      ),
      ...(way === 'usual' && mode === 'list'
        ? all
            .filter((x) => !open.includes(x))
            .map((x) => line(x, 'Custom cards on every board, to read', 'globe', '', [quiet('From Settings')]))
        : []),
    ];
  };
  const blocked = () => [
    ...rules.own().blocked.map((x) =>
      line(x, 'On this board', 'lock', 'And every name under it.', [
        button('Unblock', () => press(() => rules.tell(`blocked/${x}`, 'DELETE'), 'Not blocked here now.'), 'v-plain', {
          key: `blocked ${x}`,
          'aria-label': `Unblock ${x} on this board`,
        }),
      ]),
    ),
    ...rules
      .all()
      .blocked.map((x) => line(x, 'On every board', 'lock', 'And every name under it.', [quiet('From Settings')])),
  ];
  /** Why a card is stopped at a site, and the button that would let it, where one does. */
  const stopped = (how, host) => ({
    why: WHY[how],
    act:
      how === 'unlisted' && rules.own().way === 'listed' && !rules.own().open.includes(host)
        ? button(
            'Add to list',
            () => press(() => rules.tell('open', 'POST', { host }), 'Added to this board’s list.'),
            'v-plain',
            {
              key: `add ${host}`,
              'aria-label': `Add ${host} to this board’s list`,
            },
          )
        : null,
  });
  const foot = () => {
    const { way } = rules.own(),
      main = way === 'listed' ? 'open' : 'blocked';
    return el(
      'form',
      {
        class: 'v-foot a-add set-form',
        autocomplete: 'off',
        onsubmit: (e) => {
          e.preventDefault();
          put(main);
        },
      },
      typed,
      button('Block', () => put('blocked')),
      way === 'none' ? null : button('Add to list', () => put('open')),
      way === 'none' ? null : el('p', { class: 'v-quiet' }, LISTED),
    );
  };
  return { ways, starting, asking: () => !!offers, allowed, blocked, stopped, foot, typed };
}
