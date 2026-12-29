// The privacy notice and the user agreement (../people/terms.js) for an AI on its person's own boards (own.js): it can read them, and while its person
// hasn't agreed to the current version, reading them is all it can do.
//
// Agreeing is the person's alone. No tool does it, and what the AI gets instead is the link to the page that asks. The owner is never asked, nor is their Work.
export const TERMS_TOOL = 'privacy_notice';
export const OWN_TERMS = [
  {
    name: TERMS_TOOL,
    annotations: { title: 'Read the privacy notice', readOnlyHint: true, openWorldHint: false },
    description:
      "This Hetu's privacy notice and user agreement: the main points of both, their version and date, and whether the person who connected you has agreed to that version. With whole, all of one of them. Read it when they ask what happens to their data here. You can't agree for them: they do that themselves, at the link it gives.",
    inputSchema: {
      type: 'object',
      properties: {
        whole: { type: 'string', enum: ['privacy', 'agreement'], description: 'All of this one, word for word' },
      },
    },
  },
];

/** terms: from makeTerms, or null. together: every space of a person, their own address first (../people/profiles.js). */
export function makeOwnTerms({ terms = null, together }) {
  const person = (space) => together(space)[0];
  /** What an AI hears while its person still has to agree, or ''. */
  const held = (space) =>
    terms?.needs(person(space))
      ? `The person who connected you hasn’t agreed to the current privacy notice and user agreement of this Hetu, so until they do, only ${TERMS_TOOL} works here. Tell them, and give them this link: ${terms.agreeAt}. They read both there and press “I agree” themselves. You can’t do it for them.`
      : '';
  return {
    held,
    /** Whether there's anything to read here. */
    ready: !!terms?.ready,
    use: (space, args) =>
      terms ? terms.forAgent(person(space), args) : { status: 404, message: 'This Hetu has no privacy notice.' },
  };
}
