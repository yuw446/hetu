// The browser of a computer with the Hetu client on it, as the provider that browsers.js needs. The client asks there first, keeps what is
// allowed and decides what stays closed (../client/CONTRACT.md, "Live jobs"); everything that comes from it is checked in browsers.js.
import { NO_TRAIL } from '../system/trail.js';

const MOST_TEXT = 3000; // characters in one command: a command is 16 KB at most, and one character can take five bytes

export function clientBrowser({ clients, travel = null, trail = NO_TRAIL, by = () => null }) {
  /** The computer whose browser can be used now: { id, name }, or null. One that was chosen before stays chosen while it can. */
  const chosen = new Map();
  function there(email) {
    const on = clients.list(email, 'browser').filter((o) => o.on && !o.id.startsWith('any/')),
      had = chosen.get(email),
      o = on.find((x) => x.id === had) || on[0];
    if (!o) return null;
    chosen.set(email, o.id);
    const pc = o.id.slice(0, o.id.indexOf('/'));
    return {
      id: o.id,
      pc,
      name: clients.computers(email).find((c) => c.id === pc)?.name || 'your computer',
      reads: !!o.reads,
      until: travel?.until(email, pc) || '',
    };
  }
  /** Whether agents may read pages there, once let on the card: '' when they may, or what has to be done there first. */
  function readsNot(email) {
    const at = there(email);
    if (!at) return 'The computer with your browser isn’t there just now.';
    if (at.reads) return '';
    return clients.pairedFor(email, 'read').some((c) => c.name === at.name && c.may)
      ? `First switch on “Let your AI read a page there” in the Hetu app on ${at.name}, in its Settings under Programs.`
      : `First update the Hetu app on ${at.name}, then press “Let it…” beside it in Hetu’s Settings, Computers.`;
  }
  async function open(email, { card = '', proof = null, onFrame, onEvent, onAsks }) {
    const at = there(email);
    if (!at) throw new Error('no computer');
    const ended = () => trail.tell({ do: 'browser-closed', who: email, computer: at.pc });
    const line = await clients.live(
      email,
      at.id,
      proof ? { travel: proof } : {}, // signed on the device it's opened from: that computer checks it (../system/travel.js)
      {
        engine: 'browser',
        by: by(email, card),
        onAsks,
        onEvent,
        onPicture: (jpeg) => onFrame(jpeg.toString('base64')),
        onEnd: (message) => {
          ended();
          onEvent({ kind: 'closed', text: message });
        },
      },
    );
    trail.tell({ do: 'browser-opened', who: email, computer: at.pc, ...(proof ? { travel: true } : {}) });
    const pass = (what) => {
      if (!line.do(what)) throw new Error('it didn’t go');
    };
    return {
      go: (to) => pass({ type: 'go', to }),
      size: (w, h, scale) => pass({ type: 'size', w, h, scale }),
      look: (on) => pass({ type: 'look', on }),
      input(event) {
        if (event.type !== 'text') return pass({ type: 'input', event });
        const all = [...event.text];
        for (let i = 0; i < all.length; i += MOST_TEXT)
          pass({ type: 'input', event: { type: 'text', text: all.slice(i, i + MOST_TEXT).join('') } });
      },
      taken: () => trail.tell({ do: 'browser-taken', who: email, computer: at.pc }),
      close() {
        ended();
        line.close();
      },
    };
  }
  /** While travel mode is on there: which computer signs are for. */
  const travels = (email) => ((at) => (at?.until ? at.pc : ''))(there(email));
  return { most: 1, where: (email) => there(email)?.name || null, travels, readsNot, open };
}
