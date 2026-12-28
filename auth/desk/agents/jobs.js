// The cards that run on a board, as the bar at its top right lists them (doing-bar.js): AI cards, pictures, clips, renders, chains, loops, and what waits in line or for
// a yes. Only what has an end is a row. What stays on until someone turns it off (a timer, a webcam) is named in one line, and never brings the bar up by itself.
//
// It asks nothing of the server: it goes by what the cards say of themselves (../boards/busy.js), what's known of each step (ai.js), why one waits (../boards/due.js) and
// the lines of their computers (work.js). Cards that aren't steps or clips but would change after one that runs aren't in it.
import { STEPS } from '../cords/patch.js';
import { clock, roughly } from './work.js';

const SOON = 700, // what's over sooner than this isn't worth a bar that comes and goes
  LINGER = 5000; // what's done stands there this long
const QUIET = /^(?:Stopped\b|Taken out of the line\b|Didn’t run: )/;

/** Which computer does a card's work, as { on, began, usual }, or null. */
function computerOf(computers, card) {
  for (const c of computers || [])
    for (const x of c.line || []) if (x.card === card && x.began !== null) return { ...x, on: c.name };
  return null;
}

/** It remembers what ran a moment ago, so that a chain shows what's behind it, and what's over can be seen to be. */
export function makeJobs() {
  let at = '',
    seen = new Map(), // a card → { first, from: when it was first at work, ended, went }
    groups = new Map(); // a chain → the cards of it that ran or waited since it began

  /**
   * w: { board, layout, chains (../boards/order.js), works, stays, due, said (ai.doing()), nameOf(id), by(pane): the AI that does its work }.
   * computers: theirs, as the server tells of them. now: the server's time.
   * Answers { all: parts for the bar, as agentsOn() in doing-bar.js gives them, with stop: the cards a press on Stop is for, stays: [names], next: ms until it's different by itself }.
   */
  return function jobsOn(w, computers, now) {
    if (at !== w.board) {
      at = w.board;
      seen = new Map();
      groups = new Map();
    }
    const panes = new Map(w.layout.panes.map((p) => [p.id, p])),
      live = new Map(),
      ends = [];
    const put = (id, x) => panes.has(id) && !live.has(id) && live.set(id, x);
    for (const id of w.works) {
      const s = w.said.get(id) || {},
        pc = computerOf(computers, id),
        p = panes.get(id),
        by = pc ? pc.on : s.began ? w.by(p) : '';
      if (s.asking) continue;
      put(id, {
        state: 'doing',
        began: pc?.began || s.began || 0,
        about: [by, pc?.usual && `usually ${roughly(pc.usual)}`].filter(Boolean).join(' · '),
        loop: s.loop,
      });
    }
    for (const [id, s] of w.said) if (s.asking) put(id, { state: 'ask', note: 'Waits for your yes' });
    for (const [id, d] of w.due)
      if (d.is !== 'failed' && (STEPS.has(panes.get(id)?.app) || panes.get(id)?.app === 'shot'))
        put(id, { state: 'todo', note: d.is === 'next' ? '' : d.says, stuck: d.is === 'stuck' });

    for (const [id, x] of live) {
      let had = seen.get(id);
      if (!had || had.ended)
        seen.set(id, (had = { first: had && now - had.ended < LINGER ? had.first : now, from: 0, ended: 0, went: '' }));
      if (x.state === 'doing') had.from ||= now;
    }
    for (const [id, x] of seen)
      if (!panes.has(id)) seen.delete(id);
      else if (!live.has(id) && !x.ended) {
        const s = w.said.get(id);
        x.ended = now;
        x.went = !s?.problem ? 'done' : QUIET.test(s.problem) ? 'stopped' : 'bad';
      }

    // The chains that are under way: more than one of their cards ran or waits.
    const taken = new Set(),
      all = [];
    for (const c of w.chains) {
      const key = c.cards.map((x) => x.id).join(' '),
        going = c.cards.filter((x) => live.has(x.id) && !taken.has(x.id)).map((x) => x.id),
        had = groups.get(key) || new Set();
      for (const id of going) had.add(id);
      const last = Math.max(0, ...[...had].map((id) => seen.get(id)?.ended || 0));
      if (!going.length && now - last > LINGER) {
        groups.delete(key);
        continue;
      }
      groups.set(key, had);
      const ids = c.cards.map((x) => x.id).filter((id) => had.has(id) && seen.has(id) && !taken.has(id));
      if (ids.length < 2) continue;
      if (!going.length) ends.push(last + LINGER);
      for (const id of ids) taken.add(id);
      const loop = ids.map((id) => live.get(id)?.loop && { id, ...live.get(id).loop }).find(Boolean);
      all.push(
        part(
          `chain ${key}`,
          loop ? w.nameOf(loop.id) : `Chain${c.letter ? ` ${c.letter}` : ''}`,
          ids,
          going,
          loop,
          c.by[0],
        ),
      );
    }
    const alone = [...seen].filter(([id, x]) => {
      if (taken.has(id)) return false;
      if (!x.ended) return true;
      if (now - x.ended <= LINGER) ends.push(x.ended + LINGER);
      return now - x.ended <= LINGER;
    });
    if (alone.length) {
      const ids = alone.map(([id]) => id);
      all.push(
        part(
          'cards',
          '',
          ids,
          ids.filter((id) => live.has(id)),
          null,
          '',
        ),
      );
    }
    for (const [id, x] of seen) if (x.ended && now - x.ended > LINGER && !taken.has(id)) seen.delete(id);

    function part(key, name, ids, going, loop, from) {
      const tasks = ids.map((id) => {
        const x = live.get(id),
          was = seen.get(id),
          sure = !x && was.went;
        return {
          key: id,
          card: id,
          text: w.nameOf(id),
          state: x ? x.state : 'done',
          about: x?.about || '',
          note: x
            ? x.state === 'doing'
              ? clock(now - (x.began || was.from))
              : x.note
            : sure === 'bad'
              ? 'didn’t finish'
              : sure === 'stopped'
                ? 'stopped'
                : '',
          bad: sure === 'bad' || !!x?.stuck,
          stop: key === 'cards' && going.includes(id) && STOPS(panes.get(id)),
        };
      });
      const done = tasks.filter((t) => t.state === 'done').length,
        state = tasks.some((t) => t.state === 'ask')
          ? 'ask'
          : tasks.some((t) => t.state === 'doing')
            ? 'on'
            : going.length
              ? 'quiet'
              : 'done';
      return {
        key,
        name: name || `${ids.length} ${ids.length === 1 ? 'card' : 'cards'}`,
        kind: loop ? 'loop' : key === 'cards' ? 'card' : 'chain',
        job: true,
        state,
        says:
          state === 'done'
            ? 'Done'
            : loop
              ? `Round ${loop.round} of ${loop.of}`
              : key === 'cards'
                ? ''
                : `${done} of ${ids.length}`,
        own: false,
        about: from && panes.has(from) ? `from ${w.nameOf(from)}` : '',
        card: from,
        tasks,
        stop: key !== 'cards' && going.length ? going : null,
      };
    }

    // One that has only just begun may be over at once.
    const shown = all.filter((a) => {
      const first = Math.min(...a.tasks.map((t) => seen.get(t.card).first));
      if (now - first >= SOON) return true;
      ends.push(first + SOON);
      return false;
    });
    if (shown.some((a) => a.tasks.some((t) => t.state === 'doing'))) ends.push(now + 1000);
    return {
      all: shown,
      stays: w.stays.map(w.nameOf),
      next: Math.max(50, Math.min(Infinity, ...ends) - now),
    };
  };
}
/** Whether Stop (/desk/api/ai/stop) reaches it. Others are stopped on their card. */
const STOPS = (p) => STEPS.has(p.app) || p.app === 'shot';
