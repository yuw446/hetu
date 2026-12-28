// What the AI that a card is set to can't take of what's plugged into it. A run goes by it (ai-one.js), and it's said before one: on the card, and
// to an agent in board_get and card_check. So whoever set the card up knows what will be left out, and nothing is left out in silence.
//
// What each kind takes (README.md of desk/agents has the table):
//   an AI with a key: every picture of a style, and other cards as tools.
//   Claude Code on a plan, on their own computer: the same pictures, as many as fit in one question. Cards that only read as tools, in runs they start.
//   any other model on their own computer: one picture, if it sees at all, and a style's words. No tools.
import { PAINTS } from '../../desk/cards/style-rules.js';
import { MAX_JOIN, picturesThrough, sources } from '../../desk/cords/patch.js';
import { givesSeveral, sharesOf } from '../../desk/cords/passed.js';
import { calledIn } from '../../desk/cards/dress.js';
import { PLAN } from './by-words.js';
import { lentOne } from './ai-lent.js';
import { PAINTER, PAINTERS } from '../cards/painters.js';

/** The most characters of a style's pictures, as base64, in one question to a computer: a line to a client has 12 MB (../../client/CONTRACT.md).
 *  With a picture plugged in there's less room, since that one can be 4 MB by itself. */
const ROOM = 10_000_000,
  BESIDE = 6_000_000;
export const inBase64 = (size) => 4 * Math.ceil(size / 3);

/** How many of a style's pictures, the first ones, this AI looks at. sizes: their bytes, in order. beside: whether a picture is plugged in too. */
export function looksAt(mind, sizes, beside) {
  if (!mind.client) return sizes.length;
  if (!mind.plan) return 0;
  let left = beside ? BESIDE : ROOM;
  const over = sizes.findIndex((n) => (left -= inBase64(n)) < 0);
  return over < 0 ? sizes.length : over;
}

const pictures = (n) => (n === 1 ? 'picture' : `${n} pictures`),
  part = (name, n, of) => `${name} gets the first ${n === 1 ? 'one' : n} of this style’s ${of} pictures.`;
/** Of a style with these pictures, what the AI by this name doesn't look at, in words, or ''. words: whether the style has any. */
export const unlooked = (name, n, of, words) =>
  n >= of
    ? ''
    : n
      ? part(name, n, of)
      : `${name} can’t look at this style’s ${pictures(of)}. ${words ? 'It gets only the words.' : 'It has no words either, so this can’t run.'}`;

/** Why this AI on a computer can't use these cards, or ''. kit: { title, writes } of each. byItself: whether nobody pressed for this run. */
export function toolsStop({ name, model, plan }, kit, byItself = false) {
  if (!plan) return `${name} can’t use other cards yet, and some are plugged in as its tools.`;
  // A yes to use cards is for one AI on one computer, so it can't go along to whichever is free.
  if (String(model).startsWith('any/')) return `To use other cards, choose which computer’s ${name} answers.`;
  const writes = kit.find((c) => c.writes);
  if (writes)
    return `${name} can use only cards that change and send nothing for now, and “${writes.title}” does more than that.`;
  return byItself
    ? `${name} uses other cards only in runs you start yourself. Timers and loops need another AI, or no tools.`
    : '';
}

/** Of the pictures a Style card gives on by one cord, those that stay behind, in words, or ''. */
const fewer = (name, n, of, card) =>
  n >= of ? '' : `${name} gets the first ${n === 1 ? 'one' : n} of the ${of} pictures of “${card || 'a style'}”.`;

export function makeAiTakes({ clients, loans, styles, usesOf }) {
  const paneOf = (layout, id) => layout.panes.find((x) => x.id === id),
    calledOf = (layout, id) => calledIn(paneOf(layout, id)),
    bringsOf = (e, layout, id) => (givesSeveral(paneOf(layout, id)) ? styles?.brief(e, id)?.sizes.length || 0 : 1);
  const shared = (e, p, engine) => clients?.list(e, engine).find((m) => m.id === p.model);
  /** [{ what, say, stops }] for a card on this layout, and how many pictures of a style go along: { leaves, looks }. stops: it can't run like this. */
  function takes(e, layout, p) {
    const leaves = [],
      no = (what, say, stops = false) => say && leaves.push({ what, say, stops });
    if (!['ai', 'paint'].includes(p.app)) return { leaves, looks: 0 };
    const from = sources(layout, p.id, 'style')[0],
      style = from?.app === 'style' ? styles?.brief(e, from.id) : null,
      of = style?.sizes.length || 0,
      lent = p.app === 'paint' && p.who === 'lent',
      client = lent || p.who === 'client',
      m = lent ? lentOne(loans, e, p.model) : client ? shared(e, p, p.app === 'paint' ? 'picture' : 'model') : null;
    if (client && !m) return { leaves, looks: 0 }; // it's gone, which is said elsewhere
    if (p.app === 'paint') {
      const cords = picturesThrough(layout, p.id),
        n = cords.length,
        joins = client ? m.joins || 1 : MAX_JOIN,
        name = m?.name || PAINTERS[p.who || PAINTER]?.name || 'Its maker';
      if (lent && n && !m.adds)
        no('pictures', `${name} makes pictures from words only, and some are plugged in.`, true);
      else if (n > joins)
        no(
          'pictures',
          `${name} takes ${joins > 1 ? pictures(joins) : 'one picture'} at most, and ${n} are plugged in.`,
          true,
        );
      // A Style card's own pictures come several by one cord: as many as there's room for, the first ones.
      const has = cords.map((c) => bringsOf(e, layout, c.from)),
        goes = sharesOf(has, joins),
        all = goes.reduce((sum, x) => sum + x, 0);
      if (n <= joins) cords.forEach((c, i) => no('pictures', fewer(name, goes[i], has[i], calledOf(layout, c.from))));
      const looks = Math.min(of, PAINTS, client ? Math.max(0, joins - Math.max(1, all)) : PAINTS);
      // Without words the style isn't followed, but the picture is made all the same.
      no(
        'style',
        looks || !of || style.shows
          ? unlooked(name, looks, of, true)
          : `${name} can’t look at this style’s ${pictures(of)}, and it has no words, so it isn’t followed.`,
      );
      if (client && style?.never)
        no('never', `${leaves.length ? 'It' : name} isn’t told the style’s “Never”, or it might draw that.`);
      return { leaves, looks };
    }
    const seen = sources(layout, p.id, 'image')[0],
      beside = !!seen,
      looks = looksAt({ client, plan: m?.plan }, style?.sizes || [], beside);
    if (!client) return { leaves, looks };
    if (beside && m.sees === false) no('pictures', `${m.name} can’t look at pictures, and one is plugged in.`, true);
    else if (seen) no('pictures', fewer(m.name, 1, bringsOf(e, layout, seen.id), calledIn(seen)));
    no('style', unlooked(m.name, looks, of, style?.words), !looks && !style?.words);
    const kit = (usesOf()?.toolsFor(e, p.id) || []).map((c) => ({ title: c.name, writes: c.writes }));
    if (!kit.length) return { leaves, looks };
    const stop = toolsStop({ name: m.name, model: m.id, plan: m.plan }, kit);
    no(
      'tools',
      stop ||
        `${m.name} uses other cards only in runs you start, in ${PLAN.most} steps at most, each one of your plan’s answers for the day.`,
      !!stop,
    );
    return { leaves, looks, ...(stop ? {} : { kit: kit.length }) };
  }
  return { takes };
}
