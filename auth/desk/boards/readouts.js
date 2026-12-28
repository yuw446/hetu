// Values from custom cards in Hetu's own bars: an overall balance, say. They pin one from the menu of a card's text outlet, and Hetu draws it:
// a name, a number and a unit, never a card's own page or words. The pins and their last values are on the server (src/boards/pinned.js). A page keeps
// only the names in this browser, so that the bar has its height from the start; no value is kept here, nor asked for while the eye is closed.
import { api } from '../shared/api.js';
import { MOST, MOST_LABEL, readOut, written } from './readout-rules.js';

const DAY = 864e5,
  HOUR = 36e5,
  SETTLE = 2500;
const idOf = (p) => `${p.card} ${p.outlet}`;
const HALTED = {
  changed: 'Its code changed, so nothing new is taken until you keep it',
  reached: 'People’s feedback, or what the connected AIs do, reaches its card now, so nothing new is taken',
  stopped: 'Its card gives nothing out now',
};

/**
 * box: the bar's place for them. place, narrow, list: where the boards' tabs are, and the list of them on a phone. on: whether there are any for
 * this person here. open: whether a card is on the open board. textOf, codeOf: what a card there gives out, and the code it runs (made.js).
 * shortcuts(): the rows of the cards pinned there (pins.js), which stand under the values.
 * titleOf, feeds: a pin's board, and the names of the cards plugged into its card. go: shows the card. ask: asks for a name (library.js).
 */
export function makeReadouts(
  { el, fill, icon, iconButton, openMenu, menuIcon, flash },
  { box, place, narrow, list, on, offline, who, open, textOf, codeOf, titleOf, feeds, go, ask, shortcuts = () => [] },
) {
  let pins = [],
    hidden = false,
    known = '',
    timer = 0,
    begun = false;
  const KEY = () => `hetu-desk:readouts:${who()}`,
    nodes = new Map(),
    said = new Map(),
    refused = new Map();
  const save = () => {
    try {
      localStorage.setItem(
        KEY(),
        JSON.stringify({
          hidden,
          pins: pins.map(({ card, outlet, board, label, unit, icon }) => ({ card, outlet, board, label, unit, icon })),
        }),
      );
    } catch {}
  };

  async function call(method, body, way = '') {
    try {
      const r = await api(
        `/desk/api/pinned${way}${hidden ? '?hidden' : ''}`,
        method === 'GET'
          ? undefined
          : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      );
      return { status: r.status, ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, status: 0, error: 'Hetu can’t be reached just now.' };
    }
  }
  /** The server's answer, unless the eye was closed or opened since it was asked. */
  function take(r, asked) {
    if (!r.ok || !Array.isArray(r.pins)) return;
    if (asked !== hidden) return refresh();
    pins = r.pins;
    save();
    draw();
    hear();
  }
  const refresh = async () => {
    const asked = hidden;
    take(await call('GET'), asked);
  };
  /** Changes a pin, and says so if that didn't work. */
  async function change(method, body) {
    const asked = hidden,
      r = await call(method, body);
    take(r, asked);
    if (!r.ok) flash(r.error || 'That didn’t work.');
    return r;
  }

  /** What its card gives out right now, or null: on the open board only, once its code is let run, and in the unit they pinned. */
  function reading(p) {
    if (p.why || !open(p) || !codeOf(p.card)) return null;
    const x = readOut(textOf(p.card, p.outlet));
    return x?.unit === p.unit ? x : null;
  }

  function hide() {
    hidden = !hidden;
    if (hidden)
      for (const p of pins) {
        delete p.value;
        delete p.state;
        delete p.missing;
        delete p.at;
      }
    save();
    draw();
    if (!hidden) refresh();
  }
  const eye = iconButton('eye', '', hide, { class: 'icon out-eye' }),
    under = el('div', { class: 'outs', role: 'group', 'aria-label': 'Pinned' }),
    heads = new Map();
  const head = (home) => {
    if (!heads.has(home)) heads.set(home, el('div', { class: 'outs-head' }, el('span', {}, 'Pinned')));
    const h = heads.get(home),
      some = values().length > 0;
    if (!some) {
      if (eye.parentNode === h) eye.remove();
    } else if (eye.parentNode !== h) h.append(eye);
    return h;
  };

  const values = () => (begun && on() ? pins : []);

  function tip(p, x, live, text) {
    if (hidden) return `${p.label}, hidden`;
    const at = p.at
      ? new Date(p.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : '';
    return [
      `${p.label} ${text}`,
      x.missing ? `${x.missing} missing` : '',
      live ? 'Live: its board is open' : p.why ? HALTED[p.why] : at ? '' : 'Nothing yet: open its board once',
      !live && at ? `From ${at}` : '',
      p.hosts?.length ? `It asks ${p.hosts.join(', ')}` : '',
      p.given ? 'Its code is someone else’s' : '',
    ]
      .filter(Boolean)
      .join('. ');
  }
  function row(p, short) {
    let b = nodes.get(idOf(p));
    if (!b) nodes.set(idOf(p), (b = el('button', { type: 'button', 'data-out': idOf(p), onclick: () => press(b) })));
    const now = reading(p),
      x = hidden ? {} : now || p,
      live = !!now,
      text = hidden ? '••••' : written(x.value, p.unit, short);
    const days = hidden || live || !p.at ? 0 : Math.floor((Date.now() - p.at) / DAY),
      name = tip(p, x, live, text),
      changed = p.why === 'changed';
    const looks = `pinned-value${x.state === 'low' && !p.why ? ' low' : ''}${days || (p.why && !hidden) ? ' old' : ''}`,
      seen = JSON.stringify([looks, p.icon, p.label, text, days, x.missing, changed, name]);
    if (b.dataset.seen === seen) return b;
    b.dataset.seen = seen;
    b.className = looks;
    b.title = name;
    b.setAttribute('aria-label', name);
    const mark = changed ? '!' : x.missing ? '?' : '';
    fill(
      b,
      icon(p.icon),
      el('span', { class: 'out-name' }, p.label),
      days ? el('span', { class: 'out-age' }, `${days}d`) : null,
      el('span', { class: 'out-value' }, text, mark ? el('sup', {}, mark) : null),
    );
    return b;
  }
  /** Puts them in their place. What's there already stays, so that a press isn't lost while a number runs. */
  function into(home, short, cards) {
    const all = [head(home), ...values().map((p) => row(p, short)), ...cards];
    if (all.length !== home.children.length || all.some((x, i) => x !== home.children[i])) {
      const had = home.contains(document.activeElement) ? document.activeElement : null;
      fill(home, all);
      had?.focus({ preventScroll: true });
    }
  }
  function draw() {
    const at = place(),
      cards = shortcuts(),
      some = values().length + cards.length > 0;
    for (const [id] of nodes) if (!pins.some((p) => idOf(p) === id)) nodes.delete(id);
    box.hidden = !some || at === 'phone';
    if (!some) return under.remove();
    const words = hidden ? 'Show the values' : 'Hide the values',
      is = hidden ? 'eyeoff' : 'eye';
    if (eye.dataset.is !== is) {
      eye.dataset.is = is;
      fill(eye, icon(is));
      eye.title = words;
      eye.setAttribute('aria-label', words);
    }
    if (at !== 'phone') {
      under.remove();
      return into(box, at === 'side' ? narrow() : innerWidth < 1000, cards);
    }
    const l = list();
    into(under, false, cards); // on a phone they're under the boards, in the list the board's name opens
    if (l && l.lastElementChild !== under) l.append(under);
  }

  /** Tells the server what the open board's cards give out, once that has settled. */
  function hear() {
    if (!begun || !on() || !pins.length) return;
    draw();
    if (!timer && !offline() && pins.some(untold)) timer = setTimeout(tell, SETTLE);
  }
  function untold(p) {
    const x = reading(p),
      s = said.get(idOf(p));
    return (
      !!x &&
      refused.get(idOf(p)) !== codeOf(p.card).stamp &&
      (!s || s.at < Date.now() - HOUR || s.what !== JSON.stringify([x.value, x.state, x.missing]))
    );
  }
  async function tell() {
    let stale = false;
    for (const p of pins.filter(untold)) {
      const { value, state, missing } = reading(p) || {},
        { stamp } = codeOf(p.card) || {};
      if (!stamp || value === undefined) continue;
      const r = await call(
        'PUT',
        { card: p.card, outlet: p.outlet, unit: p.unit, value, state, missing, stamp },
        '/value',
      );
      if (r.ok) {
        said.set(idOf(p), { what: JSON.stringify([value, state, missing]), at: Date.now() });
        if (!hidden) Object.assign(p, { value, state, missing, at: r.at });
      } else if (r.status === 409 || r.status === 404) {
        refused.set(idOf(p), stamp);
        stale = true;
      }
    }
    timer = 0;
    if (stale) refresh();
    else if (!offline() && pins.some(untold)) timer = setTimeout(tell, SETTLE);
  }

  const pinOf = (node) => pins.find((p) => idOf(p) === node.dataset.out);
  const out = (p) => ({ label: 'Take out of the bar', icon: 'pin', onSelect: () => change('DELETE', p) });
  /** Keeping new code takes having it in front of them: it runs on the open board. */
  const keeps = (p) => {
    const seen = open(p) && codeOf(p.card)?.stamp === p.stamp;
    return {
      label: seen ? 'Keep it in the bar' : 'Keep it: look at the card first',
      icon: 'check',
      disabled: !seen,
      onSelect: () => {
        refused.clear();
        change('PUT', { card: p.card, outlet: p.outlet, keep: p.stamp });
      },
    };
  };
  function press(b) {
    const p = pinOf(b);
    if (!p) return;
    if (p.why !== 'changed') return go(p);
    const r = b.getBoundingClientRect();
    openMenu(
      r.left,
      r.bottom + 4,
      [
        { label: 'Its code changed. Last value', disabled: true },
        { label: 'Look at the card', icon: 'aim', onSelect: () => go(p) },
        keeps(p),
        'sep',
        out(p),
      ],
      { title: `${p.label}: its code changed`, icon: menuIcon, restore: b },
    );
  }
  function rename(p) {
    ask({
      title: 'Rename',
      name: p.label,
      about: false,
      most: MOST_LABEL,
      restore: nodes.get(idOf(p)),
      ways: [
        [
          'Save',
          async (label) => {
            const asked = hidden,
              r = await call('PUT', { card: p.card, outlet: p.outlet, label });
            take(r, asked);
            return r;
          },
        ],
      ],
    });
  }
  return {
    draw,
    hear,
    /** Once the desk knows who this is. */
    begin() {
      if (!on()) return;
      begun = true;
      try {
        const k = JSON.parse(localStorage.getItem(KEY()));
        if (k) {
          hidden = !!k.hidden;
          pins = Array.isArray(k.pins) ? k.pins : [];
        }
      } catch {}
      draw();
      refresh();
    },
    /** What the server said of the pins with its latest news: another device may have changed them. */
    heard(rev = '') {
      if (!begun) return;
      if (rev !== known) {
        known = rev;
        refresh();
      } else hear();
    },
    /** For the menu of a card's outlet: pinning it, once what it gives out is a value. */
    items(card, outlet, itsIcon) {
      if (!begun || !on() || offline()) return [];
      const is = pins.find((p) => p.card === card && p.outlet === outlet),
        x = readOut(textOf(card, outlet)),
        code = codeOf(card);
      if (is) return ['sep', { label: 'Take out of Hetu’s bar', icon: 'pin', onSelect: () => change('DELETE', is) }];
      if (!x || !code) return [];
      const full = pins.length >= MOST;
      return [
        'sep',
        {
          label: full ? `Hetu’s bar is full: ${MOST} values` : 'Pin to Hetu’s bar…',
          icon: 'pin',
          disabled: full,
          onSelect: () =>
            ask({
              title: 'Pin to Hetu’s bar',
              name: x.label,
              about: false,
              most: MOST_LABEL,
              note: 'Agents can’t read what’s in this card from then on, nor in the cards it feeds. That stays so if you take it out of the bar again.',
              ways: [
                [
                  'Pin',
                  async (label) => {
                    const asked = hidden,
                      r = await call('POST', { card, outlet, label, unit: x.unit, icon: itsIcon, stamp: code.stamp });
                    take(r, asked);
                    return r;
                  },
                ],
              ],
            }),
        },
      ];
    },
    menu(node) {
      const p = pinOf(node),
        i = pins.indexOf(p);
      if (!p) return null;
      const from = feeds(p),
        move = (by) => change('PUT', { card: p.card, outlet: p.outlet, by });
      return {
        title: p.label,
        items: [
          { label: `Go to ${titleOf(p)}`, icon: 'aim', onSelect: () => go(p) },
          from.length
            ? {
                label: `Fed by ${from.slice(0, 4).join(', ')}${from.length > 4 ? ` and ${from.length - 4} more` : ''}`,
                disabled: true,
              }
            : null,
          ...(p.why === 'changed' ? [keeps(p)] : []),
          'sep',
          { label: 'Rename…', icon: 'pencil', disabled: offline(), onSelect: () => rename(p) },
          { label: hidden ? 'Show the values' : 'Hide the values', icon: hidden ? 'eye' : 'eyeoff', onSelect: hide },
          i ? { label: 'Move up', icon: 'up', disabled: offline(), onSelect: () => move(-1) } : null,
          i < pins.length - 1
            ? { label: 'Move down', icon: 'unfold', disabled: offline(), onSelect: () => move(1) }
            : null,
          'sep',
          { ...out(p), disabled: offline() },
        ].filter(Boolean),
      };
    },
  };
}
