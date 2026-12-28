// Addresses for agents, so that they give Fran a link to a board or a card instead of saying where it is (desk/shared/links.js opens them).
import { boardLink, cardLink } from '../../desk/shared/links.js';

/** An answer of one of the board tools, with the address of each board in it, and of the card when it's about one. base: this Hetu's own address. */
export function withLinks(r, base) {
  if (!base) return r;
  const link = (b) =>
      b && typeof b === 'object' && typeof b.id === 'string' ? { ...b, link: boardLink(b.id, base) } : b,
    out = { ...r };
  if (r.board) out.board = link(r.board);
  if (Array.isArray(r.boards)) out.boards = r.boards.map(link);
  const card = typeof r.card === 'string' ? r.card : r.card?.id;
  if (card && r.board) out.card_link = cardLink(card, base);
  // One pattern for all the cards of a board: an address for each would make a long answer longer.
  else if (r.board && Object.keys(r.board.cards || r.cards || {}).length)
    out.card_links = `${cardLink('', base)}<card id>`;
  return out;
}
