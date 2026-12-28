import { calledIn } from '../../desk/cards/dress.js';
import { givesSeveral } from '../../desk/cords/passed.js';
// The pictures a Style card gives on by its image cord, on their way to an AI: the style's own files, which Hetu has, so no page is asked for them.
// A run notes which they were (refs), so one done over works from the same ones for as long as the style has them.

export function makeAiPassed({ Trouble, styles }) {
  const filesOf = (email, card) => styles?.of(email, card.id)?.files || [],
    part = (title, files) => ({ title, text: '', picture: true, refs: files.map((f) => f.id) });
  /** The pictures a card gives on, or null when it isn't one that gives several. Trouble when it has none. */
  function passed(email, from) {
    if (!givesSeveral(from)) return null;
    const files = filesOf(email, from),
      name = calledIn(from) || 'A style';
    if (!files.length) throw new Trouble(`“${name}” has no pictures yet.`);
    return { name, files };
  }
  /** How many pictures a cord from this card brings. */
  const brings = (email, from) => (givesSeveral(from) ? filesOf(email, from).length : 1);
  /** The files a past run had, by the part it noted. */
  function again(email, { refs }) {
    const files = refs.map((id) => styles?.picture(email, id));
    if (!files.length || !files.every(Boolean))
      throw new Trouble('The pictures of that run aren’t all in their style any more.');
    return files;
  }
  /** What a Semantic card looks at of them, as pictureFor() gives it, with the others after the first. one: for an AI that takes a single picture, which is told that there are more. */
  function lookedAt({ name, files }, one) {
    const sent = one ? files.slice(0, 1) : files,
      title = sent.length < files.length ? `${name}, the first of its ${files.length} pictures` : name;
    return { file: sent[0], others: sent.slice(1), part: part(title, sent) };
  }
  return { passed, brings, again, lookedAt, part };
}
