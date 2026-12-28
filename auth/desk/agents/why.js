// Why a card hasn't run: what a run goes through, in order, and how far this one can get. Only the rules, worked out from what the server
// knows (check in src/agents/ai-state.js), so tests can run them. The desk draws them (wrong.js), and an agent reads the same (card_check).
//
// The words are Hetu's own, and hold no prompt, answer or key. Names of computers and models are in them, and the card's own problem is only
// in `problem`, apart from the rest: an AI company or a program may have written it.
import { WAITS } from '../cords/patch.js';
import { lackOf } from '../boards/due.js';

/** The kinds of card that ask an AI, by a key or a computer. The others are only told by their start and their last run. */
export const ASKS = new Set(['ai', 'paint', 'route']);
/** What a card says when nothing went wrong with it: someone stopped it, or it waits for Start, or another card is to blame. */
const NOT_ITS_OWN = [/^Stopped\b/, /^Taken out of the line\b/, /^Didn’t run: /];
/** The kinds of cause a company's refusal has (`fix`, from the answer in ./minds.js), and what to do about each. at: what helps with it is there. */
export const FIXES = {
  key: { todo: 'Its key wasn’t accepted. Check it in Settings, under API keys.', at: 'keys' },
  billing: {
    todo: 'The account the key belongs to has no credit, or no billing set up. That’s done on the company’s own site.',
    at: 'keys',
  },
  model: { todo: 'This model isn’t there, or the key may not use it. Choose another on the card.' },
  pictures: { todo: 'It didn’t take the pictures that came in. Unplug one, or choose another AI on the card.' },
  size: { todo: 'More was sent than it takes. Shorten the text, or unplug something.' },
  declined: { todo: 'The company won’t make this one. Change the words or the pictures, then run it again.' },
  busy: { todo: 'It had too much to do. Run it again in a minute.' },
};
/** A failure is news for a day. After that only the card itself says it. */
const NEWS = 24 * 3600_000;
export const isFault = (problem) => !!problem && problem !== WAITS && !NOT_ITS_OWN.some((x) => x.test(problem));

/**
 * f: { app, wait: Start wasn't pressed, asked: it has a prompt of its own, fed: something is plugged into it, asks: it asks an AI,
 *   runs: { left, most }, who: { client, lent, name, ready, why, gone }, lack: { on, app } from clients.js, on: the computer's name,
 *   cant: what its AI can't take of what's plugged in, where that stops it (src/agents/ai-takes.js), or '',
 *   line: { on, ahead, began, usual } where it is on a computer, state, held, behind: an earlier run of its chain is held, since: when it began to wait, problem, fix: one of FIXES or '', endedAt }.
 * Answers { can, stopped: the id of the step where it stops or null, steps: [{ id, is, say, todo?, since?, at? }] }.
 * is: 'ok', 'no' (what's to be fixed), 'now' (under way, or waiting for its turn) or 'later' (not known, or not reached yet).
 */
export function stepsOf(f) {
  const steps = [],
    put = (id, is, say, more = {}) => steps.push({ id, is, say, ...more }),
    image = f.app === 'paint';
  if (f.wait)
    put('start', 'no', 'Start wasn’t pressed', {
      todo: 'An agent set this up, so nothing runs before you press Start on the board.',
    });
  if (f.asks) {
    if (f.app === 'route' && !f.asked)
      put('ask', 'no', 'It has nothing to choose from', { todo: 'Write its lines, or a question.' });
    else if (f.asked || f.fed)
      put(
        'ask',
        'ok',
        f.app === 'route'
          ? 'It knows what to choose from'
          : f.asked
            ? 'It has a prompt'
            : 'Its text comes in by a cord',
      );
    else
      put('ask', 'no', 'It has nothing to go on', {
        todo: image ? 'Write what to show, or plug in some text.' : 'Write what it should do.',
      });
    if (f.runs.left > 0) put('runs', 'ok', `${f.runs.left} of ${f.runs.most} AI runs left today`);
    else
      put('runs', 'no', 'Today’s AI runs are used up', {
        todo: 'Allow more with the gold button in the bar, or wait: they come back over 24 hours.',
      });
    const w = f.who;
    if (w.gone)
      put(
        'who',
        'no',
        w.client ? 'Its model isn’t shared by your computer any more' : 'Its AI isn’t in Settings any more',
        { todo: 'Choose another on the card.' },
      );
    else if (!w.client) {
      if (w.lent) put('key', 'ok', `${w.name} is lent to you`);
      else if (w.ready && !w.why) put('key', 'ok', `${w.name} has a key`);
      else
        put('key', 'no', w.why ? `It may not use the key for ${w.name}` : `${w.name} has no key`, {
          todo: w.why || 'Add one in Settings, under API keys.',
        });
    } else if (f.lack) {
      const { on, app, needs } = f.lack,
        { short, long } = lackOf({ waitsFor: on, waitsApp: app, waitsNeeds: needs }, image ? 'image' : 'text'),
        waits = f.state === 'waiting' ? long : long.replace(/ This card then starts.*$/, '');
      if (app) put('computer', 'ok', `${on} is connected`);
      put(app ? 'app' : 'computer', 'no', short, { todo: waits });
      if (!app)
        put('app', 'later', 'Its app is ready', { todo: 'That can’t be seen until the computer is connected.' });
    } else {
      put('computer', 'ok', f.on ? `${f.on} is connected` : 'One of your computers is connected');
      put('app', 'ok', `${w.name} is ready`);
    }
    if (f.cant) put('takes', 'no', f.cant, { todo: 'Choose another AI on the card, or unplug that.' });
  }
  const stops = steps.find((s) => s.is === 'no'),
    l = f.line;
  if (f.held) put('run', 'now', 'It waits for your yes');
  else if (f.behind)
    put('run', 'now', 'An earlier run waits for your yes', {
      todo: 'Say yes or no on the card that asks. This one starts by itself after that.',
    });
  else if (l && l.began === null)
    put('run', 'now', `In line on ${l.on}`, {
      todo: l.ahead === 1 ? 'One is ahead of it.' : `${l.ahead} are ahead of it.`,
    });
  else if (f.state === 'running')
    put('run', 'now', 'It’s at work', {
      ...(l?.began || f.since ? { since: l?.began || f.since } : {}),
      ...(l?.usual ? { usual: l.usual } : {}),
    });
  else if (f.state === 'waiting')
    put('run', stops ? 'later' : 'now', stops ? 'It starts by itself after that' : 'It waits for its turn', {
      ...(f.since ? { since: f.since } : {}),
    });
  else if (isFault(f.problem))
    put('run', 'no', 'Its last run didn’t finish', {
      ...(f.endedAt ? { at: f.endedAt } : {}),
      ...(!stops && f.asks
        ? {
            todo:
              FIXES[f.fix]?.todo ||
              'Hetu sees nothing in its way now. Run it again. If the same comes back, try another AI on the card.',
          }
        : {}),
    });
  else if (f.endedAt) put('run', 'ok', 'Its last run finished', { at: f.endedAt });
  else put('run', 'later', 'It hasn’t run yet');
  return { can: !stops, stopped: steps.find((s) => s.is === 'no')?.id || null, steps };
}

/** Whether its last run failed, of its own accord, in the last day. */
export const failedNow = (c, now = Date.now()) =>
  c.state === 'idle' && isFault(c.problem) && !!c.at && now - c.at < NEWS;

/**
 * What there is to fix on a board, each cause once, with the cards it holds up. cards: [{ id, state, waitsFor, waitsApp, problem, since,
 * at, fix, image }], faults: [{ id, problem, made, version }] of custom cards. changes: [{ id, from, name, says, version, d }], cords that bring them something else than before
 * (noticesOf in ../custom/made-fits.js). tests: [{ id, made, version, of, failed: [{ say }] }], the kept tests that the version in use fails. Answers [{ key, kind, say, todo, cards: [ids], its, waits, since, at }], what waits first. kind: 'wait', 'run', 'code', 'test' or 'data'. its: what each
 * card said, as it came in here. at: 'keys' when Settings has what helps.
 */
export function causesOf(cards, faults = [], now = Date.now(), changes = [], tests = []) {
  const found = new Map();
  const add = (key, x, cause) => {
    const { id } = x,
      had = found.get(key);
    if (!had) return void found.set(key, { key, kind: key.split(' ')[0], cards: [id], its: [x], ...cause });
    had.its.push(x);
    if (!had.cards.includes(id)) had.cards.push(id);
    if (cause.since && (!had.since || cause.since < had.since)) had.since = cause.since;
  };
  for (const c of cards) {
    const lack = c.state === 'waiting' ? lackOf(c, c.image ? 'image' : 'text') : null;
    if (lack)
      add(`wait ${c.waitsFor} ${c.waitsApp || ''} ${c.waitsNeeds || ''}`, c, {
        say: lack.short,
        todo: lack.long,
        waits: true,
        since: c.since || null,
      });
    else if (failedNow(c, now))
      add(`run ${c.problem}`, c, {
        say: c.problem,
        todo: '',
        waits: false,
        since: c.at || null,
        ...(FIXES[c.fix]?.at ? { at: FIXES[c.fix].at } : {}),
      });
  }
  for (const f of faults)
    add(`code ${f.made || f.id} ${f.problem}`, f, {
      say: 'Its code has a problem',
      todo: f.problem,
      waits: false,
      since: null,
    });
  for (const x of changes)
    add(`data ${x.from} ${x.version} ${x.says}`, x, {
      say: `${x.name} changed what it gives`,
      todo: `${x.says}${x.version ? ` It came with version ${x.version}.` : ''}`,
      waits: false,
      since: null,
    });
  for (const t of tests)
    add(`test ${t.made} ${t.version}`, t, {
      say: `It fails ${t.failed.length} of ${t.of} ${t.of === 1 ? 'test' : 'tests'}`,
      todo: t.failed
        .slice(0, 2)
        .map((f) => f.say)
        .join(' '),
      waits: false,
      since: null,
    });
  return [...found.values()].sort((a, b) => b.waits - a.waits);
}
