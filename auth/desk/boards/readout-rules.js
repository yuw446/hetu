// What a card may say to have a value in Hetu's bars, and how Hetu writes it. No page in here: the server (src/boards/pinned.js) goes by the same rules.
export const MOST = 3,
  MOST_LABEL = 16;
/** The units besides currencies, as they're written after the number. */
export const UNITS = {
  '': '',
  '%': '%',
  h: ' h',
  W: ' W',
  kWh: ' kWh',
  '°C': ' °C',
  '°F': ' °F',
  kg: ' kg',
  GB: ' GB',
};
const MONEY = new Set(Intl.supportedValuesOf('currency')),
  STATES = ['', 'good', 'low', 'none'];
export const unitOk = (u) => typeof u === 'string' && (Object.hasOwn(UNITS, u) || MONEY.has(u));
/** A name of at most 16 letters and figures, or ''. */
export const labelOf = (s) =>
  [
    ...String(s ?? '')
      .slice(0, 200)
      .normalize('NFC')
      .replace(/[^\p{L}\p{M}\p{N} .&/-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, MOST_LABEL)
    .join('')
    .trim();
/** { value, state, missing }, or null for what isn't one. */
export function valueOf(x) {
  if (!x || typeof x !== 'object') return null;
  const { value = null, state = '', missing = 0 } = x;
  if (!STATES.includes(state) || !Number.isInteger(missing) || missing < 0 || missing > 9999) return null;
  if (value !== null && !(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12)) return null;
  return { value: state === 'none' ? null : value, state: value === null ? 'none' : state, missing };
}
/** What a text outlet gives out, when it's a value: { label, unit, value, state, missing }, or null. Anything else in it is left out. */
export function readOut(text) {
  if (typeof text !== 'string' || text[0] !== '{' || text.length > 1000) return null;
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    return null;
  }
  const v = valueOf(x),
    unit = x?.unit ?? '';
  return v && unitOk(unit) ? { label: labelOf(x.label), unit, ...v } : null;
}
/** The number as it stands in a bar. short: for the narrow bar and an upright tablet. */
export function written(value, unit, short = false) {
  if (value === null || value === undefined) return '–';
  const money = MONEY.has(unit),
    how = short
      ? { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: Math.abs(value) < 1000 ? 0 : 1 }
      : money
        ? {}
        : { maximumFractionDigits: 1 };
  const n = new Intl.NumberFormat('en-US', {
    ...(money ? { style: 'currency', currency: unit, currencyDisplay: 'narrowSymbol' } : {}),
    ...how,
  }).format(value);
  return n.replace(/^-(?=\D?0(\.0+)?$)/, '').replace('-', '−') + (money ? '' : UNITS[unit]);
}
/** The names of the cards whose cords go into one, each once. layout: its board's, if that's there; titleOf(pane): a card's name. */
export function feedsOf(layout, card, titleOf) {
  const from = layout?.cables.filter((c) => c.to === card).map((c) => layout.panes.find((p) => p.id === c.from)) || [];
  return [...new Set(from.filter(Boolean).map(titleOf))];
}
