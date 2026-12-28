// Which other boards a suggestion comes from, by name: what the owner sees before a press on it, in the chat and on the card (desk/agents/read-for.js).
import { CONN } from './agent.js';
import { makeNamed } from './named.js';

/** desk, made, talks: as in board-offers.js. heard: heard.js. */
export function makeReadFrom({ desk, made, talks, heard }) {
  const { boardName } = makeNamed({ talks, made });
  /** The names of the boards that a chat has read from, beside its own: { from }, or nothing. */
  function fromOf(email, card) {
    const e = String(email).toLowerCase(),
      own = talks.at(e, card)?.b.id,
      far = heard.far(e, card).filter((id) => id !== own);
    return far.length ? { from: far.map((id) => boardName(e, id)) } : {};
  }
  /** The same for a change that waits on an artifact's code, when it came from the Work chat of a card with it. */
  function codeFrom(email, id) {
    const e = String(email).toLowerCase();
    if (made.waitsOn(e, id)?.conn !== CONN) return {};
    const from = desk
      .list(e)
      .flatMap((b) => b.layout.panes.filter((p) => p.made === id).flatMap((p) => fromOf(e, p.id).from || []));
    return from.length ? { from: [...new Set(from)] } : {};
  }
  return { fromOf, codeFrom };
}
