// What a version of a card can be, as its note says it: one word an agent chooses, like the type in a Conventional Commit. For the desk and the server (src/agents/version-notes.js).
/** colour: one of the card colours (cards/dress.js). about: for agents and for the tip. word: what people read, since "new" on a version says that they haven't seen it. A note that went back says so itself. */
export const KINDS = {
  new: { colour: 'green', word: 'Added', about: 'it can do something it couldn’t in any way before' },
  change: { colour: 'blue', word: 'Changed', about: 'something it already did works differently now' },
  fix: { colour: 'red', word: 'Fixed', about: 'something was broken and works again' },
  look: { colour: 'violet', word: 'Restyled', about: 'only its look changed' },
  tidy: { colour: 'grey', word: 'Tidied', about: 'only its code changed, with nothing to see' },
  back: { colour: 'gold', word: '', about: 'it went back to an older version' },
};
export const FIRST = 'First version';
/** Whether a note tells of a card's first version. whole: the first of the tries it was saved from (tries.js). */
export const isFirst = ({ version, whole } = {}) => version === 1 || whole === 1;
/** The word before a note, or nothing. */
export const wordOf = (note) => (KINDS[note?.kind] ? (isFirst(note) ? FIRST : KINDS[note.kind].word) : '');
