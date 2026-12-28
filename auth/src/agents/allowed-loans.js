// A computer lent to a friend (../system/loans.js), as one of the kinds of yes in allowed.js. quoted: its way to put a name in quotation marks.
export const loanKind = (quoted) => ({
  rows: ({ clients, auth }, e) =>
    (clients?.loans && auth.isOwner(e) ? clients.loans.state(e).loans : []).map((l) => ({
      id: l.id,
      is: l.at,
      at: l.at,
      until: l.until,
      what: `${quoted(l.called)} has pictures made on your computer ${quoted(l.on)}`,
      says: `Up to ${l.most} a day, when it’s free. ${l.agreed ? 'They agreed that you can see all of it.' : 'They haven’t agreed on their card yet, so nothing is made.'}`,
    })),
  end: ({ clients }, e, r) => clients.loans.stop(e, r.id),
});
