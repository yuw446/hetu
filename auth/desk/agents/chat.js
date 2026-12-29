// A card that works on something, shown as a chat: what the person asked, each step in one plain sentence, questions with their
// buttons, and the answer. It only draws, and says what was written or pressed: what runs, and where, is the card's own.
//
// An item is { id, kind, at, … }, in the order it happened; at is when, in milliseconds, and every time given here may be left out:
//   you      { text, with: [{ name, text }] }         what the person wrote, at the start or midway; with: what came in, folded
//   step     { text, icon, state, detail }            state: 'live', 'done' or 'no' (it was stopped); detail: the raw call, behind a press
//            also took and thought, in milliseconds (thought is part of took), and tokens: { in, out }
//   ask      { text, fields: [[name, value]], yes, no, chosen }   chosen: 'yes', 'no', or not there while it waits; took: how long that was
//   answer   { text, note, act: { icon, text } }      in Markdown; note: a small line under it, such as when and by whom; act: a quiet
//                                                     button beside that, such as going back to it (choose(id, 'act'))
//   problem  { text }
import { renderWithCopy } from '../notes/code-copy.js';
import { icon } from '../shared/icons.js';
import { dollars, short } from './usage.js';

const KEEP = 4; // steps in a row that show while it works; the ones before are behind a line
/** How long something took: 0.4 s, 14 s, 2:05. */
export const lasted = (ms) => {
  const s = Math.max(0, ms) / 1000;
  return s > 0 && s < 0.05
    ? 'under 0.1 s'
    : s < 9.95
      ? `${s.toFixed(1)} s`
      : s < 59.5
        ? `${Math.round(s)} s`
        : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
};
/** The same while it goes on, in whole seconds, so it changes once a second. */
export const running = (ms) => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const clock = (at, seconds) =>
  new Date(at).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The items as they show: steps in a row are one group. */
export function groupsOf(items) {
  const out = [];
  for (const it of items) {
    const last = out.at(-1);
    if (it.kind !== 'step') out.push(it);
    else if (last?.kind === 'steps') last.steps.push(it);
    else out.push({ kind: 'steps', id: `steps-${it.id}`, steps: [it] });
  }
  return out;
}

/**
 * h: the desk's helpers. lead: the card's own buttons, before the box. send(text): the person wrote something. choose(id, 'yes', 'no' or 'act'). stop(): without it there's no Stop here, as on a card whose bar has one.
 * Answers { root, show({ items, busy, hint, status }) }: hint is what the empty box says.
 * status: { text, model, step, most, tool, tokens, cost, since, late } for the line over the box: what it does now, which AI, how
 * many steps of how many, the last tool it called, and what it used. since: when that began, by the clock of whoever says so;
 * late: how far that clock is behind this one. A time that goes on is counted here.
 */
export function makeChat(h, { send, choose, stop = null, lead = [] }) {
  const { el, iconButton } = h,
    nodes = new Map(),
    opened = new Set();
  let last = { items: [], busy: false };
  const list = el('div', { class: 'chat-list', role: 'log', 'aria-label': 'Chat', tabindex: '0' });
  const box = el('textarea', { 'data-use': '', rows: '1', 'aria-label': 'Write to it', enterkeyhint: 'send' });
  const halt = iconButton('stop', 'Stop', () => stop(), { hidden: true }),
    go = iconButton('up', 'Send', () => sendIt(), { class: 'icon card-go' });
  // Two lines of a fixed height, each with a fixed place for its number: nothing moves as they change.
  const now = el('span', { class: 'chat-now' }),
    time = el('span', { class: 'chat-time' }),
    about = el('span', { class: 'chat-now' }),
    used = el('span', { class: 'chat-time' });
  const status = el('div', { class: 'chat-status', hidden: true }, now, time, about, used);
  const root = el('div', { class: 'chat' }, list, status, el('div', { class: 'chat-box' }, lead, box, halt, go));
  function sendIt() {
    const text = box.value.trim();
    if (!text) {
      box.focus();
      return;
    }
    box.value = '';
    ready();
    send(text);
  }
  const ready = () => {
    go.disabled = !box.value.trim();
  };
  box.addEventListener('input', ready);
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendIt();
    }
  });

  const toggle = (id) => {
    if (!opened.delete(id)) opened.add(id);
    draw();
  };
  /** What a step's line leaves out: exactly when, thinking apart from doing, and the tokens. */
  function facts(s) {
    const rows = [
      s.at && ['Started', clock(s.at, true)],
      s.thought !== undefined &&
        s.took !== undefined && ['Time', `${lasted(s.thought)} thinking, ${lasted(s.took - s.thought)} doing`],
      s.tokens && ['Tokens', `${s.tokens.in.toLocaleString()} in, ${s.tokens.out.toLocaleString()} out`],
    ].filter(Boolean);
    return rows.length ? el('dl', {}, rows.map(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]).flat()) : null;
  }
  function stepEl(s) {
    const open = opened.has(s.id),
      line = [
        el('span', { class: 'chat-mark' }, icon(s.icon)),
        el('span', {}, s.text),
        el('span', { class: 'chat-time' }, s.state === 'live' || s.took === undefined ? '' : lasted(s.took)),
      ];
    return el(
      'li',
      { class: s.state },
      s.detail
        ? el(
            'button',
            {
              type: 'button',
              'aria-expanded': String(open),
              title: open ? 'Hide the details' : 'Show the details',
              onclick: () => toggle(s.id),
            },
            line,
          )
        : el('div', {}, line),
      open ? el('div', { class: 'chat-more' }, facts(s), el('pre', {}, s.detail)) : null,
    );
  }
  const DRAW = {
    you: (it) =>
      el(
        'div',
        { class: 'chat-you' },
        it.text,
        (it.with || [])
          .map((w, i) => {
            const id = `${it.id} ${i}`,
              open = opened.has(id);
            return [
              el(
                'button',
                { type: 'button', class: 'chat-with', 'aria-expanded': String(open), onclick: () => toggle(id) },
                icon(open ? 'fold' : 'unfold'),
                w.name,
              ),
              open ? el('pre', {}, w.text) : null,
            ];
          })
          .flat(),
        it.at
          ? el(
              'time',
              { class: 'chat-at', datetime: new Date(it.at).toISOString(), title: clock(it.at, true) },
              clock(it.at),
            )
          : null,
      ),
    problem: (it) => el('p', { class: 'chat-problem' }, it.text),
    answer: (it) => {
      const body = el('div', { class: 'chat-text' });
      body.append(renderWithCopy(iconButton, it.text));
      return el(
        'div',
        { class: 'chat-answer' },
        body,
        it.note || it.act
          ? el(
              'p',
              { class: 'chat-note' },
              it.note ? el('span', {}, it.note) : null,
              it.act
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'chat-act',
                      onclick: (e) => {
                        e.currentTarget.disabled = true;
                        choose(it.id, 'act');
                      },
                    },
                    icon(it.act.icon),
                    it.act.text,
                  )
                : null,
            )
          : null,
      );
    },
    ask: (it) =>
      el(
        'div',
        {
          class: `chat-ask${it.chosen ? ' chosen' : ''}`,
          'data-asks': it.chosen ? null : '',
          role: 'group',
          'aria-label': it.text,
        },
        el('p', {}, it.text),
        it.fields?.length ? el('dl', {}, it.fields.map(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]).flat()) : null,
        it.chosen
          ? el(
              'p',
              { class: 'chat-chose' },
              icon(it.chosen === 'yes' ? 'check' : 'close'),
              el('span', {}, it.chosen === 'yes' ? 'You said yes' : 'You said no'),
              el('span', { class: 'chat-time' }, it.took === undefined ? '' : `waited ${lasted(it.took)}`),
            )
          : el(
              'div',
              { class: 'chat-buttons' },
              el('button', { type: 'button', class: 'chat-yes', onclick: (e) => press(e, it, 'yes') }, it.yes),
              el('button', { type: 'button', onclick: (e) => press(e, it, 'no') }, it.no),
            ),
      ),
    steps: (g) => {
      const { steps, over } = g,
        live = steps.some((s) => s.state === 'live');
      // Over and done: one line. At work: the last few, and a line for the ones before.
      const all = opened.has(g.id),
        hide = all ? 0 : over ? steps.length : Math.max(0, steps.length - KEEP);
      // One that was stopped always shows: that's what a person would want to know of.
      const shownSteps = steps.filter((s, i) => i >= hide || s.state === 'no');
      const fold =
        over || steps.length > KEEP
          ? el(
              'button',
              { type: 'button', class: 'chat-fold', 'aria-expanded': String(all), onclick: () => toggle(g.id) },
              icon(all ? 'fold' : 'unfold'),
              over
                ? `${steps.length} step${steps.length === 1 ? '' : 's'}`
                : all
                  ? 'Fewer steps'
                  : `${hide} earlier step${hide === 1 ? '' : 's'}`,
              el('span', { class: 'chat-time' }, spent(over ? steps : steps.slice(0, all ? steps.length : hide))),
            )
          : null;
      return el(
        'div',
        { class: `chat-steps${live ? ' live' : ''}` },
        fold,
        shownSteps.length ? el('ul', {}, shownSteps.map(stepEl)) : null,
      );
    },
  };
  const spent = (steps) =>
    steps.some((s) => s.took !== undefined) ? lasted(steps.reduce((sum, s) => sum + (s.took || 0), 0)) : '';
  function press(e, it, which) {
    for (const b of e.currentTarget.parentNode.children) b.disabled = true;
    e.currentTarget.setAttribute('aria-busy', 'true');
    choose(it.id, which);
  }

  /** Only what changed is drawn again, so nothing blinks and a press on the way isn't lost. */
  function draw() {
    const low = list.scrollHeight - list.scrollTop - list.clientHeight < 40,
      groups = groupsOf(last.items),
      ended = !last.busy;
    const now = groups.map((g) =>
      g.kind === 'steps'
        ? { ...g, over: ended, open: [g.id, ...g.steps.map((s) => s.id)].filter((x) => opened.has(x)) }
        : g.with
          ? { ...g, open: g.with.map((_, i) => opened.has(`${g.id} ${i}`)) }
          : g,
    );
    for (const id of nodes.keys())
      if (!now.some((g) => g.id === id)) {
        nodes.get(id).node.remove();
        nodes.delete(id);
      }
    now.forEach((g, i) => {
      const had = nodes.get(g.id);
      if (!had || !same(had.item, g)) {
        const node = DRAW[g.kind](g);
        if (had) {
          node.classList.add('again');
          had.node.replaceWith(node);
        }
        nodes.set(g.id, { item: structuredClone(g), node });
      }
      const { node } = nodes.get(g.id);
      if (list.children[i] !== node) list.insertBefore(node, list.children[i] || null);
    });
    // It follows along, unless the person scrolled up to read. An answer shows from its start.
    if (low) {
      const end = now.at(-1);
      if (end?.kind === 'answer') nodes.get(end.id).node.scrollIntoView({ block: 'nearest' });
      if (end?.kind !== 'answer' || nodes.get(end.id).node.offsetHeight < list.clientHeight)
        list.scrollTop = list.scrollHeight;
    }
  }
  function show(next) {
    last = next;
    halt.hidden = !stop || !next.busy;
    tellStatus();
    box.placeholder = next.hint || 'Write something';
    draw();
  }
  // ---------- the line over the box ----------
  let ticking = 0;
  function tellStatus() {
    const s = last.status;
    status.hidden = !s;
    clearInterval(ticking);
    if (!s) return;
    const put = (n, text) => {
      if (n.textContent !== text) n.textContent = text;
      n.title = text;
    };
    put(now, s.text || '');
    status.classList.toggle('live', !!last.busy);
    put(about, [s.tool, s.most ? `${s.step} of ${s.most} steps` : '', s.model].filter(Boolean).join(' · '));
    put(
      used,
      s.tokens ? [short(s.tokens), s.cost === undefined ? '' : dollars(s.cost)].filter(Boolean).join(' · ') : '',
    );
    used.title = s.tokens
      ? `${s.tokens.toLocaleString()} tokens so far${s.cost === undefined ? '' : `, about ${dollars(s.cost)}`}`
      : '';
    const tick = () => {
      if (status.isConnected || !ticking)
        time.textContent = s.since
          ? running(Date.now() - (s.late || 0) - s.since)
          : s.took === undefined
            ? ''
            : lasted(s.took);
    };
    tick();
    if (s.since) ticking = setInterval(tick, 250);
  }
  ready();
  return { root, show };
}
