// Two small things agent.js does with what comes and goes: the edits to a card's code, and an answer of a tool as MCP has it.

/** The code after what the agent sent: the whole new code, or edits whose old text stands there exactly once. No: what's thrown when it can't be done. */
export function edited(code, a, No) {
  if (a.code !== undefined) {
    if (typeof a.code !== 'string' || !a.code.trim()) throw new No('code is the whole new code.');
    return a.code;
  }
  if (!Array.isArray(a.edits) || !a.edits.length || a.edits.length > 100)
    throw new No('Pass edits, 1 to 100 of them, or code.');
  return a.edits.reduce((s, x, i) => {
    if (typeof x?.old !== 'string' || !x.old || typeof x.new !== 'string')
      throw new No(`Edit ${i + 1} needs old and new.`);
    const n = s.split(x.old).length - 1;
    if (n !== 1)
      throw new No(
        `The old text of edit ${i + 1} stands there ${n ? `${n} times: take in more of what’s round it` : 'nowhere. card_read shows the code as it is'}.`,
      );
    return s.replace(x.old, () => x.new);
  }, code);
}
/** What else goes with a suggested change: the version it was made from, and a name and a line about the card if it brings those. */
export const named = (a, { version }) => ({
  from_version: version,
  ...(a.name === undefined ? {} : { name: a.name }),
  ...(a.about === undefined ? {} : { about: a.about }),
  ...(a.reasons === undefined ? {} : { reasons: a.reasons }),
});
/** What a tool gave, with its pictures as pictures. */
export function result(out, isError = false) {
  const { pictures, ...rest } = out;
  return {
    content: [
      { type: 'text', text: JSON.stringify(rest) },
      ...(pictures || [])
        .map((url) => /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(url))
        .filter(Boolean)
        .map(([, mimeType, data]) => ({ type: 'image', data, mimeType })),
    ],
    ...(isError ? { isError: true } : {}),
  };
}
/** What one of Hetu's own answered an agent's call with, without its status. Throws its words when it didn't work. No: the error whose words the AI gets. */
export function cameThrough(r, No) {
  if (r.status !== 200) throw new No(r.message || r.error || 'That didn’t work.');
  const { status, ...rest } = r;
  return rest;
}
