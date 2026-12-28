// Picture boxes (app 'places'): what goes where in a picture, as boxes drawn on it. No page in here, only the rules, for its card (places.js), for
// the board as it's kept (boards/layout.js) and for the server, which hands the boxes to whoever makes the picture (src/agents/ai-places.js).
//
// A box is { box: [top, left, bottom, right], what, name, words, was, from }, the numbers whole and from 0 to 1000 whatever the picture's shape, which is
// the order FLUX.3 wants them in. what: 'new' (nothing kept), 'stays', 'goes' or 'from'. was: where a thing that stays was before it was moved.
// from: the card whose picture it's taken from. The card itself keeps them in the board, with behind, the card whose picture they're drawn on.

/** The most boxes, the most characters of a name and of what's said, and the least a side is, in thousandths. */
export const MOST_BOXES = 12,
  MOST_NAME = 40,
  MOST_WORDS = 300,
  LEAST = 20;
/** A side shorter than this is often left out by whoever makes the picture. */
export const SMALL = 60;
/** The shapes a picture can have: width by height. */
export const SHAPES = { square: 1, wide: 1.5, tall: 2 / 3 };
/** The shape of the picture that's made: the one chosen, else that of the picture the boxes are on, when a Picture card made it. back: that card. */
export const shapeOf = (p, back) => p.frame || (back?.app === 'paint' && back.frame) || 'square';

const WAY = /^[a-z0-9][a-z0-9-]{0,39}(\.[a-z0-9][a-z0-9-]{0,39}){0,8}$/;
const clean = (v, most) =>
  typeof v === 'string'
    ? [...v.replace(/[\p{C}\p{Zl}\p{Zp}<>]/gu, ' ').replace(/ {2,}/g, ' ')].slice(0, most).join('')
    : '';
/** Four numbers that make a box, or null. */
export function boxOf(b) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite)) return null;
  const box = b.map((n) => Math.max(0, Math.min(1000, Math.round(n))));
  return box[2] - box[0] >= LEAST && box[3] - box[1] >= LEAST ? box : null;
}
/** What of a card's boxes can be kept: { frame, boxes, behind }, each only when it's there. */
export function placesOf(p) {
  if (p?.app !== 'places') return {};
  const boxes = (Array.isArray(p.boxes) ? p.boxes : [])
    .slice(0, MOST_BOXES)
    .map((b) => {
      const box = boxOf(b?.box),
        was = b?.what === 'stays' ? boxOf(b.was) : null,
        name = clean(b?.name, MOST_NAME),
        words = clean(b?.words, MOST_WORDS);
      return (
        box && {
          box,
          ...(['stays', 'goes', 'from'].includes(b.what) ? { what: b.what } : {}),
          ...(name.trim() ? { name } : {}),
          ...(words.trim() ? { words } : {}),
          ...(was ? { was } : {}),
          ...(b.what === 'from' && WAY.test(b.from ?? '') ? { from: b.from } : {}),
        }
      );
    })
    .filter(Boolean);
  return {
    ...(Object.hasOwn(SHAPES, p.frame ?? '') ? { frame: p.frame } : {}),
    ...(boxes.length ? { boxes } : {}),
    ...(p.behind === 'none' || WAY.test(p.behind ?? '') ? { behind: p.behind } : {}),
  };
}
/** The same with each card it names changed by key(). One that key() has no answer for is left out. */
export function placesAt(p, key) {
  if (p.app !== 'places') return {};
  return {
    ...(p.behind && p.behind !== 'none' ? { behind: key(p.behind) || undefined } : {}),
    ...(p.boxes?.some((b) => b.from)
      ? {
          boxes: p.boxes.map(({ from, ...b }) => {
            const to = from && key(from);
            return to ? { ...b, from: to } : b;
          }),
        }
      : {}),
  };
}
/** Those cards with their boxes and cords, for a page that took them out because it doesn't know them. */
export function keepPlaces(sent, stored, sameCord) {
  if (!stored || !sent || sent.v >= 75) return sent;
  const had = new Map((stored.panes || []).filter((p) => p.app === 'places').map((p) => [p.id, p]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (had.has(p?.id) ? { ...p, ...placesOf(had.get(p.id)) } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) =>
          (had.has(c.from) || had.has(c.to)) &&
          there.has(c.from) &&
          there.has(c.to) &&
          !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}

const same = (a, b) => a.every((n, i) => n === b[i]);
/** What happens with what's in a box: 'new', 'stays', 'moves', 'goes' or 'from'. */
export const doing = (b) => (b.what === 'stays' && b.was && !same(b.was, b.box) ? 'moves' : b.what || 'new');
export const isSmall = ({ box: [t, l, b, r] }) => Math.min(b - t, r - l) < SMALL;
/** Whether other boxes lie on something that stays, by a tenth of it or more: a maker draws it all again, and then shifts it to make room. */
export function isCrowded(b, all) {
  if (doing(b) !== 'stays') return false;
  const [t, l, z, r] = b.box,
    shared = ({ box }) =>
      Math.max(0, Math.min(z, box[2]) - Math.max(t, box[0])) * Math.max(0, Math.min(r, box[3]) - Math.max(l, box[1]));
  return all.reduce((sum, x) => sum + (x === b ? 0 : shared(x)), 0) >= 0.1 * (z - t) * (r - l);
}
export const nameOf = (b, i) => b.name?.trim() || `Box ${i + 1}`;
/** Which of the cards plugged in has the picture the boxes are drawn on: the one that was chosen, else the only one there is. '' for none. */
export const behindOf = (p, ids) =>
  p.behind === 'none' ? '' : ids.includes(p.behind) ? p.behind : ids.length === 1 ? ids[0] : '';

/** What someone wrote in its boxes, for who shares the board to look over first. */
export const saidIn = (p) =>
  (p.boxes || [])
    .flatMap((b) => [b.name, b.words])
    .filter(Boolean)
    .join('\n');

/** Its boxes in plain words, for a maker that takes no boxes, and for any other card. called(id): what the picture of that card is called. */
export function inWords(p, ids = [], called = () => '') {
  if (!p.boxes?.length) return '';
  const back = behindOf(p, ids),
    part = (n) => `${Math.round(n / 10)}%`,
    at = ([t, l, b, r]) => `from ${part(l)} to ${part(r)} across and ${part(t)} to ${part(b)} down`;
  const line = (b) => {
    const what = [b.name, b.words].map((x) => x?.trim().replace(/[.。]$/, '')).filter(Boolean),
      it = what.join(': ') || 'something',
      now = back ? doing(b) : 'new',
      from = b.what === 'from' && b.from !== back && ids.includes(b.from) ? called(b.from) : '';
    if (now === 'goes') return `Take out ${it}, now ${at(b.box)}.`;
    if (now === 'moves') return `Move ${it}, now ${at(b.was)}, to ${at(b.box)}.`;
    if (now === 'stays') return `Keep as it is: ${it}, ${at(b.box)}.`;
    return `${it[0].toUpperCase()}${it.slice(1)}${from ? ` (from the picture “${from}”)` : ''}, ${at(b.box)}.`;
  };
  return [
    'Where things go in the picture, counted from its top left corner. Draw no frames or labels.',
    ...p.boxes.map((b) => `- ${line(b)}`),
  ].join('\n');
}
/**
 * Its boxes for a maker that takes them, checked: [{ name, what, box, was, from, words }]. ids: the cards whose pictures go along, in the order they're sent.
 * mine: those plugged into the card itself.
 * from says which of those pictures a thing is in, counted from 1. Without the picture it was in, a box is only a place for something new.
 */
export function forMaker(p, ids, mine = ids) {
  const back = behindOf(p, mine);
  return (p.boxes || []).map((b) => {
    const what = doing(b),
      of = what === 'from' ? b.from : what === 'new' ? '' : back,
      nth = of ? ids.indexOf(of) + 1 : 0;
    // Its number on the card means nothing to a maker, which may write it in the picture. So one without a name goes by its words, said once.
    const words = b.words?.trim() || '',
      name = b.name?.trim() || clean(words, MOST_NAME).trim() || 'something';
    return {
      name,
      what: nth ? what : 'new',
      box: b.box,
      ...(nth && what === 'moves' ? { was: b.was } : {}),
      ...(nth ? { from: nth } : {}),
      words: words === name ? '' : words,
    };
  });
}
