// Settings, Computers: what the owner's computers make for friends (src/system/loans.js). A computer lends only once that's switched on at the
// computer itself, so here it's chosen for whom, and how much. Taking it back never asks anything.
import { api } from '../shared/api.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/lending${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const FAILED = 'That didn’t work. Try again.',
  SHOWN = 3; // of a day's pictures

/** How one ended, by the word its computer said (HOW in loans.js). */
const ENDED = {
  '': 'being made now',
  busy: 'not started, the computer was busy',
  game: 'no picture, a game or a full screen was on',
  memory: 'not started, the graphics card was full',
  needed: 'stopped, you needed the graphics card',
  off: 'no picture, lending was off',
  day: 'not started, that computer’s number for the day was reached',
  picture: 'not started, a picture of theirs can’t be read',
  stopped: 'stopped',
  failed: 'didn’t work',
};
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
export const endedAs = (r) =>
  r.how === 'made' ? `made in ${Math.max(1, Math.round((r.ms || 0) / 1000))} s` : ENDED[r.how] || 'didn’t work';

/** { view }: the rest is as in computers.js. */
export function lendingPart({ el, fill, iconButton, info, words, line, hear }) {
  const list = el('div', { class: 'keys' }),
    adding = el('div');
  const add = iconButton('plus', 'Lend to a friend', form);
  let state = null,
    was = '';
  const offers = () =>
    (state?.computers || []).flatMap((c) => c.offers.map((o) => ({ ...o, computer: c.computer, on: c.name })));

  const stop = (l, say) => async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    const r = await call(`/${l.id}`, 'DELETE');
    if (!r.ok) {
      b.disabled = false;
      return say(r.error || FAILED, { bad: true });
    }
    hear(`${l.called} can’t use ${l.on || 'that computer'} any more.`);
    await refresh();
    add.focus();
  };
  function row(l) {
    const facts = [
        `Pictures on ${l.on}`,
        l.agreed ? `${l.today} of ${l.most} today` : 'hasn’t agreed yet',
        `until ${day(l.until)}`,
      ].join(' · '),
      { node: under, say } = line(el('small', { class: 'card-fade' }, facts)),
      run = (r) =>
        el(
          'li',
          {},
          el('span', { class: 'set-what' }, `${clock(r.at)} · ${endedAs(r)}`),
          r.how
            ? null
            : words(
                'Stop this one',
                async (e) => {
                  e.currentTarget.disabled = true;
                  await call(`/${l.id}/picture`, 'DELETE'); // one that's over already is as good
                  refresh();
                },
                { 'aria-label': `Stop the picture for ${l.called}` },
              ),
        );
    return el(
      'section',
      { class: 'key', 'aria-label': l.called },
      el(
        'div',
        { class: 'set-row' },
        el('div', { class: 'set-what' }, el('b', { title: l.email }, l.called), under),
        el(
          'div',
          { class: 'set-actions' },
          words('Stop lending', stop(l, say), { 'aria-label': `Stop lending to ${l.called}` }),
        ),
      ),
      l.runs.length ? el('ul', { class: 'key-cards' }, l.runs.slice(0, SHOWN).map(run)) : null,
    );
  }
  /** What stands there while nothing is lent, and what to do about it. */
  const empty = () =>
    offers().length
      ? 'Nobody yet. A friend you choose can have pictures made on your computer.'
      : state.computers.length
        ? 'To lend pictures, open the Hetu app’s Settings on a Windows PC with an NVIDIA card, and switch on Lend pictures to friends under AI.'
        : 'Add a computer first.';
  function draw() {
    const now = JSON.stringify(state);
    if (now === was) return;
    was = now;
    add.disabled = !offers().length;
    fill(list, state.loans.length ? state.loans.map(row) : el('p', { class: 'quiet' }, empty()));
  }
  async function refresh() {
    const r = await call();
    if (r.ok) {
      const { ok, ...rest } = r;
      state = rest;
      draw();
    } else if (!state) fill(list, el('p', { class: 'bad' }, r.error || 'What you lend can’t be read just now.'));
  }

  function form() {
    const all = offers(),
      people = state.people || [],
      field = (name, input) => el('label', {}, el('span', {}, name), input);
    const who = el(
        'select',
        {},
        el('option', { value: '' }, people.length ? 'Choose a person' : 'Nobody is invited yet'),
        people.map((p) => el('option', { value: p }, p)),
      ),
      called = el('input', { maxlength: '40', autocomplete: 'off', placeholder: 'A name, for you alone' }),
      what = el(
        'select',
        {},
        all.map((o, i) => el('option', { value: String(i) }, `Pictures with ${o.name} on ${o.on}`)),
      ),
      most = el('input', { type: 'number', min: '1', max: '100', value: '10', inputmode: 'numeric' }),
      adds = el('input', { type: 'checkbox', checked: true }),
      bad = el('small', { class: 'bad', role: 'status' }),
      note = el('small', {}),
      go = el('button', { type: 'submit', class: 'card-go' }, 'Lend');
    const told = () => {
      note.textContent = `Their words and pictures stay on ${all[what.value]?.on || 'it'} for 7 days, where you can look. Nothing checks them first, so choose an adult you trust. They can tell when that computer is on or busy. It ends by itself after 30 days.`;
    };
    what.addEventListener('change', told);
    told();
    const close = iconButton('close', 'Put this away', shut);
    function shut() {
      fill(adding);
      add.hidden = false;
      add.focus();
    }
    const send = async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      bad.textContent = '';
      const o = all[what.value];
      if (!who.value) {
        bad.textContent = people.length ? 'Choose who you lend it to.' : 'Invite someone to Hetu first.';
        return who.focus();
      }
      if (!called.value.trim()) {
        bad.textContent = 'What do you call them? You see that name on your computer.';
        return called.focus();
      }
      go.disabled = true;
      const r = await call('', 'POST', {
        computer: o.computer,
        model: o.id,
        to: who.value,
        called: called.value,
        most: Number(most.value),
        adds: adds.checked,
      });
      go.disabled = false;
      if (!r.ok) {
        bad.textContent = r.error || FAILED;
        return;
      }
      hear(`${called.value.trim()} can choose it on a Picture card now.`);
      await refresh();
      shut();
    };
    add.hidden = true;
    fill(
      adding,
      el(
        'form',
        { class: 'set-form lend-form card-fade', 'aria-label': 'Lend to a friend', onsubmit: send },
        el(
          'div',
          { class: 'set-row' },
          el('b', { class: 'set-what' }, 'Lend to a friend'),
          el('div', { class: 'set-actions' }, close),
        ),
        field('Who', who),
        field('What you call them', called),
        field('What', what),
        field('Pictures a day', most),
        field('They may add pictures of their own', adds),
        note,
        el('div', { class: 'set-row' }, bad, go),
      ),
    );
    who.focus();
  }

  const view = el(
    'div',
    { class: 'computers lending' },
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          'Lent to friends',
          info(
            'set-lending-tip',
            'About lending',
            'Friends choose your computer on their Picture cards. Your own jobs and games come first, and you can look at what they send in a folder on that computer.',
          ),
        ),
      ),
      el('div', { class: 'set-actions' }, add),
    ),
    adding,
    list,
  );
  let here = false;
  const timer = setInterval(() => {
    if (view.isConnected) here = true;
    else if (here) return clearInterval(timer);
    if (!document.hidden) refresh();
  }, 4000);
  add.disabled = true;
  refresh();
  return { view };
}
