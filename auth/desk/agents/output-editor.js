// The small window that makes or changes an output of a Semantic card (given-outputs.js): its name, what kind of value it is, and the ends or the choices of one that has them.
import { openName } from '../cards/library.js';
import { MAX_CHOICES } from '../cords/block-ports.js';
import { KIND_WORDS } from './given-outputs.js';
import { outputFrom } from './output-change.js';

const NOTE =
  'The card gives this with every answer, in a form that’s checked. If it doesn’t fit, the AI is asked once more, which counts as a second run. If it still doesn’t, nothing goes on.';

/** had: what it starts as, { name, is, from?, to?, of? }, or null. save(output) → { ok, error }. */
export function openOutput({ el, iconButton, title, had, fresh, save, restore }) {
  const input = (more) => el('input', { type: 'text', autocomplete: 'off', enterkeyhint: 'done', ...more }),
    labelled = (words, field) => el('label', {}, el('span', {}, words), field);
  const is = el(
      'select',
      { onchange: () => show() },
      Object.entries(KIND_WORDS).map(([k, words]) => el('option', { value: k }, words)),
    ),
    low = input({ type: 'number', step: 'any', placeholder: 'Any' }),
    high = input({ type: 'number', step: 'any', placeholder: 'Any' }),
    of = input({ placeholder: 'Calm, tense, sad', maxlength: '600' });
  is.value = had?.is || 'text';
  low.value = had?.from ?? '';
  high.value = had?.to ?? '';
  of.value = (had?.of || []).join(', ');
  const ends = el('div', { class: 'output-ends' }, labelled('Lowest', low), labelled('Highest', high)),
    choices = labelled('Choices, with a comma between them', of);
  function show() {
    ends.hidden = is.value !== 'number';
    choices.hidden = is.value !== 'choice';
  }
  show();
  const number = (field) => (field.value.trim() === '' ? undefined : Number(field.value));
  openName({
    ...{ el, iconButton, title, restore },
    name: had?.name || '',
    about: false,
    asks: el('div', { class: 'output-form' }, labelled('Kind', is), ends, choices),
    note: NOTE,
    ways: [
      [
        fresh ? 'Add' : 'Save',
        async (name) => {
          const words = of.value.split(/[,，\n]/).filter((x) => x.trim());
          if (is.value === 'choice' && words.length > MAX_CHOICES)
            return { ok: false, error: `${MAX_CHOICES} choices is the most.` };
          const r = outputFrom({ name, is: is.value, from: number(low), to: number(high), of: words });
          return r.error ? { ok: false, error: r.error } : save(r.output);
        },
      ],
    ],
  });
}
