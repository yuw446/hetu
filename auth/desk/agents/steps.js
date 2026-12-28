// The board that says how agents work (rules in step-rules.js, server in src/agents/process.js): its Step cards, and beside the board the last jobs, with
// what each did and what Hetu stopped or would have. It only notes, except where a step's own switch is on. The names in a plan are an agent's words, so they're only ever shown as text.
import { api } from '../shared/api.js';
import { makeTold } from './told.js';
import { doorOf } from './door-rules.js';
import { MAX_SAYS, STEPS, STOPS, readerOf, ruleOf, saysOf, wayOf } from './step-rules.js';

const POLL = 5000;
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What to say of a step from the last jobs that had it: how often it was done, and in how many jobs it stopped something or would have. */
export function countOf(step, jobs) {
  const had = jobs.filter((j) => j.way.includes(step)),
    rule = ruleOf(step),
    times = (key) => had.flatMap((j) => j[key] || []).filter((w) => w === rule).length;
  return {
    did: had.length ? `Recorded in ${had.filter((j) => j.did[step]).length} of ${many(had.length, 'job')}` : '',
    stops: [
      [(n) => `Blocked ${many(n, 'time')}`, times('stopped')],
      [(n) => many(n, 'policy warning'), times('stops')],
    ]
      .filter(([, n]) => n)
      .map(([did, n]) => `${did(n)}: ${STOPS[rule].says}`),
  };
}

/** desk: pane(id), save(id, change), layout() (the open board's), current() (its id), open(id), flush(), who(conn) (an AI's name). */
export function makeSteps({ el, fill, icon, iconButton }, desk) {
  const told = makeTold(
    { el, fill, iconButton },
    {
      ...desk,
      ais: () => s?.ais || null,
      hides: () => new Set(s?.hides),
      here: () => !!s?.board && s.board === desk.current(),
      changed: () => draw(),
      more: another,
    },
  );
  const views = new Set();
  let s = null,
    timer = 0,
    powering = null, // as asked in a Step card
    drawn = '';
  async function call(body) {
    try {
      const r = await api(
          '/desk/api/steps',
          body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
        ),
        d = await r.json().catch(() => ({}));
      return r.ok ? d : { error: d.error || 'That didn’t work. Try again in a moment.' };
    } catch {
      return { error: 'You seem to be offline.' };
    }
  }

  // ---------- a Step card ----------
  function view(p) {
    if (p.app === 'told') {
      const it = { id: p.id, ...told(p) };
      views.add(it);
      it.refresh();
      if (!s) look();
      return it.root;
    }
    let saving = 0,
      asked = null; // a tick on its way to the server: an answer to something else mustn't take it off again
    const mine = () => desk.pane(p.id) || p,
      name = STEPS[p.step]?.name || 'This step';
    const box = el('textarea', {
      'aria-label': `${name}: instructions`,
      maxlength: String(MAX_SAYS),
      placeholder: 'No instructions for this step',
      onkeydown: (e) => e.stopPropagation(),
      oninput: () => {
        clearTimeout(saving);
        saving = setTimeout(save, 700);
      },
      onblur: () => {
        if (saving) save();
      },
    });
    function save() {
      clearTimeout(saving);
      saving = 0;
      if (box.value !== saysOf(mine())) desk.save(p.id, { says: box.value });
      refresh();
    }
    const usual = iconButton('undo', 'Reset to default', () => {
        box.value = STEPS[p.step].says;
        save();
      }),
      notes = el('p', { class: 'step-notes' }),
      stops = el('div', { class: 'step-stops' }),
      said = el('span', { class: 'card-said', role: 'status' });
    // Off, Hetu only notes; on, an agent with a wish is refused (src/agents/gates.js).
    const rule = ruleOf(p.step),
      refuses = el('input', {
        type: 'checkbox',
        onchange: async () => {
          const it = (asked = { on: refuses.checked });
          await desk.flush();
          const no = take(await call({ stop: { step: p.step, on: it.on } }));
          if (asked === it) asked = null;
          refresh();
          if (no) said.textContent = no;
        },
      }),
      may = rule ? el('label', { class: 'step-rule' }, refuses, STOPS[rule].rule) : null;
    const root = el(
      'div',
      { class: 'card-root step-card' },
      el(
        'div',
        { class: 'card-look text' },
        el('label', { class: 'card-field' }, el('span', {}, 'Instructions'), box),
        may,
        notes,
        stops,
      ),
      el('div', { class: 'card-bar' }, usual, said),
    );
    function refresh() {
      const now = mine();
      if (!saving && document.activeElement !== box && box.value !== saysOf(now)) box.value = saysOf(now);
      usual.disabled = saysOf(now) === STEPS[p.step]?.says;
      const here = s?.board === desk.current(),
        c = countOf(p.step, here ? s.jobs : []);
      notes.textContent = here ? c.did || `Recorded when an agent ${STEPS[p.step].notes}` : '';
      refuses.checked = asked ? asked.on : here && s.stops.includes(p.step);
      refuses.disabled = !here;
      stops.hidden = !c.stops.length;
      fill(
        stops,
        c.stops.map((t) => el('div', {}, t)),
      );
      said.textContent = !s
        ? ''
        : !here
          ? 'Only works on the board How agents work'
          : wayOf(desk.layout()).some((x) => x.card === p.id)
            ? ''
            : 'Not connected, so agents don’t get it';
    }
    const it = { id: p.id, root, refresh };
    views.add(it);
    refresh();
    if (!s) look();
    return root;
  }

  // ---------- beside the board: on or off, and the last jobs ----------
  const root = el('aside', {
      class: 'judge steps-side',
      'data-asks': '',
      hidden: true,
      'aria-label': 'How agents work',
    }),
    said = el('p', { class: 'card-said bad', role: 'status' }),
    power = el('input', {
      type: 'checkbox',
      onchange: async () => {
        const it = (powering = { on: power.checked });
        await desk.flush();
        const d = await call({ on: it.on });
        if (powering === it) powering = null;
        take(d);
      },
    }),
    list = el('ol', { class: 'judge-list' });
  // Folded it's only its bar, so that it covers no cards. Where there's little room it starts that way.
  const mark = el('span', {}),
    fold = el(
      'button',
      { type: 'button', class: 'steps-fold', onclick: () => folded(!root.classList.contains('folded')) },
      'How agents work',
      mark,
    );
  // What a board's agent is told stands on the same board (told.js). A board from before that gets the cards with a press.
  const more = el('button', { type: 'button', onclick: async () => tell() }, 'Add instructions for board agents'),
    front = el(
      'button',
      { type: 'button', onclick: async () => tell('', 'door') },
      'Add instructions for connected AIs',
    );
  /** Go to a card that says what a board's agent is told, or to its reader. They're put there the first time. kind: 'board', or 'door' for what every connected AI is told. Answers what went wrong, or ''. */
  async function tell(card = '', kind = 'board') {
    await desk.flush();
    const no = take(await call({ told: kind === 'door' ? 'door' : true }));
    if (no) return no;
    await desk.open(s.board, true);
    const there = () =>
      (desk.current() === s.board &&
        (desk.pane(card)
          ? card
          : kind === 'door' && desk.pane('t-my-who')
            ? 't-my-who'
            : readerOf(desk.layout(), kind)?.id)) ||
      '';
    for (let i = 0; i < 20 && !there(); i++) await new Promise((r) => setTimeout(r, 150)); // the page was looking for changes just then
    if (there()) desk.go(there());
    look();
    return '';
  }
  /** One more instruction, empty. Answers what went wrong, or ''. */
  async function another(told = 'new') {
    await desk.flush();
    const r = await call({ told });
    if (r.error) return r.error;
    await desk.open(s.board, true);
    for (let i = 0; i < 20 && !desk.pane(r.added); i++) await new Promise((x) => setTimeout(x, 150));
    if (desk.pane(r.added)) desk.go(r.added);
    return '';
  }
  function folded(is) {
    root.classList.toggle('folded', is);
    fill(mark, icon(is ? 'unfold' : 'fold'));
    fold.title = is ? 'Show recent jobs' : 'Collapse';
    fold.setAttribute('aria-expanded', String(!is));
  }
  folded(innerWidth < 1100);
  root.append(
    el('h2', {}, fold),
    el('label', {}, power, 'Send these steps with each work order'),
    el(
      'p',
      { class: 'steps-about' },
      'Hetu records each step. Tick “Block” on a step to enforce it. Otherwise, violations only show here as policy warnings. Edited steps apply to new jobs. All chats of one AI account are tracked together.',
    ),
    said,
    list,
    el('div', { class: 'steps-more' }, front, more),
  );
  function take(d) {
    said.textContent = d.error || '';
    if (d.error && !powering) power.checked = !!s?.on;
    else s = d;
    draw();
    return d.error || '';
  }
  const jobOf = (j) =>
    el(
      'li',
      {},
      el(
        'div',
        { class: 'judge-head' },
        el('b', {}, j.text || 'Work order no longer available'),
        el(
          'time',
          {},
          new Date(j.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
        ),
      ),
      el('p', { class: 'judge-why' }, `${desk.who(j.conn) || 'An agent'}, ${j.done ? 'completed' : 'in progress'}`),
      ...[
        ['Recorded: ', true],
        ['Not recorded: ', false],
      ].map(([says, did]) => {
        const all = j.way.filter((k) => !!j.did[k] === did).map((k) => STEPS[k].name);
        return all.length ? el('p', { class: did ? '' : 'judge-why' }, says, all.join(', ')) : null;
      }),
      j.plan.length
        ? el(
            'p',
            {},
            'Plan: ',
            j.plan.map((c) => `${c.name} (${{ new: 'new', change: 'update', use: 'reuse' }[c.how]})`).join(', '),
          )
        : null,
      ...[
        ['Blocked', j.stopped],
        ['Policy warning', j.stops],
      ].map(([did, rules]) => {
        const all = [...new Set(rules)].map((w) => STOPS[w].says);
        return all.length ? el('p', { class: 'judge-ask' }, `${did}: ${all.join(', ')}`) : null;
      }),
      j.unsure
        ? el('p', { class: 'judge-why' }, 'It had several work orders at once, so this record may be incomplete.')
        : null,
      j.stuck
        ? el(
            'button',
            { type: 'button', onclick: async () => take(await call({ again: j.id })) },
            'Allow three more tests',
          )
        : null,
    );
  function draw() {
    for (const v of views)
      if (v.root.isConnected || desk.pane(v.id)) v.refresh();
      else views.delete(v);
    const here = !!s?.board && s.board === desk.current(),
      is = JSON.stringify([s, here]);
    more.hidden = !here || !!readerOf(desk.layout());
    front.hidden = !here || !!doorOf(desk.layout());
    root.hidden = !here;
    if (!here || is === drawn) return;
    drawn = is;
    if (!powering) power.checked = s.on;
    fill(
      list,
      s.jobs.length
        ? s.jobs.map(jobOf)
        : el('li', {}, el('p', { class: 'card-empty' }, 'No jobs yet. A job starts when an agent takes a work order.')),
    );
  }
  /** As it is now, and again while the board is open. */
  async function look() {
    clearTimeout(timer);
    const d = await call();
    if (!d.error) {
      s = d;
      draw();
    }
    clearTimeout(timer);
    if (!root.hidden) timer = setTimeout(look, POLL);
  }
  /** Another board is open, or this one again. */
  function moved() {
    draw();
    if (s?.board && s.board === desk.current()) look();
  }
  /** Open the board, made the first time. Answers what went wrong, or ''. */
  async function open() {
    const no = take(await call({}));
    if (no) return no;
    await desk.open(s.board);
    look();
    return '';
  }
  document.body.append(root);
  return { view, open, moved, tell };
}
