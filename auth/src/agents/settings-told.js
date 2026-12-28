// What a custom card is set to, for an AI that reads the card: the simple values in what it saved, by the names its code gave them. What isn't simple only says
// how much it is, so no note, drawing, list or history goes along. Which cards may be read this way, makeSettings looks at; whether a card is closed, whoever asks has to see to.
import { KEY, partsOf } from '../../desk/cards/shape-rules.js';
import { isOwn, namesOf } from '../../desk/custom/paste-names.js';
import { leadsTo } from '../cards/lights.js';
import { line, withoutKeys } from './clean.js';

const SENDS = new Set(['send', 'api', 'hook', 'key', 'ask', 'gmail']); // Hetu's own cards that bring something outside
const MOST = 60,
  SHORT = 60; // settings of one card; characters of a text that is still a setting
/** Names that a key, a password, a person or a place is kept under: these anywhere in the name, and those as a word of it (homeCity, last_name). */
export const HUSH = /key|token|secret|passw|passcode|auth|credential|cookie|session|e?mail|phone|webhook|address/i,
  PRIVATE = new Set(
    'name names who whom user person owner home place city town street zip lat lng lon latitude longitude location pin birthday'.split(
      ' ',
    ),
  );
const isHushed = (name) =>
  HUSH.test(name) ||
  String(name)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((w) => PRIVATE.has(w));
/** Texts that look like a mail or web address, a phone number, a place on the map, or a long code. */
const LOOKS_PRIVATE = [
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /:\/\/|\bwww\.|\b[\w-]+\.(?:com|net|org|io|dev|app|run|me|co|cn|de|uk|eu|us|ai)\b/i,
  /\+?\d(?:[\s().-]*\d){6,}/,
  /-?\d+\.\d{3,}\s*[,; ]\s*-?\d+\.\d{3,}/,
  /(?=[\w+/=-]*\d)[\w+/=-]{12,}/,
];
const many = (n, what) => `${n.toLocaleString('en-US')} ${what}`;

/** One value in words that fit its size: itself when it's simple and nothing private. */
export function simple(name, v) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return isHushed(name) ? '[a number]' : v;
  if (typeof v === 'string')
    return v.length > SHORT || isHushed(name) || LOOKS_PRIVATE.some((x) => x.test(v)) || withoutKeys(v) !== v
      ? `[a text of ${many(v.length, 'characters')}]`
      : line(v, SHORT);
  if (Array.isArray(v)) return `[a list of ${many(v.length, 'things')}]`;
  return typeof v === 'object' ? `[a group of ${many(Object.keys(v).length, 'values')}]` : '[something else]';
}
/** What a card saved, as { name: value }, or null when it saved nothing by name. */
export function settingsOf(state) {
  const names = namesOf(state)?.filter((n) => n !== 'hetu:kept' && n !== KEY && !isOwn(n)) ?? [];
  return names.length ? Object.fromEntries(names.slice(0, MOST).map((n) => [line(n, 60), simple(n, state[n])])) : null;
}
/** What of it is different for a shape of screen, as { upright: { name: value } }, or null. */
export function shapesTold(state) {
  const all = Object.entries(partsOf(state).shapes).map(([shape, own]) => [shape, settingsOf(own)]);
  return all.some(([, own]) => own) ? Object.fromEntries(all.filter(([, own]) => own)) : null;
}
/** Answers whether a card's settings may be told to an AI. */
export function makeCanTell({ desk, made }) {
  /** Whether a custom card's settings may be told: its owner's own, that asks no site, has no key and leads to nothing that sends out. at: { p, b }. */
  return function canTell(email, { p, b }) {
    const asks = (x) => !!x.api || !!(x.made && made.get(email, x.made)?.hosts.length);
    if (!p.made || asks(p) || made.isClosed(email, p.id) || made.foreign(email, { p, b })) return false;
    const boards = desk.list(email),
      lives = desk.locks.lives(email),
      out = boards
        .flatMap((x) => x.layout.panes)
        .filter((x) => asks(x) || SENDS.has(x.app) || lives.has(x.id))
        .map((x) => x.id);
    return !out.includes(p.id) && !leadsTo(boards, out).cards.has(p.id);
  };
}
export function makeSettings({ desk, made }) {
  const canTell = makeCanTell({ desk, made });
  /** How a custom card is set now, { set_to, for_shapes }, or null when there's nothing to tell or it may not be told. at: { p, b }. */
  return (email, at) => {
    if (!canTell(email, at)) return null;
    const { state } = made.card(email, at.p.id),
      set = settingsOf(state),
      own = shapesTold(state);
    return set || own ? { ...(set ? { set_to: set } : {}), ...(own ? { for_shapes: own } : {}) } : null;
  };
}
