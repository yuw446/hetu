// The Job card (app 'job'): what Claude Code on the owner's computer should reach, on which card, and with how many runs. A trigger begins a run. All of
// it is kept and held on the server (src/agents/job-cards.js), out of reach of any agent. This only draws it; ai.js, which it's a part of, lends it the rest.
import { calledIn } from '../cards/dress.js';
import { late } from '../shared/late.js';

/** Ends that the owner should look at. */
const BAD = new Set(['tries', 'changed']);
const MOST = 20,
  USUAL = 5;
/** Why a run that's due hasn't begun. */
export const WAITS_FOR = {
  soon: 'Starting…',
  yours: 'Waits for your answer to its change',
  line: 'Waits for another run',
  turn: 'Waits: the card is being changed',
  halted: 'Waits: you stopped everything',
  away: 'Waits for your computer',
  off: 'Waits: Claude Code is off',
  limit: 'Waits: today’s runs are used up',
  missing: 'Waits: Claude Code isn’t installed',
  signin: 'Waits: Claude Code isn’t signed in',
  old: 'Waits: Claude Code is too old',
  chat: 'Waits: that card’s chat is full',
};
/** How a job stands, in a few words. */
export const standsAs = (j) =>
  !j
    ? ''
    : j.on
      ? `Working, run ${j.used} of ${j.most}`
      : j.waits
        ? WAITS_FOR[j.waits] || WAITS_FOR.soon
        : j.live
          ? `Ready, ${j.used} of ${j.most} runs used`
          : j.ended || '';

/** Why it can't start yet, in a few words, or ''. */
const lacksFor = (goal, target, made) =>
  !made ? 'Needs a custom card here' : !goal.trim() ? 'Write a goal first' : !target ? 'Choose a card first' : '';

/** x: what ai.js lends, { call, cards, panes, flush, refresh, add, tell, answerEl, when, plugged, change }. change: the change to a card's code that waits
 *  for the owner, { on(card), answer(it, method), look(card) }. */
export function jobView({ el, fill, iconButton }, x, p) {
  const edited = () => {
    view.dirty = true;
    view.trouble = '';
    view.refresh();
  };
  const changed = () => {
    edited();
    save();
  };
  const goal = el('textarea', {
      rows: '3',
      maxlength: '2000',
      'aria-label': 'Goal',
      placeholder: 'The chart shows a whole week, and nothing overlaps on a phone.',
      oninput: edited,
      onchange: () => save(),
    }),
    target = el('select', { onchange: changed }),
    near = el('input', { type: 'checkbox', onchange: changed }),
    most = el('input', {
      type: 'number',
      min: '1',
      max: String(MOST),
      step: '1',
      value: String(USUAL),
      oninput: edited,
      onchange: () => save(),
    });
  for (const f of [goal, most]) f.addEventListener('keydown', (e) => e.stopPropagation());
  const go = el('button', { type: 'button', class: 'card-go', onclick: () => press() }, 'Start'),
    said = el('span', { class: 'card-said', role: 'status' });
  // What it's for is a page behind a tab, as a Semantic card's prompt is: beside what came of it on a wide card, in its place on a narrow one.
  const tab = el(
      'button',
      {
        type: 'button',
        class: 'card-tab',
        onclick: () => {
          view.open = page.hidden;
          view.refresh();
        },
      },
      el('span', {}, 'Goal'),
    ),
    page = el(
      'div',
      { class: 'card-page' },
      goal,
      el(
        'div',
        { class: 'card-fields' },
        el('label', { class: 'card-field' }, el('span', {}, 'Works on'), target),
        el('label', { class: 'card-field' }, el('span', {}, 'Runs at most'), most),
      ),
      el('label', { class: 'job-near' }, near, el('span', {}, 'Cards connected to it too')),
    ),
    aim = el('p', { class: 'job-aim' }),
    by = el('p', { class: 'job-by' }),
    out = el('div', { class: 'ai-out job-out' }),
    offer = el('section', {
      class: 'card-offer card-fade',
      'data-asks': '',
      'aria-label': 'A change that waits',
      hidden: true,
    }),
    used = el('span', { class: 'card-fill' });
  const view = {
    id: p.id,
    open: null, // the page, once the tab was pressed: before that it's as wide() and begun() say
    dirty: false,
    busy: false,
    trouble: '',
    shown: null,
    offered: '',
    did: [], // the answer whose change was just used or left, and which: said beside it while the page is open
    root: el(
      'div',
      { class: 'card-root job-card' },
      el('div', { class: 'card-pages' }, tab, page, el('div', { class: 'card-look job-look' }, aim, by, out, offer)),
      el('div', { class: 'card-gauge', 'aria-hidden': 'true' }, used),
      el('div', { class: 'card-bar' }, go, said),
    ),
  };
  const wide = () => (view.root.clientWidth || x.panes().find((o) => o.id === p.id)?.w || 0) >= 460; // as in card.css
  const post = async (body) => {
    const r = await x.call(`/cards/${p.id}/job`, 'POST', body);
    view.trouble = r.ok ? '' : r.error || 'That didn’t go through. Try again.';
    if (r.ok) x.cards.set(p.id, { answer: '', problem: '', state: 'idle', ...x.cards.get(p.id), job: r.job });
    return r.ok;
  };
  /** One after the other, so that Start is for what's written now. */
  let saving = Promise.resolve(true);
  function save() {
    saving = saving.then(async () => {
      if (!view.dirty) return true;
      view.dirty = false;
      await x.flush(); // a card that's new has to be on the server's board first
      const ok = await post({
        do: 'save',
        goal: goal.value,
        target: target.value,
        near: near.checked,
        most: Number(most.value),
      });
      if (!ok) view.dirty = true;
      view.refresh();
      return ok;
    });
    return saving;
  }
  async function press() {
    if (view.busy) return;
    view.busy = true;
    view.refresh();
    const live = x.cards.get(p.id)?.job?.live;
    if (live || (await save())) {
      await x.flush();
      if ((await post({ do: live ? 'stop' : 'start' })) && !live) view.open = null; // what comes of it takes the page's place
    }
    view.busy = false;
    view.refresh();
    x.refresh();
  }
  /** The change that waits on the card it works on, with the owner's yes or no: the same as on that card and in its chat. */
  function showOffer(on, name) {
    const it = on && x.change.on(on),
      now = it ? JSON.stringify([it, name]) : '';
    if (now === view.offered) return;
    view.offered = now;
    offer.hidden = !it;
    if (!it) return; // what it said fades with it
    const no = el('p', { class: 'job-no', role: 'status', hidden: true }),
      button = (text, onclick, kind = 'plain') => el('button', { type: 'button', class: kind, onclick }, text);
    const answer = (method) => async (e) => {
      const all = offer.querySelectorAll('button');
      for (const b of all) b.disabled = true;
      e.currentTarget.setAttribute('aria-busy', 'true');
      const why = await x.change.answer(it, method);
      if (!why) {
        view.did = [x.cards.get(p.id)?.answeredAt, method === 'POST' ? 'you used it' : 'you left it'];
        return void x.refresh();
      }
      for (const b of all) {
        b.disabled = false;
        b.removeAttribute('aria-busy');
      }
      no.textContent = why;
      no.hidden = false;
    };
    fill(
      offer,
      el('p', {}, el('b', {}, `A change to ${name} waits for you`), it.says.length ? ` ${it.says.join(' ')}` : ''),
      no,
      el(
        'div',
        { class: 'job-yes' },
        it.whole ? button('Use it', late(answer('POST')), 'card-go') : null,
        it.whole ? null : button('Look at it', () => x.change.look(on), 'card-go'),
        button('Leave it', late(answer('DELETE'))),
        it.whole ? iconButton('code', 'See the code', () => x.change.look(on)) : null,
      ),
    );
  }
  /** What stands there before there's an answer. */
  const quiet = (j, name) =>
    j?.on
      ? `Claude Code is at work on ${name}…`
      : j?.live && !x.plugged(p.id, 'run')
        ? 'Plug a Button or a Timer into Run.'
        : j?.live
          ? 'It starts when something sets off Run.'
          : 'What it did shows here.';
  view.refresh = () => {
    const c = x.cards.get(p.id),
      j = c?.job,
      live = !!j?.live,
      begun = live || !!c?.answer || !!j?.ended;
    const made = x.panes().filter((o) => o.app === 'made' && o.made),
      wants = view.dirty ? target.value : j?.target || target.value || '',
      list = JSON.stringify([made.map((o) => [o.id, calledIn(o)]), wants]);
    if (list !== view.list) {
      view.list = list;
      fill(
        target,
        el('option', { value: '' }, made.length ? 'Choose a card' : 'None here'),
        made.map((o) => el('option', { value: o.id }, calledIn(o) || 'Custom card')),
      );
      target.value = made.some((o) => o.id === wants) ? wants : '';
    }
    if (j && !view.dirty) {
      if (document.activeElement !== goal) goal.value = j.goal;
      if (document.activeElement !== most) most.value = String(j.most);
      near.checked = j.near;
    }
    goal.readOnly = live;
    for (const f of [target, near, most]) f.disabled = live;
    const open = view.open ?? (wide() || !begun);
    page.hidden = !open;
    tab.setAttribute('aria-expanded', String(open));
    const on = made.find((o) => o.id === j?.target),
      name = (on && calledIn(on)) || 'the card';
    aim.textContent = j?.goal || '';
    aim.hidden = open || !j?.goal;
    // The first Start is what the card is for. After that it's the change that waits, or nothing.
    const lacks = live ? '' : lacksFor(goal.value, target.value, made.length);
    go.textContent = live ? 'Stop' : j?.ended ? 'Start again' : 'Start';
    go.classList.toggle('on', live || !!j?.ended);
    go.disabled = view.busy || !!lacks;
    used.style.setProperty('--at', j ? Math.min(1, j.used / j.most) : 0);
    view.root.closest('.pane')?.classList.toggle('working', !!j?.on);
    by.textContent = c?.answer
      ? ['Claude Code', c.answeredAt && x.when(c.answeredAt), view.did[0] === c.answeredAt && view.did[1]]
          .filter(Boolean)
          .join(' · ')
      : '';
    by.hidden = !c?.answer;
    const says = c?.answer || quiet(j, name);
    if (says !== view.shown) {
      view.shown = says;
      fill(out, c?.answer ? x.answerEl(c.answer) : el('p', { class: 'card-empty' }, says));
    }
    out.classList.toggle('stale', !!j?.on && !!c?.answer); // of the run before
    out.firstElementChild?.toggleAttribute('aria-busy', false);
    if (j?.on && !c?.answer) out.firstElementChild?.setAttribute('aria-busy', 'true');
    showOffer(on?.id, name);
    // What went wrong stands on a line of its own. A signal that came once it was over only says again that it is.
    const ended = (!live && j?.ended) || '',
      problem =
        live || j?.waits || !c?.problem || c.problem === 'Stopped.' || (ended && c.problem.startsWith(ended))
          ? ''
          : c.problem,
      bad = view.trouble || (problem || BAD.has(j?.how) ? [problem, ended].filter(Boolean).join(' ') : '');
    x.tell(view.root, bad || (view.dirty || !ended ? lacks || (view.dirty ? '' : standsAs(j)) : ended), !!bad);
  };
  return x.add(view);
}

/** What the bar that lists what runs (jobs.js) needs to know of a card. */
export const forBar = (c) => ({
  began: c.began || 0,
  loop: c.loop?.going || null,
  asking: c.asking?.length || 0,
  problem: c.problem,
});
