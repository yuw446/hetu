// What's under Look in the menu of a card or a stack: its name, its icon and colour, its border, and for a card with a prompt its fields and layout.
import { group } from './fixed.js';
import { isFolder } from './folder.js';

/** desk: what menus.js has from the desk. Its AI part comes later, and says itself which cards have fields (agents/fields.js). */
export const makeLookGroup = (desk) => (p) =>
  group('Look', 'palette', [
    ...(isFolder(p) ? [] : desk.renameItems(p)),
    desk.dressItem(p),
    desk.edgeItem([p.id]),
    ...(desk.ai.here?.setupItem(p) || []),
  ]);
