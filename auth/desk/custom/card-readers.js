// The line at the foot of a custom card's versions (card-versions.js) that says which agents may read them, with a menu to let one, or take it back. The server keeps
// each yes (src/agents/histories.js): for this card, that agent, and what there is up to the time the list was read.
import { endsAt } from '../agents/up-to.js';
import { late } from '../shared/late.js';

const CHAT = 'agent'; // Claude Code in this card's Work chat has no connection of its own

/** What the line says. x: what the server answers, { may, agents: [{ conn, name }], readers: [{ conn, up_to }], opened }. last: when the newest version was kept. */
export const lineOf = (x, last) =>
  !x.may
    ? 'Closed to agents'
    : !x.readers.length
      ? 'No agent can read these'
      : x.readers.length === 1
        ? `${nameOf(x, x.readers[0].conn).replace(' in its chat', '')} can read ${x.readers[0].up_to < last || x.opened ? 'some' : 'these'}`
        : `${x.readers.length} agents can read ${x.readers.some((r) => r.up_to < last) || x.opened ? 'some' : 'these'}`;
const nameOf = (x, conn) =>
  conn === CHAT ? 'Claude Code in its chat' : x.agents.find((a) => a.conn === conn)?.name || 'An AI';

/** Answers { root, load(at) }. ask(body): the server's answer, with a body it's a yes or taking one back. dialog(): the window it's in. openMenu: menu.js's. */
export function makeCardReaders({ el, fill, icon, openMenu, ask, dialog }) {
  let x = null,
    last = 0;
  const said = el('span', { 'aria-live': 'polite' }),
    root = el(
      'button',
      { type: 'button', class: 'v-sealed v-readers', hidden: true, 'aria-haspopup': 'menu', onclick: () => show() },
      icon('spark'),
      said,
    );
  function draw(wrong = '') {
    root.hidden = !x || !last; // nothing older, nothing to read
    if (root.hidden) return;
    root.disabled = !x.may;
    root.classList.toggle('bad', !!wrong);
    fill(said, wrong || lineOf(x, last));
  }
  async function send(conn, on) {
    const r = await ask({ conn, on, up_to: x.up_to });
    if (r.ok) x = { ...r, up_to: x.up_to }; // the list on the screen is still the one from then
    draw(r.ok ? '' : r.error || 'That didn’t work. Try again in a moment.');
  }
  function show() {
    const r = root.getBoundingClientRect(),
      all = [{ conn: CHAT }, ...x.agents],
      came = performance.now(),
      press = (conn, on) => late(() => send(conn, on), came); // the second half of a double press on the line isn't a yes
    openMenu(
      r.left,
      r.top - 4,
      [
        { hint: true, label: 'Let an agent read what this card had in it' },
        ...all.map(({ conn }) => {
          const has = x.readers.find((y) => y.conn === conn),
            label = nameOf(x, conn);
          if (!has) return { label, checked: false, onSelect: press(conn, true) };
          return {
            label,
            checked: true,
            icon: 'check',
            says: `to ${endsAt(has.up_to)}`,
            items: () => [
              last > has.up_to ? { label: 'Newer ones too', icon: 'plus', onSelect: press(conn, true) } : null,
              { label: 'Take back', icon: 'close', onSelect: press(conn, false) },
            ],
          };
        }),
        'sep',
        {
          hint: true,
          label: `It covers what’s here now, and for newer ones it asks again. What an agent reads can go to the company that runs it.${x.opened ? ' What the card had while it was closed to agents stays closed.' : ''}`,
        },
      ],
      {
        title: 'Agents that can read these',
        icon: (name) => (name ? icon(name) : null),
        up: true,
        into: dialog(),
        by: root,
        restore: root,
      },
    );
  }
  return {
    root,
    /** at: when the newest version was kept, or 0. */
    async load(at) {
      last = at;
      const r = await ask();
      x = r.ok ? r : null; // not an owner, or a board on this computer: no line
      draw();
    },
  };
}
