// What agents are told of Hetu's own open cards (desk/basics/): that the owner can make one theirs, so that nobody hears “that can’t be done” of a card whose
// code can change. No agent does it itself.
import { isOpenKind } from '../../desk/basics/open-kinds.js';

/** For Claude Code in a Work chat, which can offer it (agents/next-step.js). */
const HERE =
    'If Fran wants what its settings can’t do, offer to make it theirs: card_suggest with only offer, the question, and make_yours: its ID. Fran’s press keeps its place, settings and cords, and lets you change its code. Don’t say it can’t be done, and don’t use lacks for it.',
  /** For an AI connected from outside, which has no button to give. */
  OUTSIDE =
    'If Fran wants what its settings can’t do, don’t say it can’t be done: suggest “Make it yours” in this card’s menu. It keeps its place, settings and cords, and then you can change its code with artifact_update. Only Fran can press it.';

export const saysYours = (app, chat = false) => (isOpenKind(app) ? { can_be_made_yours: chat ? HERE : OUTSIDE } : {});
