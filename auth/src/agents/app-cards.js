// Cards that show a page of a connected app (app 'apppage', desk/cards/app-page.js), as the desk's service sees them. The board holds only that there is
// such a card. Which page it shows, its name and its text are with the sign-ins (app-pages.js), so no board, board file, version or copy has them.
// Only the owner's own desk asks here, and a chain the owner's cords lead a card's text into. No tool does.
import { textOut } from '../../desk/cards/app-page-rules.js';

export const APP = 'apppage';

/** pages(step, email, args): the steps of app-pages.js, as apps.js passes them on. */
export function makeAppCards({ desk, pages }) {
  const who = (email) => String(email).toLowerCase(),
    MISSING = { status: 404, error: 'That card isn’t on a saved board.' };
  const on = (email, card) =>
    desk.look(who(email)).some((b) => b.layout.panes.some((p) => p.id === card && p.app === APP));
  /** A step for a card that's there. */
  const at = async (step, email, card, more = {}) =>
    on(email, card) ? pages(step, who(email), { card, ...more }) : MISSING;
  return {
    shown: (email, card) => at('page-shown', email, card),
    look: (email, card, now) => at('page-look', email, card, { now }),
    find: (email, card, app, words) => at('page-find', email, card, { app, words }),
    choose: (email, card, app, what) => at('page-choose', email, card, { app, what }),
    /** What a card gives a chain on the server: its text as it was last read, or null when that can't be told. */
    async textOf(email, card) {
      const r = await at('page-shown', email, card);
      return r.status === 200 ? textOut(r.page) : null;
    },
    copy: (email, from, card) => void pages('page-copy', who(email), { from, card }).catch(() => {}),
    /** Forget the cards that are on no board and among no closed ones. */
    async tidy(email) {
      const e = who(email),
        had = (await pages('page-cards', e)).cards ?? [],
        kept = new Set([
          ...desk.look(e).flatMap((b) => b.layout.panes.map((p) => p.id)),
          ...desk.closed.panes(e).map((p) => p.id),
          ...desk.away.cards(e),
        ]),
        cards = had.filter((id) => !kept.has(id));
      if (cards.length) await pages('page-drop', e, { cards });
    },
  };
}
