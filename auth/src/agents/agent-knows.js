// Which conversations on the owner's computer know of the code their card has now, so that the next message goes on with them. A change that Fran used
// or undid is no reason to begin anew, code that changed elsewhere is (agent.js).

/** q: agent.js's own queries. stampOf(email, at): the card's code, in short. */
export function makeKnows({ q, talks, stampOf }) {
  const lower = (email) => String(email).toLowerCase();
  /** Fran used a change that was asked for in this card's chat: that conversation knows of it. */
  function used(email, id) {
    const e = lower(email),
      at = talks.at(e, id);
    if (at) q.stamp.run(stampOf(e, at), e, id);
  }
  /** A change is about to be undone: answers what to call afterwards, so that a conversation that knew the code until then goes on (undoing.js). */
  function undone(email, id) {
    const e = lower(email),
      at = talks.at(e, id);
    return at && q.chat.get(e, id)?.stamp === stampOf(e, at) ? () => used(email, id) : () => {};
  }
  return { used, undone };
}
