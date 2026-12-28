// One line of what a user may do on a board (board-users.js): how it's read, compared and written. A line has two halves: what it may do there
// (desk/agents/user-levels.js), and what that may lead to (desk/agents/level-kinds.js).
import {
  LEAD_KINDS,
  LEADS_TO,
  LEVEL_LEADS,
  leadsOf,
  moreLeads,
  strictestLeads,
} from '../../desk/agents/level-kinds.js';
import { LEVELS, MAY, RANK, least, levelOf, mayOf } from '../../desk/agents/user-levels.js';

export const KEYS = Object.keys(MAY);
/** What a line says, both halves of it: { may, leads }. */
export const ruleOf = (line) => ({ may: mayOf(line), leads: leadsOf(line?.leads) });
/** Where an AI starts that was connected after the line for all of them was set. */
export const ASKING = {
  may: Object.fromEntries(KEYS.map((k) => [k, MAY[k].asks ? 'ask' : 'yes'])),
  leads: Object.fromEntries(LEAD_KINDS.map((k) => [k, LEADS_TO[k].includes('ask') ? 'ask' : 'no'])),
};
export const strictest = (...rules) => ({
  may: Object.fromEntries(KEYS.map((k) => [k, least(...rules.map((r) => r.may[k]))])),
  leads: strictestLeads(...rules.map((r) => r.leads)),
});
/** Whether a allows more than b in either half. */
export const more = (a, b) =>
  KEYS.some((k) => RANK.indexOf(a.may[k]) > RANK.indexOf(b.may[k])) || moreLeads(a.leads, b.leads);

/** A line as the page sends it: { level }, or { may } with leads, or null for none. undefined when it's neither. Every new line has its kinds, a plain level too. */
export const lineIn = (b) => {
  if (b?.level === null) return null;
  if (typeof b?.level === 'string')
    return Object.hasOwn(LEVELS, b.level) ? { level: b.level, leads: LEVEL_LEADS[b.level] } : undefined;
  if (!b?.may || typeof b.may !== 'object') return undefined;
  if (KEYS.some((k) => !['no', 'yes', ...(MAY[k].asks ? ['ask'] : [])].includes(b.may[k]))) return undefined;
  // A kind that isn't named stays as before.
  const given = b.leads ?? {};
  if (
    typeof given !== 'object' ||
    Object.keys(given).some((k) => !Object.hasOwn(LEADS_TO, k) || !LEADS_TO[k].includes(given[k]))
  )
    return undefined;
  return lineFor({ may: mayOf({ may: b.may }), leads: leadsOf(given) });
};
/** The shortest line that says this: a level, when both halves are that level's. */
export function lineFor({ may, leads: all }) {
  const level = levelOf(may),
    named = Object.fromEntries(Object.entries(all).filter(([, v]) => v)),
    none = !Object.keys(named).length;
  if (level && (none || LEAD_KINDS.every((k) => all[k] === LEVEL_LEADS[level][k])))
    return { level, ...(none ? {} : { leads: named }) };
  return { may, ...(none ? {} : { leads: named }) };
}

/** A line in words: whole, for a check that has to be for every row, or short for the trail, where a level's own kinds go without saying. */
export const word = (line, short = false) => {
  if (!line) return 'none';
  const led = leadsOf(line.leads),
    said = LEAD_KINDS.map((k) => `${k} ${led[k] || 'before'}`).join(', ');
  if (short && line.level && line.leads) return line.level;
  return `${line.level || KEYS.map((k) => `${k} ${line.may[k]}`).join(', ')}; ${line.leads ? said : 'leads as before'}`;
};
