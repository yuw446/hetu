// What was said a while ago in a board's chat, folded into one line that opens in place. It's worked out as the chat is opened, and again when the owner
// comes back to the page after as long, so nothing folds away while it's being read. Nothing is taken off, and an AI hears of the talk as before.

const AGE = 2 * 60 * 60_000; // older than this folds

const keyOf = ({ said: m, used, did }) =>
  m ? (m.wish ? `wish ${m.wish}` : `said ${m.id}`) : used ? `used ${used.version} ${used.at}` : `did ${did.at}`;
const atOf = (x) => (x.said ?? x.used ?? x.did).at;

/** The keys of what folds. all: the messages with the lines among them (among in talk-used.js), in order of time.
 *  What stays: what isn't answered or wasn't seen yet, what was asked for each answer that stays, and the last exchange, however old it is. */
export function older(all, now = Date.now()) {
  const asks = (x) => !!x.said?.wish,
    stays = new Set(
      all.filter(
        (x) =>
          atOf(x) >= now - AGE || x.said?.fresh || (asks(x) && ['waiting', 'taken', 'ready'].includes(x.said.state)),
      ),
    ),
    last = all.findLastIndex(asks);
  for (const x of all.slice(last < 0 ? -1 : last)) stays.add(x);
  all.forEach((x, i) => {
    if (!stays.has(x) || asks(x)) return;
    const to = x.said?.to,
      from = to ? all.findIndex((y) => y.said?.wish === to) : all.slice(0, i).findLastIndex(asks);
    if (from >= 0) stays.add(all[from]);
  });
  const rest = all.filter((x) => !stays.has(x));
  return new Set(rest.some((x) => x.said) ? rest.map(keyOf) : []);
}

/** The line, for one open chat. log: the box with its messages. draw(): draw them again. comesIn: as in talk-out.js.
 *  Answers { key(): what the drawing goes by, lay(all, node): what to draw, where node(x) draws one, back(): the owner looks at the page again, end() }. */
export function makeTalkFold({ el, icon }, { log, draw, comesIn }) {
  let folds = null, // the keys, once the chat was drawn
    open = false,
    opened = 0,
    left = 0; // since when the page is out of sight
  const line = (n) =>
    el(
      'button',
      { type: 'button', class: 'talk-older', 'aria-expanded': String(open), onclick: turn },
      icon(open ? 'unfold' : 'fold'), // what comes, comes above it
      `${n} earlier ${n === 1 ? 'message' : 'messages'}`,
    );
  /** The line stays where it was pressed, and what was said before comes above it. */
  function turn() {
    const top = () => log.querySelector('.talk-older').getBoundingClientRect().top,
      was = top();
    open = !open;
    opened = open ? Date.now() : 0;
    draw();
    log.scrollTop += top() - was;
    log.querySelector('.talk-older').focus({ preventScroll: true });
  }
  const sight = () => {
    if (document.hidden) left = Date.now();
    else if (left && Date.now() - left >= AGE) {
      folds = null;
      open = false;
      draw();
    }
  };
  document.addEventListener('visibilitychange', sight);
  return {
    key: () => [open, !folds],
    lay(all, node) {
      folds ??= older(all);
      const n = all.filter((x) => x.said && folds.has(keyOf(x))).length,
        at = n ? all.findLastIndex((x) => folds.has(keyOf(x))) : -1;
      return all.flatMap((x, i) => {
        const old = n > 0 && folds.has(keyOf(x)),
          drawn = old && !open ? [] : [node(x)].flat();
        if (old) for (const one of drawn) if (one) comesIn(one, opened);
        return i === at ? [...drawn, line(n)] : drawn;
      });
    },
    end: () => document.removeEventListener('visibilitychange', sight),
  };
}
