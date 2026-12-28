// Cards pinned to Hetu's own bar, as a way to them: an icon and the name they gave there, and a press goes to the card. The server keeps them
// (src/boards/bar.js), with whether the shield of the agents they trust and the tokens used are in the bar. readouts.js puts the rows in their place, with
// the values pinned from cards. A card's own words never get in here, and a press runs, opens and answers nothing.
import { api } from '../shared/api.js';
import { MOST_CARDS, MOST_NAME, nameOf } from './bar-rules.js';

/** What the two rows of Hetu's own are, and what's said once one is taken out. */
const OWN = {
  tokens: {
    name: 'Tokens used',
    out: 'Out of the bar. Hetu’s menu still has Tokens used, and so has the bar once the AI runs are used up.',
  },
  trust: {
    name: 'Trusted agents',
    out: 'Out of the bar until you trust another agent. Hetu’s menu still has the list, and so has the System board.',
  },
};

/**
 * now(): what's in the bar, as the server said it last, or null where there's none of this. heard(bar): keep and draw what it says now.
 * whatOf(p): 'tokens' or 'trust' for a card that stands for one of those rows. any(what): whether there's something to show in it. away(what): whether its row isn't shown now. trusts(): the ids of who is trusted now. idOf(p): the card's
 * own id. titleOf, iconOf: of a card. boardName(id). go(card): shows it. ask: asks for a name (library.js).
 */
export function makePins(
  { el, fill, icon, iconButton, flash },
  { now, heard, offline, whatOf, any, away, trusts, idOf, titleOf, iconOf, boardName, go, ask },
) {
  const nodes = new Map();
  let asking = 0;
  async function call(method, body) {
    const mine = ++asking;
    try {
      const r = await api(
          '/desk/api/bar',
          method === 'GET'
            ? undefined
            : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
        ),
        got = await r.json().catch(() => ({}));
      if (r.ok && got.bar && mine === asking) heard(got.bar); // an older answer may be from before a newer change
      return { ok: r.ok, ...got };
    } catch {
      return { ok: false, error: 'Hetu can’t be reached just now.' };
    }
  }
  /** Changes it, and says so if that didn't work. */
  async function change(method, body) {
    const r = await call(method, body);
    if (!r.ok) flash(r.error || 'That didn’t work.');
    return r;
  }

  const cards = () => now()?.cards || [],
    find = (id) => cards().find((c) => c.card === id);
  /** Whether a row of Hetu's own is in the bar. For the shield: not once it was taken out for everyone trusted now. */
  const isIn = (what) => (what === 'tokens' ? !now().out.tokens : trusts().some((id) => !now().out.trust.includes(id)));
  async function put(what, on) {
    const r = await change('PUT', { what, on });
    if (r.ok && !on) flash(OWN[what].out);
    else if (r.ok && away(what)) flash('Pinned. It shows on boards that used tokens in the last 24 hours.');
    return r;
  }

  function row(c) {
    let b = nodes.get(c.card);
    if (!b)
      nodes.set(
        c.card,
        (b = el('button', {
          type: 'button',
          class: 'pinned-value pinned-card',
          'data-pin': c.card,
          onclick: () => go(c.card),
        })),
      );
    const title = `${c.name}, on ${boardName(c.board) || 'another board'}`,
      seen = JSON.stringify([c.name, c.icon, title]);
    if (b.dataset.seen !== seen) {
      b.dataset.seen = seen;
      b.title = title;
      b.setAttribute('aria-label', `Go to ${title}`);
      fill(b, icon(c.icon), el('span', { class: 'out-name' }, c.name));
    }
    return b;
  }
  const OUT = 'Take out of Hetu’s bar',
    IN = 'Pin to Hetu’s bar';
  return {
    /** The rows, in order. */
    rows() {
      const all = cards();
      for (const id of nodes.keys()) if (!all.some((c) => c.card === id)) nodes.delete(id);
      return all.map(row);
    },
    /** What the server's latest news says of it: another device may have changed it, or a card is gone or back. */
    news(rev = '') {
      if (now() && rev !== now().rev) call('GET');
    },
    /** For a card's menu. */
    item(p) {
      if (!now()) return null;
      const what = whatOf(p),
        off = offline();
      if (what)
        return any(what)
          ? {
              label: isIn(what)
                ? `Take “${OWN[what].name}” out of Hetu’s bar`
                : `Pin “${OWN[what].name}” to Hetu’s bar`,
              icon: 'pin',
              disabled: off,
              onSelect: () => put(what, !isIn(what)),
            }
          : null;
      const card = idOf(p),
        full = cards().length >= MOST_CARDS;
      if (find(card)) return { label: OUT, icon: 'pin', disabled: off, onSelect: () => change('DELETE', { card }) };
      return {
        label: full ? `Hetu’s bar is full: ${MOST_CARDS} cards` : `${IN}…`,
        icon: 'pin',
        disabled: off || full,
        onSelect: () =>
          ask({
            title: IN,
            name: nameOf(titleOf(p)),
            about: false,
            most: MOST_NAME,
            note: 'Its icon and this name stay in the bar on every board. A press goes to the card.',
            ways: [['Pin', (name) => call('POST', { card, name, icon: iconOf(p) })]],
          }),
      };
    },
    /** The pin in the window of a row of Hetu's own, and on its card: pressed while that's in the bar. */
    button(what) {
      if (!now() || !any(what)) return null;
      const on = isIn(what),
        b = iconButton(
          'pin',
          on ? OUT : IN,
          async () => {
            b.disabled = true;
            await put(what, !on);
            b.disabled = false;
          },
          { 'aria-pressed': String(on), class: 'icon bar-pin' },
        );
      b.disabled = offline();
      return b;
    },
    /** For the menu of a row: of a card's, or of Hetu's own. open(): what a press on that does. */
    menu(node) {
      const c = find(node.dataset.pin),
        i = cards().indexOf(c),
        off = offline();
      if (!c) return null;
      const move = (by) => change('PUT', { card: c.card, by });
      return {
        title: c.name,
        items: [
          { label: `Go to it, on ${boardName(c.board) || 'its board'}`, icon: 'aim', onSelect: () => go(c.card) },
          'sep',
          {
            label: 'Rename…',
            icon: 'pencil',
            disabled: off,
            onSelect: () =>
              ask({
                title: 'Rename',
                name: c.name,
                about: false,
                most: MOST_NAME,
                restore: node,
                note: 'Only here in the bar. The card keeps its own name.',
                ways: [['Save', (name) => call('PUT', { card: c.card, name })]],
              }),
          },
          i ? { label: 'Move up', icon: 'up', disabled: off, onSelect: () => move(-1) } : null,
          i < cards().length - 1
            ? { label: 'Move down', icon: 'unfold', disabled: off, onSelect: () => move(1) }
            : null,
          'sep',
          { label: OUT, icon: 'pin', disabled: off, onSelect: () => change('DELETE', { card: c.card }) },
        ].filter(Boolean),
      };
    },
    ownMenu(what, open) {
      if (!now()) return null;
      return {
        title: OWN[what].name,
        items: [
          { label: 'Show the list', icon: what === 'trust' ? 'shield' : 'tokens', onSelect: open },
          'sep',
          { label: OUT, icon: 'pin', disabled: offline(), onSelect: () => put(what, false) },
        ],
      };
    },
  };
}
