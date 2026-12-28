// Which cards' insides are kept from agents, and what they're told instead.
import { unread, UNREAD } from '../boards/unread.js';

export const PRIVATE =
  'People’s feedback, or what the connected AIs do, reaches this card, or it’s on the System board, so what it saves and gives out, and its problems, stay on the desk.';
export const PRIVATE_CHAIN =
  'People’s feedback reaches this card, so its prompt, answers and problems stay on the desk.';
const ROWS =
  'Rows of a Records card, or items from Invento, or a file’s words, or what was sent to a Webhook card, or the guests of an Invite page, or a page of a connected app, reach this card, or of a card that Fran marked as private, or Fran pinned a value of it, so what it saves and gives out, and its problems, stay on the desk.';

export function makeClosedCards(desk) {
  /** The cards that somebody's data reached, each with why: what they hold stays on the desk. */
  const closed = (e) =>
    new Map([
      ...[...desk.rowCards(e)].map((id) => [id, ROWS]),
      ...[...desk.privateCards(e)].map((id) => [id, PRIVATE]),
    ]);
  /** All that an agent doesn't read: those, and what's marked as sensitive, of which it hears the kind alone (UNREAD). */
  const shut = (e) => new Map([...closed(e), ...[...unread(desk, e).cards].map((id) => [id, UNREAD])]);
  return { closed, shut };
}
