// Users, a tab of the board's window (boards/board-cards.js): what each of the board's users may do there. The owner's own agents: a line for all of them, Work chats
// too, and one for each connected AI. And people the board is shared live with, once that's set up (board-people.js here). The words are in user-levels.js, and the server keeps to it (src/agents/board-users.js).
// A press counts at once. One that allows more brings the check that it's you (shared/api.js). No tool of an agent's opens this or answers in it.
import { api } from '../shared/api.js';
import { colourCss } from '../cards/dress.js';
import { peopleOf } from './board-people.js';
import { readingPart } from './board-reads.js';
import { LEADS_TO, LEAD_KINDS, LEVEL_LEADS, moreLeads } from './level-kinds.js';
import { RISKS } from './risks.js';
import {
  ALL,
  ALL_BOARDS,
  ALL_UNSET,
  CHATS_TOO,
  CUSTOM,
  GROUP,
  LEAD_SAYS,
  LEVELS,
  MAY,
  SAID,
  THEIR_AI,
  UNSET,
} from './user-levels.js';

const AWAY = 'Hetu’s server can’t be reached. Try again.';
/** Why an agent without a level of its own has what it has (by, as the server says it), when it's not just the group's. */
const BY = {
  twin: 'An AI of the same name has a stricter level here, so that counts for this one too, until you choose one.',
  copy: 'This board is a copy of one with stricter levels, so those count here too, until you choose one.',
  wide: 'This AI has a stricter level for all boards, so that counts here too, until you choose one.',
  new: 'You connected this AI after you set My agents for all boards, so it asks first, until you choose a level.',
};

/** The tab: { list, panel, load(), changed(), gone() }. face(kind): the icon of a kind of AI. user: the one to begin with. */
export function usersPart(frame, { el, fill, icon, iconButton, board, face, user = '' }) {
  let state = null,
    at = board.id, // or ALL
    chosen = user || GROUP,
    told = '',
    explains = false, // a sentence under each row
    busy = '', // the button whose press is on its way
    gone = false;
  const list = el('div', { class: 'v-list u-list' }),
    panel = el('section', { class: 'v-panel', 'aria-label': 'What it may do', tabindex: '-1' });

  /** Ask the server, or tell it. What went wrong is said above the levels. */
  async function send(body) {
    const where = at;
    told = '';
    try {
      const r = await api(
          `/desk/api/ais/users${body ? '' : `?board=${encodeURIComponent(where)}`}`,
          body && {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ board: where, ...body }),
          },
        ),
        got = await r.json();
      if (where !== at) return; // the other one was chosen meanwhile
      if (r.ok) state = got;
      else told = got.error || AWAY;
    } catch {
      if (where !== at) return;
      told = AWAY;
    }
    busy = '';
    if (!gone) draw();
  }
  function press(key, body) {
    if (busy) return;
    busy = key;
    draw();
    send(body);
  }

  /** This board, or all of them. The window's title says which, so nobody changes every board while thinking it's one. */
  function go(where) {
    if (busy || where === at) return;
    at = where;
    state = null;
    told = '';
    frame.title(at === ALL ? ALL_BOARDS : '');
    draw();
    list.querySelector('.u-where [aria-pressed="true"]')?.focus({ preventScroll: true });
    send();
  }
  const where = () =>
    el(
      'div',
      { class: 'v-tabs u-where', role: 'group', 'aria-label': 'Where this counts' },
      [
        [board.id, 'This board'],
        [ALL, ALL_BOARDS],
      ].map(([id, name]) =>
        el(
          'button',
          {
            type: 'button',
            class: 'v-tab',
            'data-key': `where ${id}`,
            'aria-pressed': String(at === id),
            onclick: () => go(id),
          },
          name,
        ),
      ),
    );

  const lineOf = (who) => state.lines.find((l) => l.who === who) || null,
    levelName = (line) => (line.level ? LEVELS[line.level].name : CUSTOM);
  /** Everyone there is a line for: { who, name, icon, line, has, by }. has: what it comes to. */
  const agentsOf = () => [
    {
      who: GROUP,
      name: 'My agents',
      icon: 'wireless',
      line: lineOf(GROUP),
      has: state.group.may,
      leads: state.group.leads,
      by: state.group.by,
    },
    ...state.agents.map((a) => ({
      who: a.conn,
      name: a.name,
      icon: face(a.kind),
      line: lineOf(a.conn),
      has: a.may,
      leads: a.leads,
      by: a.by,
      reads: a.reads,
      kind: a.kind,
      wide: !!a.all && a.by === 'own', // its own line for all boards
      paused: !!a.paused,
    })),
  ];
  /** What a panel needs of an agent. A person brings the same (board-people.js). */
  const agentUser = (u) => ({
    ...u,
    kinds: MAY,
    all: [[null, unset(u)], ...Object.entries(LEVELS)],
    is: u.line ? u.line.level || CUSTOM : null,
    under: under(u),
    shows: BY[u.by] ? 'Stricter' : unset(u).name,
    more: u.who !== GROUP && u.line && beyond(u) ? 'More than My agents may.' : '',
    notes: [
      at === ALL
        ? el('p', { class: 'v-quiet' }, 'Your apps and computers go by this too. A board can have its own level.')
        : el(
            'p',
            { class: 'v-quiet' },
            'Your apps and computers go by ',
            el('button', { type: 'button', class: 'plain u-go', onclick: () => go(ALL) }, ALL_BOARDS),
            '.',
          ),
    ],
    now: u.who === GROUP ? ofGroup() : u.has,
    foot:
      u.line?.level && LEAD_KINDS.every((k) => !u.leads[k])
        ? again(u)
        : 'Locked and private cards, a pause and Stop everything always hold.',
  });
  /** What counts for an agent without a line here. */
  const unset = (u) =>
    u.who === GROUP
      ? at === ALL
        ? UNSET
        : {
            name: ALL_BOARDS,
            says: state.group.by ? 'As you set it for all boards.' : ALL_UNSET,
          }
      : u.wide
        ? { name: ALL_BOARDS, says: 'As you set it for this AI on all boards.' }
        : { name: 'My agents', says: BY[u.by] || `The same as My agents have${at === ALL ? '' : ' here'}.` };
  const under = (u) =>
    u.who === GROUP
      ? CHATS_TOO
      : u.paused
        ? 'Paused, so it does nothing'
        : u.line
          ? 'Its own level'
          : BY[u.by]
            ? 'Stricter than My agents'
            : u.wide
              ? 'Its level for all boards'
              : 'Same as My agents';
  const item = (u) =>
    el(
      'button',
      {
        type: 'button',
        class: 'v-item',
        'data-key': u.who,
        'aria-current': u.who === chosen ? 'true' : null,
        onclick() {
          chosen = u.who;
          told = '';
          draw();
          frame.open(true);
          if (frame.small()) panel.focus({ preventScroll: true });
        },
      },
      el('span', { class: 'badge' }, icon(u.icon)),
      el('span', { class: 'v-name' }, u.name),
      el(
        'span',
        { class: u.line && !u.paused ? `u-level ${u.line.level || ''}` : 'u-level unset' },
        u.paused ? 'Paused' : u.line ? levelName(u.line) : u.shows,
      ),
    );

  /** The levels, and first what takes a line away again. */
  function levels(u) {
    const { is } = u,
      all = is === CUSTOM ? [...u.all, [CUSTOM, { name: CUSTOM, says: 'As you set it below.' }]] : u.all;
    const { says } = all.find(([k]) => k === is)[1],
      meaning = [says, u.more].filter(Boolean).join(' ');
    return el(
      'div',
      { class: 'u-levels' },
      el(
        'div',
        { class: 'v-tabs', role: 'group', 'aria-label': `Level of ${u.name}` },
        all.map(([level, x]) =>
          el(
            'button',
            {
              type: 'button',
              class: 'v-tab',
              'data-key': `level ${level}`,
              'aria-pressed': String(is === level),
              'aria-busy': busy === `level ${level}` ? 'true' : null,
              onclick: () => is !== level && press(`level ${level}`, { who: u.who, level }),
            },
            x.name,
          ),
        ),
      ),
      el('p', { class: 'v-quiet' }, meaning),
      levelField(u, all, is, meaning),
    );
  }
  /** The same choice as one field, where the levels don't fit beside each other (the css shows one of the two). */
  function levelField(u, all, is, meaning) {
    const pick = el(
      'select',
      {
        'data-key': 'level',
        'aria-label': `Level of ${u.name}`,
        disabled: busy ? true : null,
        onchange: () => press('level', { who: u.who, level: pick.value || null }),
      },
      all.map(([level, x]) =>
        el(
          'option',
          { value: level || '', selected: level === is ? true : null, disabled: level === CUSTOM ? true : null },
          x.name,
        ),
      ),
    );
    return el(
      'div',
      { class: 'u-cell u-field' },
      el('span', { class: 'u-word' }, el('b', {}, all.find(([k]) => k === is)[1].name), el('small', {}, meaning)),
      pick,
    );
  }
  const RANK = ['no', 'ask', 'yes'];
  const beyond = (u) =>
    Object.keys(MAY).some((k) => RANK.indexOf(u.has[k]) > RANK.indexOf(ofGroup()[k])) ||
    moreLeads(u.leads, state.group.leads);
  /** What the group has, said out: where nothing was set, the switches in Connected AIs and Work chats count. */
  const ofGroup = () =>
    Object.fromEntries(
      Object.entries(state.group.may).map(([k, v]) => [k, v !== 'as' ? v : MAY[k].asks ? state.usual : 'yes']),
    );
  function each(k, u) {
    const m = u.kinds[k],
      open = u.has[k] === 'as' && m.asks, // only Auto allow says
      kinds = u.leads && kept(u.leads),
      now = u.has[k] === 'as' ? 'yes' : u.has[k],
      key = `may ${k}`;
    return row(m, {
      key,
      now: open ? 'as' : now,
      options: [...(open ? [['', UNSET.name]] : []), ...Object.entries(SAID).filter(([v]) => v !== 'ask' || m.asks)],
      set: (v) => ({ may: { ...u.now, [k]: v }, ...(kinds ? { leads: kinds } : {}) }),
      who: u.who,
      differs: u.is === CUSTOM && now !== 'yes',
    });
  }
  const kept = (leads) => Object.fromEntries(Object.entries(leads).filter(([, v]) => v));
  /** One kind of thing its steps can lead to (risks.js). What was saved before there were kinds is as before, which isn't a yes. */
  function lead(k, u) {
    const { word, icon: symbol, colour, says } = RISKS[k],
      v = u.leads[k],
      can = LEADS_TO[k];
    return row(
      { name: word, word, icon: symbol, says: LEAD_SAYS[k] || says, colour },
      {
        key: `lead ${k}`,
        now: v || 'as',
        options:
          can.length > 1 || !v
            ? [...(v ? [] : [['', UNSET.name]]), ...Object.entries(SAID).filter(([x]) => can.includes(x))]
            : null,
        set: (x) => ({ may: u.now, leads: { ...kept(u.leads), [k]: x } }),
        who: u.who,
        differs: u.is === CUSTOM && !!v && v !== LEVEL_LEADS.edit[k],
      },
    );
  }
  /** The other half: what an agent's steps can lead to. People can't start any of it, so theirs only says so. */
  const leadsPart = (u) =>
    el(
      'div',
      { class: 'u-group' },
      el(
        'div',
        { class: 'u-head' },
        el('h4', {}, u.leads ? 'What it can lead to' : 'They can’t start any of these'),
        aboutButton(),
      ),
      el(
        'div',
        { class: 'u-grid' },
        u.leads
          ? LEAD_KINDS.map((k) => lead(k, u))
          : LEAD_KINDS.map((k) =>
              row({ ...RISKS[k], name: RISKS[k].word }, { key: `lead ${k}`, now: '', options: null }),
            ),
      ),
    );
  /** From before there were kinds: its level can be saved again, with them. */
  const again = (u) =>
    el(
      'p',
      { class: 'v-quiet' },
      'You chose this level before Hetu asked what it can lead to. ',
      el(
        'button',
        { type: 'button', class: 'plain u-go', onclick: () => press('level', { who: u.who, level: u.line.level }) },
        `Set that as ${LEVELS[u.line.level].name} does`,
      ),
    );
  const aboutButton = () =>
    iconButton(
      'info',
      'What these mean',
      () => {
        explains = !explains;
        draw();
      },
      { 'aria-pressed': String(explains), 'data-key': 'explains' },
    );
  /** One thing there is to allow: its symbol, its word and what it is now. The whole line is the choice, a select laid over it. '' among the options only says how it is.
   *  No options: it's fixed. differs: it's not as the level Edit has it. */
  function row(m, { key, now, options, set, who, differs }) {
    const pick =
      options &&
      el(
        'select',
        {
          'data-key': key,
          'aria-label': m.name,
          disabled: busy ? true : null,
          onchange: () => press(key, { who, ...set(pick.value) }),
        },
        options.map(([v, name]) =>
          el('option', { value: v, selected: !v || v === now ? true : null, disabled: v ? null : true }, name),
        ),
      );
    return el(
      'div',
      { class: `u-cell${options ? '' : ' fixed'}${differs ? ' differs' : ''}` },
      el('span', { class: 'badge', style: m.colour ? { color: colourCss(m.colour) } : null }, icon(m.icon)),
      el(
        'span',
        { class: 'u-word' },
        m.word,
        m.more ? el('span', { class: 'u-rest' }, m.more) : null,
        explains ? el('small', {}, m.says) : null,
      ),
      now
        ? el(
            'span',
            { class: `u-val ${now}`, 'aria-hidden': options ? 'true' : null },
            options ? options.find(([v]) => v === (now === 'as' ? '' : now))?.[1] : SAID[now],
          )
        : null,
      pick,
    );
  }
  /** What a person's own AI may do here. */
  const theirAi = (u) =>
    row(THEIR_AI, {
      key: 'ai',
      now: u.ai,
      options: Object.entries(THEIR_AI.said),
      set: (ai) => ({ ...(u.line?.may ? { may: u.line.may } : { level: u.line?.level || 'look' }), ai }),
      who: u.who,
    });
  const back = () => {
    frame.open(false);
    list.querySelector('[aria-current]')?.focus();
  };
  const one = (u) => [
    el(
      'header',
      { class: 'v-head' },
      iconButton('back', 'All users', back, { class: 'icon v-back' }),
      el('h3', {}, u.name),
      el('small', {}, u.under),
    ),
    el(
      'div',
      { class: 'v-changes' },
      told ? el('p', { class: 'v-told bad', role: 'status' }, told) : null,
      levels(u),
      el(
        'div',
        { class: `u-groups${explains ? ' explains' : ''}` },
        el(
          'div',
          { class: 'u-group' },
          el('div', { class: 'u-head' }, el('h4', {}, at === ALL ? 'On a board' : 'On this board')),
          el(
            'div',
            { class: 'u-grid' },
            Object.keys(u.kinds).map((k) => each(k, u)),
            u.ai ? theirAi(u) : null,
          ),
          u.reads === undefined || u.paused ? null : readingPart(el, row, u),
        ),
        leadsPart(u),
        el(
          'div',
          { class: 'u-foot' },
          [...u.notes, u.foot].map((t) => (typeof t === 'string' && t ? el('p', { class: 'v-quiet' }, t) : t || null)),
        ),
      ),
    ),
  ];

  function draw() {
    if (!state) {
      fill(list, where(), el('p', { class: 'v-quiet u-none' }, told || 'Loading…'));
      fill(panel);
      return;
    }
    const agents = agentsOf().map(agentUser),
      { groups, persons } = peopleOf(at === ALL ? null : state.people),
      all = [...agents, ...groups, ...persons],
      u = all.find((x) => x.who === chosen) || all[0],
      held = document.activeElement?.dataset?.key,
      inside = [list, panel].find((x) => x.contains(document.activeElement)),
      tops = [list.scrollTop, panel.querySelector('.v-changes')?.scrollTop || 0];
    chosen = u.who;
    const [group, ...own] = agents,
      each = [...own, ...persons];
    fill(
      list,
      where(),
      el('section', { class: 'v-day' }, [group, ...groups].map(item)),
      el(
        'section',
        { class: 'v-day' },
        el('h3', {}, 'Specific users'),
        each.length ? each.map(item) : el('p', { class: 'v-quiet u-none' }, 'AIs you connect show here.'),
      ),
    );
    fill(panel, ...one(u));
    list.scrollTop = tops[0];
    panel.querySelector('.v-changes').scrollTop = tops[1];
    if (inside && held) inside.querySelector(`[data-key="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  }
  return {
    list,
    panel,
    load() {
      draw();
      if (user) frame.open(true); // on a phone, past the list
      send();
    },
    changed() {},
    gone() {
      gone = true;
    },
  };
}
