// Sockets that go by what they can do. A port may name the forms it can give or take, best first. Every form belongs to one thing a socket does, such as "moving picture",
// so a card's ports that do the same are one socket on its edge (gathered), and a cord goes by the best form both ends know (picking.js). A cord still joins two ports by
// name, so what goes along it, and what a website or an agent may have of it, is ruled by the port's type as ever. The server reads this too.
//
// The forms are kept here once, and cards only name them. Something optional may be added to a form. A change that breaks cards that read it is a form of its own, by a new
// name ('drawing 2'), and a card can list both.

const text = { type: 'string' },
  number = { type: 'number' },
  flag = { type: 'boolean' },
  screen = (key, holds, about) => ({
    does: 'moving picture',
    type: 'text',
    kind: 'screen',
    key,
    about,
    schema: {
      type: 'object',
      required: ['kind', key],
      properties: { kind: text, name: text, words: text, line: text, url: text, tube: { type: 'object' }, ...holds },
    },
  });

/** Every form: what it does, the type of its port, and for a text the kind it says it is, the name that only this form has in it, and its schema. */
export const FORMS = {
  drawing: screen('draw', { draw: text }, 'Lines of a small drawing language, read and never run as code'),
  letters: screen(
    'type',
    {
      type: {
        type: 'object',
        required: ['glyphs', 'rows'],
        properties: {
          glyphs: { type: 'array', items: { type: 'array' } },
          rows: { type: 'array', items: { type: 'array', items: number } },
          thin: flag,
          low: flag,
          stems: number,
          bars: number,
          motion: number,
          across: number,
          paper: text,
          inks: { type: 'array', items: text },
          seed: number,
        },
      },
    },
    'Letters as cells, with colors and motion',
  ),
  loop: screen(
    'src',
    { src: text, across: number, down: number, fps: number },
    'A few frames side by side in one PNG, JPEG or WebP',
  ),
  video: { does: 'moving picture', type: 'video', about: 'Live frames' },
};

/** The forms a port names, made safe: those that exist, for a port of its type, and all of one thing it does. */
export function portForms(list, type) {
  if (!Array.isArray(list)) return [];
  const known = [...new Set(list)].filter(
    (f) => typeof f === 'string' && Object.hasOwn(FORMS, f) && FORMS[f].type === type,
  );
  return known.filter((f) => FORMS[f].does === FORMS[known[0]].does);
}
/** What's wrong with the forms somebody wrote for a port, or ''. */
export function formsTrouble(list, type) {
  if (list === undefined) return '';
  const can = Object.keys(FORMS).filter((f) => FORMS[f].type === type);
  if (!can.length) return `A ${type} port has no forms.`;
  return Array.isArray(list) && list.length && portForms(list, type).length === list.length
    ? ''
    : `forms is a list of these, best first and each once: ${can.join(', ')}.`;
}
/** The kind of text that forms are, for the desk's line about kinds (text-kinds.js). */
export const kindOfForms = (forms) => FORMS[forms[0]]?.kind || '';
/** What a port does, or ''. */
export const doesOf = (port) => FORMS[port?.forms?.[0]]?.does || '';

/** The ports of one side that are one socket with this one: those that do the same, or it alone. */
export function together(list, name) {
  const port = list.find((p) => p.name === name),
    does = doesOf(port);
  return does ? list.filter((p) => doesOf(p) === does) : port ? [port] : [];
}
/** One side's ports as they show on a card's edge: those that do the same are the first of them, with the names of the others in also. */
export const gathered = (list) =>
  list.flatMap((p) => {
    const [first, ...rest] = together(list, p.name);
    return first !== p ? [] : rest.length ? [{ ...p, also: rest.map((x) => x.name) }] : [p];
  });

/** The form that a text is in, or ''. */
export function formIn(text) {
  if (typeof text !== 'string' || !/^\s*\{/.test(text)) return '';
  try {
    const x = JSON.parse(text);
    return (
      Object.keys(FORMS).find((f) => FORMS[f].type === 'text' && x.kind === FORMS[f].kind && x[FORMS[f].key]) || ''
    );
  } catch {
    return '';
  }
}
/** The forms two ports share, in the outlet's order. */
export const shared = (out, inn) => (out?.forms || []).filter((f) => inn?.forms?.includes(f));
/** Names of forms in a sentence: 'letters, loop or video'. */
export const orOf = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list.at(-1)}` : list[0] || '');
