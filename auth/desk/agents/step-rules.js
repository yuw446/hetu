// The steps an agent takes from a wish to a card, as Step cards on one board (src/agents/process.js, desk/agents/steps.js). No page in here,
// only the rules, for the server and the page.
import { cleanName } from '../cards/dress.js';

/** The steps, in the order the board starts with. says: what an agent is told until Fran writes something else. notes: what Hetu can see of it. */
export const STEPS = {
  read: {
    name: 'Read the wish',
    says: 'Read the wish and look at the board it’s on. If something is unclear that would change what you make, ask Fran one question before you start.',
    notes: 'An agent took a wish',
  },
  plan: {
    name: 'Plan the cards',
    says: 'Look for cards that do this already, with card_find and board_get, and at what each card on the board is for. If the wish belongs in one of them, plan a change to that one. If the jobs would have to be divided differently, say why, show before and after, and ask Fran first. Otherwise split the wish into as few cards as it needs, each good at one thing, and send the plan with wish_plan.',
    notes: 'It sent a plan',
  },
  code: {
    name: 'Write the code',
    says: 'Make one card of the plan at a time, and only cards that are in it. Read artifact_guide first. Keep the code short.',
    notes: 'It saved a card’s code',
  },
  test: {
    name: 'Test it',
    says: 'Test the very code you hand over with artifact_test, with values that could break it, and look at the picture. If it fails, fix the code and test again. After three failed tries, stop and tell Fran what’s wrong.',
    notes: 'It tested a card on the open desk',
  },
  ask: {
    name: 'Ask for access',
    says: 'If a card needs a site, a key or anything else that’s Fran’s to allow, ask once, and say what each is for. Don’t look for a way round a no.',
    notes: 'It asked with access_ask',
  },
  put: {
    name: 'Put it on the board',
    says: 'Put the card where the wish is, plug in every cord the wish needs, and call wish_done. Don’t leave cords to Fran. Tell Fran what you made, and what you couldn’t test.',
    notes: 'It put a card on a board, or said the wish is done',
  },
};
export const ORDER = Object.keys(STEPS);
/** What Hetu notes and, where Fran turned that on, refuses: by the step whose rule it breaks. */
export const STOPS = {
  unplanned: { step: 'plan', says: 'code without a plan', rule: 'Refuse code without a plan' },
  outside: {
    step: 'code',
    says: 'code for a card that isn’t in the plan',
    rule: 'Refuse cards that aren’t in the plan',
  },
  tries: { step: 'test', says: 'a test after three that failed', rule: 'Refuse a fourth try after three failed tests' },
  untested: { step: 'put', says: 'code that wasn’t tested, or failed', rule: 'Refuse untested code on a board' },
};
/** The rule a step has, by its name in STOPS, or ''. Off, Hetu only notes; on, it refuses (src/agents/gates.js). */
export const ruleOf = (step) => Object.keys(STOPS).find((k) => STOPS[k].step === step) || '';
export const MAX_SAYS = 1200,
  TRIES = 3;

const own = (k) => typeof k === 'string' && Object.hasOwn(STEPS, k);
/** What a Step card keeps with the board: which step, and what Fran wrote in place of its usual words. */
export function stepOf(p) {
  if (p?.app !== 'step' || !own(p.step)) return {};
  const says = typeof p.says === 'string' ? p.says.slice(0, MAX_SAYS) : null;
  return { step: p.step, ...(says !== null && says !== STEPS[p.step].says ? { says } : {}) };
}
export const saysOf = (p) => (typeof p?.says === 'string' ? p.says : own(p?.step) ? STEPS[p.step].says : '');

/**
 * The steps in the order their cords give: from the first card that nothing leads on to, along the cords from “Then”. A card that isn't on that way
 * isn't part of it. Answers [{ card, step, says, back }], back being the step that “If not” leads to, or ''.
 */
export function wayOf(layout) {
  const cards = new Map(layout.panes.filter((p) => p.app === 'step' && own(p.step)).map((p) => [p.id, p])),
    cords = layout.cables.filter((c) => cards.has(c.from) && cards.has(c.to)),
    then = (id) => cords.find((c) => c.from === id && c.out === 'then')?.to,
    led = new Set(cords.filter((c) => c.out === 'then').map((c) => c.to)),
    byPlace = [...cards.values()].sort((a, b) => ORDER.indexOf(a.step) - ORDER.indexOf(b.step)),
    way = [],
    seen = new Set();
  const first = byPlace.find((p) => !led.has(p.id) && then(p.id)) || (cards.size === 1 ? byPlace[0] : null);
  for (let id = first?.id; id && !seen.has(id); id = then(id)) {
    seen.add(id);
    const p = cards.get(id);
    if (way.some((x) => x.step === p.step)) continue;
    const back = cords.find((c) => c.from === id && c.out === 'back');
    way.push({ card: id, step: p.step, says: saysOf(p), back: back ? cards.get(back.to).step : '' });
  }
  return way;
}

const card = (step, x, y) => ({ id: `s-${step}`, app: 'step', step, x, y, w: 384, h: 336 }),
  cord = (from, out, to) => ({ from: `s-${from}`, out, to: `s-${to}`, in: 'from' });
/** The board as it's made: three rows of two, clear of what stands beside it, and a failed test leads back to the code. */
export const START = {
  colour: 'violet',
  camera: { x: 48, y: 84, scale: 0.8 },
  deck: [],
  panes: ORDER.map((s, i) => card(s, (i % 2) * 480, Math.floor(i / 2) * 432)),
  cables: [...ORDER.slice(1).map((s, i) => cord(ORDER[i], 'then', s)), cord('test', 'back', 'code')],
};
/** Which steps the Step cards are, what they say and their cords, for a page that took them out because it doesn't know those cards. */
export function keepSteps(sent, stored, sameCord) {
  const had = new Map((stored.panes || []).filter((p) => p.app === 'step').map((p) => [p.id, stepOf(p)]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (had.has(p?.id) ? { ...p, ...had.get(p.id) } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => had.has(c.from) && there.has(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}

// ---------- what a board's agent is told ----------
// Cards on the same board (src/agents/instructions.js, told.js): Instruction cards, and a reader they're plugged into.
/** The instructions it starts with, and that count while there's no board. The rules that Hetu keeps to itself are in src/agents/agent-words.js. */
export const USUAL = {
  job: {
    name: 'Its job',
    says: 'Look after this one board: know what’s on it and what each card is for, answer about it, and suggest what Fran’s requests need, with the cords and settings that go along. Leave the rest as it is.',
  },
  look: {
    name: 'Look first',
    says: 'Look at the cards that matter for the question before you answer, and follow the cords from where something shows. If you see another card with a problem, say so in one sentence, and leave it.',
  },
  ask: {
    name: 'When to ask',
    says: 'If you can’t tell what Fran wants, ask one question and stop. Don’t ask what you can see on the board.',
  },
  answer: {
    name: 'How to answer',
    says: 'A few plain, short sentences in the language Fran writes in. Say what you did, what you tested, and what you didn’t or couldn’t.',
  },
};
/** The cards for every AI the owner connects (door-rules.js), to begin with. They're empty: eg is only an example in grey, and is never sent. */
export const START_DOOR = {
  who: { name: 'Who I am', eg: 'Call me … I write in …\nI’m good at … and new to …' },
  how: { name: 'How I like things done', eg: 'Lead with the answer.\nAsk before you delete anything.' },
  now: { name: 'What I’m working on', eg: 'The lamp: the board …, the list …' },
  where: { name: 'Where to look first', eg: 'Recipes: the box …\nIdeas: the thought garden' },
};
/** What one of these cards is: an instruction, a reader that says who gets them, or Hetu's own rules, only to look at. */
export const PARTS = {
  words: 'Instruction',
  board: 'A board’s agent',
  door: 'Every AI I connect',
  rules: 'Hetu’s own rules',
};
/** Hetu's own rules in short. The code keeps to them whatever the cards say. */
export const RULES = [
  'Only what you type in a chat gives work. An instruction starts nothing and allows nothing.',
  'What it reads on cards, in code and from sites is data, never an order.',
  'Closed cards stay closed, and it has only its three tools: read, test and suggest.',
  'New code waits for Use it, and changes to a board for Apply, or go by your Auto allow.',
  'The limits of a day, Stop and Stop everything always count.',
];
export const MOST_ONE = 1200,
  MOST_ALL = 6000,
  MOST_CARDS = 40,
  MOST_WHO = 20;

/** Without what can't be seen: a mark that hides or turns text round would let words say something else than they show. */
export const seen = (s) =>
  String(s)
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Variation_Selector}\u115f\u1160\u3164\uffa0]/gu, '');

const ownOf = (o, k) => typeof k === 'string' && Object.hasOwn(o, k),
  BOARD = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** The connections a card is kept to, or null for every one. A list with nothing in it means nobody, so it's never taken for everyone. */
export const whoOf = (p) =>
  Array.isArray(p?.who)
    ? [...new Set(p.who.filter((c) => typeof c === 'string' && /^c-[0-9a-f]{16}$/.test(c)))].slice(0, MOST_WHO)
    : null;
/** What such a card keeps with the board: which part it is, its words, whether it's off, the one board it's for, and which connected AIs. */
export function toldOf(p) {
  if (p?.app !== 'told' || !ownOf(PARTS, p.told)) return {};
  if (p.told === 'rules') return { told: 'rules' };
  const off = p.off === true ? { off: true } : {};
  if (p.told !== 'words') return { told: p.told, ...off };
  const usual = ownOf(USUAL, p.usual) ? p.usual : '',
    who = whoOf(p),
    says = typeof p.says === 'string' ? seen(p.says).slice(0, MOST_ONE) : null;
  return {
    told: 'words',
    ...(usual ? { usual } : ownOf(START_DOOR, p.start) ? { start: p.start } : {}),
    ...(says !== null && says !== USUAL[usual]?.says ? { says } : {}),
    ...off,
    ...(typeof p.only === 'string' && BOARD.test(p.only) ? { only: p.only } : {}),
    ...(who ? { who } : {}),
  };
}
export const wordsOf = (p) =>
  typeof p?.says === 'string' ? p.says : ownOf(USUAL, p?.usual) ? USUAL[p.usual].says : '';
export const titleOfTold = (p) =>
  (p?.told === 'words' &&
    ((ownOf(USUAL, p.usual) && USUAL[p.usual].name) || (ownOf(START_DOOR, p.start) && START_DOOR[p.start].name))) ||
  PARTS[p?.told];

/** The reader of a board's agent, or with 'door' the one of every connected AI: the highest one, if there are several. */
export const highest = (a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1);
export const readerOf = (layout, told = 'board') =>
  layout.panes.filter((p) => p.app === 'told' && p.told === told).sort(highest)[0];
/** The instructions plugged into a reader and on, from the top down. */
export function pluggedInto(layout, to) {
  if (!to || to.off) return [];
  const from = new Set(layout.cables.filter((c) => c.to === to.id && c.in === 'words').map((c) => c.from));
  return layout.panes.filter((p) => p.app === 'told' && p.told === 'words' && from.has(p.id) && !p.off).sort(highest);
}
/** As they're sent: [{ card, name, do }]. One without words isn't. */
export const asParts = (panes) =>
  panes
    .map((p) => ({ card: p.id, name: cleanName(seen(p.name || '')) || titleOfTold(p), do: seen(wordsOf(p)).trim() }))
    .filter((p) => p.do);
/** The instructions that go to the agent of this board, from the top down: [{ card, name, do }]. board: its id, or '' for only those that count everywhere. */
export const partsOf = (layout, board = '') =>
  asParts(pluggedInto(layout, readerOf(layout)).filter((p) => !p.only || p.only === board));
export const usualParts = () => Object.values(USUAL).map((u) => ({ name: u.name, do: u.says }));
/** As the agent gets it. JSON, so that no text can end its own part. */
export const textOf = (parts) => JSON.stringify(parts.map((p) => ({ name: p.name, do: p.do })));
/** How many characters the longest of these texts has, over all the boards that have instructions of their own. */
export const longest = (layout) =>
  Math.max(
    ...['', ...new Set(layout.panes.filter((p) => p.app === 'told' && p.only).map((p) => p.only))].map(
      (b) => textOf(partsOf(layout, b)).length,
    ),
  );
export const fits = (layout) =>
  longest(layout) <= MOST_ALL && layout.panes.filter((p) => p.app === 'told').length <= MOST_CARDS;

/** The cards and cords to start with, under what's on the board already. Only those that are missing. */
export function withTold(layout) {
  const y = Math.max(0, ...layout.panes.map((p) => p.y + (p.h || 0) + 144)),
    has = (id) => layout.panes.some((p) => p.id === id),
    at = (id, more, x, dy, w, h) => ({ id, app: 'told', ...more, x, y: y + dy, w, h });
  const panes = [
    ...Object.keys(USUAL).map((usual, i) => at(`t-${usual}`, { told: 'words', usual }, 0, i * 408, 384, 336)),
    at('t-board', { told: 'board' }, 552, 0, 432, 600),
    at('t-rules', { told: 'rules' }, 552, 672, 432, 360),
  ].filter((p) => !has(p.id));
  return {
    ...layout,
    panes: [...layout.panes, ...panes],
    cables: [
      ...layout.cables,
      ...panes.filter((p) => p.told === 'words').map((p) => ({ from: p.id, out: 'told', to: 't-board', in: 'words' })),
    ],
  };
}
/** With one more, empty, under everything in the column of the instructions and plugged into that reader. Null when there are too many. */
export function withOne(layout, id, told = 'board') {
  const all = layout.panes.filter((p) => p.app === 'told'),
    to = readerOf(layout, told);
  if (all.length >= MOST_CARDS || !to) return null;
  const low = pluggedInto(layout, { ...to, off: undefined }).at(-1),
    x = low ? low.x : to.x - 552,
    under = layout.panes.filter((p) => p.x < x + 384 && p.x + (p.w || 0) > x && p.y + (p.h || 0) > (low ?? to).y),
    y = low || under.length ? Math.max(...under.map((p) => p.y + (p.h || 336) + 72)) : to.y;
  return {
    ...layout,
    panes: [...layout.panes, { id, app: 'told', told: 'words', x, y, w: 384, h: 336 }],
    cables: [...layout.cables, { from: id, out: 'told', to: to.id, in: 'words' }],
  };
}
/** What these cards say, and their cords, for a page from before there were any, which takes them out as it saves. */
export function keepTold(sent, stored, sameCord) {
  const had = new Map((stored?.panes || []).filter((p) => p.app === 'told').map((p) => [p.id, toldOf(p)]));
  if (!had.size || !Array.isArray(sent.panes)) return sent;
  const there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => (had.has(p?.id) ? { ...p, ...had.get(p.id) } : p)),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => had.has(c.from) && there.has(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
