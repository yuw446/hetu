// How a Slider reads and looks, besides its ends: its label, its unit, the step it goes by, if it stands upright, and its look. The board keeps it as one
// field, dial, so that it's copied, undone and linked whole. No page in here.
import { UNIT, limitsOf, stepOver, wordsOver } from './number-rules.js';

/** Its looks, with their names. The first is what a new one has. */
export const DIAL_LOOKS = { line: 'Line', filled: 'Bar', large: 'Number' };
export const DIAL_MOST = { label: 40, unit: 12 };

/** Words for one line, without what can't be seen or turns the line round. */
const line = (v, most) =>
  typeof v !== 'string'
    ? ''
    : [
        ...v
          .normalize('NFC')
          .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      ]
        .slice(0, most)
        .join('')
        .trim();
/** Its words. A visitor's (src/friends/doing.js) are marked as theirs, each by itself: agents would read them as its owner's, so they don't get them. */
const WORDS = ['label', 'unit'];
/** As the board keeps it: only what was set, or nothing. theirs: which words a visitor wrote. On a slider that a visitor worked on (guest) a word is theirs unless
 *  own names it, so one that lost its mark isn't taken for the owner's. */
export function dialOf(p) {
  const d = p?.app === 'slider' && p.dial && typeof p.dial === 'object' ? p.dial : {},
    label = line(d.label, DIAL_MOST.label),
    unit = line(d.unit, DIAL_MOST.unit),
    step = typeof d.step === 'number' && d.step >= 1e-6 && d.step <= 2e6 ? +d.step.toFixed(6) : 0;
  const kept = {
    ...(label ? { label } : {}),
    ...(unit ? { unit } : {}),
    ...(step ? { step } : {}),
    ...(d.upright === true ? { upright: true } : {}),
    ...(Object.hasOwn(DIAL_LOOKS, d.look ?? '') && d.look !== 'line' ? { look: d.look } : {}),
  };
  const names = (list, k) => Array.isArray(list) && list.includes(k),
    guest = p?.guest === true,
    has = WORDS.filter((k) => kept[k]),
    theirs = has.filter((k) => names(d.theirs, k) || (guest && !names(d.own, k))),
    own = guest ? has.filter((k) => !theirs.includes(k)) : [];
  if (theirs.length) kept.theirs = theirs;
  if (own.length) kept.own = own;
  return Object.keys(kept).length ? kept : undefined;
}
/** What the board keeps of a slider besides its ends. */
export const dialKept = (p) => {
  const dial = dialOf(p);
  return { ...(dial ? { dial } : {}), ...(p.app === 'slider' && p.guest === true ? { guest: true } : {}) };
};
/** The names of what it's set to, for whoever goes through them one by one. */
export const DIAL_SETS = [...WORDS, 'step', 'upright', 'look'];
/** Without who wrote which word, for a page that only shows it. */
export function plainDial(p) {
  const { theirs, own, ...rest } = dialOf(p) || {};
  return Object.keys(rest).length ? rest : undefined;
}
/** The words in it that a visitor wrote. */
export const theirWords = (p) => (p?.app === 'slider' && dialOf(p)?.theirs) || [];
/** The slider without a visitor's words, for an agent, a file, or a card of the owner's own. */
export function withoutTheirs(p) {
  if (p?.app !== 'slider') return p;
  const words = theirWords(p),
    { dial, ...rest } = p,
    left = plainDial(words.length ? { ...p, dial: { ...dial, ...Object.fromEntries(words.map((k) => [k, ''])) } } : p);
  return left ? { ...rest, dial: left } : rest;
}
/** What it's now set to, dial, over what it was on p. Words that are as they were stay whose they are, and new ones are the visitor's or the owner's. */
export function writtenIn(p, dial, visitor = false) {
  const was = dialOf(p) || {},
    now = plainDial({ app: 'slider', dial }) || {},
    theirs = WORDS.filter((k) => now[k] && (now[k] === was[k] ? was.theirs?.includes(k) : visitor));
  return dialOf({
    app: 'slider',
    guest: p.guest,
    dial: { ...now, theirs, own: WORDS.filter((k) => !theirs.includes(k)) },
  });
}
/** A board about to be saved, beside how it's stored: a visitor's word that's still there stays marked, whatever the page left out. */
export function keepTheirs(next, stored) {
  const had = new Map((stored?.panes || []).filter((p) => p.app === 'slider').map((p) => [p.id, p]));
  for (const p of next.panes) {
    const old = p.app === 'slider' && had.get(p.id);
    if (!old) continue;
    if (old.guest) p.guest = true;
    const was = dialOf(old),
      dial = dialOf(p),
      theirs = [...(dial?.theirs || []), ...(was?.theirs || []).filter((k) => dial?.[k] === was[k])];
    Object.assign(p, dialKept({ ...p, dial: { ...dial, theirs } }));
  }
  return next;
}
/** The step it goes by: its own, when it fits between its ends, or one for their length. */
export function stepOf(p) {
  const ends = limitsOf(p),
    own = dialOf(p)?.step;
  return own && own <= ends.high - ends.low ? own : stepOver(ends);
}
const places = (n) => (String(+n.toFixed(6)).split('.')[1] || '').length;
/** How its number reads, with its unit. */
export function wordsOf(p) {
  const ends = limitsOf(p),
    { unit = '', step } = dialOf(p) || {},
    by = stepOf(p),
    plain =
      by === step
        ? (n) => {
            const text = n.toFixed(Math.max(places(by), places(ends.low)));
            return (Number(text) === 0 ? text.replace('-', '') : text).replace('-', '−');
          }
        : wordsOver(ends);
  return (n) => `${plain(n)}${unit && !/^[%°]/.test(unit) ? ' ' : ''}${unit}`;
}
/** Whether it only has the numbers that every slider from 0 to 1 has, which read as a percentage elsewhere. */
export const isPlain = (p) => {
  const { low, high } = limitsOf(p),
    { unit, step } = dialOf(p) || {};
  return low === UNIT.low && high === UNIT.high && !unit && !step;
};
/** The size at which it all fits, title bar included. */
export function roomFor(dial) {
  if (dial?.upright) return { w: 240, h: 336 };
  return { w: 288, h: 168 + (dial?.label ? 24 : 0) + (dial?.look === 'large' ? 24 : 0) };
}
/** The size a slider gets when it reads or looks otherwise than before: what fits now, if it had what fitted before or turned round, and otherwise only what it lacks. */
export function resized({ w, h }, was, now) {
  if (JSON.stringify(was) === JSON.stringify(now)) return { w, h };
  const [old, next] = [roomFor(was), roomFor(now)];
  if ((w === old.w && h === old.h) || !!was?.upright !== !!now?.upright) return next;
  return { w: Math.max(w, next.w), h: Math.max(h, next.h) };
}
/** Sets a Slider or a Range card p to change, and its size with its look. Answers whether its size may have changed. */
export function setOn(p, change) {
  const dial = 'dial' in change && writtenIn(p, change.dial),
    size = 'dial' in change && resized(p, p.dial, dial);
  Object.assign(p, change, size, 'dial' in change && { dial });
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
  return !!size;
}
/** How sliders read and look, for a page from before version 89 that took it out of the board it saves (keepLook in boards/layout.js). */
export function keepDials(sent, stored) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'slider' && p.dial).map((p) => [p.id, p.dial]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  return {
    ...sent,
    panes: sent.panes.map((p) => (p?.app === 'slider' && had.has(p.id) ? { ...p, dial: had.get(p.id) } : p)),
  };
}
