// What board_add_card and board_set_card take for the fields of a prompt and how its card is arranged (auth/src/custom/field-set.js).
export const CARD_FIELDS = {
  fields: {
    type: 'array',
    maxItems: 12,
    items: { type: 'object' },
    description:
      'For semantic and picture: controls on the card, each for a {{placeholder}} in its prompt, by name. Fran sets them there without touching the prompt, and a cord into that placeholder goes before its field. { name: "tone", kind: "choice", options: ["plain", "warm"] }, { name: "words", kind: "slider", low: 50, high: 400, step: 10 }, { name: "rhyme", kind: "switch", on: "Make it rhyme.", off: "" } or { name: "for", kind: "line" }, each with a value if you like. Fields you leave out stay, only name and value sets one that’s there, and kind "none" takes one away',
  },
  arrange: {
    type: 'object',
    description:
      'For semantic and picture, how the card is laid out: ask: side or top, where its open prompt is; text: small, usual or large (semantic); hides: the buttons to put away, of evolve, past, pin, note (semantic) or past, pin, down (picture). Change it when Fran asks',
  },
};
