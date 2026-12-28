// A custom card opened once more, only to look at: with older data, by its code of now or an older version, in its Versions window (card-versions.js).
import { frameName } from '../settings/scheme.js';
import { keyboard } from '../settings/safe.js';
import { controlAt } from '../cords/patch.js';
import { noRoom } from './room.js';

const START = 10_000; // ms the card may take to show itself
const QUIET = {
  is: 'off',
  problem: 'A card that’s only looked at has no sound.',
  mic: false,
  waits: false,
  rate: 0,
  delay: 0,
  peaks: [-120, -120],
};
const ONLY = 'This card is only looked at.';

/** The card opened with older data, sealed as on its board. It's told that data, its colours, and what comes into the card on the board, as that card gets it. What it says goes
 *  nowhere, and it can't be pressed or have the keyboard.
 *  kind: what the code that saved the data called it (schema.js).
 *  look: { src, white, w, h, scheme, dress, feed } from made.js; without feed nothing comes in. says(text): something went wrong in it. Answers { root, stop }. */
export function preview({ el }, look, state, says, kind = '') {
  let port = null,
    data = null,
    feed = null,
    over = false;
  const frame = el('iframe', {
    src: look.src,
    name: frameName(state, look.scheme),
    title: 'The card with this data',
    tabindex: '-1',
    sandbox: 'allow-scripts allow-forms',
    referrerpolicy: 'no-referrer',
    class: look.white ? 'white' : '',
    width: look.w,
    height: look.h,
  });
  const root = el('div', { class: 'v-look', inert: '' }, frame);
  const stop = (why = '') => {
    if (over) return;
    over = true;
    clearTimeout(late);
    room.disconnect();
    removeEventListener('message', hello);
    feed?.end();
    port?.close();
    data?.close();
    frame.remove();
    if (why) says(why);
  };
  /** Something from the card's code, which could be anything. All it gets is an answer that nothing happens here. */
  const take = (m) => {
    if (!m || typeof m !== 'object') return;
    const no = (x, value) =>
      port.postMessage({ reply: { n: Number(x?.n), ...(value === undefined ? { error: ONLY } : { value }) } });
    if (typeof m.problem === 'string') return says(`With this data the card says: ${m.problem.slice(0, 300)}`);
    if (m.seen) return feed?.seen();
    if (m.ask) return no(m.ask);
    if (m.pictures) {
      const n = Number(m.pictures.n);
      return feed
        ? void feed.pictures(m.pictures, (x) => over || port.postMessage({ reply: { n, ...x } }))
        : no(m.pictures);
    }
    if (m.file) return no(m.file);
    if (m.store) return port.postMessage({ reply: { n: Number(m.store.n), ...noRoom(m.store, ONLY) } });
    if (m.tick) return no(m.tick, ONLY);
    if (m.sound) {
      if (m.sound === 'start' || m.sound === 'beep') port.postMessage({ sound: QUIET });
      return;
    }
    if (m.picture instanceof ImageBitmap) {
      m.picture.close();
      port.postMessage({ sent: true });
    }
    if (typeof m.out === 'string' && Number.isInteger(m.n)) no(m, '');
  };
  // Its data part (src/custom/made-data.js) hears the same, except pictures and what goes to its sliders.
  const toData = (m) => {
    if (typeof m.in === 'string' && !controlAt(m.in) && !m.picture && !m.pictures && !m.files) data?.postMessage(m);
  };
  const comes = (m, handed = []) => {
    if (over) return;
    port.postMessage(m, handed);
    toData(m);
  };
  const hello = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== 'null' || e.data?.hetu !== 'hello' || !e.ports[0]) return;
    if (port) return stop('The card opened itself again, so it isn’t shown here.');
    clearTimeout(late);
    port = e.ports[0];
    port.onmessage = (x) => {
      if (x.data?.data && x.ports[0]) {
        data?.close();
        data = x.ports[0];
        data.onmessage = ({ data: m }) => {
          if (typeof m?.problem === 'string') take({ problem: m.problem });
        };
        feed?.now().forEach(toData);
      } else take(x.data);
    };
    port.postMessage({ start: state, kind });
    for (const m of look.dress) port.postMessage(m);
    feed = look.feed?.(comes, () =>
      stop('The card on its board stopped or started again. Choose a version to look again.'),
    );
    if (look.feed && !feed) stop('The card on its board waits for you, so it isn’t shown here.');
  };
  const late = setTimeout(() => stop('The card didn’t start with this data.'), START);
  addEventListener('message', hello);
  keyboard.never(frame, {
    stop: () => stop('The card kept taking the keyboard, so it isn’t shown here.'),
    out: () => stop('The card isn’t shown while a key is typed.'),
  });
  // As large as on its board, made smaller to fit.
  const room = new ResizeObserver(() => {
    const by = Math.min(1, root.clientWidth / look.w, root.clientHeight / look.h);
    frame.style.transform = `translate(-50%, -50%) scale(${by})`;
  });
  room.observe(root);
  return { root, stop };
}
