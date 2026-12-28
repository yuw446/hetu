// The bar at the board's top right while something runs on it: the cards at work and in line (jobs.js), and each agent's tasks, done, under way and to come. It
// folds to one line, with what's under way, and stays folded on that device until it's opened again.
//
// It goes by the same news as the line round the board (../boards/rim.js) and the icons of who's here (who.js). What it lists comes from src/agents/doing.js:
// an agent's own list, the steps of its wish, or what Claude Code did so far in a Work chat. For an agent that gives none of these, the cards it has marked and
// its last calls stand there, in Hetu's words. An agent's own words are only put in as text, under its name, and never in one list with Hetu's.
import { icon } from '../shared/icons.js';
import { makeJobs } from './jobs.js';
import { makeFloat } from '../shared/floats.js';
import { fadeOver } from '../shared/fading.js';
import { settle } from '../shared/settle.js';
import { KINDS } from './step-kinds.js';

const KEY = 'hetu-doing-folded',
  WAITS_ON = 15 * 60_000, // a list with something left stays this long after the agent's last call: writing a long card takes minutes
  FRESH = 2 * 60_000, // between two calls it thinks
  OVER = 20_000, // and what's all done stands there this long after its last call
  LAST = 4;
const HOW = { new: 'new', change: 'change', use: 'as it is' };

/** Lines that say the same one after another are one. */
const once = (rows) => rows.filter((r, i) => i === rows.length - 1 || r.text !== rows[i + 1].text);

/** What a run in a Work chat did: its last steps, and what goes on now. */
function ofRun(d, nameOf) {
  const rows = once(
    d.steps.map((s) => {
      const [, now, then] = KINDS[s.do] || KINDS.think;
      return {
        text: [s.live ? now : then, s.card && nameOf(s.card)].filter(Boolean).join(' '),
        state: s.live ? 'doing' : 'done',
        ...(s.bad ? { note: 'didn’t work', bad: true } : {}),
      };
    }),
  );
  if (rows.at(-1)?.state !== 'doing')
    rows.push({ text: d.doing === 'start' ? 'Starting' : 'Thinking', state: 'doing' });
  return rows.slice(-LAST - 1);
}
/** What's known of an AI that sent no list: the cards it's changing, or else its last calls. */
function ofCalls(x, conn, now, { nameOf, has }) {
  const its = (x.doing || []).filter((d) => d.conn === conn && d.marked && has(d.marked));
  if (its.length) return its.map((d) => ({ text: nameOf(d.marked), state: 'doing', note: 'changing', card: d.marked }));
  return once(
    x.calls
      .filter((c) => c.conn === conn && c.state !== 'refused' && c.title && now - c.at < WAITS_ON)
      .reverse()
      .map((c) => ({
        text: c.title,
        state: c.state === 'running' ? 'doing' : 'done',
        ...(c.state === 'failed' ? { note: 'didn’t work', bad: true } : {}),
      })),
  ).slice(-LAST);
}

/**
 * The agents at work on this board: { all: [{ key, name, kind, says, state, own, about, tasks: [{ text, state, note, bad, card, of }] }], next: ms until this could be different without news }.
 * x: from the server (src/agents/live.js). has, nameOf: as in who.js.
 */
export function agentsOn(x, board, now, { has = () => false, nameOf = () => '' } = {}) {
  const all = [],
    ends = [];
  if (x.lost || x.halted) return { all, next: Infinity };
  const lists = (x.doing || []).filter((d) => d.board === board && !d.marked);
  for (const c of x.connections) {
    if (c.paused || (c.ended && /^c-/.test(c.conn))) continue;
    const list = lists.find((d) => d.conn === c.conn),
      here = c.at?.until > now && c.at.board === board,
      left = list?.tasks.some((t) => t.state !== 'done'),
      stays = left && !(c.at?.until > now) && list.seen + WAITS_ON > now;
    if (!here && !stays) continue;
    ends.push(here ? c.at.until : list.seen + WAITS_ON);
    const tasks = list
      ? list.tasks.map((t) => ({
          ...t,
          card: t.card && has(t.card) ? t.card : '',
          of: t.of?.map((o) => ({ text: o.text, note: HOW[o.how] || '' })),
        }))
      : ofCalls(x, c.conn, now, { nameOf, has });
    if (!tasks.length) continue;
    const last = x.calls.find((k) => k.conn === c.conn && k.state !== 'refused'),
      heard = Math.max(list?.seen || 0, last?.done || last?.at || 0),
      until = heard + (list && !left ? OVER : FRESH),
      works = last?.state === 'running' || until > now || (!list && tasks[0].note === 'changing'); // a card it has marked is being changed
    if (until > now) ends.push(until);
    // Quiet, and nothing left that it said it would do: then it goes from the bar, though it still counts as being here (who.js).
    if (!works && !left && !c.waiting) continue;
    all.push({
      key: c.conn,
      name: c.name,
      kind: c.kind,
      state: c.waiting ? 'ask' : list && !left ? 'done' : works ? 'on' : 'quiet',
      own: !!list?.own,
      about: list || tasks[0].note === 'changing' ? '' : 'Last steps', // so that they don't look like a plan
      tasks,
    });
  }
  for (const d of lists.filter((d) => d.conn === 'agent'))
    all.push({
      key: `agent ${d.card || 'board'}`,
      name: 'Claude Code',
      kind: 'code',
      state: 'on',
      own: false,
      about: d.card ? nameOf(d.card) : 'This board',
      card: d.card,
      tasks: ofRun(d, nameOf),
    });
  return { all, next: Math.min(Infinity, ...ends) - now };
}
const SAYS = { ask: 'Waits for you', done: 'Done', on: 'Working', quiet: 'Quiet' },
  FACES = { claude: 'spark', code: 'terminal', card: 'play', chain: 'chain', loop: 'loop' };
/** The one line it folds to: whoever waits comes first, then who works. all: from agentsOn and from jobs.js. */
export function lineOf(all) {
  const a = ['ask', 'on', 'quiet', 'done'].map((s) => all.find((k) => k.state === s)).find(Boolean),
    listed = a.tasks.some((t) => t.state === 'todo') || a.own,
    n = a.tasks.filter((t) => t.state === 'done').length,
    at =
      (a.job && a.tasks.find((t) => t.state === 'ask')) ||
      a.tasks.find((t) => t.state === 'doing') ||
      a.tasks.find((t) => t.state === 'todo') ||
      a.tasks.at(-1);
  return {
    text:
      a.state === 'ask'
        ? `${a.job ? at.text : a.name} waits for you`
        : a.state === 'done' && !(a.job && a.tasks.length === 1)
          ? 'All done'
          : at.text,
    count: a.job ? (a.state === 'ask' ? '' : a.says || at.note) : listed ? `${n} of ${a.tasks.length}` : '',
    state: a.state,
  };
}

/** desk: { shown(): the board in view, has(card), nameOf(card), here(), go(board, card) }. time(): the server's time. */
export function makeDoingBar({ el, iconButton }, desk, time) {
  const face = el('span', { class: 'doing-faces', 'aria-hidden': 'true' }),
    title = el('span', { class: 'doing-title' }),
    says = el('span', { class: 'doing-says' }),
    sign = el('span', { class: 'doing-sign', 'aria-hidden': 'true' }, icon('unfold')),
    head = el(
      'button',
      { class: 'doing-head', type: 'button', 'aria-controls': 'doing-body' },
      face,
      title,
      says,
      sign,
    ),
    halt = iconButton('stop', 'Stop all that runs or waits', () => runs?.stop(), {
      class: 'icon doing-stop doing-halt',
    }),
    body = el('div', { class: 'doing-body', id: 'doing-body' }),
    root = el(
      'section',
      { class: 'doing-bar', hidden: true, 'aria-label': 'What runs on this board' },
      el('div', { class: 'doing-top' }, head, halt),
      body,
    );
  document.body.append(root);
  makeFloat({
    root,
    handle: head,
    stages: ['.stage', '.deck'].map((s) => document.querySelector(s)),
    key: 'hetu-desk:doing-place',
    hangs: () => (document.body.classList.contains('phone') ? 'bottom' : 'top'), // its head stays as it opens (doing-bar.css)
    avoid:
      '.picked, .starts-bar, .zoom, .add, .hold-keys, .board-set, .goes, .trail, .who, .halt-pill, .wrong-pill:not(.over-card)',
    beside: '.load-chip',
  });
  // Where a finger works or there's little room it starts folded, so that it covers no card.
  let folded = matchMedia('(max-width: 75rem), (pointer: coarse)').matches,
    now = [],
    at = '',
    heard = null, // what the server told last
    runs = null, // what runs on the open board, as boards/running.js handed it over
    stays = [],
    beat = 0,
    soon = 0,
    drawn = '', // what it shows, but for the times that count on
    fades = null, // while one drawing goes over into the next
    rows = '',
    turned = 0; // when its rows last came, went or moved
  const jobsOn = makeJobs();
  try {
    folded = JSON.parse(localStorage.getItem(KEY)) ?? folded;
  } catch {}
  head.addEventListener('click', () => {
    folded = !folded;
    try {
      localStorage.setItem(KEY, JSON.stringify(folded));
    } catch {}
    draw(true);
  });
  body.addEventListener('click', (e) => {
    const card = e.target.closest('button[data-card]')?.dataset.card;
    if (card) return desk.go(desk.here(), card);
    // What came under the finger a moment ago isn't what it was meant for.
    const ids = e.target.closest('button[data-stop]')?.dataset.stop;
    if (ids && performance.now() - turned > 600) runs?.stop(ids.split(' '));
  });
  const text = (node, words) => {
    if (node.textContent !== words) node.textContent = words;
  };
  const link = (card, words) =>
    card ? el('button', { type: 'button', 'data-card': card, title: 'Go to this card' }, words) : el('span', {}, words);

  // A row that's drawn again keeps its button (settle.js), so a press goes by what the button says then.
  const stop = (ids, says) =>
    iconButton('stop', says, () => {}, { class: 'icon doing-stop', 'data-stop': ids.join(' ') });

  const row = (t, i) =>
    el(
      'li',
      { class: `doing-task is-${t.state}${t.bad ? ' bad' : ''}`, 'data-key': t.key || `t${i}` },
      el('i', { 'aria-hidden': 'true' }),
      link(t.card, t.text),
      el('small', {}, t.note || ''),
      t.stop ? stop([t.card], `Stop: ${t.text}`) : null,
      el(
        'span',
        { class: 'doing-heard' },
        { done: 'done', doing: 'under way', todo: 'to do', ask: 'waits for you' }[t.state],
      ),
      t.about ? el('small', { class: 'doing-by' }, t.about) : null,
      t.of?.length
        ? el(
            'ul',
            {},
            t.of.map((o, n) => el('li', { 'data-key': `o${n}` }, el('span', {}, o.text), el('small', {}, o.note))),
          )
        : null,
    );
  const saysOf = (a) => a.says ?? SAYS[a.state];
  const section = (a, alone) =>
    el(
      'div',
      { class: `doing-agent${a.job ? ' is-job' : ''}`, 'data-key': a.key },
      alone && !a.about && !a.stop
        ? null
        : el(
            'p',
            { class: 'doing-who', 'data-key': 'who' },
            alone ? null : el('b', {}, a.name),
            a.about ? link(a.card, a.about) : null,
            alone ? null : el('small', { class: `is-${a.state}` }, saysOf(a)),
            a.stop ? stop(a.stop, `Stop: ${a.name}`) : null,
          ),
      el('ul', { 'data-key': 'tasks', title: a.own ? `In the words of ${a.name}` : '' }, a.tasks.map(row)),
    );
  /** A change fades in, one after the other. A press doesn't wait for the one before. */
  function draw(pressed = false) {
    if (!now.length) return;
    const is = JSON.stringify([
      folded,
      stays,
      now.map((a) => [a.key, a.name, a.state, a.about, a.tasks.map((t) => [t.key, t.text, t.state, t.about, t.of])]),
    ]);
    if (is === drawn) return fill();
    if (fades && !pressed) return;
    drawn = is;
    if (root.classList.contains('carried')) return fill();
    const mine = (fades = fadeOver(root, fill, 2));
    mine?.then(() => {
      if (fades !== mine) return;
      fades = null;
      draw();
    });
  }
  function fill() {
    const is = JSON.stringify(now.map((a) => [a.key, a.tasks.map((t) => [t.key, !!t.stop, !!t.about])]));
    if (is !== rows) {
      rows = is;
      turned = performance.now();
    }
    const alone = now.length === 1,
      line = lineOf(now);
    const stops = now.reduce((n, a) => n + (a.stop ? 1 : a.tasks.filter((t) => t.stop).length), 0);
    // It stands in for the bar's own "Stop all" (doing-bar.css). With one row to stop, that row's button is enough.
    root.classList.toggle('has-stops', stops > 0);
    halt.hidden = !stops || (!folded && stops === 1);
    root.classList.toggle('folded', folded);
    root.dataset.state = line.state;
    head.setAttribute('aria-expanded', String(!folded));
    head.title = `${folded ? 'Show the tasks' : 'Fold'}. Drag to move it`;
    settle(
      face,
      now
        .slice(0, 3)
        .map((a) =>
          el(
            'span',
            { class: `who-face small ${a.job ? 'job' : 'agent'}`, 'data-key': `${a.key} ${a.kind}` },
            icon(FACES[a.kind] || 'chat'),
          ),
        ),
    );
    text(
      title,
      folded ? line.text : alone ? now[0].name : now.some((a) => a.job) ? 'Running now' : `${now.length} agents`,
    );
    text(says, folded ? line.count : alone ? saysOf(now[0]) : '');
    body.hidden = folded;
    settle(body, [
      ...now.map((a) => section(a, alone)),
      stays.length
        ? el(
            'p',
            { class: 'doing-stays', 'data-key': 'stays' },
            `Stays on: ${stays.slice(0, 3).join(', ')}`,
            stays.length > 3 ? ` and ${stays.length - 3} more` : '',
          )
        : null,
    ]);
    // The task under way is in view when another begins.
    const doing = body.querySelector('.doing-task.is-doing'),
      to = `${folded} ${doing?.querySelector(':scope > :is(span, button)').textContent}`;
    if (!folded && doing && to !== at && body.scrollHeight > body.clientHeight)
      body.scrollTop = doing.offsetTop - body.clientHeight / 2;
    at = to;
  }
  function look() {
    clearTimeout(beat);
    clearTimeout(soon);
    soon = 0;
    const none = { all: [], stays: [], next: Infinity },
      agents = heard ? agentsOn(heard, desk.shown(), time(), { has: desk.has, nameOf: desk.nameOf }) : none,
      jobs = runs?.board === desk.here() ? jobsOn(runs, heard?.computers, time()) : none;
    now = [...agents.all, ...jobs.all];
    ({ stays } = jobs);
    root.hidden = !now.length; // what it said stays while it fades
    draw();
    if (jobs.next < Infinity) beat = setTimeout(look, jobs.next);
    return agents.next;
  }
  return {
    /** x: what the server told of the AIs. Answers how long this holds, in ms. */
    show(x) {
      heard = x;
      return look();
    },
    /** What runs on the open board, as jobs.js takes it, and stop(cards). It's told at every change of a card's look, so most of it is no news. */
    runs(w) {
      runs = w;
      soon ||= setTimeout(look, 50);
    },
  };
}
