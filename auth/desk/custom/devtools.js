// Developer tools for one card, in a panel beside it (codecard.js puts it there), only while developer mode is on: how fast its code draws, which
// sites it asks, what it keeps, what goes through its cords, and what went wrong. What can't be known for a kind of card is said, never guessed.
// Whatever a card's own code named or gave out goes in as text.
import { drawChart } from '../shared/kit.js';
import { linesOf } from '../boards/stored.js';
import { bytes } from '../shared/bytes.js';
import { SAVES, fullness, inMb } from './room.js';
import { frameFigures, keptOf, sizeOf, wordsOf } from './probe.js';

const SECONDS = 60,
  MOST_KEPT = SAVES;
const FULL = 1000 / 60; // ms: what one frame may take at 60 a second
const PAGES = [
  ['speed', 'Speed', 'pulse'],
  ['network', 'Network', 'globe'],
  ['storage', 'Storage', 'disk'],
  ['cords', 'Cords', 'cord'],
  ['log', 'Log', 'bullets'],
];
const ABOUT = {
  speed:
    'The time this card’s own code took to draw, as measured inside the card. Work it does between frames, and what the graphics card does after, isn’t in it. Firefox and Safari round to 1 ms. No browser says how much memory one card takes.',
  network:
    'What this card asked other sites since it started. Hetu’s server sends those for it, so nothing else can leave. Only sizes are noted, never what was in a request. Pictures from Hetu itself aren’t counted.',
  storage:
    'Names and sizes only. The sizes on Hetu’s server are as they’re kept there: older saves and what’s in the storage you gave it are packed.',
  cords: 'Since the card started. The last thing that went through is shown shortened, and is kept nowhere.',
  log: 'Since this page was opened. The card’s code wrote its own problems, so take their words with care.',
};
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const ms = (n) => (n < 9.95 ? n.toFixed(1) : String(Math.round(n)));

/**
 * card: { id, name(), kind: 'made' (a custom card), 'app' (another site in a frame) or 'own' (part of Hetu's page), there(): it's still on the board,
 *   probe: what's noted about a custom card (probe.js), inspect(), gauge(hear), held(): ask which pictures it holds, settings(): what the board keeps
 *   for it, by name, cords(): [{ way, name, type, with: the card at the other end }], again(): start it again, or null, clear(): empty what it keeps,
 *   answering what went wrong or '', kept(): ask the server what it keeps there (src/boards/storage.js), or null, wrong(): open what's wrong with it, or null }
 * page: the one to begin on. closed(): it was put away. Answers { root, id, close }.
 */
export function openTools({ el, fill, icon, iconButton }, card, { page = 'speed', turned = () => {}, closed }) {
  const made = card.kind === 'made',
    view = el('div', { class: 'dev-page' }),
    said = el('span', { class: 'card-said', role: 'status' });
  const tip = el('span', { class: 'card-tip', id: 'dev-tip', role: 'tooltip' }),
    info = el(
      'span',
      { class: 'card-info' },
      iconButton('info', 'About these figures', undefined, { 'aria-expanded': 'false', 'aria-describedby': 'dev-tip' }),
      tip,
    );
  const again = card.again ? iconButton('reload', 'Start the card again', () => card.again()) : null;
  const clear = made ? el('button', { type: 'button', class: 'dev-words', onclick: () => ask(true) }, 'Clear…') : null;
  const sure = el(
    'div',
    { class: 'dev-sure', hidden: true, role: 'group', 'aria-label': 'Clear what this card keeps?' },
    el(
      'span',
      {},
      'Clear all it keeps, with its older saves and what’s in the storage you gave it? This can’t be undone.',
    ),
    el('button', { type: 'button', class: 'dev-words', onclick: () => ask(false) }, 'Cancel'),
    el('button', { type: 'button', class: 'dev-words bad', onclick: empty }, 'Clear'),
  );
  const bar = el('div', { class: 'card-bar' }, said, clear, info, again),
    title = el('h2', { class: 'title' });
  const tabs = PAGES.map(([key, name, sign]) =>
    el('button', { type: 'button', 'data-page': key, onclick: () => turn(key) }, icon(sign), el('span', {}, name)),
  );
  const root = el(
    'aside',
    { class: 'editor devtools', 'aria-label': 'Developer tools' },
    el(
      'header',
      { class: 'pane-bar' },
      el('span', { class: 'badge' }, icon('pulse')),
      title,
      el('span', { class: 'tools' }, iconButton('close', 'Close the developer tools', close)),
    ),
    el('nav', { class: 'dev-tabs', 'aria-label': 'Developer tools' }, tabs),
    view,
    sure,
    bar,
  );
  root.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      if (sure.hidden) close();
      else ask(false);
    }
  });
  let kept; // what the server says it keeps: null when that can't be read, undefined until it's said
  async function askKept() {
    const of = await card.kept();
    if (shut) return;
    kept = of;
    if (page === 'storage') draw();
  }
  /** What's on the server, a line for each kind, older versions, the story and the chat too. */
  const onServer = (row) =>
    kept === undefined || kept === null
      ? [row('On Hetu’s server', kept === null ? 'can’t be read just now' : '…')]
      : [
          el('li', { class: 'dev-total' }, el('b', {}, 'On Hetu’s server'), el('b', {}, bytes(kept.bytes))),
          ...linesOf(kept.parts, card.kind).map((x) =>
            row(x.n ? el('span', {}, x.name, ' ', el('small', {}, x.n)) : x.name, x.bytes),
          ),
          kept.shared
            ? el(
                'li',
                { class: 'dev-shared' },
                el(
                  'small',
                  {},
                  `${kept.shared === 1 ? 'Another card has' : `${kept.shared} other cards have`} the same ${made ? 'code and card version history' : 'note'}. Hetu keeps them once.`,
                ),
              )
            : null,
          kept.missing
            ? el(
                'li',
                { class: 'dev-shared' },
                el('small', {}, 'The notes couldn’t be asked just now, so they aren’t counted.'),
              )
            : null,
          el('li', { class: 'dev-total' }, el('b', {}, made ? 'In the card now' : 'On the board')),
        ];
  const none = (text) => el('p', { class: 'card-empty' }, text),
    say = (text) => {
      if (said.textContent !== text) said.textContent = text;
    };

  let draw = () => {},
    was = null,
    before = new Map(),
    told = '',
    toldAt = 0;
  const work = []; // ms a frame, second by second
  let latest = null;
  if (made)
    card.gauge((m) => {
      latest = frameFigures(m);
      if (!latest) return;
      work.push(latest.work);
      if (work.length > SECONDS) work.shift();
      if (page === 'speed') draw();
    });
  /** Draw a page again only when what it says has changed, so nothing flickers and a list stays where it was scrolled to. */
  const when = (now, make) => {
    const is = JSON.stringify(now);
    if (is === was) return;
    was = is;
    const at = view.firstChild?.scrollTop || 0;
    fill(view, make());
    if (view.firstChild) view.firstChild.scrollTop = at;
  };
  const table = (heads, rows) =>
    el(
      'div',
      { class: 'card-table', tabindex: '0' },
      el(
        'table',
        {},
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            heads.map(([h, c]) => el('th', { class: c || null }, h)),
          ),
        ),
        el(
          'tbody',
          {},
          rows.map((r) =>
            el(
              'tr',
              {},
              r.map((x, i) =>
                el('td', { class: heads[i][1] || null, title: typeof x === 'string' && x.length > 24 ? x : null }, x),
              ),
            ),
          ),
        ),
      ),
    );

  const pages = {
    speed() {
      if (!made)
        return () => {
          say('');
          when('no', () =>
            none(
              card.kind === 'app'
                ? 'This is a site of its own, and the browser doesn’t let Hetu look inside.'
                : 'This card is part of Hetu’s own page, so its speed can’t be told apart from the rest.',
            ),
          );
        };
      const big = el('b'),
        often = el('b'),
        long = el('b'),
        chart = el('div', { class: 'card-chart', role: 'img' }),
        begun = el('small'),
        quiet = none(''),
        figures = el(
          'div',
          { class: 'dev-figures' },
          el('span', {}, big, el('small', {}, 'ms a frame')),
          el('span', {}, often, el('small', {}, 'frames a second')),
          el('span', {}, long, el('small', {}, 'ms, the longest')),
        );
      const whole = el(
        'div',
        { class: 'dev-speed' },
        figures,
        chart,
        el(
          'div',
          { class: 'dev-axis' },
          begun,
          el('small', {}, 'line: 16.7 ms, the most for 60 frames'),
          el('small', {}, 'now'),
        ),
      );
      return () => {
        const is = card.inspect(),
          idle = !is?.runs
            ? 'This card isn’t running.'
            : is.silent
              ? 'This card stopped answering.'
              : !latest
                ? 'Measuring…'
                : '';
        say(
          !is?.runs
            ? 'Not running'
            : is.silent
              ? 'Not answering'
              : is.rests
                ? 'Resting, out of sight'
                : latest && !latest.frames
                  ? 'Not drawing just now'
                  : 'Running',
        );
        if (idle) {
          quiet.textContent = idle;
          if (view.firstChild !== quiet) fill(view, quiet);
          return;
        }
        if (view.firstChild !== whole) fill(view, whole);
        big.textContent = ms(latest.work);
        often.textContent = latest.frames;
        long.textContent = ms(latest.longest);
        // Only what was measured: the line is as long as the panel has been open, up to a minute.
        begun.textContent = work.length < SECONDS ? `${work.length} s ago` : 'a minute ago';
        drawChart(chart, work, { from: 0, to: Math.max(20, ...work) * 1.1, marks: [0, FULL], dot: true });
        chart.setAttribute(
          'aria-label',
          `Work in one frame since the panel opened, a minute at most: now ${ms(latest.work)} ms, at most ${ms(Math.max(...work))} ms`,
        );
      };
    },
    network: () => () => {
      if (!made) {
        say('');
        return when('no', () =>
          none(
            card.kind === 'app'
              ? 'This is a site of its own, and the browser doesn’t let Hetu look inside.'
              : 'Hetu counts requests only for custom cards. This one is part of Hetu’s own page.',
          ),
        );
      }
      const { sites } = card.probe.of(card.id),
        n = sites.reduce((sum, s) => sum + s.n, 0);
      say(n ? count(n, 'request') : '');
      when(sites, () =>
        n
          ? table(
              [
                ['Site'],
                ['Requests', 'number'],
                ['Sent', 'number'],
                ['Fetched', 'number'],
                ['Took', 'number extra'],
                ['Last', 'number'],
              ],
              sites.map((s) => [
                s.host,
                String(s.n),
                sizeOf(s.sent),
                sizeOf(s.got),
                s.last === null ? '…' : s.ms < 1000 ? `${s.ms} ms` : `${(s.ms / 1000).toFixed(1)} s`,
                s.last === null ? '…' : s.last === 'no' ? 'failed' : String(s.last),
              ]),
            )
          : none('It hasn’t asked any site since it started.'),
      );
    },
    storage: () => () => {
      if (card.kind === 'app') {
        say('');
        return when('no', () =>
          none('This is a site of its own. The browser doesn’t let Hetu see what it keeps, its cookies included.'),
        );
      }
      const row = (name, size) => el('li', {}, el('span', {}, name), el('small', {}, size));
      if (!made) {
        const all = Object.entries(card.settings()).map(([k, v]) => [k, (JSON.stringify(v) ?? '').length]);
        say('');
        return when([all, kept], () =>
          el(
            'ul',
            { class: 'card-list' },
            ...onServer(row),
            all.map(([k, n]) => row(k, count(n, 'character'))),
            row('Cookies', 'none of its own'),
          ),
        );
      }
      const is = card.inspect(),
        { total, rows } = keptOf(is?.state),
        room = is?.room;
      say(`${total.toLocaleString('en-US')} of ${count(MOST_KEPT, 'character')}`);
      clear.disabled = !total && !room?.used;
      /** How much is used of what it may keep, with a line that fills, and a word once that's nearly all. */
      const level = (name, used, most, figure) => {
        const full = fullness(used, most),
          fill = el('span', { class: 'card-fill', style: { '--at': String(Math.min(1, used / most)) } });
        return el(
          'li',
          { class: full ? 'dev-level bad' : 'dev-level' },
          el('span', {}, name),
          el('small', {}, full ? `${figure}, ${full}` : figure),
          el('span', { class: 'card-gauge', 'aria-hidden': 'true' }, fill),
        );
      };
      when([total, rows, is?.held, room, kept], () =>
        el(
          'ul',
          { class: 'card-list' },
          ...onServer(row),
          rows.map((r) => row(el('span', {}, r.name, ' ', el('small', {}, r.how)), count(r.size, 'character'))),
          rows.length ? null : row('Saved by its code', 'nothing'),
          fullness(total, MOST_KEPT)
            ? level('What its code saves', total, MOST_KEPT, `${Math.round((total / MOST_KEPT) * 100)}%`)
            : null,
          room?.most
            ? level('Storage you gave it', room.used, room.most, `${inMb(room.used)} of ${inMb(room.most)} MB`)
            : room?.used
              ? row('Storage you took back', `${inMb(room.used)} MB still there`)
              : null,
          row(
            'Pictures it holds',
            is?.held === null || is?.held === undefined ? '…' : is.held ? count(is.held, 'picture') : 'none',
          ),
          row('Cookies', 'none: a sealed card can’t have any'),
        ),
      );
    },
    cords: () => () => {
      const now = Date.now();
      if (!made) {
        const all = card.cords();
        say(all.length ? count(all.length, 'cord') : '');
        return when(all, () =>
          all.length
            ? table(
                [['Cord'], ['Carries'], ['With']],
                all.map((c) => [`${c.way === 'in' ? 'In' : 'Out'}: ${c.name}`, c.type, c.with]),
              )
            : none('Nothing is plugged into it.'),
        );
      }
      const { ports, since } = card.probe.of(card.id),
        past = now - (told === since ? toldAt : 0);
      // How many went through since the last look, a second or so ago.
      const rate = (x) => {
        const key = `${x.way} ${x.name}`,
          had = before.get(key),
          n =
            told === since && had !== undefined && past > 0 ? Math.max(0, Math.round(((x.n - had) * 1000) / past)) : 0;
        return n;
      };
      const all = ports.map((x) => [
        x.way === 'in' ? `In: ${x.name}` : `Out: ${x.name}`,
        String(rate(x)),
        x.n.toLocaleString('en-US'),
        wordsOf(x.kind, x.value),
      ]);
      if (told !== since || past >= 900) {
        before = new Map(ports.map((x) => [`${x.way} ${x.name}`, x.n]));
        told = since;
        toldAt = now;
      }
      say('');
      when(all, () =>
        all.length
          ? table([['Cord'], ['A second', 'number'], ['In all', 'number'], ['Last', 'dev-last']], all)
          : none('Nothing has gone through its cords since it started.'),
      );
    },
    log: () => () => {
      const lines = made ? card.probe.of(card.id).log.toReversed() : [];
      say('');
      when(lines, () =>
        made
          ? el(
              'ul',
              { class: 'card-list dev-log' },
              lines.length
                ? lines.map((l) =>
                    el(
                      'li',
                      { class: l.is === 'start' ? null : 'bad' },
                      el('small', {}, clock(l.at)),
                      el('span', {}, l.text),
                      l.n > 1 ? el('small', {}, `${l.n} times`) : null,
                    ),
                  )
                : el('li', {}, el('span', {}, 'Nothing yet.')),
            )
          : el(
              'div',
              { class: 'dev-none' },
              none(
                card.wrong
                  ? 'This card tells how its runs went under “What’s wrong”.'
                  : 'This kind of card keeps no log.',
              ),
              card.wrong
                ? el('button', { type: 'button', class: 'dev-words', onclick: () => card.wrong() }, 'Open it')
                : null,
            ),
      );
    },
  };
  function turn(key) {
    page = key;
    was = null;
    turned(key);
    ask(false, false);
    for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.page === key));
    tip.textContent = ABOUT[key];
    info.hidden = !made;
    if (clear) clear.hidden = key !== 'storage';
    fill(view);
    draw = pages[key]();
    draw();
    if (key === 'storage' && card.kind !== 'app') askKept();
    if (key === 'storage' && made && card.inspect()?.held === null)
      card.held().then(
        () => {
          if (page === key) draw();
        },
        () => {},
      );
  }
  function ask(on, focus = true) {
    sure.hidden = !on;
    bar.hidden = on;
    if (focus) (on ? sure.querySelector('button') : clear)?.focus({ preventScroll: true });
  }
  async function empty() {
    ask(false, false);
    clear.disabled = true;
    const no = await card.clear();
    if (no === null) return draw(); // not now: the desk says why
    was = null;
    draw();
    askKept();
    if (no) {
      say(no);
      said.classList.add('bad');
      setTimeout(() => said.classList.remove('bad'), 5000);
    }
  }
  const timer = setInterval(() => {
    if (!card.there()) return close();
    const name = card.name();
    if (title.textContent !== name) title.textContent = name;
    if (!document.hidden && page !== 'speed') draw();
    else if (page === 'speed' && !latest) draw();
  }, 1000);
  let shut = false;
  function close() {
    if (shut) return;
    shut = true;
    clearInterval(timer);
    if (made) card.gauge(null);
    root.remove();
    closed();
  }
  title.textContent = card.name();
  turn(page);
  return { root, id: card.id, close };
}
