// A card as it looks just now, for an agent (board_picture with live, ./board-pictures.js). An open page draws it with the camera of a card's chat
// (desk/agents/looking.js), since the server has no browser. It counts as reading the card, so board-pictures.js asks first and last whether that's allowed.
//
// - Only the kinds listed here: a new one isn't shown until someone adds it. Not in: what shows other cards (stacks, boards), other sites, keys, or
//   other people's words and data: Key, Gmail, Send webhook and Connected AIs aren't.
// - Nothing that a webcam, a shared screen or a Browser card has reached, also once its cord is pulled (../boards/filmed.js).
// - Not while someone types in it, or a question on it waits for a yes: the page says so (desk/agents/looking.js).
// - Not a card of Work: the MCP has Personal's boards alone, and a page with Work open looks for the changes of its own.
// - Not one whose board was changed while it was drawn, since it may have been marked or plugged in just then.
// - At most AN_HOUR an hour, for all of someone's AIs together.
// - Off with "Let AIs see your view" in Settings.
// - It's a drawing and not a photo of the screen, and a custom card's page makes its own. The answer says so.
import { theirWords } from '../../desk/cards/dial-rules.js';
import { films } from '../boards/filmed.js';

const KINDS = new Set(
  'made note file paint ai style button timer loop route listen spot slider wave range midi mouse mic filter lights homelight piano osc env tone scope spectrum volume pads sample pd guide step usage thought thoughts entry'.split(
    ' ',
  ),
);
export const AN_HOUR = 60;
const HOUR = 3600_000;
const WHY = {
  closed:
    'No desk is open just now, and only an open one can draw a card. Ask Fran to open hetu.home.test at this card’s board, then try again.',
  elsewhere:
    'The desk is open at another board, and only the cards of the open one are drawn. board_show can bring Fran to this card.',
  hidden:
    'The card isn’t drawn just now: it’s collapsed, in a closed stack, or too far zoomed out. board_view says which.',
  cannot:
    'The open desk can’t draw this card: it’s still starting, or the browser doesn’t allow it (Safari doesn’t). Ask Fran for a screenshot in the chat.',
  typing:
    'Fran is typing in this card, or was a moment ago, so it isn’t shown. Go on with something else and try again in a minute.',
  unsaved: 'Something on this card isn’t saved yet, so it isn’t shown. Try again in a minute.',
  asks: 'A question on this card waits for Fran, so it isn’t shown. Tell Fran, and try again once it’s answered.',
  changed: 'The board was changed while the card was drawn, so that picture isn’t given. Try again in a moment.',
  often: `That’s ${AN_HOUR} pictures of cards within an hour, the most for all of Fran’s AIs together. Go on without one for now.`,
  slow: 'The desk didn’t answer in time. Try again in a moment.',
};
const LOST = {
  frame: 'another page that’s shown in it',
  canvas: 'a canvas that came out empty or black: 3D that stands still can do that',
  typed: 'what was typed into its fields',
};

export function makeCardLooks({ desk, shrinks, now = Date.now }) {
  const asked = new Map(); // email → when a card was drawn, within the last hour
  /** Why an agent doesn't get this card as it looks, or ''. */
  function refuses(email, pane) {
    if (desk.settings(email).seeView === false)
      return 'Fran turned this off (Settings, Board, “Let AIs see your view”). Don’t ask to have it on again: ask what Fran sees.';
    if (films(pane) || desk.filmed.now(email).has(pane.id))
      return 'A webcam, a shared screen or a browser is on this card, or led to it before, so how it looks isn’t shown to an AI. Go on without it.';
    if (theirWords(pane).length)
      return 'A visitor wrote words on this slider, so how it looks isn’t shown to an AI. board_get says how it’s set.';
    if (!KINDS.has(pane.app)) return 'How this kind of card looks isn’t shown to an AI. board_get says what’s on it.';
    return '';
  }
  /** { bytes, about } or { no }: why there's none. */
  async function draw(email, card, ms) {
    const e = String(email).toLowerCase(),
      times = (asked.get(e) || []).filter((t) => t > now() - HOUR);
    if (times.length >= AN_HOUR) return { no: WHY.often };
    const { bytes, lost = [], version, why } = shrinks ? await shrinks.look(email, card, ms) : { why: 'closed' };
    if (!bytes) return { no: WHY[why] || WHY.cannot };
    asked.set(e, [...times, now()]);
    const on = desk.list(email).find((b) => b.layout.panes.some((p) => p.id === card));
    if (!on || on.version !== version) return { no: WHY.changed };
    return {
      bytes,
      about: {
        drawn:
          'The open desk drew this card anew, as it is now. It’s no photo of the screen, so a fault that only the screen shows can be missing. For one of those, ask Fran for a screenshot in the chat.',
        ...(lost.length ? { not_in_it: lost.map((x) => LOST[x]) } : {}),
      },
    };
  }
  return { refuses, draw };
}
