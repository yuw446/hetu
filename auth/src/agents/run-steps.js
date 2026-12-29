// What a run in a card's Work chat did so far, step by step, as the open chat shows it while Claude Code works (desk/agents/talk-steps.js): what it wrote
// between its tools, each tool with how it went, and how long it was thinking. agent.js says what happens; this keeps the list and tells the pages that watch.
//
// It's for the owner's eyes only. No AI reads any of it, and none of it goes in the trail. Once the run is over a shorter copy stays with the answer.
//
// A step: { do, at, ms, live, bad, note, more }, with at and ms in milliseconds.
//   do: 'say' (more holds the words), 'think', or for a tool 'read', 'near' (another card: card), 'docs', 'code' (Hetu's own), 'all' (the board), 'far' (another board: card, the id of its chat), 'slow' (when it ran slow), 'web' (a website), 'goes' (Hetu sent it on, since it wasn't done), 'sum' (Claude Code sums the earlier messages up: from and to, in tokens, once it did), 'board' (changes to it), 'values', 'files', 'test', 'suggest', 'plan', 'note' (for the next agent), 'offer' (of the next step), 'words' (a note's), 'prompt', 'picture' (the last one a card made: card), 'lacks' (passed on to Hetu's feedback), 'move' (card)
//   live: it's under way. bad: it didn't work, and why: the reason, if there is one. note: a few words beside it. more: behind a press, what it sent and what came of it.
import { chatOf } from '../../desk/agents/board-talk.js';

const SOON = 100, // changes go out together, this often at most
  LATE = 300, // an answer to a tool takes the model longer than this
  PAUSE = 3000, // shorter than this isn't worth a line as thinking
  MOST = 80,
  SAY = 4000,
  MORE = 1500,
  WHY = 300,
  KEPT = 8000, // characters of one run that stay
  WATCHERS = 12;

const cut = (v, most) => {
  const s = String(v ?? '').replace(/\u0000/g, '');
  return s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s;
};
const marked = (sign, v) =>
  cut(v, 400)
    .split('\n')
    .map((l) => `${sign} ${l}`)
    .join('\n');

/** Which step a call of a tool is, with what it was asked. */
export function stepOf(name, a, own) {
  if (name === 'card_read') {
    if (a.docs !== undefined) return { do: 'docs' };
    if (a.hetu_code !== undefined) {
      const { file, find } = a.hetu_code ?? {};
      return {
        do: 'code',
        note: cut(
          typeof file === 'string' ? file.split('/').slice(-2).join('/') : typeof find === 'string' ? `“${find}”` : '',
          80,
        ),
      };
    }
    const near = typeof a.card === 'string' && a.card !== own ? { card: a.card.slice(0, 64) } : {};
    if (a.saved === true)
      return {
        do: 'older',
        note: Number.isInteger(a.version) ? `version ${a.version}` : a.ask === true ? 'asks first' : 'the list',
      };
    if (a.slow === true) return { do: 'slow' };
    if (a.picture === true) return { do: 'picture', ...near };
    if (typeof a.website === 'string') return { do: 'web', note: cut(a.website, 40) };
    if (typeof a.elsewhere === 'string') return { do: 'far', card: chatOf(a.elsewhere.slice(0, 64)) };
    if (a.board === true) return { do: 'all' };
    if (a.values === true) return { do: 'values', ...near };
    if (near.card) return { do: 'near', ...near };
    if (a.files === true) return { do: 'files' };
    return Number.isSafeInteger(a.version) ? { do: 'read', note: `version ${a.version}` } : { do: 'read' };
  }
  if (name === 'card_suggest' && a.move_to !== undefined)
    return { do: 'move', card: String(a.move_to).slice(0, 64), more: cut(a.found, MORE) };
  if (name === 'card_suggest' && a.note !== undefined) return { do: 'note' };
  if (name === 'card_suggest' && a.offer !== undefined) return { do: 'offer' };
  if (name === 'card_suggest' && a.lacks !== undefined) return { do: 'lacks', more: cut(a.lacks?.missing, MORE) };
  if (name === 'card_suggest' && a.edit_note !== undefined)
    return { do: 'words', more: cut([a.why, JSON.stringify(a.edit_note, null, 1)].filter(Boolean).join('\n\n'), MORE) };
  if (name === 'card_suggest' && a.edit_prompt !== undefined)
    return {
      do: 'prompt',
      more: cut([a.why, JSON.stringify(a.edit_prompt, null, 1)].filter(Boolean).join('\n\n'), MORE),
    };
  if (name === 'card_suggest' && (a.board !== undefined || a.settings !== undefined))
    return {
      do: 'board',
      more: cut(
        [a.why, JSON.stringify(a.board, null, 1), JSON.stringify(a.settings, null, 1)]
          .filter((x) => typeof x === 'string')
          .join('\n\n'),
        MORE,
      ),
    };
  if (name === 'card_suggest' && a.plan !== undefined) return { do: 'plan', more: cut(a.plan, MORE) };
  const edits = Array.isArray(a.edits)
    ? a.edits.slice(0, 6).map((e) => `${marked('−', e?.old)}\n${marked('+', e?.new)}`)
    : [];
  return {
    do: name === 'card_test' ? 'test' : 'suggest',
    more: cut(
      [
        typeof a.changes === 'string' && a.changes,
        ...edits,
        edits.length < (a.edits?.length ?? 0) && `and ${a.edits.length - edits.length} more edits`,
        typeof a.code === 'string' && `The whole code, ${a.code.length.toLocaleString('en-US')} characters`,
        Array.isArray(a.steps) && a.steps.length && a.steps.map((s) => JSON.stringify(s)).join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n'),
      MORE,
    ),
  };
}
/** What came of it: { bad, note, why, more }, or { waits } for a test that goes on with the next call. refused: Hetu said no. A card's own problem comes with a reading that worked. */
function wentHow(step, out, refused) {
  if (refused || (out.problem && ['test', 'suggest'].includes(step.do)))
    return { bad: true, note: '', why: cut(out.problem, WHY) };
  if (step.do === 'docs' && out.title) return { note: out.title };
  if (step.do === 'read' && out.lines) return { note: `${step.note ? `${step.note}, ` : ''}lines ${out.lines}` };
  if (step.do !== 'test') return {};
  if (out.state === 'waiting') return { waits: true };
  if (out.state === 'not_tested') return { bad: true, note: 'not run', more: out.next };
  const no = [
    out.card?.stopped && 'It was stopped.',
    ...(out.card?.steps ?? []).flatMap((s) => s.problems ?? []),
  ].filter(Boolean);
  return out.went === 'with problems'
    ? { bad: true, note: 'had a problem', more: no.map(String).join('\n') }
    : { note: 'worked' };
}

/** moved(r): a step began or ended, for whoever shows only those (doing.js). */
export function makeRunSteps({ now = Date.now, soon = SOON, moved = () => {} } = {}) {
  const watchers = new Set(); // { email, card, tell }
  const seen = (r) => [...watchers].filter((w) => w.email === r.email && w.card === r.card);
  const told = (r, from) => ({
    doing: r.doing,
    quiet: r.doing === 'start' ? now() - r.at : now() - r.last, // how long nothing came, so the page can say it's thinking and for how long
    from,
    steps: r.steps.slice(from),
  });
  function changed(r, from) {
    r.from = Math.min(r.from ?? Infinity, from);
    if (r.telling || !seen(r).length) return;
    r.telling = setTimeout(() => {
      const at = r.from;
      r.telling = null;
      r.from = undefined;
      for (const w of seen(r)) w.tell(told(r, at));
    }, soon);
    r.telling.unref?.();
  }
  /** Something new begins: a pause before it was thinking. Answers the step in the list, or null when that's full. */
  function push(r, step) {
    const t = now(),
      from = r.steps.length;
    if (t - r.last >= PAUSE && from < MOST) r.steps.push({ do: 'think', at: r.last, ms: t - r.last });
    const kept = r.steps.length < MOST ? { at: t, ...step } : null;
    if (kept) r.steps.push(kept);
    r.last = t;
    changed(r, from);
    return kept;
  }
  /** Claude Code is up and thinking, or a new run begins on this card. One that goes on from another (agent-done.js) has the steps of that one before its own. */
  function begin(r) {
    r.steps = r.before?.card === r.card ? [...r.before.steps] : [];
    r.last = now();
    changed(r, 0);
  }
  /**
   * Words as they're written. anew: a new message begins. The computer sends words in small batches, and Claude Code calls its tools straight away, so the
   * end of a sentence, or all of a short one, can come after the call that follows it. It goes where it was written: a sentence is never cut by a step.
   */
  function say(r, text, anew) {
    const words = String(text).replace(/\u0000/g, ''),
      at = r.steps.findLastIndex((s) => s.do === 'say');
    if (anew || at < 0 || r.lost) {
      if (anew) r.lost = false;
      if (r.lost || !words.trim()) return;
      const said = { do: 'say', more: cut(words.trimStart(), SAY) },
        before = overtook(r);
      if (before < r.steps.length && r.steps.length < MOST) {
        r.steps.splice(before, 0, { at: r.steps[before].at, ...said });
        changed(r, before);
      } else r.lost = push(r, said) === null;
      return;
    }
    const had = r.steps[at];
    if (had.more.length < SAY) had.more = cut(had.more + words, SAY);
    if (at === r.steps.length - 1) r.last = now();
    changed(r, at);
  }
  /** Where a message goes that comes now: before the tools that are under way or only just ended, since no answer to those can be here yet. */
  function overtook(r) {
    let i = r.steps.length;
    while (i && !['say', 'think', 'sum'].includes(r.steps[i - 1].do)) {
      const s = r.steps[i - 1];
      if (!s.live && now() - s.at - (s.ms ?? 0) > LATE) break;
      i--;
    }
    return i;
  }
  /** A tool is called. Answers what to call with what it gave. */
  function use(r, name, a) {
    const before = name === 'card_test' && a.test !== undefined ? r.steps.findLast((s) => s.do === 'test') : null;
    const step = before ?? { ...stepOf(name, a, r.card), at: now(), live: true };
    const mine = before ?? push(r, step) ?? step,
      list = r.steps;
    mine.live = true;
    moved(r);
    return (out, refused = false) => {
      const { waits, more, ...went } = wentHow(mine, out, refused);
      r.last = now();
      if (!waits) {
        delete mine.live;
        Object.assign(mine, went, { ms: now() - mine.at });
        if (more) mine.more = cut([more, mine.more].filter(Boolean).join('\n\n'), MORE);
      }
      if (r.steps === list && list.includes(mine)) changed(r, list.indexOf(mine));
      moved(r);
    };
  }
  /** Claude Code sums the conversation up (agent-sums.js), or did. how: 'begins', 'done' or 'failed'. It has a place in a full list too, since the chat goes by it. */
  function sum(r, { how, from, to }) {
    const t = now(),
      at = r.steps.findLastIndex((s) => s.do === 'sum' && s.live),
      s = at < 0 ? { do: 'sum', at: t, live: true } : r.steps[at];
    if (at < 0) r.steps.push(s);
    if (how !== 'begins') {
      delete s.live;
      Object.assign(s, { ms: t - s.at }, how === 'done' ? { from, to } : { bad: true });
    }
    r.last = t;
    changed(r, at < 0 ? r.steps.length - 1 : at);
    moved(r);
  }
  /** What stays of a run, as text: without its answer, and with the longest parts of the earliest steps left out when it's much. '' when there's nothing to tell. */
  function kept(r, answer = '') {
    const all = r.steps.map(({ live, ...s }) => ({
        ...s,
        ...(live && s.ms === undefined ? { ms: now() - s.at } : {}),
        ...(live && s.do === 'sum' ? { bad: true } : {}), // the run ended before it was done
      })),
      last = all.findLastIndex((s) => s.do === 'say');
    if (answer && last >= 0 && all[last].more.trim().slice(0, 1000) === answer.slice(0, 1000)) all.splice(last, 1);
    if (!all.some((s) => s.do !== 'think')) return '';
    let size = JSON.stringify(all).length;
    for (const s of all) {
      if (size <= KEPT) break;
      if (!s.more) continue;
      size -= s.more.length;
      s.more = cut(s.more, 120);
      size += s.more.length;
    }
    return JSON.stringify(all);
  }
  /** The run isn't on this card any more: it ended, or went on to another. */
  function over(r) {
    clearTimeout(r.telling);
    r.telling = null;
    for (const w of seen(r)) {
      watchers.delete(w);
      w.tell({ over: true });
    }
  }
  /** An open chat follows the run on its card. tell gets all of it first, and then what changed: { from, steps, doing, quiet }, and { over } at the end. Answers what ends it, or null when too many watch. */
  function watch(r, tell) {
    if ([...watchers].filter((w) => w.email === r.email).length >= WATCHERS) return null;
    const w = { email: r.email, card: r.card, tell };
    watchers.add(w);
    tell(told(r, 0));
    return () => watchers.delete(w);
  }
  /** The same for the run on a card, of those there are. Null when there's none. */
  function follow(runs, card, tell) {
    const r = runs.find((x) => x.card === card && !x.over);
    return r ? watch(r, tell) : null;
  }
  return { begin, say, use, sum, kept, over, watch, follow };
}
