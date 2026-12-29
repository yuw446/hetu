// What a Semantic card says under its prompt: what's missing to run it, and where its pictures go. And in its past runs, what started each.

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

/** What started a run. */
export const WHY = {
  you: 'started by you',
  said: 'you wrote to it',
  timer: 'started by a timer',
  arrival: 'started by an event',
  spot: 'started by something seen',
  heard: 'started by something said',
  hook: 'started from outside',
  card: 'started by a custom card',
  chain: 'started by the card before it',
  ais: 'started by what an AI did',
  round: 'started by a loop',
  usage: 'started by a Usage card',
  away: 'run on your computer without internet',
};
