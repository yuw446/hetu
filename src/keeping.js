// What artifact_test takes to keep a test with its card (auth/src/custom/kept-agents.js).
export const KEEPING = {
  keep: {
    type: 'string',
    description:
      'Keep these steps with the card under this name: what comes out now is what each later version has to give before it goes in. Only with artifact, and no code or with. A name the card has already asks Fran to change that one',
  },
  shows: { type: 'string', description: 'With keep: words that should be on the card at the end' },
  forget: { type: 'string', description: 'Ask Fran to take the kept test of this name away' },
};
