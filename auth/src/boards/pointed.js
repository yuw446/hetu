// Which board and cards an agent points at, for all that brings Fran there (tour.js, looks.js). Ids only: the page works out where they are.
import { plain } from '../agents/live.js';
import { named } from './unread.js';

const MAX_CARDS = 12;
/** What's wrong with a call, in words for the agent. */
export class No extends Error {}
/** Someone else's words, on one line and without signs that can't be seen. */
export const words = plain;
/** The same, for between “ and ”: no mark in it closes them, or looks as if it did, so all of it reads as theirs and not as Hetu's. */
export const quotable = (s) =>
  s.replace(/["“”„‟«»‹›「」『』〝〞〟＂❝❞❠🙶🙷🙸″‶ʺ˝ˮ]/gu, "'").replace(/['‘’‚‛`´′‵ʹʼ]{2,}/g, "'");

/** a: { board, cards, joined }, as the tools have them. Answers { board, cards, near }: near, the cards that these are plugged into, when joined is on. */
export function pointedAt(desk, email, a) {
  const boards = named(desk, email, desk.list(email)),
    cards = a.cards === undefined || a.cards === null ? [] : a.cards;
  if (!Array.isArray(cards) || cards.length > MAX_CARDS || cards.some((c) => typeof c !== 'string'))
    throw new No(`cards is a list of at most ${MAX_CARDS} card ids, from board_get.`);
  const ids = [...new Set(cards)],
    w = words(a.board, 80).toLowerCase();
  const b = w
    ? boards.find((x) => x.id === w) || boards.find((x) => x.name.trim().toLowerCase() === w)
    : ids.length
      ? boards.find((x) => x.layout.panes.some((p) => p.id === ids[0]))
      : boards.find((x) => x.id === desk.latest(email)?.id);
  if (!b)
    throw new No(
      w
        ? `There’s no board called "${words(a.board, 80)}". The boards: ${boards.map((x) => `${x.name} (${x.id})`).join(', ')}.`
        : `There’s no card ${ids[0]} on Fran’s boards. board_get shows them.`,
    );
  const lost = ids.find((id) => !b.layout.panes.some((p) => p.id === id));
  if (lost) throw new No(`There’s no card ${lost} on ${b.name}. board_get shows what’s there.`);
  const near =
    a.joined === true
      ? b.layout.cables
          .flatMap((c) => (ids.includes(c.from) ? [c.to] : ids.includes(c.to) ? [c.from] : []))
          .map((x) => x.split('.')[0])
      : [];
  return { board: b.id, cards: ids, near: [...new Set(near)].filter((id) => !ids.includes(id)) };
}
