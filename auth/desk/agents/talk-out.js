// Messages on their way to the server. A message stands in the chat as soon as it's sent, and the field is free for the next one. It leaves from here, also
// once the chat is closed. One that couldn't be sent stays in the chat with why, until it's sent again, put back in the field or taken off.
//
// Each has a key, which the server keeps with it (src/agents/sent-once.js), so sending one again never makes two of it. What isn't sent waits in this tab,
// also through a reload. After that it's never sent by itself: Claude Code would begin to work on it unasked.
//
// While the server is slow or away for a moment it's sent again by itself, under the same key, and the chat says that it's still on its way. Only when that
// doesn't help either does it stand there as not sent.
import { yourWords } from './talk-links.js';

const LATE = 'Hetu didn’t answer. It’s safe to try again.',
  LEFT = 'The page closed before it was sent.',
  STILL = 'Still sending, Hetu is slow',
  WAIT = 30_000,
  SLOW = 5000, // on its way for this long, the chat says so
  BETWEEN = [1000, 2000, 4000], // before each further try
  AWAY = [502, 503, 504]; // the server is restarting, or didn't answer whoever stands in front of it

const newKey = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * send(body, on): puts it on the server and answers what's wrong, or ''. on: { signal, told(status) }. saved(): once the board is, answers what's wrong, or ''.
 * look(): ask the server how the chats stand, which tells got() what it has.
 * keep: { get(), set(text) }, where they wait in this tab. changed(card): draw that chat again. now: the clock.
 * wait, slow, rests: as above, in ms. online(): whether this device has a network.
 * A message: { key, card, words: as it's sent, files: [{ id, name, href, shown }], also: what goes with it from a board (board-panel.js), text, links: as they
 * were in the field, at, state: 'going' or 'failed', slow: it takes long, why, moved: something it goes with isn't as it was, so the same can't be sent again }.
 */
export function makeOutbox({
  send,
  look,
  saved,
  keep,
  changed,
  now = Date.now,
  wait = WAIT,
  slow = SLOW,
  rests = BETWEEN,
  online = () => globalThis.navigator?.onLine !== false,
}) {
  let all = [];
  const busy = new Set(), // cards a message of which is under way: they go one by one, in order
    came = new Map(); // key → since when it stands in a chat, so that it fades in once
  try {
    const was = JSON.parse(keep.get() || '[]');
    if (Array.isArray(was)) all = was.map((m) => (m.state === 'going' ? { ...m, state: 'failed', why: LEFT } : m));
  } catch {}
  const store = () => keep.set(all.length ? JSON.stringify(all) : '');
  const of = (card) => all.filter((m) => m.card === card);

  async function one(m) {
    let status;
    const late = new AbortController(),
      timer = setTimeout(() => late.abort(), wait);
    try {
      const no =
        (await Promise.race([
          saved(),
          new Promise((done) => late.signal.addEventListener('abort', () => done(LATE))),
        ])) ||
        (await send(
          {
            card: m.card,
            words: m.words,
            key: m.key,
            ...(m.files.length ? { files: m.files.map((f) => f.id) } : {}),
            ...m.also,
          },
          { signal: late.signal, told: (s) => (status = s) },
        ));
      const lost = !!no && (status === undefined || AWAY.includes(status));
      if (lost) await look();
      return { no: lost ? LATE : no, moved: status === 409, lost };
    } catch (e) {
      console.error(e);
      return { no: LATE, moved: false, lost: true };
    } finally {
      clearTimeout(timer);
    }
  }
  /** The same, and again when no answer came. It may have arrived all the same: look() tells got(), and then it's gone from here. */
  async function tries(m) {
    const says = setTimeout(() => {
      m.slow = true;
      changed(m.card);
    }, slow);
    try {
      for (let n = 0; ; n++) {
        const came = await one(m);
        if (!came.lost || !all.includes(m) || n >= rests.length || !online()) return came;
        await new Promise((go) => setTimeout(go, rests[n]));
        if (!all.includes(m)) return came;
      }
    } finally {
      clearTimeout(says);
      m.slow = false;
    }
  }
  async function run(card) {
    if (busy.has(card)) return;
    busy.add(card);
    for (let m; (m = all.find((x) => x.card === card && x.state === 'going'));) {
      const { no, moved } = await tries(m);
      // It may have been found on the server meanwhile (got), and is gone from here then.
      if (all.includes(m)) {
        if (no) Object.assign(m, { state: 'failed', why: no, moved });
        else all.splice(all.indexOf(m), 1);
        store();
      }
      changed(card);
    }
    busy.delete(card);
  }
  /** Send it. It stands in the chat from now on. */
  function add(m) {
    const key = newKey();
    came.set(key, now());
    all.push({ files: [], text: m.words, links: [], ...m, key, at: now(), state: 'going', why: '' });
    store();
    run(m.card);
    changed(m.card);
  }
  function again(key) {
    const m = all.find((x) => x.key === key);
    if (m?.state !== 'failed') return;
    // It goes behind the ones before it, and has the time it's sent at.
    all = [...all.filter((x) => x !== m), Object.assign(m, { state: 'going', why: '', at: now() })];
    store();
    run(m.card);
    changed(m.card);
  }
  /** Take one that isn't sent out of here, and answer it. */
  function take(key) {
    const m = all.find((x) => x.key === key && x.state === 'failed');
    if (!m) return null;
    all.splice(all.indexOf(m), 1);
    store();
    changed(m.card);
    return m;
  }
  /** The ones of a card that aren't sent go for good. */
  function clear(card) {
    all = all.filter((m) => m.card !== card || m.state === 'going');
    store();
  }
  /** What the server has, by its keys: that isn't on its way any more. */
  function got(keys) {
    const has = new Set(Object.values(keys || {})),
      left = all.filter((m) => !has.has(m.key));
    if (left.length === all.length) return;
    all = left;
    store();
  }
  return { of, all: () => all, came: (key) => came.get(key) || 0, add, again, take, clear, got };
}

/**
 * Such a message in the chat, laid out as one that was sent (mineSaid in talks.js), so nothing moves when it is.
 * long: as makeLong gives it (talk-long.js). words(text): with its links. files(all): its pictures and files. when(at). wrong(why, ...buttons): a problem in a chat. twice(name, warn, does): a button that
 * asks once more. back(key): put it back in the field.
 */
export function makeOutView({ el, icon }, { out, long, words, files, when, wrong, twice, back }) {
  const press = (name, does, look = 'plain') => el('button', { type: 'button', class: look, onclick: does }, name);
  /** cued: what's under way is said where the answer will come. */
  return (m, cued) => {
    const failed = m.state === 'failed',
      stands = failed ? 'Not sent' : cued ? '' : m.slow ? STILL : 'Sending';
    return el(
      'div',
      { class: `talk-you${failed ? ' talk-unsent' : ''}`, 'data-out': m.key },
      m.files.length ? files(m.files) : null,
      m.words.trim() ? long(m.key, yourWords(el, m.words.trim(), words), m.words) : null,
      el(
        'div',
        { class: 'talk-by' },
        failed
          ? twice('Take this message off', 'Press again to take it off.', async () => (out.take(m.key), ''))
          : null,
        stands ? el('span', { class: 'talk-stands' }, icon(failed ? 'warn' : 'clock'), stands) : null,
        el('time', {}, when(m.at)),
      ),
      failed
        ? wrong(
            m.why,
            press('Put it back', () => back(m.key)),
            m.moved ? null : press('Try again', () => out.again(m.key)),
          )
        : null,
    );
  };
}

const COMES = 200; // ms, as --fade
/** Something new fades in once, though the chat is drawn again meanwhile: at is since when it stands there. */
export function comesIn(node, at, now = Date.now()) {
  const gone = now - at,
    comes = gone < COMES;
  node.classList.toggle('talk-comes', comes);
  node.style.animationDelay = comes ? `-${Math.max(0, gone)}ms` : '';
  return node;
}

/** One that goes back in the field, over what's being written there. had: that, or ''. links: those in it. Answers { text, links }. */
export function joined(m, had, links) {
  const text = [m.text, had].filter(Boolean).join('\n\n'),
    by = text.length - had.length;
  return {
    text,
    links: [...m.links, ...(had ? links.map((l) => ({ ...l, start: l.start + by, end: l.end + by })) : [])],
  };
}

/** How the computer called on stands with a message (src/agents/agent.js), in words. */
export function worksOn(w, on) {
  return {
    on: 'Working on it', // what it does stands in its own block (talk-steps.js)
    soon: 'Starting',
    goes: `${w.goes} goes on with it`,
    retry: 'Trying again',
    line: 'In line',
    turn: 'Waits: another agent is changing this card',
    halted: 'Waits: you stopped everything',
    away: `Waits for ${on}`,
    missing: 'Can’t start yet',
    old: 'Can’t start yet',
    signin: 'Can’t start yet',
    limit: 'Waits: today’s runs are used up',
    stopped: 'Stopped',
    failed: 'No answer',
    left: 'Waiting',
  }[w.how !== 'soon' ? w.how : w.goes ? 'goes' : w.why ? 'retry' : 'soon'];
}
/** The computer's number of answers for today is reached (src/system/agent-day.js). */
export const usedUp = ({ day }) =>
  day?.full
    ? 'Your Claude plan is used up for today'
    : !day
      ? 'Today’s answers are used up'
      : day.most
        ? `${day.used} of ${day.most} answers used today`
        : 'Answers in chats are set to 0 a day';
const raise = ({ day, on }) =>
  day?.full
    ? `${on} leaves the plan alone until midnight. Then the answer comes by itself.`
    : `The answer comes ${day?.most === 0 ? 'once' : 'after midnight, or once'} you raise the number ${day ? `in Hetu’s Settings on ${on}: AI, “In your cards’ chats”` : `in the Hetu app on ${on}`}.`;
/** What stands where the answer will come, before a run begins there: { id: the message it's about, sign, text, more: a line under it, opens: the number can be shown at that computer, on: its name }, or null. workFor(m): how the computer stands with
 *  one. agent: that computer. going: what isn't sent yet. */
export function cueOf(said, workFor, agent, going) {
  const m = said.find((x) => x.state === 'waiting' && ['soon', 'away', 'limit'].includes(workFor(x)?.how));
  if (m) {
    if (workFor(m).how === 'limit')
      return {
        id: m.wish,
        sign: 'clock',
        text: usedUp(agent),
        more: raise(agent),
        opens: !!agent.day?.opens,
        on: agent.on,
      };
    const w = workFor(m),
      starts = w.how === 'soon' && !w.goes && !w.why;
    return {
      id: m.wish,
      sign: w.how === 'away' ? 'clock' : 'spark',
      text: starts ? 'Starting Claude Code' : worksOn(w, agent.on),
    };
  }
  const next = going.find((x) => x.state === 'going');
  return next && ['on', 'away', 'limit'].includes(agent.there)
    ? { id: next.key, sign: 'up', text: next.slow ? STILL : 'Sending' }
    : null;
}
const RESTS = 30_000; // the client opens that window once in this time (client/CONTRACT.md, "Showing the number")
const shownAt = new Map(); // computer → when it was last asked to
/** A cue about that number, with a button that has the computer show its own window with it. It's changed there, never from here. ask(): answers what's wrong, or ''. */
export function shownThere(el, cue, ask, tell) {
  if (!cue?.opens) return cue;
  const button = el('button', { type: 'button', class: 'talk-word' }, 'Show it there');
  const rest = () => {
    const left = (shownAt.get(cue.on) ?? -RESTS) + RESTS - Date.now();
    button.disabled = left > 0;
    if (left > 0) setTimeout(rest, left);
  };
  button.onclick = async () => {
    shownAt.set(cue.on, Date.now());
    rest();
    const no = await ask();
    if (no) {
      shownAt.delete(cue.on);
      rest();
    }
    tell(no || 'Its Settings open there, unless its screen is locked.', !!no);
  };
  rest();
  return { ...cue, more: [cue.more, ' ', button] };
}
