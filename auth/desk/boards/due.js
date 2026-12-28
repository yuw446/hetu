// Which cards on a board wait: those in a line for their turn, and those that will change once a card before them is done.
// Only the rules, worked out from the cords and from what the server says of each card, so tests can run them.
import { STEPS, nextInLine } from '../cords/patch.js';

/** What a step hands on when it's done, or null where that isn't known before: Ask me first and Send webhook may wait for a yes, a Switch
 *  goes one of its ways, a Source card stops when there's no news, and a loop asks before its first round. */
const HANDS = { ai: 'text', chain: 'text', paint: 'image' };
/** What comes into a Style or a Video card is only offered there, so it doesn't change by itself. */
const OFFERED = new Set(['style', 'shot']);

/** What to do about a program for pictures that isn't ready, by the word the Hetu app there sends. An app from before sends none. */
const TODO = {
  closed: (app, on) => `Open ${app} on ${on} and turn on its API Server, on port 7859 for gRPC or 7860 for HTTP.`,
  silent: (app, on) =>
    `${app} on ${on} doesn’t answer. It may be drawing something else. If not, check that its API Server has gRPC on port 7859 or HTTP on 7860.`,
  browse: (app, on) => `In ${app} on ${on}, turn on Enable Model Browser under API Server.`,
  password: (app, on) => `In ${app} on ${on}, take the password off its API Server.`,
  joiner: (app, on) => `${app} on ${on} has no model that joins pictures. Get one there, such as FLUX.2 [klein] 4B.`,
  model: (app, on) => `Choose a model in ${app} on ${on}.`,
};

/** Why a card can't go on, from what the server says of it: { short, long }, or null when it can. kind: 'image' for a Picture card. */
export function lackOf({ waitsFor: on, waitsApp: app, waitsNeeds: needs } = {}, kind = 'text') {
  if (!on) return null;
  const then = 'This card then starts by itself. It waits a day at most.';
  if (app)
    return {
      short: `${app} isn’t ready`,
      long: `${kind === 'image' ? (Object.hasOwn(TODO, needs || '') ? TODO[needs](app, on) : `Open ${app} on ${on}, with its API Server on. For gRPC, turn on Enable Model Browser there. For HTTP, choose a model there.`) : `Open the program that runs ${app} on ${on}, such as Ollama.`} ${then}`,
    };
  const none = on === 'one of your computers';
  return {
    short: none ? 'No computer is connected' : `${on} isn’t connected`,
    long: `${none ? 'None of your computers is' : `${on} isn’t`} connected. Check that ${none ? 'one' : 'it'} is awake and online, with the Hetu app open. ${then}`,
  };
}

/** The cards that show what this one gives out by that outlet, straight or through notes. Steps aren't among them: they run. */
function showing(layout, id, outlet) {
  const found = new Map(),
    next = [[id, outlet]];
  while (next.length) {
    const [at, out] = next.pop();
    for (const c of layout.cables) {
      if (c.from !== at || c.out !== out || c.to === id || found.has(c.to)) continue;
      const p = layout.panes.find((x) => x.id === c.to);
      if (!p || STEPS.has(p.app) || OFFERED.has(p.app)) continue;
      found.set(p.id, at);
      if (p.app === 'note') next.push([p.id, 'text']);
    }
  }
  return found;
}

/**
 * said: what's known of the steps, by id: { state: 'running', 'waiting' or 'idle', line: its place in a computer's line, in words, off: what
 * its computer lacks, in words, behind: how many runs from the same start go before it, held: the card where the first of those waits for a yes, going: a loop at its rounds, kept: a pinned answer }.
 * Answers Map(id → { is: 'asks', says, at: that card }, { is: 'queued' or 'stuck', says } or { is: 'next', after: the id of the card before it }). Stuck: nothing moves until someone does something. One that's at work isn't in it.
 */
export function dueOf(layout, said) {
  const due = new Map(),
    at = (id) => said.get(id) || {},
    panes = new Map(layout.panes.map((p) => [p.id, p]));
  const works = (id) => at(id).state === 'running' && !at(id).line,
    busy = [...said.keys()].filter(
      (id) => panes.has(id) && (at(id).state === 'running' || at(id).state === 'waiting' || at(id).behind),
    );
  const from = new Map(); // a card that will run → the one that sets it off
  const seen = new Set(busy),
    next = [...busy];
  const mark = (id, after) => {
    if (!from.has(id) && id !== after) from.set(id, after);
  };
  while (next.length) {
    const id = next.shift(),
      p = panes.get(id),
      hands = p.app === 'loop' && at(id).going ? 'done' : HANDS[p.app];
    if (!hands) continue;
    for (const [x, after] of showing(layout, id, hands)) if (!at(id).kept) mark(x, after);
    for (const x of nextInLine(layout, id, hands)) {
      if (panes.get(x).wait || panes.get(x).frozen || at(x).going) continue; // it waits for Start, or its round is counted already
      mark(x, id);
      if (!seen.has(x)) {
        seen.add(x);
        next.push(x);
      }
    }
  }
  for (const id of busy) {
    const s = at(id);
    if (works(id)) continue;
    if (s.held && s.state !== 'running') due.set(id, { is: 'asks', says: 'Waits for your yes', at: s.held });
    else if (s.line) due.set(id, { is: 'queued', says: s.line });
    else if (s.off) due.set(id, { is: 'stuck', says: s.off });
    else if (s.state === 'waiting' && from.has(id)) {
      if (!s.kept) due.set(id, { is: 'next', after: from.get(id) });
    } else
      due.set(id, {
        is: 'queued',
        says:
          !s.behind || s.state === 'waiting'
            ? 'Waits its turn'
            : s.behind === 1
              ? 'Next in line'
              : `${s.behind} ahead of it`,
      });
  }
  for (const [id, after] of from) if (!due.has(id) && !works(id) && !at(id).kept) due.set(id, { is: 'next', after });
  return due;
}
