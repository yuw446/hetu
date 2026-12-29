// Settings: whom they vouch for, who'd like to vouch for them, and who does (src/people/vouches.js has the rules). A vouch opens nothing.
// The Hetu menu's button has a dot while somebody waits for an answer (vouch-dot.js).
import { api } from '../shared/api.js';
import { dayOf } from '../shared/day.js';

const OFF = { error: 'You seem to be offline.' };
async function call(body) {
  try {
    const r = await api('/desk/api/vouches', {
      ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return OFF;
  }
}

/** The page: { view, load() }. by: who runs this Hetu, or ''. told(n): how many wait for an answer now. */
export function vouchingPart({ el, fill, iconButton, info, words, hear, line }, { by, told }) {
  const about = el('small', {}, '…'),
    { node: under, say } = line(about),
    add = iconButton('plus', 'Vouch for someone', () => open(form.hidden), { 'aria-expanded': 'false' }),
    from = el('div', { role: 'list', 'aria-label': 'You vouch for' }),
    others = el('div', { role: 'list', 'aria-label': 'Vouching for you' }),
    none = el('p', { class: 'quiet vouch-none', hidden: true }, 'Nobody yet');
  const field = el('input', {
    type: 'email',
    placeholder: 'Their email address',
    'aria-label': 'Their email address',
    'aria-describedby': 'vouch-same',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    maxlength: '254',
  });
  const ask = el('button', { type: 'submit', class: 'plain' }, 'Ask them'),
    same = el('p', { class: 'quiet', id: 'vouch-same' }, 'If they use Hetu, they’ll be asked.');
  const form = el(
    'form',
    {
      class: 'vouch-form t-form',
      hidden: true,
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        if (!field.value.trim()) return field.focus();
        ask.disabled = true;
        const r = await call({ do: 'ask', email: field.value });
        ask.disabled = false;
        if (r.error) {
          same.textContent = r.error;
          same.classList.add('bad');
          hear(r.error);
          return field.focus();
        }
        open(false);
        draw(r);
        hear('Asked.');
        add.focus();
      },
      onkeydown: (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault(); // the window stays
        e.stopPropagation();
        open(false);
        add.focus();
      },
    },
    el('div', {}, field, ask),
    same,
  );
  const view = el(
    'div',
    { class: 'set-page vouching' },
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          'You vouch for',
          info(
            'vouch-tip',
            'About vouching',
            'It says that you know someone and would let them in here. It gives neither of you access to anything. They see your address and are asked first, for 14 days at most. Either of you can end it.',
          ),
        ),
        under,
      ),
      el('div', { class: 'set-actions' }, add),
    ),
    form,
    from,
    el(
      'div',
      { class: 'set-row vouch-next' },
      el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, 'Vouching for you')),
    ),
    others,
    none,
    el(
      'p',
      { class: 'quiet win-note' },
      `${by ? `${by}, who runs this Hetu, sees` : 'Whoever runs this Hetu sees'} who vouches for whom once both agree. Nobody else does.`,
    ),
  );

  function open(on) {
    form.hidden = !on;
    add.setAttribute('aria-expanded', String(on));
    field.value = '';
    same.textContent = 'If they use Hetu, they’ll be asked.';
    same.classList.remove('bad');
    if (on) field.focus();
  }
  /** One person. small: what stands under them. does(act): their buttons, where act(what) does it and draws the page again. */
  function row(email, small, does) {
    const { node, say: tell } = line(el('small', {}, small)),
      actions = el('div', { class: 'set-actions' });
    const act = async (what) => {
      for (const b of actions.children) b.disabled = true;
      const r = await call({ do: what, email });
      if (r.error) {
        for (const b of actions.children) b.disabled = false;
        return tell(r.error, { bad: true });
      }
      draw(r);
      (view.querySelector('[role="listitem"] .set-actions button') || add).focus();
    };
    fill(actions, does(act));
    return el(
      'div',
      { class: 'set-row', role: 'listitem' },
      el('span', { class: 'set-what', title: email }, email, node),
      actions,
    );
  }
  function draw(now) {
    about.textContent = `${now.from.length} of ${now.most}`;
    const full = now.from.length >= now.most;
    add.disabled = full;
    add.title = full ? `${now.most} at most. End one first` : 'Vouch for someone';
    fill(
      from,
      now.from.map((x) =>
        row(x.email, x.waits ? 'Asked, no answer yet' : `Since ${dayOf(x.since)}`, (act) => [
          x.waits
            ? iconButton('close', `Take back the question to ${x.email}`, () => act('end'))
            : iconButton('trash', `Stop vouching for ${x.email}`, () => act('end')),
        ]),
      ),
    );
    fill(others, [
      ...now.asks.map((x) =>
        row(x.email, 'Would like to vouch for you', (act) => [
          words('No', () => act('no'), { 'aria-label': `No to ${x.email}` }),
          words('Yes', () => act('yes'), { 'aria-label': `Yes to ${x.email}` }),
        ]),
      ),
      ...now.for.map((x) =>
        row(x.email, `Since ${dayOf(x.since)}`, (act) => [
          iconButton('trash', `End ${x.email}’s vouch for you`, () => act('end-for')),
        ]),
      ),
    ]);
    none.hidden = !!(now.asks.length || now.for.length);
    told(now.asks.length);
  }
  async function load() {
    const r = await call();
    if (r.error) say(r.error, { bad: true });
    else draw(r);
  }
  return { view, load };
}
