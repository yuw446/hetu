// "Fran's computer" as who makes a Picture card's pictures: one that was lent to this person (../system/loans.js). It's for a press on the card itself.
import { NotLent } from '../system/loans.js';

/** The maker for a card that's set to a lent computer, as makerOf() has the others, or it throws in words of ours why not. */
export function lentMaker(loans, email, pane, pressed, free) {
  const l = loans?.borrowed(email).find((x) => x.id === pane.model),
    no = !l ? 'gone' : !pressed ? 'press' : !l.agreed ? 'agree' : !l.left ? 'used' : '';
  if (no) throw free(new NotLent(no, l?.by || loans?.by || 'That computer').message, false);
  return { name: l.by, model: l.id, client: true, lent: true, card: pane.id, joins: l.joins, adds: l.adds };
}

/** The loan a card is set to, by the name its card shows, or undefined. */
export const lentOne = (loans, email, id) => {
  const l = loans?.borrowed(email).find((x) => x.id === id);
  return l && { ...l, name: l.by };
};

/** What's lent to this person, for the desk to offer beside the others. */
export function lentPainters(loans, email) {
  const all = loans?.borrowed(email) ?? [];
  return all.length
    ? [
        {
          id: 'lent',
          name: all[0].by,
          company: all[0].by,
          ready: true,
          models: all.map(({ id, by, left, most, adds, agreed, joins }, i) => ({
            id,
            name: all.length > 1 ? `${by} ${i + 1}` : by,
            joins,
            lent: { left, most, adds, agreed },
          })),
        },
      ]
    : [];
}
