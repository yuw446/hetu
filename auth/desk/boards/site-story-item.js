// "Website version history…" in the menu of a website's card. menus.js shows it.
import { OPEN } from '../shared/api.js';

export const makeSiteStoryItem =
  ({ S, titleOf, openSiteStory }) =>
  (p) =>
    p.app === 'site' && S.site && !OPEN && !S.home
      ? {
          fix: true,
          label: 'Website version history…',
          icon: 'book',
          disabled: S.offline,
          onSelect: () => openSiteStory({ card: p.id, called: titleOf(p) }),
        }
      : null;
