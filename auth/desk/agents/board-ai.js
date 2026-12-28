// Who runs the AI on a board: one choice for its words (Semantic cards, and Switches an AI decides) and one for its pictures
// (Picture cards). A card without a choice of its own follows its board's; without that, it asks Claude, or Gemini for a picture.
//
// The choice isn't in the board's layout but beside it (src/boards/desk.js: ai), as { words?, pictures? }, each { who, model?, hurry? } as on
// a card. So an older page, the Mac app or a board's file that doesn't know of it can't lose it or carry it along: whatever leaves
// the board takes each card as it runs (running).
//
// There can be one choice for everywhere too, kept with the person's settings (src/boards/who-runs.js). A board that follows it holds a copy, marked `all`.
import { MODEL, WHO } from '../boards/layout.js';

export const KINDS = ['words', 'pictures'];
/** Which of the two a card goes by, or ''. A Switch with a decision model has to have its own. */
export const aiKind = (p) =>
  p?.app === 'paint' ? 'pictures' : p?.app === 'ai' || (p?.app === 'route' && p.by === 'claude') ? 'words' : '';
/** Whether a card has a choice of its own. A model with no name beside it is one of the usual AI's. */
export const hasOwn = (p) => !!(p?.who || p?.model);
/** The choice a card follows, or null. */
export const followed = (p, ai) => (!hasOwn(p) && ai?.[aiKind(p)]) || null;
/** A card as it runs: with its board's choice on it when it follows that. */
export function asRun(p, ai) {
  const d = followed(p, ai);
  if (!d) return p;
  const { hurry, ...rest } = p;
  return {
    ...rest,
    ...(d.who === 'claude' ? {} : { who: d.who }),
    ...(d.model ? { model: d.model } : {}),
    ...(d.hurry && p.app !== 'route' ? { hurry: true } : {}),
  };
}
/** Whether each run of this card is paid with a key: it asks an AI, and not one on a computer of theirs or lent to them, which is free or on their plan. ai: its board's choice. */
export const paidByUse = (p, ai) =>
  (!!aiKind(p) || (p?.app === 'route' && p.by === 'model')) && !['client', 'lent'].includes(asRun(p, ai).who);
/** A board ({ layout, ai }) with each card as it runs, and nothing left to follow. */
export function running(b) {
  if (!b?.ai) return b;
  const { ai, ...rest } = b;
  return { ...rest, layout: { ...b.layout, panes: b.layout.panes.map((p) => asRun(p, ai)) } };
}
/** A running layout with the usual AI said one way, so that saying it out loud (keepOwn) doesn't look like a change. usual: Claude's usual model. */
export const sameWay = (layout, usual) => ({
  ...layout,
  panes: layout.panes.map((p) =>
    aiKind(p) === 'pictures' && !hasOwn(p)
      ? { ...p, who: 'gemini' }
      : aiKind(p) === 'words' && !p.who && !p.model && usual
        ? { ...p, model: usual }
        : p,
  ),
});
/** What was sent or stored, with only what's known, or null when that's nothing. */
export function safeAi(x) {
  const out = {};
  for (const kind of KINDS) {
    const d = x?.[kind];
    if (!d || !WHO.test(d.who ?? '')) continue;
    out[kind] = {
      who: String(d.who),
      ...(MODEL.test(d.model ?? '') ? { model: String(d.model) } : {}),
      ...(d.who === 'client' && d.hurry === true ? { hurry: true } : {}),
      ...(d.all === true ? { all: true } : {}),
    };
  }
  return Object.keys(out).length ? out : null;
}
/** Take a card's own choice off, so that it follows its board. */
export function follow(p) {
  for (const k of ['who', 'model', 'hurry', 'auto']) delete p[k];
}
/** Give a card, as its own, what it runs with now, so that a new choice for its board doesn't change it. usual: Claude's usual model. */
export function keepOwn(p, ai, usual) {
  if (hasOwn(p)) return;
  const now = asRun(p, ai);
  for (const k of ['who', 'model', 'hurry'])
    if (now[k] !== undefined) p[k] = now[k];
    else delete p[k];
  if (!hasOwn(p)) {
    if (aiKind(p) === 'pictures') p.who = 'gemini';
    else p.model = usual;
  }
}
