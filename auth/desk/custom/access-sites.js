// Sites, a page of Access (access.js): every link the cards of a board ask for or may use, in one list. What waits comes first, with the same Allow as on the card, and then what's allowed, with
// "Take back". Each line is a question or a yes of a card, as access.js has it for that card.
// Around them stands what the board itself says: its setting, its own list and what's blocked there (access-board.js).

import { hostOf, makeBoardParts, wayName } from './access-board.js';

/** What there is on these cards: { asks: [{ c, x }], allowed: [{ c, x }], stopped: [{ c, x, how }] }. Someone else's code that waits to run asks for its sites later.
 * rules: what the board says (access-board.js). What it stops is neither asked nor allowed, whatever the card's own yes. */
export function sitesOf(all, rules = null) {
  const of = (kind, fits) =>
      all.flatMap((c) =>
        (c.a?.[kind] || [])
          .filter(fits)
          .map((x) => ({ c, x, how: rules?.stops(c.p.id, x.net || x.host || x.site) || '' })),
      ),
    asks = of('needs', (x) => !x.room),
    allowed = of('allowed', (x) => x.site),
    seen = new Set();
  return {
    asks: asks.filter((r) => r.x.counts && !r.how),
    allowed: allowed.filter((r) => !r.how),
    stopped: [...asks, ...allowed].filter((r) => {
      const key = `${r.c.p.id} ${r.x.link || r.x.site || r.x.host}`;
      return r.how && !seen.has(key) && seen.add(key);
    }),
  };
}
/** How many wait, and how many are allowed, in a few words. */
export function sitesSay({ asks, allowed }) {
  const n = asks.filter(({ x }) => !x.refused).length;
  return [n ? `${n} wait${n === 1 ? 's' : ''}` : '', allowed.length ? `${allowed.length} allowed` : '']
    .filter(Boolean)
    .join(', ');
}
/** The same for the list at the left, with the board's setting when it isn't the usual. '' when there's nothing to show. */
export const sitesLine = (all, rules) =>
  [rules?.on() && rules.own().way !== 'usual' ? wayName(rules.own().way) : '', sitesSay(sitesOf(all, rules))]
    .filter(Boolean)
    .join(', ') || (rules?.on() ? 'What its cards may ask' : '');

/** The buttons of a question about a site: the same on its card's page and among all the sites. calm: none stands out, where there are many. */
export const makeActs =
  ({ button, askKey, notNow, press, close }) =>
  ({ p }, x, calm = false) => {
    const key = askKey({ ...x, card: p.id });
    return [
      x.refused || !x.counts ? null : button('Not now', () => notNow(p.id), 'v-plain', { key }),
      ...x.acts
        .filter((y) => !calm || !y.leaves || x.acts.length === 1) // among many, what leads elsewhere is on the card's own page
        .sort((m, n) => !!m.yes - !!n.yes)
        .map((y) =>
          button(
            y.label,
            () => {
              if (y.leaves) close();
              return press(y.go, '', p.id);
            },
            y.yes && !calm ? 'v-go' : 'v-plain',
            { key },
          ),
        ),
    ];
  };

/** kit: what access.js draws and asks with. acts(c, x, all): the buttons of a question. takeBack(c, x): the button that ends a yes. */
export function makeSites({
  el,
  icon,
  iconButton,
  head,
  says,
  section,
  nameOf,
  kindOf,
  acts,
  takeBack,
  redraw,
  board,
  button,
  press,
  rules = null,
}) {
  let explains = false; // a sentence under each line
  /** The card's name, or what kind it is when that only says the link again. */
  const whose = (c, link) => (link.includes(nameOf(c.p.id)) ? kindOf(c.p) : nameOf(c.p.id));
  // A link says all there is to it. A custom card's question says more than its site, so that always stands there.
  const line = ({ c, x }, name, sign, told, buttons, why = '') =>
    drawn(name, [why, whose(c, name)].filter(Boolean).join('. '), sign, x.says, buttons, told);
  const drawn = (name, small, sign, text, buttons, told = false) =>
    el(
      'div',
      { class: 'a-site' },
      el('span', { class: 'badge' }, icon(sign)),
      el(
        'span',
        { class: 'u-word' },
        el(
          'span',
          { class: 'a-link' },
          name.split(/(?<=[\w-][./])(?=\w)/).flatMap((x, i) => (i ? [el('wbr'), x] : [x])), // it breaks between its parts first
        ),
        small ? el('small', {}, small) : null,
        (explains || told) && text ? el('small', { class: 'a-says' }, text) : null,
      ),
      buttons.some(Boolean) ? el('div', { class: 'a-acts' }, buttons) : null,
    );
  const about = () =>
    iconButton(
      'info',
      'What these mean',
      () => {
        explains = !explains;
        redraw();
      },
      { 'aria-pressed': String(explains) },
    );
  const its = rules && makeBoardParts({ el, button, press, section, redraw, head, says, board, rules, line: drawn });
  return (all) => {
    const on = !!rules?.on(),
      { asks, allowed, stopped } = sitesOf(all, rules),
      now = asks.filter(({ x }) => !x.refused),
      later = asks.filter(({ x }) => x.refused),
      ask = (r) =>
        line(
          { ...r, x: { ...r.x, says: [r.x.says, r.x.acts.find((y) => y.board)?.says].filter(Boolean).join(' ') } },
          r.x.link || r.x.host,
          r.x.icon || (r.x.key ? 'key' : 'globe'),
          !r.x.link,
          acts(r.c, r.x, true),
        );
    if (on && its.asking()) return its.starting();
    const listed = on ? new Set([...rules.own().open, ...rules.all().open]) : new Set(),
      inUse = () => [...new Set(allowed.map(({ x }) => x.net || hostOf(x.site)).filter(Boolean))].sort(),
      stop = (r) => {
        const { why, act } = its.stopped(r.how, r.x.net || r.x.host || r.x.site);
        return line(r, r.x.link || r.x.site || r.x.host, 'lock', false, [act], why);
      };
    return [
      head('Sites', board.name, about()),
      el(
        'div',
        { class: `v-changes a-sites${explains ? ' explains' : ''}` },
        says(),
        on ? its.ways(inUse) : null,
        explains
          ? el(
              'p',
              { class: 'v-quiet' },
              'A yes here is for that one card. It doesn’t lift what Users says an agent may do: the stricter of the two holds.',
            )
          : null,
        section('Waiting for you', now.map(ask)),
        section('You said not now', later.map(ask)),
        section('Stopped here', stopped.map(stop)),
        section(
          'Allowed',
          on ? its.allowed() : null,
          // One that's open only because a list opens it is said once, by that list.
          allowed
            .filter(({ x }) => x.back || !listed.has(x.site))
            .map((r) => line(r, r.x.site, r.x.icon, false, [takeBack(r.c, r.x)])),
        ),
        on ? section('Blocked', its.blocked()) : null,
      ),
      on ? its.foot() : '',
    ];
  };
}
