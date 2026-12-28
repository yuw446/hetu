// Settings, Sites: what waits for a yes there, the API call cards that have one, and the switch that pauses all of it (sites.js draws the page around these).
import { DOES, risksOf } from '../cards/api-rules.js';
import { riskWords } from '../cards/risk-marks.js';

const day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });

/** x: what sites.js lends, { el, fill, words, knob, call, bin, nameOf, cardAt, say, done, go(board, card) }. */
export function siteCalls(x) {
  const { el, fill, words, call } = x;
  const row = (r, small, act) =>
    el(
      'li',
      {},
      el(
        'span',
        { class: 'set-what' },
        el('b', {}, r.to),
        el('small', {}, small),
        riskWords(el, risksOf({ does: r.does, key: r.key, fills: r.fills })),
      ),
      act,
    );
  const where = (r) => {
    const at = x.cardAt(r.card);
    return `${x.nameOf(r.card)}${at ? `, on ${at.board}` : ''}`;
  };
  const list = el('ul', { class: 'site-list', 'aria-label': 'Waiting for you' }),
    waits = el(
      'div',
      { class: 'site-waits', hidden: true },
      el('span', { class: 'set-name' }, 'Waiting for you'),
      list,
    );
  const pause = el('div', { class: 'set-row site-pause' });
  return {
    waits,
    pause,
    /** The rows of the cards that have a yes, for the list of what's allowed. */
    rows: (now) =>
      now.calls.map((c) =>
        row(
          { ...c, to: c.host, key: c.keyed },
          `${where(c)}. ${DOES[c.does]?.name || 'Asks'}${c.until ? ` until ${day(c.until)}` : ''}`,
          x.bin(
            `Take back ${x.nameOf(c.card)}’s yes`,
            `/calls/${c.card}`,
            `Took back ${x.nameOf(c.card)}’s yes for ${c.host}.`,
          ),
        ),
      ),
    draw(now) {
      waits.hidden = !now.waiting.length;
      fill(
        list,
        now.waiting.map((w) =>
          row(
            w,
            `${where(w)}. ${w.start ? 'Set up by an AI, not started' : DOES[w.does]?.name || 'Asks'}`,
            words('Look', () => x.go(w.board, w.card), { 'aria-label': `Look at ${x.nameOf(w.card)}` }),
          ),
        ),
      );
      fill(
        pause,
        el(
          'span',
          { class: 'set-what' },
          el('label', { class: 'set-name', for: 'sites-paused' }, 'Pause all of it'),
          el(
            'small',
            {},
            now.paused
              ? 'No card asks or sends anything now.'
              : 'Stops every card that asks or sends something on the internet.',
          ),
        ),
        x.knob({
          id: 'sites-paused',
          on: now.paused,
          failed: (text) => x.say(text, { bad: true }),
          set: async (on) => {
            const r = await call('/paused', 'PUT', { on });
            if (r.ok) await x.done(on ? 'Paused.' : 'Cards can ask again.');
            return r.ok || r.error || false;
          },
        }),
      );
    },
  };
}
