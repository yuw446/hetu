// The tool that says how much of Fran's AI subscriptions is used. The sign-in service does the work (../auth/src/system/plan-use.js).
export const PLAN_USE_TOOLS = [
  {
    name: 'plan_usage',
    annotations: {
      title: 'See how much of the AI plans is used',
      readOnlyHint: true,
      openWorldHint: false,
    },
    description:
      "How much of Fran's own AI subscriptions, such as Claude or ChatGPT, is used: for each plan its limits (5 hours, a week, one model's week), the part used in percent, and when each starts again. Call it when Fran asks what's left of a plan, and before you start something long that runs on one, like many answers of Claude Code or a loop: if little is left, say so first. Only plans that Fran lets a computer share are in it. It reads only, and uses nothing of a plan. For the tokens that cards on a board used, see board_get.",
    inputSchema: { type: 'object', properties: {} },
  },
];
