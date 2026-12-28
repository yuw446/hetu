// The message box's part of a website's page (site.js): the script that puts its frame there (../site/letter-box.js) and what the page may have in a frame.
import fs from 'node:fs';
import { escaped } from '../site/text.js';

const read = (f) => fs.readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8'),
  BOX = read('letter-box.js'),
  CSS = read('letter-box.css');
const MAIN = '<main data-letter=';

/** The empty page and its script, with what a box needs. to: who it goes to, or null for a page that has none. At which address the frame may be is in the
 *  header (letterFrame in site-letters.js): the same page can be at two, and has no address of its own to go by. Both rules count. */
export const withBox = (page, player, to) =>
  to === null
    ? { page, player, rules: '' }
    : {
        page: page.replace('</style>', () => `${CSS}</style>`).replace('<main>', () => `${MAIN}"${escaped(to)}">`),
        player: player + BOX,
        rules: '; frame-src https://*/letter',
      };
/** The same page to look at first: its box says where visitors write, and sends nothing. */
export const asPreview = (page) => page.replace(MAIN, '<main data-preview data-letter=');
/** Why a page of these cards can't have a box, or ''. Somebody else's code could dress its card up as the box and ask for anything. */
export const fromFile = (cards) => {
  const c = cards.find((x) => x.by === 'file');
  return c
    ? `“${c.name}” came in a file, and visitors can’t write on a page with somebody else’s code. Turn off “Visitors can write to me” on the Website card, or take that card out.`
    : '';
};
