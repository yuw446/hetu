// The question before a card is used as a tool (tool.js): who wants to use which card, what that would set off, and what it would put in, with a yes for this once.
// It's in a bar at the bottom of the card's board, and in the window of all that waits (all-waits.js). It waits two minutes at most, and an answer in one place
// takes it out of the other.
import { riskList, riskRows } from '../cards/risk-marks.js';
import { waiting } from './all-waits.js';
import { goesTo, untilSeen } from './live-ask.js';

/** desk: as in tool.js. send(path, method, body): ask the server. lit(card, how, on): mark a card. what(offs): what it would set off, in words. called(off): a card's name. */
export function makeToolAsks({ el, fill, icon }, desk, { send, lit, what, called }) {
  const all = []; // { id, n (which question about it), card, name, by (the Semantic card that asks, if it's one), inputs, offs }
  const bar = el('div', {
    class: 'tour tool-ask',
    'data-asks': '',
    hidden: true,
    role: 'region',
    'aria-label': 'An agent asks to use a card',
  });
  const late = (fn) => {
    const drawn = performance.now();
    return () => {
      if (performance.now() - drawn > 600) return fn();
    };
  };
  /** What it would put in, or the rows it would delete, each in a block of its own: an agent's words can't pass for Hetu's. */
  const block = (label, text, whole = false) =>
    el(
      'blockquote',
      { class: 'tool-gives' },
      label ? el('b', {}, label) : null,
      !whole && text.length > 600 ? `${text.slice(0, 600)}… (${text.length} characters)` : text,
    );
  /** What could send rows out or steer a card with tools is shown whole: the server holds it to a length that fits. */
  const whole = (a) => a.offs.some((o) => ['rows', 'agent', 'live'].includes(o.why));
  const blocks = (a) => [
    ...a.offs.flatMap((o) => o.names || []).map((n) => block('', n)),
    ...(a.offs.some((o) => o.only)
      ? []
      : Object.entries(a.inputs).map(([k, v]) => block(k, v === true ? 'set off' : String(v), whole(a)))),
  ];
  const live = (a) => a.offs.some((o) => o.why === 'live'),
    sends = (a) => a.offs.some((o) => o.why === 'live' && o.to?.length),
    titleOf = (a) => `${a.by ? `“${desk.title(a.by)}”` : 'An agent'} wants to use “${a.name}”`,
    words = (a) => (sends(a) ? ['Don’t send', 'Send this once'] : ['Not now', 'Run it once']);
  /** What one says under its title, and the part of it that has to be seen to the end when it's about something Live. */
  function saysOf(a) {
    const gives = el(
      'div',
      { class: 'tool-block', ...(live(a) ? { tabindex: '0', 'aria-label': 'All of it' } : {}) },
      blocks(a),
    );
    return {
      gives,
      does: el('span', {}, `It ${what(a.offs)}.${a.offs.some((o) => o.only) ? '' : ' It would put in:'}`),
      risks: riskList(
        el,
        riskRows(a.risks || [{ kind: 'unknown', by: a.card, why: '' }], (x) =>
          x === a.card ? '' : called({ card: x }),
        ),
        a.together,
      ),
      to: goesTo(el, a.offs),
    };
  }
  /** Answers what went wrong, or ''. */
  async function answer(a, yes) {
    const r = await send('/press', 'POST', { id: a.id, n: a.n, yes });
    if (!r.status || r.cancelled) return r.error || 'Nothing was answered, so it still waits.';
    drop(a.id, a.n);
    return r.ok ? '' : r.error || 'That isn’t waiting any more.';
  }
  function show() {
    waiting.fresh();
    const a = all[0],
      was = bar.dataset.use;
    for (const node of document.querySelectorAll('.tool-asked')) node.classList.remove('tool-asked');
    if (!a) {
      bar.hidden = true;
      delete bar.dataset.use;
      return;
    }
    lit(a.card, 'tool-asked', true);
    if (was === `${a.id} ${a.n}`) return;
    bar.dataset.use = `${a.id} ${a.n}`;
    bar.dataset.state = 'asked';
    bar.classList.toggle('to-live', live(a));
    const press = (yes) =>
        late(async () => {
          for (const b of bar.querySelectorAll('button')) b.disabled = true;
          await answer(a, yes);
          if (all.includes(a)) for (const b of bar.querySelectorAll('button')) b.disabled = false;
        }),
      { does, gives, risks, to } = saysOf(a),
      no = el('button', { type: 'button', class: 'tour-word', onclick: press(false) }, words(a)[0]),
      yes = el('button', { type: 'button', class: 'tour-main', onclick: press(true) }, words(a)[1]);
    fill(
      bar,
      icon('pointer'),
      el('div', { class: 'tour-says', role: 'status' }, el('strong', {}, titleOf(a)), does, gives, risks, to),
      no,
      yes,
    );
    bar.hidden = false;
    if (!live(a)) return;
    untilSeen(el, gives, yes);
    if (document.activeElement === document.body) no.focus({ preventScroll: true }); // never away from where they type
  }
  /** One came, or is another question now. Answers whether it's new. */
  function heard(ask) {
    const i = all.findIndex((a) => a.id === ask.id);
    if (i < 0) all.push(ask);
    else all[i] = ask;
    show();
    return i < 0;
  }
  /** n: only that question about it, and not one that came since. */
  function drop(id, n = null) {
    const i = all.findIndex((a) => a.id === id && (n === null || a.n === n));
    if (i >= 0) all.splice(i, 1);
    show();
  }
  function clear() {
    all.length = 0;
    show();
  }

  waiting.source('uses', {
    list: () =>
      all.map((a) => ({
        id: `${a.id} ${a.n}`,
        icon: 'pointer',
        title: `Use “${a.name}”`,
        line: a.by ? desk.title(a.by) : 'An agent',
        a,
      })),
    part({ a }, frame) {
      // Where it goes stands first here: under a long text it would be out of sight.
      const { does, gives, risks, to } = saysOf(a),
        node = el('div', { class: 'waits-ask' }, to, does, gives, risks);
      let unseen = live(a);
      if (unseen)
        untilSeen(el, gives, {
          set disabled(is) {
            unseen = is;
            frame.changed();
          },
        });
      return {
        node,
        fresh: () => false, // another question about it has another id
        head: () => ({ title: titleOf(a), when: '' }),
        foot: () => ({
          no: { label: words(a)[0], go: () => answer(a, false) },
          yes: { label: words(a)[1], off: unseen, go: () => answer(a, true) },
        }),
      };
    },
  });
  return { bar, heard, drop, clear };
}
