// What the connected AIs suggest for the boards (src/agents/board-gate.js): a bar at the bottom of the desk for the open board, with every change and Leave it or
// Apply for all of them, and in Connected AIs whether they ask, all of them and each. What's for other boards is in the window of all that waits (all-waits.js). The bar grows upwards and stays as wide as it is, so its buttons
// don't move when a change is added.
import { api } from '../shared/api.js';
import { late } from '../shared/late.js';
import { makeBoardOffer } from './board-offer.js';
import { boardPart, boardRows, changes, firstOf, stands } from './board-waits.js';
import { GROUP } from './user-levels.js';
import { SEE } from './read-for.js';
import { makeCodeSwitch } from './code-switch.js';
import { waiting } from './all-waits.js';

const DONE_FOR = 20_000; // how long the bar says that it was done, with Undo

/**
 * desk: what the icons need of the desk (who.js). send(path, method, body): ask the server; answers an error in words, or ''. nameOf(conn): what
 * that AI is called. ago(at): when, in short. Answers show(x) for what the server said, block (for the panel, with the switch for Hetu's own code under it) and tick(conn) (for an AI's own row).
 */
export function makeBoardGate({ el, fill, icon, iconButton }, desk, { send, nameOf, ago }) {
  const { line } = makeBoardOffer(
    { el, icon },
    {
      api,
      point: (x) => desk.point(x),
      changes: (id) => desk.changes(id),
      card: (id) => (desk.boardOf(id) ? { ...desk.look(id), go: () => desk.go(desk.boardOf(id), id) } : null),
    },
  );
  const ask = (method, body) => send('/desk/api/ais/boards', method, body);
  let gate = null,
    lost = false,
    at = 0, // since when the bar shows what it does now, where it does
    key = '',
    folded = '', // the suggestion that was put away for now
    front = '', // the one that was asked for from under a card, before the others
    done = null, // the one that was just applied here: { id, until }
    leaving = 0;

  // ---------- the bar ----------
  const head = el('p', { class: 'gate-says', role: 'status' }),
    way = el('button', { type: 'button', class: 'plain gate-way' }),
    list = el('ol', { tabindex: '0', 'aria-label': 'What it would change' }),
    bad = el('p', { class: 'bad', role: 'status' }),
    more = el('small', {}),
    rest = el('button', { type: 'button', class: 'plain gate-rest', onclick: () => waiting.open('boards') }),
    row = el('div', { class: 'gate-bar' }),
    fold = iconButton('down', 'Put it away for now', () => {
      folded = folded === shownId() ? '' : shownId();
      draw();
    }),
    bar = el(
      'section',
      { class: 'card-root gate', 'data-asks': '', hidden: true, 'aria-label': 'Suggested changes to a board' },
      el('div', { class: 'gate-head' }, head, way, fold),
      el('div', { class: 'talk-board gate-list' }, list),
      bad,
      row,
    );
  document.body.append(bar);
  const here = () => gate?.offers.filter((x) => x.board === desk.here()) ?? [],
    first = () => here().find((x) => x.id === front) || here()[0],
    shownId = () => first()?.id || '';
  // Its place or its size changed, so a press may be meant for what was there before. What's under it moves out of its way.
  let foot = 0;
  new ResizeObserver(() => {
    const { bottom, width } = row.getBoundingClientRect(),
      is = Math.round(bottom) * 10_000 + Math.round(width);
    if (is !== foot) at = performance.now();
    foot = is;
    document.body.style.setProperty('--gate', `${bar.offsetHeight}px`);
  }).observe(bar);

  const button = (name, kind, go) =>
    el('button', { type: 'button', class: kind, onclick: (e) => late(() => go(e), at)(e) }, name);
  /** Answers what went wrong, or ''. */
  async function answer(body) {
    // What was moved and isn't saved yet goes first, since the changes are made on the saved board.
    const no = (body.do !== 'cancel' && (await desk.saved())) || (await ask('POST', body));
    if (!no && body.do !== 'cancel') desk.news();
    return no;
  }
  async function press(body, then = () => {}) {
    for (const b of row.querySelectorAll('button')) b.disabled = true;
    bad.textContent = '';
    const no = await answer(body);
    if (!no) then();
    key = '';
    draw();
    bad.textContent = no;
  }
  document.addEventListener(SEE, ({ detail }) => {
    if (!here().some((x) => x.id === detail)) return void waiting.open('boards', detail);
    front = detail;
    folded = '';
    done = null;
    draw();
    if (!bar.hidden) list.focus({ preventScroll: true });
  });
  const who = (x) => nameOf(x.conn); // in quotation marks already when it’s the program’s own word (live.js)
  function draw() {
    clearTimeout(leaving);
    const x = first(),
      did = done && done.until > Date.now() && gate?.done.find((d) => d.id === done.id);
    if (lost || (!x && !did)) {
      bar.hidden = true;
      key = '';
      return;
    }
    const away = !did && folded === x.id,
      is = did
        ? `did ${did.id} ${did.undo}`
        : `${x.id} ${x.stamp} ${firstOf(x)} ${!!x.slow} ${x.n} ${away} ${gate.offers.length}`;
    if (did) leaving = setTimeout(draw, Math.max(100, done.until - Date.now()));
    if (is === key && !bar.hidden) return;
    const same = !did && list.dataset.of === x.id, // the reader's place in the list stays when one is added
      top = same ? list.parentNode.scrollTop : 0;
    key = is;
    at = performance.now();
    bad.textContent = '';
    const it = did || x;
    head.textContent = did
      ? `${who(did)} made ${changes(did.n)}`
      : stands(x)
        ? `${who(x)} suggested ${changes(x.lines.length || x.n)}`
        : `What ${who(x)} suggested can’t be done any more`;
    way.replaceChildren(`on “${it.name}”`);
    way.title = `Go to “${it.name}”`;
    way.hidden = !it.board || it.board === desk.here(); // only what was just done can be elsewhere
    way.onclick = () => desk.go(it.board);
    fold.hidden = !!did;
    fold.setAttribute('aria-expanded', String(!away));
    fold.title = away ? 'Look at them' : 'Put it away for now';
    fold.setAttribute('aria-label', fold.title);
    bar.classList.toggle('away', away);
    list.parentNode.hidden = !!did || away || !(x.stamp || x.its);
    list.dataset.of = did ? '' : x.id;
    fill(list, did || away ? [] : x.lines.map((l) => line(l, true)));
    list.parentNode.scrollTop = top;
    const others = gate.offers.length - (did ? 0 : 1);
    rest.hidden = !others;
    rest.textContent = `${others} more ${others === 1 ? 'waits' : 'wait'}`;
    more.textContent =
      (!did && firstOf(x)) ||
      (others || did ? '' : x.slow ? 'Hetu is too busy to check them just now' : 'From a chat of this account');
    row.hidden = away;
    fill(
      row,
      rest,
      more,
      did
        ? [
            did.undo ? button('Undo', 'plain', () => press({ do: 'undo', id: did.id }, () => (done = null))) : null,
            button('Close', 'plain', () => {
              done = null;
              draw();
            }),
          ]
        : [
            button('Leave it', 'plain', () => press({ do: 'cancel', id: x.id })),
            x.stamp
              ? button('Apply', 'card-go', () =>
                  press({ do: 'apply', id: x.id, stamp: x.stamp, n: x.n }, () => {
                    done = { id: x.id, until: Date.now() + DONE_FOR };
                  }),
                )
              : null,
          ],
    );
    bar.hidden = false;
  }

  // ---------- in Connected AIs ----------
  const wrong = el('p', { class: 'ai-apart bad', role: 'status', hidden: true }),
    ticks = new Set();
  /** A tick box that asks the server, and shows what it says. */
  function box(is, body, title, words) {
    const input = el('input', {
      type: 'checkbox',
      onchange: async () => {
        input.disabled = true;
        const no = await ask('PUT', body(input.checked));
        input.disabled = false;
        wrong.textContent = no;
        wrong.hidden = !no;
        input.checked = is();
      },
    });
    const root = el('label', { class: 'gate-tick', title }, input, el('span', {}, words)),
      tick = {
        root,
        show: () => {
          if (!input.disabled) input.checked = is();
        },
      };
    ticks.add(tick);
    tick.show();
    return tick;
  }
  const all = box(
      () => !!gate?.on,
      (on) => ({ on }),
      'Only for what’s on boards: notes, to-dos and Invento change at once. Keys, sites, spending and sharing always ask by themselves. New versions of cards go in anyway while “Use new card versions at once” is on in Settings.',
      'Ask before AIs change my boards',
    ),
    // A level for all boards counts before these boxes, so then there's nothing to tick.
    instead = el(
      'p',
      { class: 'ai-apart', hidden: true },
      'What AIs may do is set for all boards. Change it behind any board’s shield, under Users.',
    ),
    lately = el('ul', { class: 'ai-rows gate-done' }),
    code = makeCodeSwitch({ el }, send),
    block = el('div', {}, el('section', { class: 'gate-set' }, all.root, instead, wrong, lately), code.block),
    counts = (who) => !gate?.wide?.some((x) => x === GROUP || x === who);
  {
    const show = all.show;
    all.show = () => {
      show();
      all.root.hidden = !counts(GROUP);
      instead.hidden = counts(GROUP);
    };
  }
  /** One AI's own: whether its changes are made at once. Only there while the others ask. */
  function tick(conn) {
    const t = box(
      () => !!gate?.auto.includes(conn),
      (auto) => ({ conn, auto }),
      'For every chat of this account. Hetu can’t know what it read outside Hetu, so what it read there can lead to a change here.',
      'Auto allow board changes',
    );
    const show = t.show;
    t.show = () => {
      show();
      t.root.hidden = !gate?.on || !counts(conn);
    };
    t.show();
    return t.root;
  }
  function settings() {
    for (const t of ticks) {
      if (t !== all && t.was && !t.root.isConnected) ticks.delete(t);
      t.was = t.root.isConnected;
      t.show();
    }
    fill(
      lately,
      (gate?.done ?? [])
        .filter((d) => d.undo)
        .map((d) =>
          el(
            'li',
            {},
            el('span', {}, `${who(d)} made ${changes(d.n)} on “${d.name}”, ${ago(d.at)}`),
            el(
              'button',
              {
                type: 'button',
                class: 'plain',
                onclick: async (e) => {
                  e.currentTarget.disabled = true;
                  const no = await answer({ do: 'undo', id: d.id });
                  wrong.textContent = no;
                  wrong.hidden = !no;
                  settings();
                },
              },
              'Undo',
            ),
          ),
        ),
    );
  }
  function show(x) {
    gate = x.gate ?? null;
    lost = !!x.lost;
    draw();
    waiting.fresh();
    settings();
    code.show(x);
  }
  waiting.source('boards', {
    list: () => (lost ? [] : boardRows(gate?.offers ?? [], who)),
    part: (its, frame) =>
      boardPart({ el, fill, iconButton }, { line, who, ago, answer, go: (id) => desk.go(id) }, its, frame),
  });
  return { show, block, tick };
}
