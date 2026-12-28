// The tab Access of "This board", put together: the custom cards (made-access.js) and Hetu's own that ask on the internet (access-links.js), as one.
import { feeders } from '../agents/uses.js';
import { joined, ownId } from '../boards/nest.js';
import { SOURCES } from '../cards/source-rules.js';

/** use: what every tab draws with. made: the custom cards. links: access-links.js. asks(): how many cards wait. */
export const accessTab = (accessPart, { use, at, made, links, asks, panes, boards, nameOf }) => ({
  id: 'access',
  name: 'Access',
  about:
    'What each card asks for and what you allowed. It’s worked out from the cards themselves, not from what their makers say.',
  count: asks,
  make: (frame) =>
    accessPart(frame, {
      ...use,
      kindOf: (p) => (p.app === 'source' && SOURCES[p.from]?.name) || use.kindOf(p),
      at,
      panes,
      rules: links.rules,
      about: (id) => links.accessOf(id) || made.accessOf(id),
      does: {
        ...made.access,
        notNow: (id) => links.notNow(id) || made.access.notNow(id),
      },
      nameOf,
      feeds: (p) =>
        feeders(joined(boards()), ownId(p.id))
          .map((x) => x.pane)
          .filter((x) => x.id !== ownId(p.id)),
    }),
});
