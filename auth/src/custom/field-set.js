// How an agent gives a Semantic or a Picture card's prompt its fields, and arranges the card (made-settings.js). Both are as the board keeps them
// (desk/agents/field-rules.js), so what an agent reads of a card it can send back.
import { blanksIn } from '../../desk/agents/blanks.js';
import {
  FIELD_KINDS,
  HIDES,
  MAX_FIELDS,
  fieldOf,
  safeArrange,
  safeField,
  withField,
} from '../../desk/agents/field-rules.js';

const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/** What's said of any mistake on a card that agents may not read: the same each time, since what's wrong would tell what the card has. */
export const UNREAD_FIELDS =
  'That didn’t fit this card’s prompt or its fields. Agents can’t read this card, so nothing more can be said. Ask Fran to set it.';

/** The card's fields with those given put over them, by name: { fields }, or { why } they can't be. ask: the prompt they're for. */
export function fieldsFrom(given, was = {}, ask = '') {
  if (!Array.isArray(given) || !given.length || given.length > MAX_FIELDS || !given.every(plain))
    return { why: 'fields is a list, like [{ "name": "tone", "kind": "choice", "options": ["plain", "warm"] }].' };
  const names = new Set(blanksIn(ask).map((b) => b.name));
  let fields = was.fields || [];
  for (const g of given) {
    const name = String(g.name ?? '').trim(),
      had = fieldOf({ fields }, name);
    if (g.kind === 'none') {
      fields = withField(fields, name, null);
      continue;
    }
    if (!names.has(name))
      return { why: `The prompt has no {{${name.slice(0, 30)}}}, so nothing for that field to fill.` };
    if (!had && !FIELD_KINDS.includes(g.kind)) return { why: `kind of ${name} is one of: ${FIELD_KINDS.join(', ')}.` };
    const all = { ...(had && (!g.kind || g.kind === had.kind) ? had : {}), ...g, name },
      field = safeField(all);
    if (!field)
      return {
        why:
          {
            choice: `${name} needs options: 1 to 12 short texts.`,
            slider: `${name} needs low and high, two numbers, the second higher.`,
            switch: `${name} needs on, the text it puts in when it’s on.`,
          }[all.kind] || `kind of ${name} is one of: ${FIELD_KINDS.join(', ')}.`,
      };
    // Said, and not quietly made into something else.
    if (field.kind === 'choice' && all.value !== undefined && !field.options.includes(String(all.value).trim()))
      return { why: `value of ${name} is one of its options: ${field.options.join(', ')}.` };
    if (field.kind === 'slider' && all.value !== undefined && !(all.value >= field.low && all.value <= field.high))
      return { why: `value of ${name} is a number from ${field.low} to ${field.high}.` };
    if (field.kind === 'switch' && all.value !== undefined && typeof all.value !== 'boolean')
      return { why: `value of ${name} is true or false.` };
    fields = withField(fields, name, field);
  }
  return { fields: fields.length ? fields : undefined };
}

/** How the card is arranged, with what's given put over it: { arrange }, or { why } it can't be. */
export function arrangeFrom(given, app, was = {}) {
  if (!plain(given)) return { why: 'arrange is an object, like { "ask": "top" }.' };
  const can = Object.keys(HIDES[app]),
    { ask, text, hides, ...odd } = given;
  if (Object.keys(odd).length) return { why: 'arrange has ask, text and hides.' };
  if (ask !== undefined && !['side', 'top'].includes(ask)) return { why: 'ask is side or top.' };
  if (text !== undefined && (app !== 'ai' || !['small', 'usual', 'large'].includes(text)))
    return { why: app === 'ai' ? 'text is small, usual or large.' : 'text is only for a Semantic card.' };
  if (hides !== undefined && !(Array.isArray(hides) && hides.every((h) => can.includes(h))))
    return { why: `hides is a list of: ${can.join(', ')}.` };
  return { arrange: safeArrange({ app, arrange: { ...was.arrange, ...given } }) || undefined };
}
