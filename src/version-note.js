// What an agent can say with a version of a card, in artifact_make and artifact_update (boards.js).
/** The note with a version, for its card's Story (auth/src/agents/version-notes.js). */
export const NOTE = {
  kind: {
    type: 'string',
    enum: ['new', 'change', 'fix', 'look', 'tidy'],
    description:
      'What sort of version this is, for its note: new (it can do something it couldn’t in any way before, like a first brush), change (something it already did works differently, gets stronger or weaker, or is set off by one more thing, like a wave that a passing mouse starts too), fix (something was broken), look (only its look), tidy (only its code, with nothing to see). A new version isn’t new by itself: when in doubt between new and change, it’s change',
  },
  changes: {
    type: 'string',
    description:
      'The note of this version, one line of up to about 72 characters: what’s different for whoever uses the card, not what you did in the code. Like “A passing mouse stirs the words, and dragging is gone”',
  },
  so_far: {
    type: 'string',
    description:
      'With one more try at the same change: the note for all of it since the last version Fran saved, in one line, like “A brush that draws in dots”. Fran’s Save version starts with it',
  },
  why: {
    type: 'string',
    description: 'Why, in a sentence or two, and what was decided against. Leave it out when changes says it all',
  },
  asked: {
    type: 'string',
    description: 'What Fran asked for in your chat, as near to their words as you can. Not with answers',
  },
  answers: {
    type: 'string',
    description:
      'The id of a message on this card that you took with wish_take, when this version is what it asked for. Hetu puts Fran’s words in the note, and the message is done once the new code runs without a problem',
  },
};
