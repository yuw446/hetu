// What Claude Code does in a card's chat. Its texts stand whole, and what it did between two of them is one line that rolls: while it works the line says
// what goes on now, and afterwards how much there was. A press opens the steps. That line stays where it is and as high as it is, so nothing jumps.
// The steps come from the server (src/agents/run-steps.js), which tells what each one is.
import { settle } from '../shared/settle.js';
import { lasted, running } from './chat.js';
import { KINDS } from './step-kinds.js';
import { makeTalkSummed } from './talk-summed.js';

const QUIET = 1200, // after this long without a word or a step it's thinking
  AGAIN = [1000, 3000, 8000, 20_000];

/** The texts and the steps between them, in order: { say, i } and { steps, n }, where n counts the texts before it. A summary has a line of its own: { sum, i }. going: it works on, so there's a line at the end for what it does now. */
export function rolled(steps, going = false) {
  const out = [];
  let n = 0,
    roll = null;
  for (const [i, s] of steps.entries()) {
    if (s.do === 'say' || (s.do === 'sum' && !s.live)) {
      out.push(s.do === 'say' ? { say: s, i } : { sum: s, i });
      n++;
      roll = null;
    } else {
      if (!roll) out.push((roll = { steps: [], n }));
      roll.steps.push(s);
    }
  }
  if (going && !roll) out.push({ steps: [], n });
  return out;
}

/**
 * h: { el, icon, words(text): Markdown as nodes, name(card) }. desk: { api }. head(): the line with its name, for the block while it works.
 * moved(): something was drawn. ended(): the run left this card, so the chat has to be asked for again.
 * Answers { live(work, cue), kept(id, steps), stop() }.
 */
export function makeTalkSteps({ el, icon, words, name }, desk, { card, head, moved, ended }) {
  const views = new Map(); // by the message it's about: { root, open, seen (it was watched) }. The one that was watched becomes the one that stays, so nothing jumps
  const summed = makeTalkSummed({ el, icon });
  let following = null; // { wish, abort, state, tries }

  function viewOf(id) {
    let v = views.get(id);
    if (v) return v;
    v = { root: el('div', { class: 'talk-steps chat-steps' }), seen: false, open: new Set(), draw: () => {} };
    // Lines that stay keep their handlers, so there is one for all of them.
    v.root.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-step]');
      if (!b) return;
      const at = b.dataset.step;
      if (!v.open.delete(at)) v.open.add(at);
      v.draw();
      moved();
    });
    views.set(id, v);
    return v;
  }
  const called = (s) => {
    const [, now, then] = KINDS[s.do] || KINDS.think,
      what = [s.live ? now : then, s.card && name(s.card)].filter(Boolean).join(' ');
    return [what, s.note || (s.bad && 'which didn’t work')].filter(Boolean).join(', ');
  };
  const signOf = (s) => (KINDS[s.do] || KINDS.think)[0];
  /** One step in a line that was opened. at: which one it is. */
  function line(s, at, v) {
    const open = v.open.has(at),
      body = [
        el('span', { class: 'chat-mark' }, icon(signOf(s))),
        el('span', {}, called(s)),
        el('span', { class: 'chat-time' }, s.live || s.ms === undefined ? '' : lasted(s.ms || 1)),
      ];
    return el(
      'li',
      { class: s.live ? 'live' : s.bad ? 'no' : 'done', 'data-key': `${at}${s.more ? 'm' : ''}` },
      s.more
        ? el('button', { type: 'button', 'data-step': at, 'aria-expanded': String(open) }, body)
        : el('div', {}, body),
      s.why ? el('p', { class: 'chat-why' }, s.why) : null,
      open && s.more ? el('div', { class: 'chat-more' }, el('pre', { tabindex: '0' }, s.more)) : null,
    );
  }
  /** What the line says once its steps are over. */
  function sum(steps) {
    const did = steps.filter((s) => s.do !== 'think'),
      bad = did.filter((s) => s.bad).length,
      end = steps.at(-1),
      took = end.at + (end.ms ?? 0) - steps[0].at;
    if (did.length < 2) return { sign: signOf(did[0] || end), text: called(did[0] || end), time: lasted(took || 1) };
    return {
      sign: 'check',
      text: `${did.length} steps${bad ? `, ${bad} of them didn’t work` : ''}`,
      time: lasted(took || 1),
    };
  }
  /** The one line for the steps between two texts. now: { sign, text, time } while it's the one at work. */
  function roll({ steps, n }, v, now) {
    const at = `roll${n}`,
      open = v.open.has(at) && steps.length > 0,
      { sign, text, time } = now || sum(steps);
    return el(
      'li',
      { class: `talk-roll${now ? ' live' : ''}`, 'data-key': at },
      el(
        'button',
        { type: 'button', 'data-step': at, 'aria-expanded': String(open), ...(steps.length ? {} : { disabled: true }) },
        // Another key is another node, and so what's new rolls in.
        el('span', { class: 'chat-mark', 'data-key': sign }, icon(sign)),
        el('span', { class: 'talk-now', 'data-key': text, title: text }, text),
        el('span', { class: 'chat-time' }, time),
        steps.length ? icon(open ? 'fold' : 'unfold') : el('span', {}),
      ),
      open
        ? el(
            'ul',
            {},
            steps.map((s, i) => line(s, `${at}-${i}`, v)),
          )
        : null,
    );
  }
  function said({ say, i }) {
    const text = el('div', { class: 'notes-view' });
    text.append(words(say.more));
    return el('li', { class: 'talk-says', 'data-key': `say${i}` }, text);
  }

  // ---------- while it works ----------
  const by = el('div', { class: 'talk-by' }),
    block = el('div', { class: 'talk-ai talk-live', 'aria-live': 'off', 'aria-busy': 'true' }, by);
  let clock = 0;
  function drawLive() {
    const f = following;
    if (!f) return;
    const v = viewOf(f.wish),
      { steps, doing, since } = f.state,
      quiet = Date.now() - since,
      last = steps.at(-1),
      time = quiet > 1000 ? running(quiet) : '';
    const now = last?.live
      ? { sign: signOf(last), text: called(last), time }
      : doing === 'start'
        ? { sign: 'spark', text: 'Starting Claude Code', time }
        : last && quiet < QUIET
          ? last.do === 'say'
            ? { sign: 'pencil', text: 'Writing', time: '' }
            : { sign: signOf(last), text: called(last), time: '' }
          : { sign: 'bulb', text: 'Thinking', time };
    const all = rolled(steps, true);
    settle(by, head());
    settle(v.root, [
      el(
        'ul',
        {},
        all.map((x, i) => (x.say ? said(x) : x.sum ? summed(x, v) : roll(x, v, i === all.length - 1 ? now : null))),
      ),
    ]);
    if (v.root.parentNode !== block) block.append(v.root);
  }
  async function follow(f) {
    try {
      const r = await desk.api(`/desk/api/agent/watch?card=${encodeURIComponent(card)}`, { signal: f.abort.signal });
      if (r.status === 404) return leave(f);
      if (!r.ok) throw new Error('not now');
      const from = r.body.getReader(),
        text = new TextDecoder();
      let rest = '';
      for (;;) {
        const { done, value } = await from.read();
        if (done) break;
        rest += text.decode(value, { stream: true });
        for (let i; (i = rest.indexOf('\n\n')) >= 0; rest = rest.slice(i + 2)) {
          if (!rest.startsWith('data: ')) continue;
          const x = JSON.parse(rest.slice(6, i));
          if (following !== f) return;
          if (x.over) return leave(f);
          f.tries = 0;
          f.state = {
            steps: [...f.state.steps.slice(0, x.from), ...x.steps],
            doing: x.doing,
            since: Date.now() - x.quiet,
          };
          drawLive();
          moved();
        }
      }
    } catch {}
    // The line broke off: the work goes on without it.
    if (following === f) f.timer = setTimeout(() => follow(f), AGAIN[Math.min(f.tries++, AGAIN.length - 1)]);
  }
  /** It isn't at work here any more. What's drawn stays until the chat says what came of it. */
  function leave(f) {
    if (following !== f) return;
    f.over = true;
    clearInterval(clock);
    ended();
  }
  function stop() {
    if (!following) return;
    clearInterval(clock);
    clearTimeout(following.timer);
    following.abort.abort();
    following = null;
  }
  /** The same block and line before a run begins: { sign, text, more: words or nodes under it }. The run goes on in it, so nothing jumps. */
  const before = el('div', { class: 'talk-steps chat-steps' });
  function hint({ sign, text, more = '' }) {
    settle(by, head());
    settle(before, [
      el('ul', {}, roll({ steps: [], n: 0 }, viewOf(''), { sign, text, time: '' })),
      more ? el('p', { class: 'talk-more' }, more) : null,
    ]);
    if (before.parentNode !== block) block.replaceChildren(by, before);
    return block;
  }
  /** The block for what it does now. work: { wish, doing, at } while it's at work on this card, or null. cue: what to say there without one, or null. */
  function live(work, cue = null) {
    if (!work) {
      stop();
      return cue && hint(cue);
    }
    if (following?.wish !== work.wish) {
      stop();
      const f = (following = {
        wish: work.wish,
        abort: new AbortController(),
        state: { steps: [], doing: work.doing, since: Date.now() },
        tries: 0,
      });
      views.delete(work.wish);
      viewOf(work.wish).draw = drawLive;
      viewOf(work.wish).seen = true;
      if (before.isConnected) viewOf(work.wish).root.replaceChildren(before.firstChild);
      before.remove();
      clock = setInterval(() => {
        drawLive();
        moved();
      }, 1000);
      drawLive();
      follow(f);
    }
    return block;
  }

  // ---------- afterwards ----------
  /** What it wrote and did on the way to its answer, just as it stood while it worked. */
  function kept(id, steps) {
    if (!steps?.length) return null;
    const v = viewOf(id);
    v.draw = () =>
      settle(v.root, [
        el(
          'ul',
          {},
          rolled(steps).map((x) => (x.say ? said(x) : x.sum ? summed(x, v) : roll(x, v, null))),
        ),
      ]);
    v.draw();
    return v.root;
  }
  const watched = (id) => !!views.get(id)?.seen;
  return { live, kept, watched, stop };
}
