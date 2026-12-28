// An agent guides the view, through Hetu's MCP (board_show; the server's part is src/boards/tour.js). It asks first, in a bar at the
// bottom of the desk. While it's on, the bar says who has the view and what it's showing. Any press, key, scroll or touch
// of theirs anywhere else stops it on the spot, and it waits for Go on. It moves the view and nothing else.
import { api } from '../shared/api.js';
import { makeGliding } from './gliding.js';

const HOLD = [1400, 5000],
  PER_CHAR = 45; // how long a view stays before the next, by its caption
const ASK_FOR = 18_000,
  OVER_FOR = 20_000; // how long a question, and the way back, stay

export const holdFor = (caption) => Math.max(HOLD[0], Math.min(HOLD[1], caption.length * PER_CHAR));

/**
 * desk: what the tour may do with the desk (desk.js). Its functions: boards(), here() (the open board's id), open(id), has(id),
 * fresh() (look for changes now), busy(), atRisk() (whether leaving this board would end or lose something), unfocus(),
 * reveal(id) (open the folders round a card; answers those it opened), fold(folders) (those on this board, back as they were; takes them
 * off the list), viewFor(ids) and camera(cam) on a wide
 * screen, scrollTo(id) on a phone, place() and goTo(it) for the way back, size(), mark(ids), keepCamera(), phone().
 */
export function makeTour({ el, fill, iconButton, icon }, desk) {
  const page = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const { arrive, goBack: back } = makeGliding(desk);
  const bar = el('div', {
    class: 'tour',
    'data-asks': '',
    hidden: true,
    role: 'region',
    'aria-label': 'A guided view',
  });
  let tour = null; // { id, about, state: 'asked' | 'on' | 'paused' | 'over', caption, back, folders, question }
  let moving = 0; // goes up when a move has to stop
  let restUntil = 0,
    leaving = 0,
    call = null;

  const wait = (ms) => new Promise((go) => setTimeout(go, ms));
  const post = (path, body, signal) =>
    api(`/desk/api/tour${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ page, tour: tour?.id, ...body }),
      signal,
    });
  /** A question can appear right under a press that was meant for the board: its buttons take none for a moment. */
  const late = (onclick) => {
    const drawn = performance.now();
    return () => {
      if (performance.now() - drawn > 600) return onclick();
    };
  };
  // The title and the captions are an agent's words, so they're always in quotes and under its name: none can pass for Hetu asking.
  const quoted = (text) => `“${text}”`;
  const word = (label, onclick, main = false) =>
    el('button', { type: 'button', class: main ? 'tour-main' : 'tour-word', onclick }, label);

  // ---------- the bar ----------
  function show() {
    const t = tour,
      had = bar.contains(document.activeElement);
    document.body.classList.toggle('guided', t?.state === 'on');
    clearTimeout(leaving);
    if (!t) {
      bar.hidden = true;
      return;
    }
    const says = (head, line) =>
      el('div', { class: 'tour-says', role: 'status' }, el('strong', {}, head), line ? el('span', {}, line) : null);
    bar.dataset.state = t.question ? 'asked' : t.state;
    fill(
      bar,
      icon(t.state === 'over' ? 'check' : 'aim'),
      ...(t.question
        ? [
            says(
              `Go to “${t.question.name}”?`,
              'Something here may be running or half written, and leaving would end it.',
            ),
            word(
              'Stay',
              late(() => t.question?.answer(false)),
            ),
            word(
              'Go',
              late(() => t.question?.answer(true)),
              true,
            ),
          ]
        : t.state === 'asked'
          ? [
              says('Claude would like to guide your view', `It says: ${quoted(t.about)}. Touch anything to take over.`),
              word(
                'Not now',
                late(() => answer('no')),
              ),
              word(
                'Allow',
                late(() => answer('allow')),
                true,
              ),
            ]
          : t.state === 'on'
            ? [
                says('Claude is guiding your view', quoted(t.caption || t.about)),
                iconButton('stop', 'Stop the tour', stop),
              ]
            : t.state === 'paused'
              ? [
                  says('You have the view', `Claude is waiting with ${quoted(t.about)}`),
                  word('Go on', goOn, true),
                  iconButton('stop', 'Stop the tour', stop),
                ]
              : [
                  says(t.why || 'The tour is over', `Claude showed you ${quoted(t.about)}`),
                  t.back && desk.has(t.back.board) ? word('Back to where you were', goBack) : null,
                  iconButton('close', 'Close', () => {
                    tour = null;
                    show();
                  }),
                ]),
    );
    bar.hidden = false;
    if (had) bar.querySelector('button')?.focus({ preventScroll: true });
    if (t.state === 'over')
      leaving = setTimeout(() => {
        if (tour === t) {
          tour = null;
          show();
        }
      }, OVER_FOR);
  }

  // ---------- what they press ----------
  async function answer(what) {
    const t = tour;
    for (const b of bar.querySelectorAll('button')) b.disabled = true;
    const r = await post('', { what }).catch(() => null);
    if (tour !== t) return;
    if (!r) {
      for (const b of bar.querySelectorAll('button')) b.disabled = false;
      return;
    } // offline: they can press again
    if (what === 'no' || !r.ok) {
      tour = null;
      return show();
    }
    Object.assign(t, { state: 'on', back: { board: desk.here(), at: desk.place() }, folders: [] });
    if (desk.busy()) desk.unfocus();
    show();
    follow(t);
  }
  /** They did something on the desk themselves: it's theirs from now on. */
  function takeOver() {
    if (tour?.state !== 'on') return;
    moving++;
    tour.state = 'paused';
    tour.question?.answer(null);
    desk.mark([]);
    show();
    post('', { what: 'pause' }).catch(() => {});
  }
  function goOn() {
    desk.unfocus();
    tour.state = 'on';
    restUntil = 0;
    show();
    post('', { what: 'go' }).catch(() => {});
  }
  function stop() {
    post('', { what: 'stop' }).catch(() => {});
    finish('You stopped the tour');
  }
  function finish(why = '') {
    const t = tour;
    if (!t || t.state === 'over') return;
    moving++;
    t.state = 'over';
    t.why = why;
    t.question?.answer(null);
    call?.abort();
    desk.mark([]);
    desk.keepCamera();
    show();
  }
  function goBack() {
    const was = tour;
    tour = null;
    show();
    back(was.back, was.folders);
  }
  const own = (e) => e.target instanceof Node && bar.contains(e.target);
  for (const type of ['pointerdown', 'wheel', 'touchstart'])
    document.addEventListener(
      type,
      (e) => {
        if (!own(e)) takeOver();
      },
      { capture: true, passive: true },
    );
  // Tab goes to the bar's buttons, and a modifier alone may be on its way to another window.
  document.addEventListener(
    'keydown',
    (e) => {
      if (!own(e) && !['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) takeOver();
    },
    true,
  );
  // Over a card with a page of its own (an app, a custom card) there's a shield meanwhile (desk.css), so a press there counts
  // too. One that gets into it by keyboard is seen as the window losing focus.
  window.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement?.tagName === 'IFRAME') takeOver();
    }, 0),
  );
  window.addEventListener('pagehide', () => {
    if (tour && ['on', 'paused'].includes(tour.state))
      navigator.sendBeacon('/desk/api/tour', JSON.stringify({ page, tour: tour.id, what: 'closed' }));
  });

  // ---------- following ----------
  async function follow(t) {
    let done,
      tries = 0;
    while (tour === t && t.state !== 'over') {
      const asked = performance.now();
      const stopper = (call = new AbortController()),
        late = setTimeout(() => stopper.abort(), 40_000);
      let r = null;
      try {
        const a = await post('/next', { done }, stopper.signal);
        r = a.ok ? await a.json() : null;
      } catch {}
      clearTimeout(late);
      if (tour !== t || t.state === 'over') return;
      if (!r) {
        if (++tries > 5) return finish('The tour ended: Hetu’s server didn’t answer');
        await wait(1500 * tries);
        continue;
      }
      tries = 0;
      done = undefined;
      if (r.over) return finish();
      if (r.step)
        done = {
          n: r.step.n,
          said: await play(t, r.step).catch((e) => {
            console.error(e);
            return 'gone';
          }),
        };
      else if (performance.now() - asked < 300) await wait(1000); // never a stream of requests
    }
  }
  /** Show one step. Answers what the agent hears: shown, taken, busy, hidden, stayed or gone. */
  async function play(t, step) {
    const mine = ++moving,
      off = () => moving !== mine || tour !== t || t.state !== 'on';
    const rest = restUntil - performance.now();
    if (rest > 0) await wait(rest);
    if (off()) return 'taken';
    if (document.hidden) return 'hidden';
    if (desk.busy()) return 'busy';
    const has = () => desk.has(step.board, step.cards);
    for (let i = 0; i < 4 && !has(); i++) {
      if (i) await wait(500);
      await desk.fresh();
      if (off()) return 'taken';
    }
    if (!has()) return 'gone';
    if (desk.here() !== step.board) {
      if (desk.atRisk()) {
        const yes = await ask(t, desk.boards().find((b) => b.id === step.board).name);
        if (yes === null || off()) return 'taken';
        if (!yes) return 'stayed';
      }
    }
    t.caption = step.caption;
    show();
    await arrive(step, t.folders, off);
    if (off()) return 'taken';
    restUntil = performance.now() + holdFor(step.caption);
    return 'shown';
  }
  const ask = (t, name) =>
    new Promise((done) => {
      const answer = (yes) => {
          if (!t.question) return;
          t.question = null;
          clearTimeout(timer);
          if (tour === t) show();
          done(yes);
        },
        timer = setTimeout(() => answer(false), ASK_FOR);
      t.question = { name, answer };
      show();
    });
  /** What the server said an agent asks of them, or nothing. Heard with every look for changes. */
  function heard(asks) {
    if (tour && ['on', 'paused'].includes(tour.state)) return;
    if (asks && tour?.id !== asks.id) {
      tour = { ...asks, state: 'asked' };
      show();
      desk.rang();
    } else if (!asks && tour?.state === 'asked') {
      tour = null;
      show();
    }
  }
  return { bar, heard };
}
