// The front door on the desk: the reader "Every AI I connect" on the board "How agents work", which shows the very text, and "Who reads it" on an
// instruction that's plugged into it (rules in door-rules.js, server in src/agents/front-door.js).
import { MOST_ALL, textOf, whoOf } from './step-rules.js';
import { MOST_SAID, doorFor, doorOf } from './door-rules.js';

/** The parts as an agent gets them. go(card): lead to a card, or null. */
export const listOf = (el, parts, go) =>
  el(
    'ol',
    { class: 'told-list' },
    parts.map((p) =>
      el(
        'li',
        {},
        go && p.card
          ? el('button', { type: 'button', class: 'talk-word', onclick: () => go(p.card) }, p.name)
          : el('b', {}, p.name),
        el('p', {}, p.do),
      ),
    ),
  );

/** What stands on the button: ais as in makeWho. */
export function whoSays(who, ais) {
  if (!who) return 'Every AI';
  const there = ais.filter((a) => who.includes(a.conn));
  return !there.length ? 'Nobody' : there.length === 1 ? `Only ${there[0].name}` : `Only ${there.length} AIs`;
}
/** "Who reads it" on an instruction. ais(): [{ conn, name }], or null until the server said. now(): its card, save(who): the connections, or undefined for every one. */
export function makeWho({ el, fill }, { ais, now, save }) {
  let open = false,
    drawn = '';
  const button = el('button', {
      type: 'button',
      class: 'door-who',
      onclick: () => {
        open = !open;
        refresh();
      },
    }),
    list = el('div', { class: 'door-ais', role: 'group', 'aria-label': 'Who reads it' });
  const row = (name, on, does) =>
    el(
      'label',
      { class: 'step-rule' },
      el('input', { type: 'checkbox', checked: on || undefined, onchange: (e) => does(e.currentTarget.checked) }),
      name,
    );
  function refresh() {
    const who = whoOf(now()),
      all = ais(),
      is = JSON.stringify([who, all, open]);
    if (is === drawn) return;
    drawn = is;
    button.textContent = all ? whoSays(who, all) : who ? 'Some AIs' : 'Every AI';
    button.setAttribute('aria-label', `Who reads it: ${button.textContent}`);
    button.setAttribute('aria-expanded', String(open));
    list.hidden = !open;
    if (!open) return;
    const at = [...list.querySelectorAll('input')].indexOf(document.activeElement),
      put = (conn, on) => save(on ? [...(who || []), conn] : who.filter((c) => c !== conn)),
      gone = (who || []).filter((c) => all && !all.some((a) => a.conn === c));
    fill(list, [
      row('Every AI I connect', !who, (on) => save(on ? undefined : [])),
      ...(all || []).map((a) => row(a.name, !!who?.includes(a.conn), (on) => put(a.conn, on))),
      ...gone.map((c) => row('An AI that’s gone', true, (on) => put(c, on))),
    ]);
    list.querySelectorAll('input')[at]?.focus();
  }
  return { button, list, refresh };
}

/** The reader's card. desk: as in told.js. */
export function makeDoor({ el, fill, iconButton }, desk) {
  return (p) => {
    const mine = () => desk.pane(p.id) || p,
      on = el('input', {
        type: 'checkbox',
        onchange: () => {
          desk.save(p.id, { off: on.checked ? undefined : true });
          desk.changed();
        },
      }),
      which = el('select', { 'aria-label': 'Whose text to show', onchange: () => refresh() }),
      one = iconButton('plus', 'New instruction', async () => {
        one.disabled = true;
        const no = await desk.more('door-new');
        one.disabled = false;
        if (no) said.textContent = no;
      }),
      room = el('span', {}),
      first = el('div', {}),
      rest = el('div', {}),
      after = el('h3', { class: 'door-part' }, 'Right after, with start_here'),
      said = el('span', { class: 'card-said', role: 'status' });
    let drawn = '',
      listed = '';
    const root = el(
      'div',
      { class: 'card-root step-card' },
      el(
        'div',
        { class: 'card-look text' },
        el('div', { class: 'told-row' }, el('label', { class: 'step-rule' }, on, 'Give them this'), which),
        el('div', { class: 'told-all' }, el('h3', { class: 'door-part' }, 'As it connects', room), first, after, rest),
        el(
          'p',
          { class: 'step-notes' },
          'Don’t write a secret here: it goes to the company that runs the AI. An app may keep old words until it connects again.',
        ),
      ),
      el('div', { class: 'card-bar' }, one, said),
    );
    function refresh() {
      const layout = desk.layout(),
        kept = new Set(layout.panes.filter((x) => x.app === 'told').flatMap((x) => whoOf(x) || [])),
        some = (desk.ais() || []).filter((a) => kept.has(a.conn)),
        is = JSON.stringify(some);
      if (is !== listed) {
        listed = is;
        const was = which.value;
        fill(which, [
          el('option', { value: '' }, some.length ? 'Any other AI' : 'Every AI'),
          ...some.map((a) => el('option', { value: a.conn }, a.name)),
        ]);
        which.value = some.some((a) => a.conn === was) ? was : '';
      }
      which.hidden = !some.length;
      one.disabled = !desk.here();
      on.checked = !mine().off;
      const counts = doorOf(layout)?.id === p.id,
        {
          said: now,
          parts,
          over,
        } = counts ? doorFor(layout, which.value, desk.hides()) : { said: [], parts: [], over: 0 },
        later = parts.slice(now.length),
        text = JSON.stringify([now, later]);
      if (text !== drawn) {
        drawn = text;
        const empty = (words) => el('p', { class: 'step-notes' }, words);
        room.textContent = `${now.length ? textOf(now).length : 0} of ${MOST_SAID}`;
        fill(
          first,
          now.length
            ? listOf(el, now, desk.go)
            : empty(
                later.length
                  ? 'The first card is too long for this.'
                  : 'Nothing yet. A card you leave empty isn’t sent.',
              ),
        );
        after.hidden = rest.hidden = !later.length;
        fill(rest, later.length ? listOf(el, later, desk.go) : []);
      }
      said.textContent = !desk.here()
        ? 'Only works on the board How agents work'
        : !counts
          ? 'Another reader stands higher, and only that one counts'
          : mine().off
            ? 'Off'
            : over
              ? `Too much: ${over === 1 ? 'the last card is' : `the last ${over} cards are`} left out`
              : `${parts.length ? textOf(parts).length.toLocaleString() : 0} of ${MOST_ALL.toLocaleString()} characters`;
    }
    return { root, refresh };
  };
}
