// What the text in a socket is. Many cards pass each other things as text, like a screen or a pixel font, and to a cord that's all one type.
// So a custom card's text port may say it (kind). It only informs: a cord goes in all the same, and a port that says nothing is as before.
// What turns into what is worked out from the same words (mappingsOf), for the Mappings card. The server reads this too.

/** The most characters in the name of a kind, and the most kinds a port may name. */
export const MAX_KIND = 24,
  MAX_KINDS = 4,
  MAX_KIND_LINE = MAX_KINDS * (MAX_KIND + 2);
const KIND = /^[a-z][a-z0-9 ]*$/;
/** The name of a kind as it's compared: 'Pixel-font' is pixel font. '' when it can't be one. */
const kindOf = (v) => {
  const k = String(v ?? '')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
  return k.length <= MAX_KIND && KIND.test(k) ? k : '';
};
const kindsIn = (kind) => (kind ? kind.split(', ') : []);
/** What a port says it holds, made safe: one kind, or several with commas between them. */
export const portKind = (v) =>
  typeof v === 'string' ? [...new Set(v.split(',').map(kindOf).filter(Boolean))].slice(0, MAX_KINDS).join(', ') : '';
/** What a text says it is: cards write { "kind": "screen", … }. '' for all other text. */
export function heldIn(text) {
  if (typeof text !== 'string' || !/^\s*\{/.test(text)) return '';
  try {
    return kindOf(JSON.parse(text).kind);
  } catch {
    return '';
  }
}
/** What a cord carries when the inlet is for something else: { carries, takes }, or null. An outlet that doesn't say is known by its text. */
export function unlike(from, to, text) {
  if (from?.type !== 'text' || to?.type !== 'text' || !to.kind) return null;
  const carries = from.kind || heldIn(text),
    takes = kindsIn(to.kind);
  return carries && !kindsIn(carries).some((k) => takes.includes(k)) ? { carries, takes: to.kind } : null;
}

/** An artifact's ports as a board keeps them, and apart from them the schemas its sockets state: { ports, schemas: { in: { name: schema }, out } }, without schemas when there are none. */
export function apart(ports) {
  const side = (list) => list.map(({ schema: _, ...p }) => p),
    stated = (list) => Object.fromEntries(list.filter((p) => p.schema).map((p) => [p.name, p.schema])),
    schemas = { in: stated(ports.in), out: stated(ports.out) };
  return {
    ports: { in: side(ports.in), out: side(ports.out) },
    ...(Object.keys({ ...schemas.in, ...schemas.out }).length ? { schemas } : {}),
  };
}

/** What a socket of a custom card states: its schema, or undefined. made: that artifact, as the desk has it. */
export const schemaAt = (made, side, name) => made?.schemas?.[side]?.[name];

/** An artifact as the desk gets it. */
export const listed = (a) => ({ ...a, ...apart(a.ports) });

const NAMES = { midi: 'MIDI', image: 'Picture' };
const named = (k) => NAMES[k] || `${k[0].toUpperCase()}${k.slice(1)}`;
const kindsOf = (ports) => [...new Set(ports.flatMap((p) => (p.kind ? kindsIn(p.kind) : [p.type])).map(named))];
/** What custom cards turn into what, by their sockets: [{ from, to, card, saves }]. cards: [{ name, ports, saves }]. A card's numbers and triggers
 *  count as what goes in only when nothing else does, since they mostly set how it works. */
export function mappingsOf(cards) {
  return cards.flatMap(({ name, ports, saves }) => {
    const work = ports.in.filter((p) => !['number', 'trigger'].includes(p.type)),
      from = kindsOf(work.length ? work : ports.in),
      to = kindsOf(ports.out);
    return from.flatMap((f) => to.filter((t) => t !== f).map((t) => ({ from: f, to: t, card: name, saves: !!saves })));
  });
}
const cell = (v) =>
  String(v)
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\|]/g, '\\$&');
/** The same as a table in Markdown, which is what goes along a cord. */
export const mappingsText = (rows) =>
  rows.length
    ? [
        '| From | To | Card | Settings kept | Stands |',
        '| --- | --- | --- | --- | --- |',
        ...rows.map(
          (r) =>
            `| ${[r.from, r.to, r.card, r.saves ? 'In the card' : 'It keeps none', 'By its sockets'].map(cell).join(' | ')} |`,
        ),
      ].join('\n')
    : '';
