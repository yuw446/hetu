// A card's new version that goes with those of other cards (src/agents/together.js): what's said of it under the card and in its chat. The one press that
// uses all of them is in goes-use.js. A part that comes by itself says what's missing, so that nobody takes half of a change for all of it.
import { listed } from '../agents/read-for.js';
import { askIn } from '../agents/ask-chat.js';
import { chatOf } from '../agents/board-talk.js';

const names = (all) => listed(all.map((x) => `“${x.name}”`)),
  are = (all) => (all.length > 1 ? 'are' : 'is');

/**
 * What to say of it, or null when it goes with nothing: { head: the first words under the card, where they name the others too, says: lines, use: what the button for all of them is called, or '', more: it stands with other changes in the board's chat,
 * waits: the other part isn't ready, so using this one alone isn't the first choice }. goes: as in /desk/api/changes.
 */
export function goesSay(goes) {
  if (!goes) return null;
  const of = (is) => goes.with.filter((x) => x.is === is),
    [ready, making, used, left, failed] = ['ready', 'making', 'used', 'left', 'failed'].map(of),
    n = goes.with.length + 1;
  if (goes.all) {
    const { stamp, more } = goes.all;
    return {
      head: `Claude has new versions of this card${n > 2 ? ', ' : ' and '}${names(ready)}, which go together.`,
      says: [
        `It goes with the new ${ready.length > 1 ? 'versions' : 'version'} of ${names(ready)}.`,
        ...ready.filter((x) => x.says?.length).map((x) => `“${x.name}”: ${x.says.join(' ')}`),
        more ? 'The board changes with them.' : '',
      ].filter(Boolean),
      use: stamp && !more ? (n === 2 ? 'Use both' : `Use all ${n}`) : '',
      more: !stamp || !!more,
      waits: true,
    };
  }
  if (making.length)
    return {
      says: [`It goes with ${names(making)}, where Claude is still at work.`],
      use: '',
      waits: true,
    };
  if (goes.look && ready.length)
    return { says: [`It goes with ${names(ready)}. Claude is checking that they fit.`], use: '', waits: true };
  return {
    says: [
      failed.length ? `Its other part, in ${names(failed)}, wasn’t finished, so this may not work by itself.` : '',
      left.length ? `You left its other part, in ${names(left)}, so this may not work by itself.` : '',
      ready.length
        ? `It goes with the new ${ready.length > 1 ? 'versions' : 'version'} of ${names(ready)}. Use ${n > 2 ? 'them all' : 'both'}.`
        : '',
      used.length ? `Its other part, in ${names(used)}, ${are(used)} in use already.` : '',
    ].filter(Boolean),
    use: '',
    waits: failed.length + left.length > 0,
  };
}

/** What the button in a chat is called. goes: as goesSay answers. */
export const useSays = (goes) => goes?.use || (goes?.waits ? 'Use only this' : 'Use it');
/** What to send for all of them: Apply, or Cancel for DELETE. */
export const pressOf = ({ all: { id, stamp } }, method) =>
  method === 'DELETE' ? { do: 'cancel', id } : { do: 'apply', id, stamp };
/** Open the chat where all of it stands: the board's, or the card's that the work ended in. */
export const seeAll = ({ all: { card } }) => askIn(card.startsWith(chatOf('')) ? '' : card, '');
