import { MAX_ROUNDS, roundsOf } from '../cords/patch.js';
import { late } from '../shared/late.js';
// A Loop card: how many rounds, the most AI runs they could make, and how far it is. It starts only when that number is
// pressed, whether it's started here or by a chain that reached it. The loop itself goes round on the server (src/agents/ai.js).

/** How many pictures are among them, and what those cost, about: 'Up to 30 pictures, about $1.02'. */
const drawing = (l) =>
  l?.pictures
    ? `Up to ${l.pictures.toLocaleString()} picture${l.pictures === 1 ? '' : 's'}${l.about ? `, about $${l.about.toFixed(2)}` : ''}`
    : '';
const runs = (n) => `${n.toLocaleString()} run${n === 1 ? '' : 's'}`;

/** h: { el, fill, iconButton }. The rest is ai.js's own: state(id) is what the server last said of a card. */
export function makeLoopView(
  { el, fill, iconButton, turns },
  { state, pane, set, flush, refresh, start, stop, decide, history, answerEl, when, tell, add },
) {
  return function loopView(p) {
    const now = () => pane(p.id) || p;
    const words = (cls, press) => el('button', { type: 'button', class: cls, onclick: press });
    const go = words('card-go', () => press({ goOn: !!state(p.id)?.loop?.goOn })),
      over = words('loop-over', () => press({}));
    const halt = iconButton(
      'stop',
      'Stop the loop',
      async () => {
        halt.disabled = true;
        await stop(p.id);
        halt.disabled = false;
      },
      { class: 'icon card-go' },
    );
    const past = iconButton('history', 'Past rounds', () => (view.past ? closePast() : openPast()));
    const rounds = el('input', {
      type: 'number',
      min: '1',
      max: String(MAX_ROUNDS),
      step: '1',
      'aria-label': 'Rounds',
      onkeydown: (e) => e.stopPropagation(),
    });
    const setting = el('label', { class: 'card-row' }, el('span', {}, 'Rounds'), rounds);
    const fillEl = el('span', { class: 'card-fill' }),
      gauge = el(
        'div',
        { class: 'card-gauge', role: 'progressbar', 'aria-label': 'Rounds done', 'aria-valuemin': '0' },
        fillEl,
      );
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'card-look text ai-out' });
    const view = {
      id: p.id,
      past: false,
      shown: null,
      trouble: '',
      starting: false,
      root: el(
        'div',
        { class: 'card-root loop-card' },
        out,
        el('div', { class: 'card-bar', 'data-asks': '' }, go, over, halt, setting, gauge, past, said),
      ),
    };

    // The number on the button is the number that's allowed: the server turns it down if the loop could make more by now.
    async function press(how) {
      if (view.starting) return;
      const l = state(p.id)?.loop,
        approve = how.goOn ? l?.goOn?.most : l?.most;
      if (approve === undefined) return;
      closePast();
      view.trouble = '';
      view.starting = true;
      view.refresh();
      view.trouble = await start(p.id, { ...how, approve });
      view.starting = false;
      view.refresh();
    }
    let saving = 0;
    rounds.addEventListener('input', () => {
      const n = Math.round(Number(rounds.value));
      if (!(n >= 1 && n <= MAX_ROUNDS)) return;
      set(p.id, { rounds: n });
      view.trouble = '';
      view.counting = true;
      view.refresh();
      clearTimeout(saving);
      saving = setTimeout(async () => {
        await flush();
        await refresh();
        view.counting = false;
        view.refresh();
      }, 500);
    });
    rounds.addEventListener('blur', () => view.refresh());
    async function openPast() {
      view.past = true;
      view.refresh();
      fill(out, el('p', { class: 'card-empty' }, 'Loading…'));
      const r = await history(p.id);
      if (!view.past) return;
      const all = (r.runs || []).filter((x) => x.why === 'round');
      fill(
        out,
        all.length
          ? all.map((x) =>
              el(
                'details',
                { class: 'ai-run' },
                el('summary', {}, x.ask, el('span', {}, ` · ${when(x.at)}`)),
                answerEl(x.answer),
              ),
            )
          : el(
              'p',
              { class: 'card-empty' },
              r.ok ? 'No round is over yet.' : r.error || 'Past rounds can’t be read just now.',
            ),
      );
    }
    function closePast() {
      if (view.past) {
        view.past = false;
        view.shown = null;
        view.refresh();
      }
    }
    function asked(a, most) {
      const yes = el(
          'button',
          {
            type: 'button',
            class: 'ai-yes',
            disabled: most === undefined,
            title: 'Each run is one answer from an AI, on your key',
            onclick: late(() => answer(true)),
          },
          most ? `Start: up to ${runs(most)}` : 'Start',
        ),
        no = el('button', { type: 'button', onclick: late(() => answer(false)) }, 'No');
      const answer = async (ok) => {
        yes.disabled = no.disabled = true;
        view.trouble = await decide(p.id, a.chain, ok, most);
        view.shown = null;
        await refresh();
      };
      return el(
        'div',
        { class: 'ai-asking', 'data-asks': '' },
        a.text ? answerEl(a.text) : el('p', {}, 'Nothing came with it.'),
        el('div', { class: 'ai-bar' }, yes, no),
      );
    }
    view.refresh = () => {
      const c = state(p.id),
        l = c?.loop || {},
        on = l.going,
        asking = on ? [] : c?.asking || [],
        busy = !!on || (c && c.state !== 'idle');
      if (document.activeElement !== rounds) rounds.value = String(roundsOf(now()));
      const known = l.most !== undefined && !view.counting;
      go.hidden = busy || asking.length > 0;
      go.disabled = !known || view.starting;
      const most = (l.goOn || l).most;
      go.textContent = `${l.goOn ? 'Go on' : 'Start'}${known && most ? `: up to ${runs(most)}` : ''}`;
      go.title = !known
        ? ''
        : `${l.goOn ? `From round ${l.goOn.round}. ` : ''}${l.per} AI runs in each round. It stops at ${most}, whatever happens.`;
      over.hidden = go.hidden || !l.goOn;
      over.disabled = go.disabled;
      if (known) {
        over.textContent = `Start over: ${l.most.toLocaleString()}`;
        over.title = `From round 1, up to ${runs(l.most)}`;
      }
      turns(p.id, { on: !!busy, flip: busy ? () => halt.click() : null }); // it starts on the card, where the most it could spend is on the button
      halt.hidden = !busy;
      setting.hidden = busy;
      gauge.hidden = !on;
      if (on) {
        fillEl.style.setProperty('--at', (on.round - 1) / on.of);
        gauge.setAttribute('aria-valuemax', String(on.of));
        gauge.setAttribute('aria-valuenow', String(on.round - 1));
      }
      const box = view.root.closest('.pane');
      box?.classList.toggle('working', !!on);
      box?.classList.toggle('asking', asking.length > 0);
      const wrong = !busy && (view.trouble || (!asking.length && (l.problem || c?.problem)));
      tell(
        view.root,
        wrong ||
          (on?.held
            ? `Waiting before round ${on.round} of ${on.of}`
            : on
              ? `Round ${on.round} of ${on.of}`
              : busy
                ? 'Waiting its turn…'
                : asking.length > 1
                  ? `${asking.length} are waiting for you`
                  : asking.length
                    ? drawing(l) || 'Waiting for you'
                    : (known && drawing(l.goOn || l)) || (c?.answeredAt && c.answer ? when(c.answeredAt) : '')),
        !!wrong,
        on ? `${on.spent} of ${runs(on.budget)} made` : undefined,
      );
      past.hidden = asking.length > 0;
      past.setAttribute('aria-pressed', String(view.past));
      past.classList.toggle('held', view.past);
      if (view.past) return;
      const key = JSON.stringify([asking, asking.length ? l.most : 0, c?.answer, !!l.problem]);
      if (key === view.shown) return;
      view.shown = key;
      fill(
        out,
        asking.length
          ? asking.map((a) => asked(a, l.most))
          : c?.answer
            ? answerEl(c.answer)
            : el(
                'p',
                { class: 'card-empty' },
                !l.problem
                  ? 'What each round gives shows here.'
                  : 'Plug Round into the first card of a round, and the last one’s text back into Result.',
              ),
      );
    };
    return add(view);
  };
}
