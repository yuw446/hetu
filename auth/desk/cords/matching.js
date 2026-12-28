// Whether what a text cord brings fits where it goes: by the kinds both ends name (text-kinds.js), and by the schema the inlet states (custom/schema.js), beside the
// outlet's schema or, when it states none, the text itself. It only finds out and says so. Nothing is refused, and the text goes nowhere.
import { differs, shapeOf } from '../custom/fits.js';
import { misfitWords, shapeOfSchema } from '../custom/schema.js';
import { unlike } from './text-kinds.js';
import { FORMS, formIn, orOf } from './forms.js';

/** The shape of a text that's data, or that it's just text. Null when there's none yet. */
function shapeIn(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    if (/^\s*[{[]/.test(text)) return shapeOf(JSON.parse(text));
  } catch {
    /* words that begin with a bracket */
  }
  return { k: ['text'] };
}
/** Why what a cord brings doesn't fit where it goes, in a sentence, or ''. from, to: its ports, with their schemas; text: what it brings now, if that's known; card: the name of the card it goes into. */
export function whyNot(from, to, text, card) {
  const x = unlike(from, to, text);
  if (x) return `This cord brings “${x.carries}”, and ${card} takes “${x.takes}” there.`;
  if (from?.type !== 'text' || to?.type !== 'text') return '';
  if (to.forms) {
    const form = formIn(text),
      brings = form ? [form] : from.forms || [];
    if (brings.length && !brings.some((f) => to.forms.includes(f)))
      return `This cord brings ${orOf(brings)}, and ${card} takes ${orOf(to.forms)} there.`;
    return form ? saysOf(shapeOfSchema(FORMS[form].schema), shapeIn(text), card) : '';
  }
  if (!to.schema) return '';
  return saysOf(shapeOfSchema(to.schema), from.schema ? shapeOfSchema(from.schema) : shapeIn(text), card);
}
function saysOf(takes, now, card) {
  const d = now && differs(takes, now, true);
  return d && (d.kinds.length || d.gone.length)
    ? `What this cord brings isn’t in the form ${card} takes there: ${misfitWords(d)}.`
    : '';
}
/** The same for a cord that was just plugged in. */
export function toldOf(from, to, text, card) {
  const why = whyNot(from, to, text, card);
  return why && `${why} It’s plugged in, but may do nothing.`;
}
