// The privacy notice and the user agreement over the MCP (auth/src/people/terms.js). Friends' AIs have the same tool at their own address
// (auth/src/agents/own-terms.js). Nothing here can agree to them: a person does that on Hetu's page.
export const TERMS_TOOLS = [
  {
    name: 'privacy_notice',
    annotations: { title: 'Read the privacy notice', readOnlyHint: true, openWorldHint: false },
    description:
      "Hetu's privacy notice and user agreement, which everyone Fran invites agrees to: the main points of both, their version and date, and links to them. With whole, all of one of them. Read it when Fran asks what Hetu says about people's data, and before you tell anyone what it promises. Fran runs this Hetu, so isn't asked to agree.",
    inputSchema: {
      type: 'object',
      properties: {
        whole: { type: 'string', enum: ['privacy', 'agreement'], description: 'All of this one, word for word' },
      },
    },
  },
];
