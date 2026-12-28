// The tests that stay with a custom card: a window with what goes in and what should come out, how each went on the version in use, and a new one filled in from
// the board. The server keeps them, runs them in an open desk and says what passed (src/custom/kept-tests.js).
import { hears, says } from '../cords/patch.js';
import { fadeAway } from '../shared/fading.js';
import { shown } from './kept-words.js';
import { showWindow, startIn } from '../shared/typing.js';

const GIVES = ['text', 'number', 'trigger'], // what a test puts in from here
  SOON = 150,
  WAIT = 600; // ms after typing before the card is asked again
const FAILED = 'That didn’t work. Try again in a moment.';
/** What went wrong, under a name that's there already: “Should give 22.2. It gave 162.” */
export const ofItself = ({ name, say = '' }) => {
  const rest = say.startsWith(`“${name}” `) ? say.slice(name.length + 3) : say;
  return rest && rest[0].toUpperCase() + rest.slice(1);
};

/** What stands at the foot of the list. l: the server's answer. */
export function summed(l) {
  const n = l.tests.length,
    bad = l.tests.filter((t) => t.is === 'failed').length;
  if (!n) return '';
  if (l.ran === 'running') return 'Testing…';
  if (!l.tests.some((t) => t.is)) return `Not run on version ${l.version} yet`;
  if (bad) return `${bad} of ${n} ${bad === 1 ? 'fails' : 'fail'} on version ${l.version}`;
  return l.tests.some((t) => t.is === 'newer')
    ? `Version ${l.version} is older than some tests`
    : `All pass on version ${l.version}`;
}
/** What the board gives this card now, by inlet: { name: value }. given: the last message of each, as the card got it. */
export function broughtBy(given, ports) {
  const out = {};
  for (const m of given) {
    const p = hears(ports).find((x) => x.name === m.in);
    if (p?.type === 'text' && typeof m.text === 'string') out[p.name] = m.text;
    if (p?.type === 'number' && typeof m.number === 'number') out[p.name] = +m.number.toFixed(3);
  }
  return out;
}
/** The steps for what was filled in: values first, then what's set off. */
export const stepsFor = (ports, values) => {
  const ins = hears(ports).filter((p) => p.name in values);
  return [
    ...ins.filter((p) => p.type !== 'trigger').map((p) => ({ in: p.name, value: values[p.name] })),
    ...ins.filter((p) => p.type === 'trigger' && values[p.name]).map((p) => ({ in: p.name })),
  ];
};

/**
 * card: { id, name, badge() }. unsealed: what running code means in a browser that can't seal it, or ''. given(): what came into the card last. call(body): the server's answer,
 * the list without a body. changed(): the desk looks what's new.
 */
export function openCardTests({ el, fill, icon, iconButton, restore, card, unsealed, given, call, changed }) {
  let l = null,
    turn = 0,
    timer = 0;
  const body = el('div', { class: 't-body' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    foot = el('footer', { class: 'v-foot' }),
    title = el('h2', { id: 'card-tests-title' }, 'Tests'),
    back = iconButton('back', 'All tests', () => list(true));
  const about =
    'A test is an example: when this comes in, that should come out. When an agent has a new version of this card, it only goes in once it passes them all. What you save yourself is never held up.';
  const dialog = el(
    'dialog',
    { class: 'connect versions card-tests', 'aria-labelledby': 'card-tests-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        back,
        card.badge(),
        title,
        el('span', { class: 'v-board' }, card.name),
        el(
          'span',
          { class: 'card-info' },
          iconButton('info', 'About tests', () => {}, { 'aria-expanded': 'false', 'aria-describedby': 'ct-about' }),
          el('span', { class: 'card-tip', id: 'ct-about', role: 'tooltip' }, about),
        ),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      body,
      foot,
    ),
  );
  const button = (label, go, kind = 'v-plain') => el('button', { type: 'button', class: kind, onclick: go }, label),
    note = (text, bad = false) => el('p', { class: `v-told${bad ? ' bad' : ''}`, role: 'status' }, text);
  /** Ask the server, with every button waiting. Answers { ok, … }. */
  async function ask(b, what) {
    const all = [...dialog.querySelectorAll('.t-body button, .v-foot button')].filter((x) => !x.disabled);
    for (const x of all) x.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const r = await send(what);
    for (const x of all) x.disabled = false;
    b.removeAttribute('aria-busy');
    changed();
    return r;
  }

  /** What's to be tested waits for this page's next look, so it looks soon. */
  const send = (what) => {
    const does = call(what);
    setTimeout(changed, SOON);
    return does;
  };

  // ---------- the list ----------
  const SIGN = {
    passed: ['check', 'Passes'],
    unsteady: ['check', 'Passes, but not every time'],
    failed: ['close', 'Fails'],
    newer: ['minus', 'Newer than this version'],
    '': ['minus', 'Not run yet'],
  };
  function row(t) {
    const [sign, means] = SIGN[t.is],
      say = ofItself(t),
      li = el('li', { class: `t-row ${t.is || 'none'}` });
    /** Do something with it, and show the list as it is then. */
    const does = (what) => async (e) => {
      const r = await ask(e.currentTarget, { ...what, test: t.test });
      if (!r.ok) return says_(r.error || FAILED);
      l = r;
      list();
    };
    const draw = (sure = false) =>
      fill(
        li,
        el('span', { class: 't-sign', role: 'img', 'aria-label': means }, icon(sign)),
        el(
          'div',
          { class: 't-what' },
          el(
            'div',
            { class: 't-name' },
            el('b', {}, t.name),
            t.by === 'you' ? null : el('small', {}, 'by an agent'),
            t.private ? el('small', { title: 'Agents don’t hear of this test' }, icon('lock'), 'Private') : null,
          ),
          el('small', {}, t.words),
          say
            ? el(
                'p',
                { class: t.is === 'failed' ? 'bad' : '' },
                t.is === 'newer' ? `Newer than this version. ${say}` : say,
              )
            : t.is === 'unsteady'
              ? el('p', {}, 'It failed once and passed when it ran again.')
              : null,
          t.ask
            ? el(
                'p',
                {},
                t.ask.gone ? 'An agent wants to take this test away.' : `An agent wants it to be: ${t.ask.words}`,
              )
            : null,
          sure
            ? el(
                'div',
                { class: 't-acts' },
                el('span', {}, 'Delete this test?'),
                button('Cancel', () => again()),
                button('Delete', does({ do: 'drop' }), 'v-plain bad'),
              )
            : t.ask
              ? el(
                  'div',
                  { class: 't-acts' },
                  button('Keep it as it is', does({ do: 'answer', yes: false })),
                  button(t.ask.gone ? 'Take it away' : 'Change it', does({ do: 'answer', yes: true })),
                )
              : t.is === 'failed' && !say.startsWith('Had an error')
                ? el('div', { class: 't-acts' }, button('Expect this from now on', does({ do: 'right' })))
                : null,
        ),
        sure
          ? null
          : iconButton('trash', `Delete “${t.name}”…`, () => (draw(true), li.querySelector('.t-acts button').focus())),
      );
    const again = () => {
      draw();
      li.querySelector(':scope > .icon').focus();
    };
    draw();
    return li;
  }
  const said = el('span', { class: 't-said v-quiet', role: 'status' });
  const says_ = (text, bad = true) => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
  };
  function list(focus = false) {
    turn++;
    clearTimeout(timer);
    back.hidden = true;
    title.textContent = 'Tests';
    const n = l.tests.length;
    fill(
      body,
      n
        ? el('ul', { class: 't-list' }, l.tests.map(row))
        : el(
            'div',
            { class: 't-none' },
            icon('test'),
            el(
              'p',
              {},
              l.held
                ? 'This card’s code came from someone else. Let it run on its card first, and then it can keep tests.'
                : 'No tests yet. Save what the card does now, and an agent’s new version has to do the same before it goes in.',
            ),
          ),
      n && unsealed ? el('p', { class: 'v-quiet' }, `${unsealed} So tests run here only when you press.`) : null,
    );
    says_(summed(l), false);
    fill(
      foot,
      said,
      n
        ? button('Run all', async (e) => {
            says_('Testing…', false);
            const r = await ask(e.currentTarget, { do: 'run', what: 'now' });
            if (!r.ok) return says_(r.error || FAILED);
            l = r;
            list();
          })
        : null,
      l.held || n >= l.most ? null : button('Save what it does now', () => form(), 'v-go'),
    );
    if (focus) (foot.querySelector('.v-go') || dialog.querySelector('.v-top .icon')).focus();
  }

  // ---------- a new one ----------
  function form() {
    const mine = ++turn,
      ins = hears(l.ports).filter((p) => GIVES.includes(p.type)),
      outs = says(l.ports),
      values = broughtBy(given(), l.ports),
      left = hears(l.ports).length > ins.length;
    let got = null, // what the card gave for these values: { expect, saved, shows }
      sure = false;
    back.hidden = false;
    title.textContent = 'New test';
    const name = el('input', { maxlength: '60', placeholder: 'Like “A warm day”', autocomplete: 'off' }),
      results = el('div', { class: 't-out', 'aria-live': 'polite' }, el('p', { class: 'v-quiet' }, 'Asking the card…')),
      told = note('', true),
      save = button('Save', go, 'v-go');
    const field = (label, input) => el('label', { class: 'card-field' }, el('span', {}, label), input);
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(look, WAIT);
      save.disabled = true;
    };
    const input = (p) => {
      if (p.type === 'trigger')
        return el(
          'label',
          { class: 'card-row' },
          el('input', { type: 'checkbox', onchange: (e) => ((values[p.name] = e.target.checked), soon()) }),
          `Set off ${p.label || p.name}`,
        );
      const i = el('input', {
        value: String(values[p.name] ?? ''),
        placeholder: 'Nothing',
        autocomplete: 'off',
        ...(p.type === 'number' ? { type: 'number', min: '0', max: '1', step: 'any' } : {}),
        oninput: () => {
          if (i.value === '') delete values[p.name];
          else values[p.name] = p.type === 'number' ? Number(i.value) : i.value;
          soon();
        },
      });
      return field(`When ${p.label || p.name} gets`, i);
    };
    /** Ask the card what it gives for this, in the same way as when it's tested. */
    async function look() {
      const n = ++turn;
      told.textContent = '';
      results.classList.add('asking');
      const r = await send({ do: 'try', steps: stepsFor(l.ports, values), card: card.id });
      if (n !== turn || !dialog.isConnected) return;
      results.classList.remove('asking');
      sure = false;
      save.textContent = 'Save';
      if (!r.ok) {
        got = null;
        fill(results, el('p', { class: 'bad' }, r.error || FAILED), button('Try again', look, 'v-plain t-again'));
        return;
      }
      got = r;
      save.disabled = false;
      fill(
        results,
        r.expect.map(result),
        r.expect.length
          ? null
          : el('p', { class: 'v-quiet' }, 'It gives nothing. The test holds it to starting without an error.'),
      );
    }
    const nameOf = (x) => outs.find((p) => p.name === x.out)?.label || x.out;
    /** What one outlet should give: a value to change, or only that something comes. */
    function result(x) {
      if (x.is === undefined)
        return el(
          'p',
          { class: 't-line' },
          el('span', {}, `${nameOf(x)} gives`),
          ` ${x.has ? shown(x.has) : x.gave ? 'something, each time another' : 'nothing'}`,
        );
      const numeric = x.within !== undefined,
        is = el('input', {
          value: String(x.is ?? ''),
          autocomplete: 'off',
          oninput: () => {
            x.is =
              numeric && typeof x.is === 'number' && is.value.trim() !== '' && Number.isFinite(Number(is.value))
                ? Number(is.value)
                : is.value;
            sure = false;
            save.textContent = 'Save';
            told.textContent = '';
          },
        });
      if (!numeric) return field(`${nameOf(x)} gives`, is);
      const off = el('input', {
        class: 't-off',
        type: 'number',
        min: '0',
        step: 'any',
        value: String(x.within),
        oninput: () => {
          x.within = Math.max(0, Number(off.value) || 0);
        },
      });
      return el('div', { class: 't-pair' }, field(`${nameOf(x)} gives`, is), field('Give or take', off));
    }
    async function go() {
      if (!name.value.trim()) {
        told.textContent = 'Give it a name.';
        return name.focus();
      }
      const r = await ask(save, {
        do: 'save',
        name: name.value,
        steps: stepsFor(l.ports, values),
        saved: got.saved ?? undefined,
        expect: got.expect,
        sure,
      });
      if (turn < mine || !dialog.isConnected) return;
      if (!r.ok) return void (told.textContent = r.error || FAILED);
      if (r.off) {
        told.textContent = r.off;
        sure = true;
        save.textContent = 'Save anyway';
        return;
      }
      l = r;
      list(true);
    }
    fill(
      body,
      el(
        'div',
        { class: 't-form' },
        field('Name', name),
        ins.map(input),
        results,
        el(
          'p',
          { class: 'v-quiet' },
          `Times and random values aren’t compared${left ? ', and pictures and sound can’t be put in' : ''}.`,
        ),
        told,
      ),
    );
    fill(
      foot,
      button('Cancel', () => list(true)),
      save,
    );
    save.disabled = true;
    startIn(name, dialog, { scroll: true });
    look();
  }

  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    turn++;
    clearTimeout(timer);
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  back.hidden = true;
  document.body.append(dialog);
  showWindow(dialog);
  call().then((r) => {
    if (!dialog.isConnected) return;
    if (!r.ok) return fill(body, el('p', { class: 'v-quiet bad' }, r.error || FAILED));
    l = r;
    list();
  });
  return dialog;
}
