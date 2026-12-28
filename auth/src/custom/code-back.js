// They take back that a card's code runs: with it go the yeses for sites and keys of the cards that have it. Pressed in Access, or in the list of what's allowed.

/** hetu: { made, sites, keys }. Answers as takeBack does in made-letting.js. */
export function codeBack({ made, sites, keys }, email, id, stamp) {
  const r = made.takeBack(email, id, stamp);
  if (r.cards) for (const x of [sites, keys]) x?.refuseAll(email, r.cards);
  return r;
}
