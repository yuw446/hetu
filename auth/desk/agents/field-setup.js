// Choose the fields of a card's prompt and how the card is arranged, in a popup beside it: from the card's menu, or from what the card says a placeholder still needs. It changes as you press.
import { openBeside } from '../cards/dress.js';
import { blanksIn } from './blanks.js';
import { HIDES, fieldOf, newField, safeArrange, safeField, withField } from './field-rules.js';

const KINDS = [
  ['', 'No field'],
  ['choice', 'Choices'],
  ['slider', 'Slider'],
  ['switch', 'Switch'],
  ['line', 'Line of text'],
];
const up = (s) => s[0].toUpperCase() + s.slice(1);

/** title: the card's name. app: its kind. beside: what it opens at. now(): its pane. ask(): its prompt. set(change): keep something with it. restore: as for openBeside. */
export function openSetup({ el, iconButton, title, app, beside, now, ask, set, restore }) {
  const select = (label, list, value, choose) => {
    const s = el(
      'select',
      { 'aria-label': label, onchange: () => choose(s.value) },
      list.map(([v, name]) => el('option', { value: v }, name)),
    );
    s.value = value;
    return s;
  };
  const row = (label, ...its) => el('div', { class: 'setup-row' }, el('span', {}, label), ...its);

  /** One placeholder: what kind of field it has, and that field's own settings. */
  function placeholder({ name, otherwise = '' }) {
    const mine = () => fieldOf(now(), name),
      own = el('div', { class: 'setup-own' }),
      said = el('p', { class: 'setup-no', role: 'status' });
    const keep = (f) => set({ fields: orNone(withField(now()?.fields, name, f)) });
    /** Change part of it. What can't be is said, and the field stays as it was. */
    const change = (part, why) => {
      const next = safeField({ ...mine(), ...part });
      said.textContent = next ? '' : why;
      if (next) keep(next);
    };
    const text = (label, value, attrs, put) => {
      const i = el('input', { type: 'text', value, ...attrs, onchange: () => put(i.value) });
      return el('label', {}, el('span', {}, label), i);
    };
    function draw() {
      const f = mine();
      said.textContent = '';
      if (f?.kind === 'choice') {
        const lines = el('textarea', {
          rows: String(Math.min(5, f.options.length + 1)),
          'aria-label': `Choices for ${name}, one a line`,
          placeholder: 'One a line',
          onchange: () => change({ options: lines.value.split('\n') }, 'Write at least one choice.'),
        });
        lines.value = f.options.join('\n');
        own.replaceChildren(lines);
      } else if (f?.kind === 'slider') {
        const number = (label, k) =>
          text(label, String(f[k]), { inputmode: 'decimal' }, (v) =>
            change(
              { [k]: v.trim() === '' ? NaN : Number(v), ...(k === 'step' ? {} : { step: mine().step }) },
              '“From” is lower than “to”, both numbers.',
            ),
          );
        own.replaceChildren(number('From', 'low'), number('To', 'high'), number('Step', 'step'));
      } else if (f?.kind === 'switch')
        own.replaceChildren(
          text('On', f.on, { maxlength: '200' }, (v) => change({ on: v }, 'Write what it puts in when it’s on.')),
          text('Off', f.off, { maxlength: '200', placeholder: 'Nothing' }, (v) => change({ off: v })),
        );
      else own.replaceChildren();
      own.className = `setup-own ${f?.kind || ''}`;
      own.hidden = !own.childElementCount;
    }
    const kind = select(`Field for ${name}`, KINDS, mine()?.kind || '', (k) => {
      keep(k ? newField(name, k, otherwise) : null);
      draw();
    });
    draw();
    return el('div', { class: 'setup-field' }, row(up(name), kind), own, said);
  }

  const seen = new Set(),
    names = blanksIn(ask()).filter((b) => !seen.has(b.name) && seen.add(b.name));
  const arrange = (part) =>
    set({ arrange: safeArrange({ app, arrange: { ...now()?.arrange, ...part } }) || undefined });
  const hides = Object.entries(HIDES[app]).map(([k, name]) => {
    const tick = el('input', {
      type: 'checkbox',
      onchange: () => {
        const rest = (now()?.arrange?.hides || []).filter((x) => x !== k);
        arrange({ hides: tick.checked ? rest : [...rest, k] });
      },
    });
    tick.checked = !now()?.arrange?.hides?.includes(k);
    return el('label', {}, tick, el('span', {}, name));
  });
  const { root, close } = openBeside(
    {
      el,
      title: 'Fields and layout',
      label: `Fields and layout of ${title}`,
      beside,
      restore,
      kind: 'setup',
      side: true,
      head: [iconButton('close', 'Close', () => close())],
    },
    names.length
      ? names.map(placeholder)
      : el(
          'p',
          { class: 'dress-about' },
          'Write {{tone}} in the prompt, and it can have a field on the card: choices, a slider, a switch or a line of text.',
        ),
    el('h3', {}, 'Layout'),
    row(
      'Prompt',
      select(
        'Where the prompt is',
        [
          ['side', app === 'ai' ? 'Beside the answer' : 'Beside the picture'],
          ['top', app === 'ai' ? 'Over the answer' : 'Over the picture'],
        ],
        now()?.arrange?.ask || 'side',
        (v) => arrange({ ask: v }),
      ),
    ),
    app === 'ai'
      ? row(
          'Text',
          select(
            'Size of the text',
            [
              ['small', 'Small'],
              ['usual', 'Usual'],
              ['large', 'Large'],
            ],
            now()?.arrange?.text || 'usual',
            (v) => arrange({ text: v }),
          ),
        )
      : null,
    el('div', { class: 'setup-shows', role: 'group', 'aria-label': 'Buttons that show' }, hides),
  );
  root.querySelector('select, input')?.focus({ preventScroll: true });
  return root;
}
const orNone = (list) => (list.length ? list : undefined);
