// The parts of the desk that a board can be drawn without: what's inside each kind of card, and the popups. The board
// comes first, with every card blocked out in its place; each part comes when a card needs it, for the cards in view
// before the others, and the rest once the board is quiet, so a popup opens at once and still does offline.
import { makeGet, Updated, wait } from './bring.js';
import { WITH } from './part-files.js';

/** A file of the desk's, as a module. */
export const get = makeGet((name) => WITH[name] || []);
export { Updated, WITH };

/**
 * h: the desk's helpers { el, icon }. came(): a part is here. drew(): so is a card's inside. stillHere(p): the card as it is now, or nothing if it's
 * closed. broke(error, node): a card couldn't be drawn. tall(p): how high its inside was last, where that's not the board's to say.
 */
export function makeParts({ el, icon, came, drew = () => {}, stillHere, broke, tall }) {
  // What gave up. It all goes on when the connection is back, and when any part comes: two parts can wait for the same file.
  const failed = new Set(),
    retry = () => {
      const all = [...failed];
      failed.clear();
      for (const go of all) go();
    };
  addEventListener('online', retry);
  /**
   * What makeVideo() and its like give, before it's here. load(): makes it. Until then a call answers null, except the
   * ones named in later, which wait for it.
   */
  function part(load, later = []) {
    let now = null,
      coming = null;
    const come = () =>
      (coming ||= load()
        .then((x) => {
          now = x;
          came();
          retry();
          return x;
        })
        .catch((e) => {
          coming = null;
          throw e;
        }));
    return new Proxy(
      {},
      {
        get: (_, k) =>
          k === 'come'
            ? come
            : k === 'here'
              ? now
              : (...a) => (now ? now[k](...a) : later.includes(k) ? come().then((x) => x[k](...a)) : null),
      },
    );
  }

  let queue = [],
    timer = 0,
    going = 0;
  const inView = (node) => {
    const r = node.getBoundingClientRect();
    return node.isConnected && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  async function run() {
    timer = 0;
    const all = queue,
      first = all.filter((x) => x.node && inView(x.node)),
      rest = all.filter((x) => !first.includes(x));
    queue = [];
    going++;
    const now = Promise.allSettled(first.map((x) => x.go()));
    await Promise.race([now, wait(4000)]); // one slow file doesn't hold up the others
    await Promise.allSettled(rest.map((x) => x.go()));
    await now;
    going--;
  }
  const soon = (x) => {
    queue.push(x);
    timer ||= setTimeout(run);
  };

  /** The inside of a card: draw(part) when it's here, and until then the card blocked out. name: the card's icon. */
  function card(needs, p, name, draw) {
    if (needs.here) return draw(needs.here);
    const root = el('div', { class: 'pane-wait', 'aria-busy': 'true', style: { height: tall(p) } }, icon(name));
    const go = () =>
      needs.come().then(
        (x) => {
          const now = root.isConnected && stillHere(p);
          if (!now) return;
          let node;
          try {
            node = draw(x, now);
          } catch (e) {
            console.error(e);
            node = el('div', { class: 'gone' }, el('p', {}, 'This card can’t be shown just now.'));
            root.replaceWith(node);
            return broke(e, node);
          }
          node.classList.add('pane-came');
          node.addEventListener('animationend', () => node.classList.remove('pane-came'), { once: true });
          root.replaceWith(node);
          drew();
        },
        (e) => {
          if (!root.isConnected) return;
          console.error(e);
          root.removeAttribute('aria-busy');
          failed.add(go);
          root.style.height = ''; // room for the words, on a card that was short
          const updated = e instanceof Updated;
          root.replaceChildren(
            el(
              'p',
              { role: 'status' },
              updated
                ? 'Hetu has a new version. Reload the page to open this card.'
                : navigator.onLine
                  ? 'This card didn’t arrive.'
                  : 'You seem to be offline.',
            ),
            el(
              'button',
              {
                type: 'button',
                onclick: () => {
                  if (updated) return location.reload();
                  root.setAttribute('aria-busy', 'true');
                  root.style.height = tall(p) || '';
                  root.replaceChildren(icon(name));
                  return go();
                },
              },
              updated ? 'Reload' : 'Try again',
            ),
          );
        },
      );
    soon({ node: root, go });
    return root;
  }
  /** A part the desk needs whatever is on the board, after the cards in view. No card says it's missing, so it's asked for until it comes. */
  const wanted = new Set();
  const also = (needs) => {
    if (needs.here || wanted.has(needs)) return;
    wanted.add(needs);
    const go = () =>
      needs.come().then(
        () => {
          wanted.delete(needs);
          failed.delete(go);
        },
        (e) => {
          if (e instanceof Updated) return;
          failed.add(go);
          setTimeout(() => {
            if (failed.delete(go)) go();
          }, 60_000);
        },
      );
    soon({ go });
  };
  /** Everything else, one file at a time, when nothing is waited for. */
  async function rest(names) {
    if (navigator.connection?.saveData) return;
    for (const name of names) {
      do await wait(going || queue.length || document.hidden ? 1500 : 60);
      while (going || queue.length || document.hidden);
      try {
        await get(name);
      } catch {
        return;
      } // whoever opens it asks again
    }
  }
  return { part, card, also, rest };
}
