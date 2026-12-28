// What a board's agent is told, on the desk: the Instruction cards and their reader on the board "How agents work" (rules in step-rules.js, server in
// src/agents/instructions.js), and "What it's told" in a board's chat, which shows the very text.
import { api } from '../shared/api.js';
import { listOf, makeDoor, makeWho } from './front-door.js';
import { doorOf } from './door-rules.js';
import {
  MOST_ALL,
  MOST_ONE,
  RULES,
  START_DOOR,
  USUAL,
  fits,
  longest,
  partsOf,
  readerOf,
  titleOfTold,
  usualParts,
  wordsOf,
} from './step-rules.js';

export const WHY = {
  gone: 'The board How agents work is gone, with what you wrote there. Hetu’s own words count.',
  none: 'These are the words Hetu comes with. You can write your own.',
  empty: 'Nothing is plugged in or switched on for this board, so Hetu’s own words count.',
  long: 'The cards hold too much, so what counted before goes on counting.',
};
/** desk: as in steps.js, and boards(): [{ id, name }], go(card), here(): whether the open board is the one that counts, changed(): draw the others too, ais(): the connected AIs, or null, hides(): the ids of the cards marked Private, more(told): put an empty instruction there, answers what went wrong. Answers view(p): { root, refresh }. */
export function makeTold({ el, fill, iconButton }, desk) {
  const tick = (words, does) => {
    const box = el('input', { type: 'checkbox', onchange: () => does(box.checked) });
    return [box, el('label', { class: 'step-rule' }, box, words)];
  };
  const NOT_HERE = 'Only works on the board How agents work';

  function words(p) {
    let saving = 0;
    const mine = () => desk.pane(p.id) || p,
      save = (change) => {
        desk.save(p.id, change);
        desk.changed();
      };
    const box = el('textarea', {
      'aria-label': `${titleOfTold(p)}: what the agent is told`,
      maxlength: String(MOST_ONE),
      placeholder: START_DOOR[p.start]?.eg || 'What should it keep to?',
      onkeydown: (e) => e.stopPropagation(),
      oninput: () => {
        clearTimeout(saving);
        saving = setTimeout(put, 700);
      },
      onblur: () => {
        if (saving) put();
      },
    });
    function put() {
      clearTimeout(saving);
      saving = 0;
      if (box.value !== wordsOf(mine())) save({ says: box.value });
      refresh();
    }
    const usual = iconButton('undo', 'Back to Hetu’s words', () => {
        box.value = USUAL[p.usual].says;
        put();
      }),
      give = document.createTextNode(''),
      [on, onRow] = tick(give, (is) => save({ off: is ? undefined : true })),
      only = el('select', {
        'aria-label': 'On which board',
        onchange: () => save({ only: only.value || undefined }),
      }),
      asks = el('span', {}),
      who = makeWho({ el, fill }, { ais: desk.ais, now: mine, save: (list) => save({ who: list }) }),
      said = el('span', { class: 'card-said', role: 'status' });
    let listed = '';
    const root = el(
      'div',
      { class: 'card-root step-card' },
      el(
        'div',
        { class: 'card-look text' },
        el('label', { class: 'card-field' }, asks, box),
        el('div', { class: 'told-row' }, onRow, only, who.button),
        who.list,
      ),
      el('div', { class: 'card-bar' }, p.usual ? usual : null, said),
    );
    function refresh() {
      const now = mine(),
        boards = desk.boards(),
        layout = desk.layout(),
        is = JSON.stringify([boards, now.only]);
      if (!saving && document.activeElement !== box && box.value !== wordsOf(now)) box.value = wordsOf(now);
      usual.disabled = wordsOf(now) === USUAL[p.usual]?.says;
      on.checked = !now.off;
      if (is !== listed && document.activeElement !== only) {
        listed = is;
        const lost = now.only && !boards.some((b) => b.id === now.only);
        fill(only, [
          el('option', { value: '' }, 'On every board'),
          ...boards.map((b) => el('option', { value: b.id }, `Only on ${b.name}`)),
          ...(lost ? [el('option', { value: now.only }, 'Only on a board that’s gone')] : []),
        ]);
      }
      only.value = now.only || '';
      const into = (r) => !!r && layout.cables.some((c) => c.from === p.id && c.to === r.id),
        agent = into(readerOf(layout)),
        all = into(doorOf(layout));
      only.hidden = !agent && (all || !!now.start);
      who.button.hidden = !all && !now.start;
      const them = all || (!agent && !!now.start);
      asks.textContent = them ? (agent ? 'They’re all told' : 'Your AIs are told') : 'The agent is told';
      give.data = them ? 'Give it to them' : 'Give it to the agent';
      who.refresh();
      if (who.button.hidden) who.list.hidden = true;
      said.textContent = !desk.here()
        ? NOT_HERE
        : now.off
          ? 'Off'
          : !agent && !all
            ? 'Not plugged in, so nobody gets it'
            : all && desk.hides().has(p.id)
              ? 'Private, so no connected AI gets it'
              : agent && !fits(layout)
                ? 'Too much in all, so this may not count yet'
                : all && !wordsOf(now).trim()
                  ? 'Empty, so it isn’t sent'
                  : '';
    }
    return { root, refresh };
  }

  function reader(p) {
    const mine = () => desk.pane(p.id) || p,
      [on, onRow] = tick('Use these instructions', (is) => {
        desk.save(p.id, { off: is ? undefined : true });
        desk.changed();
      }),
      which = el('select', { 'aria-label': 'Whose text to show', onchange: () => refresh() }),
      one = iconButton('plus', 'New instruction', async () => {
        one.disabled = true;
        const no = await desk.more();
        one.disabled = false;
        if (no) said.textContent = no;
      }),
      list = el('div', { class: 'told-all' }),
      said = el('span', { class: 'card-said', role: 'status' });
    let drawn = '',
      listed = '';
    const root = el(
      'div',
      { class: 'card-root step-card' },
      el(
        'div',
        { class: 'card-look text' },
        el('div', { class: 'told-row' }, onRow, which),
        list,
        el('p', { class: 'step-notes' }, 'Don’t write a secret here: it can come out in an answer or in code.'),
      ),
      el('div', { class: 'card-bar' }, one, said),
    );
    function refresh() {
      const layout = desk.layout(),
        some = desk.boards().filter((b) => layout.panes.some((x) => x.app === 'told' && x.only === b.id)),
        is = JSON.stringify(some);
      if (is !== listed) {
        listed = is;
        const was = which.value;
        fill(which, [
          el('option', { value: '' }, 'On every board'),
          ...some.map((b) => el('option', { value: b.id }, `On ${b.name}`)),
        ]);
        which.value = some.some((b) => b.id === was) ? was : '';
      }
      which.hidden = !some.length;
      one.disabled = !desk.here();
      on.checked = !mine().off;
      const first = readerOf(layout)?.id === p.id,
        own = first ? partsOf(layout, which.value) : [],
        parts = own.length ? own : usualParts(),
        now = JSON.stringify(parts);
      if (now !== drawn) {
        drawn = now;
        fill(list, listOf(el, parts, desk.go));
      }
      said.textContent = !desk.here()
        ? NOT_HERE
        : !first
          ? 'Another reader stands higher, and only that one counts'
          : !fits(layout)
            ? `Too much: ${longest(layout)} of ${MOST_ALL} characters. What counted before goes on counting.`
            : !own.length
              ? 'Nothing plugged in or on, so Hetu’s own words count'
              : `${longest(layout)} of ${MOST_ALL} characters`;
    }
    return { root, refresh };
  }

  const rules = () => ({
    root: el(
      'div',
      { class: 'card-root step-card' },
      el(
        'div',
        { class: 'card-look text' },
        el('p', { class: 'step-notes' }, 'These come first, whatever the cards say. Hetu’s code keeps to them.'),
        el(
          'ul',
          { class: 'told-list' },
          RULES.map((r) => el('li', {}, r)),
        ),
      ),
    ),
    refresh() {},
  });
  const door = makeDoor({ el, fill, iconButton }, desk);
  return (p) =>
    p.told === 'board' ? reader(p) : p.told === 'door' ? door(p) : p.told === 'rules' ? rules() : words(p);
}

/** "What it's told" in the chat of a board: its button for the chat's heading, and what it opens. orders: { board, open(card): lead to that card, or to the board }. */
export function makeToldIn({ el, fill, iconButton }, { board, open }) {
  const root = el('section', { class: 'talk-told', 'aria-label': 'What it’s told', hidden: true });
  let shown = false,
    now = null;
  const sign = iconButton('scroll', 'What it’s told', () => turn(!shown), { 'aria-expanded': 'false' });
  const word = (name, does) =>
    el(
      'button',
      {
        type: 'button',
        class: 'talk-word',
        onclick: async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          const no = await does();
          b.disabled = false;
          if (no) root.append(el('p', { class: 'card-said bad', role: 'status' }, no));
        },
      },
      name,
    );
  function draw() {
    // What was written there and doesn't count any more is said without a press.
    const loud = now && ['gone', 'long'].includes(now.why);
    root.hidden = !shown && !loud;
    if (root.hidden) return;
    fill(
      root,
      [
        now?.why ? el('p', { class: 'told-why' }, WHY[now.why]) : null,
        !shown
          ? word('See what it’s told', () => turn(true))
          : now
            ? [
                listOf(el, now.parts, open),
                el(
                  'p',
                  { class: 'told-why' },
                  'Hetu’s own rules come before these. A change counts from your next message.',
                ),
                word(now.board && now.why !== 'none' ? 'Change it on its board' : 'Write your own', () => open('')),
              ]
            : el('p', { class: 'told-why' }, 'Loading…'),
      ].flat(),
    );
  }
  async function look() {
    const r = await api(`/desk/api/steps?told=${encodeURIComponent(board)}`).catch(() => null),
      d = r?.ok ? await r.json().catch(() => null) : null;
    if (d) now = d;
    draw();
  }
  function turn(is) {
    shown = is;
    sign.setAttribute('aria-expanded', String(is));
    draw();
    if (is) look();
  }
  look();
  return { sign, root };
}
