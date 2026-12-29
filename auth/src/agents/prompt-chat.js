// Writing a card's prompt together with the Claude Code in a Work chat: it changes passages of it (steps), sees the last picture the card made (picture), hears what
// changed in the prompt since it read it (prompt-seen.js), and Fran can apply and make in one press (prompt-go.js).
import { promptWith } from '../custom/prompt-edits.js';
import { makeBoardPictures } from './board-pictures.js';
import { makePromptGo } from './prompt-go.js';
import { makePromptSeen } from './prompt-seen.js';

const PICTURES = 4; // for one run

/** promptOf(email, card): as in prompt-seen.js. pictures: board-pictures.js, or null. */
export function makePromptChat({ db, desk, promptOf, pictures = null, now = Date.now }) {
  const seen = makePromptSeen({ db, desk, promptOf, passages: (was, edits) => promptWith(was, edits, Error), now }),
    go = makePromptGo({ db, desk, now });
  /** The card that's meant, as { p, b }: the chat's own when none is named, or one that the agent may read. */
  const cardOf = (r, at, id, near) => (!at.board && [undefined, r.card].includes(id) ? at : near.one(r.email, at, id));
  /** card_read with picture: the last picture that a Picture card made. A card that's closed to agents shows none (board-pictures.js). */
  async function picture(r, at, { card }, res, { near, No }) {
    const to = cardOf(r, at, card, near);
    if (to.p.app !== 'paint') throw new No('Only a Picture card has a last picture. Name one with card.');
    if (!pictures) throw new No('Pictures can’t be shown here.');
    r.looked_at = (r.looked_at ?? 0) + 1;
    if (r.looked_at > PICTURES)
      throw new No('That’s as many pictures as one run may look at. Go on with what you saw.');
    r.saw([to.p.id]);
    const { status, message, ...got } = await pictures.tool(r.email, { card: to.p.id }, res);
    if (status !== 200) throw new No(message);
    return got;
  }
  /** card_suggest with edit_prompt, as the step for the board that it is. */
  function steps(r, at, { edit_prompt: a, why, ...rest }, { near, No }) {
    if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(rest).length)
      throw new No('To change a prompt, pass only edit_prompt: { card, edits } and why.');
    const { p } = cardOf(r, at, a.card, near);
    if (!['ai', 'paint'].includes(p.app)) throw new No('Only a Semantic or a Picture card has a prompt.');
    if ((a.edits === undefined) === (a.whole === undefined))
      throw new No('edit_prompt takes edits, or whole for a prompt that is new from start to end.');
    const how = a.edits === undefined ? { prompt: a.whole } : { prompt_edits: a.edits };
    return { board: [{ tool: 'board_set_card', args: { card: p.id, ...how } }], why };
  }
  return {
    seen,
    go,
    picture,
    steps,
    tidy() {
      seen.tidy();
      go.tidy();
    },
  };
}

/** The same for server.js, from what's there already: the prompts of ai.js, and the pictures as the MCP shows them. ai: null where no AI is set up. */
export const promptsOf = ({ db, desk, made, ai, talkFiles, shrinks }) =>
  makePromptChat({
    ...{ db, desk, promptOf: (email, card) => ai?.asks(email).get(card) ?? '' },
    pictures: makeBoardPictures({ desk, made, ai, talkFiles, shrinks }),
  });
