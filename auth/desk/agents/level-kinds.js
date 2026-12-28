// What a user's steps may lead to, by the kinds of risks.js: the other half of a level (user-levels.js), for the window and for the server that keeps to it
// (src/agents/step-kinds.js works out which kinds a step has).
//
// - A kind only takes away. No refuses, Asks asks, and Yes adds nothing: every other rule still asks and refuses what it did.
// - A line that was saved before there were kinds has none, and one saved before a kind was added lacks that one: then it's as before, which isn't a Yes.
// - What Hetu can't tell goes by the strictest of the kinds that can be set. Not by Devices, which is always no: then nothing unknown could ever be asked about.
import { least } from './user-levels.js';

const UP_TO_ASK = ['no', 'ask'],
  UP_TO_YES = ['no', 'ask', 'yes'];
/** What each can be set to. Devices is fixed: real lamps are closed to agents whatever is set. `changes` isn't here, since that's the first half of a level. */
export const LEADS_TO = {
  deletes: UP_TO_ASK,
  money: UP_TO_ASK,
  access: UP_TO_ASK,
  sends: UP_TO_ASK,
  devices: ['no'],
  computer: UP_TO_YES,
  personal: UP_TO_YES,
  internet: UP_TO_YES,
};
export const LEAD_KINDS = Object.keys(LEADS_TO);
const RANK = ['no', 'ask', 'yes'],
  stricter = (a, b) => (!a ? b : !b || RANK.indexOf(a) <= RANK.indexOf(b) ? a : b),
  /** As much of this as a kind can be. What isn't one of the words is no. */
  within = (kind, v) =>
    LEADS_TO[kind].includes(v) ? v : RANK.includes(v) ? LEADS_TO[kind][LEADS_TO[kind].length - 1] : 'no';
const upTo = (v) => Object.fromEntries(LEAD_KINDS.map((k) => [k, within(k, v)]));
/** By level: what each kind is when that level is chosen. */
export const LEVEL_LEADS = { look: upTo('no'), suggest: upTo('ask'), edit: upTo('yes') };

/** What a line says of each kind: no, ask or yes, and '' for as before. saved: its kinds as they were kept, or nothing. */
export const leadsOf = (saved) =>
  Object.fromEntries(
    LEAD_KINDS.map((k) => [
      k,
      saved && typeof saved === 'object' && Object.hasOwn(saved, k) && saved[k] !== '' ? within(k, saved[k]) : '',
    ]),
  );
/** The strictest of several, kind by kind. As before is held against nothing. */
export const strictestLeads = (...all) =>
  Object.fromEntries(LEAD_KINDS.map((k) => [k, all.reduce((a, b) => stricter(a, b?.[k] ?? ''), '')]));
/** Whether a allows more of any kind than b does, so that it takes a check. As before counts as the most there is, since it holds nothing back. */
export const moreLeads = (a, b) =>
  LEAD_KINDS.some((k) => {
    const rank = (v) => (v ? RANK.indexOf(v) : RANK.length - 1);
    return rank(a[k]) > rank(b[k]);
  });

/** What a line answers to a step with these kinds: { is: 'no', 'ask' or '', kind }. '' says nothing: what the other rules say counts. It's never a yes. */
export function heldBy(leads, kinds) {
  const asked = LEAD_KINDS.filter((k) => kinds.includes(k) || (kinds.includes('unknown') && LEADS_TO[k].length > 1));
  for (const is of ['no', 'ask']) {
    const kind = asked.find((k) => leads[k] === is);
    if (kind) return { is, kind: kinds.includes(kind) ? kind : 'unknown' };
  }
  return { is: '', kind: '' };
}
/** What the rest of a line says to a step (no, ask, as or yes), with that held against it: the same or stricter, never more. */
export const withHeld = (answer, held) => (held.is ? least(answer, held.is) : answer);
