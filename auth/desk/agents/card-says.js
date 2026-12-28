// What a Semantic card says under its prompt: what's missing to run it, and where its pictures go.

/** What's missing before this AI can answer. */
export const needs = (who) =>
  who.away
    ? `${who.name} needs the internet. Choose a model on this computer below to run this card here.`
    : who.service === 'router'
      ? `${who.name} needs its key again. `
      : `This card needs your ${who.company} API key. `;

/** What each run sends, and to whom. goes: names of what goes. kit: how many tools the card has. */
export const sends = (goes, to, kit) =>
  `Each run sends ${goes.length > 1 ? `${goes.slice(0, -1).join(', ')} and ${goes.at(-1)}` : goes[0]} to ${to}.${kit ? ' It uses cards only when you start it, and up to 10 of your plan’s answers for the day.' : ''}`;
